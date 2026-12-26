// Run inside the stage 0 fixture after it has been restarted with the pilot enabled.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

assert.equal(process.env.BASELINE_ROOT, process.cwd());
const origin = "http://127.0.0.1:4317";
const read = async (name) =>
  JSON.parse(await readFile(".local/" + name + ".json", "utf8"));
const { catalogs } = await read("inventory");
const studies = catalogs[0].studies;
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({
    viewport: { width: 1280, height: 850 },
    colorScheme: "light",
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(7000);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const heading = (name) =>
    p.getByRole("heading", { name, exact: true }).waitFor();
  const close = async () => {
    await click("Cerrar");
    await p.locator("dialog").waitFor({ state: "detached" });
  };
  const dialog = p.getByRole("dialog");
  const cards = p.locator(".card");
  const field = p.getByRole("searchbox");
  const fits = async () =>
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  await p.goto(origin);
  await click("Entrar a la demo");
  await heading("Resumen");
  await heading("Estudios recientes");
  assert.deepEqual(
    await (await p.request.get(origin + "/api/studies")).json(),
    studies,
  );
  await fits();
  await p.screenshot({ path: ".local/pilot-desktop.png", fullPage: true });
  await p.locator(".latest").click();
  await dialog.waitFor();
  assert.equal(p.url(), origin + "/#/study/" + studies[0].id);
  await p.reload();
  await dialog.waitFor();
  await close();
  await heading("Resumen");
  await click("Compartidos");
  await dialog
    .getByText(/^Activo/)
    .first()
    .waitFor();
  await close();
  await p.getByRole("button", { name: /^Laboratorio 3/ }).click();
  await heading("Estudios");
  assert.equal(await cards.count(), 3);
  await click("Resumen");
  await p.getByRole("button", { name: /Sin fecha registrada/ }).click();
  await heading("Estudios");
  assert.equal(await cards.count(), 1);
  await click("Resumen");
  await field.fill("hombro");
  await field.press("Enter");
  await heading("Historial");
  await p.locator(".care-row").first().waitFor();
  assert.equal(await field.inputValue(), "hombro");
  assert.equal(await p.locator(".care-row").count(), 2);
  await click("Estudios");
  await heading("Estudios");
  await click("Limpiar filtros");
  await field.fill("hombro");
  await click("Tabla");
  assert.equal(await p.locator("tbody tr").count(), 2);
  await click("Resonancia magnética");
  await dialog.waitFor();
  await p.goBack();
  await dialog.waitFor({ state: "detached" });
  assert.equal(await field.inputValue(), "hombro");
  assert.equal(await p.locator("tbody tr").count(), 2);
  await p.goForward();
  await dialog.waitFor();
  await close();
  await click("Cronología");
  await field.fill("");
  await p.setViewportSize({ width: 390, height: 700 });
  await fits();
  await cards.last().scrollIntoViewIfNeeded();
  const top = await p.evaluate(() => scrollY);
  assert(top > 0);
  await cards.last().click();
  await dialog.waitFor();
  await close();
  await p.waitForFunction((y) => Math.abs(scrollY - y) < 3, top);
  await click("Resumen");
  await heading("Resumen");
  await click("Cambiar tema");
  await p.locator("html.dark").waitFor();
  await p.screenshot({ path: ".local/pilot-mobile.png" });
  await click("Agregar");
  await heading("Importar estudio");
  await close();
  await p.setViewportSize({ width: 320, height: 640 });
  await fits();
  await click("Estudios");
  await heading("Estudios");
  await fits();
  await p.goto(origin + "/#/wrong/" + studies[0].id);
  await heading("Resumen");
  assert.equal(await dialog.count(), 0);
  await p.goto(origin + "/#/study/" + studies[0].id);
  await dialog.waitFor();
  await close();
  await heading("Estudios");
  const { token } = await read("invitation");
  const guest = await browser.newPage();
  await guest.goto(origin + "/invitacion#" + token);
  await guest.getByRole("button", { name: "Abrir estudios" }).click();
  await guest.locator(".sharing button").waitFor();
  assert.equal(await guest.locator(".pilot-nav").count(), 0);
  assert.equal(
    (await guest.request.get(origin + "/api/patient")).status(),
    401,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Piloto OK · Resumen, catálogo, enlaces, filtros, Atrás, scroll, móvil e invitado",
  );
} finally {
  await browser.close();
}
