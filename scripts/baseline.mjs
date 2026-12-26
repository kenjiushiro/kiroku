// Driven exclusively by baseline.py in its temporary, synthetic installation.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { asAccount } from "../apps/api/account.ts";
import { db, list, saveBatch } from "../apps/api/catalog.ts";
import { origin } from "../apps/api/auth.ts";
import { report } from "../apps/api/seed.ts";
import { matches } from "../apps/shared.ts";

assert.equal(process.env.AUTH_MODE, "demo");
assert.equal(process.env.BASELINE_ROOT, process.cwd());
assert.notEqual(new URL(process.env.DATABASE_URL).port, "55439");
const create = process.argv[2] === "create";
const file = (name) => ".local/" + name;
const save = (name, data) =>
  writeFile(file(name), JSON.stringify(data, null, 2));
const load = async (name) => JSON.parse(await readFile(file(name), "utf8"));
const headers = { Origin: origin, "X-Kiroku": "1" };
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const current = async () =>
    (await page.request.get(origin + "/api/studies")).json();
  await page.goto(origin);
  await click("Entrar a la demo");
  await page.locator(".card").first().waitFor();
  if (create) {
    const other = await db.account.create({ data: {} });
    const buffer = await report(
      "Sólo cuenta dos",
      "2026-03-01",
      "Centro de prueba",
    );
    await asAccount(other.id, () =>
      saveBatch([
        {
          meta: { type: "Sólo cuenta dos" },
          files: [{ name: "Segundo.pdf", buffer }],
        },
      ]),
    );
    const zip = await page.request.post(origin + "/api/studies", {
      headers,
      multipart: {
        files: {
          name: "Lote.zip",
          mimeType: "application/zip",
          buffer: await readFile(file("ejemplos/Lote.zip")),
        },
      },
    });
    assert.equal(zip.status(), 201);
    assert.deepEqual((await zip.json()).map((s) => s.type).sort(), [
      "Hemograma",
      "Hepatograma",
    ]);
  }
  const started = performance.now();
  await page.reload();
  await page.locator(".card").nth(8).waitFor();
  const catalogMs = Math.round(performance.now() - started);
  const rows = await current();
  assert.equal(rows.length, 9);
  assert.equal(rows.at(-1).date, null);
  assert.equal(
    rows.some((s) => s.type === "Sólo cuenta dos"),
    false,
  );
  const study = rows.find((s) => s.type === "Resonancia magnética");
  const search = page.getByRole("searchbox");
  await search.fill("hombro");
  const cards = page.locator(".card");
  assert.equal(await cards.count(), 2);
  const open = performance.now();
  await cards.filter({ hasText: study.type }).click();
  await page.waitForFunction(
    () => document.querySelector(".surface canvas")?.width > 400,
  );
  const detailMs = Math.round(performance.now() - open);
  const direct = origin + "/#/study/" + study.id;
  assert.equal(page.url(), direct);
  if (create) {
    await click("Editar o adjuntar");
    await page.getByLabel("Profesional").fill("Dra. Referencia");
    await click("Guardar cambios");
    await page.locator(".surface canvas").waitFor();
    const edited = (await current()).find((s) => s.id === study.id);
    assert.equal(edited.physician, "Dra. Referencia");
    assert.equal(edited.version, study.version + 1);
    assert.deepEqual(edited.files, study.files);
    const grant = await page.request.post(origin + "/api/shares", {
      headers,
      data: {
        minutes: 60,
        all: false,
        studies: [{ id: edited.id, version: edited.version }],
      },
    });
    assert.equal(grant.status(), 201);
    await save("invitation.json", await grant.json());
  }
  await click("Cerrar");
  await page.locator("dialog").waitFor({ state: "detached" });
  assert.equal(await search.inputValue(), create ? "" : "hombro");
  // Visit from a clean session and exercise the hash restored on Google return.
  const fresh = await browser.newPage();
  fresh.on("pageerror", (e) => errors.push(e.message));
  await fresh.goto(direct);
  await fresh.getByRole("button", { name: "Entrar a la demo" }).click();
  await fresh.locator(".surface canvas").waitFor();
  // Simulate the redirect locally. Never contact Google or use a real account.
  await fresh.route(
    origin + "/auth/session",
    (route) =>
      route.fulfill({
        json: { mode: "google", owner: false, expires: 0 },
      }),
    { times: 1 },
  );
  await fresh.route(origin + "/auth/google", (route) =>
    route.fulfill({
      status: 302,
      headers: { location: origin + "/" },
    }),
  );
  await fresh.reload();
  await fresh.getByRole("button", { name: "Continuar con Google" }).click();
  await fresh.locator(".surface canvas").waitFor();
  assert.equal(new URL(fresh.url()).hash, new URL(direct).hash);
  assert.equal(
    await fresh.evaluate(() => sessionStorage.returnHash),
    undefined,
  );
  const guest = await browser.newPage();
  guest.on("pageerror", (e) => errors.push(e.message));
  const { token } = await load("invitation.json");
  await guest.goto(origin + "/invitacion#" + token);
  await guest.getByRole("button", { name: "Abrir estudios" }).click();
  await guest
    .locator(".sharing button")
    .filter({ hasText: study.type })
    .click();
  await guest.locator(".surface canvas").waitFor();
  assert.equal(await guest.locator(".sharing button").count(), 1);
  assert.equal(new URL(guest.url()).hash, "");
  assert.equal(
    (await guest.request.get(origin + "/api/studies")).status(),
    401,
  );

  const accounts = await db.account.findMany({ orderBy: { id: "asc" } });
  assert.equal(accounts.length, 2);
  const catalogs = [];
  for (const { id } of accounts) {
    const studies = await asAccount(id, () => list());
    const searches = [
      { q: "hombro" },
      { category: "Laboratorio" },
      { q: "referencia" },
      { side: "Izquierdo" },
      { q: "Sólo cuenta dos" },
    ].map((filter) => ({
      filter,
      ids: studies.filter((s) => matches(s, filter)).map((s) => s.id),
    }));
    catalogs.push({ id, studies, searches });
  }
  assert.deepEqual(
    catalogs[0].searches.map((x) => x.ids.length),
    [2, 3, 1, 2, 0],
  );
  assert.deepEqual(
    catalogs[1].searches.map((x) => x.ids.length),
    [0, 0, 0, 0, 1],
  );
  const orderBy = { id: "asc" };
  const inventory = {
    catalogs,
    attachments: await db.attachment.findMany({ orderBy }),
    series: await db.series.findMany({ orderBy }),
    instances: await db.dicomInstance.findMany({ orderBy }),
  };
  assert.equal(inventory.series.length, 7);
  assert.equal(inventory.instances.length, 139);
  assert.equal(inventory.attachments.length, 14);
  if (create) await save("inventory.json", inventory);
  else assert.deepEqual(inventory, await load("inventory.json"));
  const timings = create ? {} : await load("timings.json");
  timings[create ? "initial" : "restart"] = { catalogMs, detailMs };
  await save("timings.json", timings);
  assert.deepEqual(errors, []);
  console.log("Catálogo, edición, URL, retorno y acceso invitado OK", timings);
} finally {
  await browser.close();
  await db.$disconnect();
}
