import { chromium } from "playwright";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import sharp from "sharp";
import { report } from "../apps/api/seed.ts";
import { empty } from "../apps/shared.ts";
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
p.setDefaultTimeout(10000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const origin = "http://127.0.0.1:4317";
const button = (name) => p.getByRole("button", { name, exact: true }).click();
const title = "Resonancia de prueba DICOM";
const ready = async () => {
  await p.locator(".dicom-stage").waitFor();
  await p.waitForFunction(() => {
    const canvas = document.querySelector(".dicom-canvas canvas");
    return (
      canvas &&
      canvas.width &&
      !document.querySelector(".dicom-stage span") &&
      canvas
        .getContext("2d")
        .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[0] > 0
    );
  });
};
try {
  await p.goto(origin);
  await button("Entrar a la demo");
  await p.locator(".card").first().waitFor();
  const headers = { Origin: origin, "X-Kiroku": "1" };
  let row = (await (await p.request.get(origin + "/api/studies")).json()).find(
    (s) => s.type === title && s.tags.includes("Ejemplo sintético"),
  );
  if (!row && process.argv.includes("--import")) {
    const pdf = await report(title, "2025-08-19", "Instituto Demo");
    const jpeg = await sharp(
      Buffer.from(
        '<svg width="480" height="480" xmlns="http://www.w3.org/2000/svg"><rect width="480" height="480" fill="#172431"/><circle cx="240" cy="240" r="180" fill="#828994"/><circle cx="208" cy="160" r="40" fill="#fafafa"/></svg>',
      ),
    )
      .jpeg()
      .toBuffer();
    const body = new FormData();
    body.append(
      "data",
      JSON.stringify({
        meta: {
          ...empty,
          type: title,
          date: "2025-08-19",
          category: "Imágenes",
          institution: "Instituto Demo",
          tags: ["Ejemplo sintético"],
        },
      }),
    );
    body.append("files", new Blob([pdf]), "Informe.pdf");
    body.append("files", new Blob([jpeg]), "Muestra.jpg");
    const result = await p.request.post(origin + "/api/studies", {
      headers,
      multipart: body,
    });
    assert.equal(result.status(), 201);
    row = (await result.json())[0];
  }
  assert(row);
  await p.goto(origin + "/#/study/" + row.id);
  await p.reload();
  await p.locator(".surface canvas").waitFor();
  await button("Muestra.jpg");
  await p.waitForFunction(
    () => document.querySelector(".surface img")?.naturalWidth === 480,
  );
  if (process.argv.includes("--import")) {
    await p
      .locator("input[webkitdirectory]")
      .setInputFiles(resolve(".local/dicom-samples"));
    await ready();
    await button("Guardar series");
    await p.locator(".dicom-receipt").waitFor();
    console.log(await p.locator(".dicom-receipt").textContent());
    await ready();
    await p.reload();
  }
  const requests = [];
  p.on("request", (r) => {
    if (r.url().includes("/dicom/")) requests.push(r.url());
  });
  await button("DICOM guardado · 7 series");
  await ready();
  assert.equal(requests.length, 1);
  assert.equal(await p.locator("output").textContent(), "6 / 10");
  await p.locator(".dicom-panel select").selectOption("6");
  await ready();
  await button("Corte siguiente");
  await ready();
  assert.equal(await p.locator("output").textContent(), "17 / 30");
  assert.equal(requests.length, 3);
  await p
    .locator(".dicom-stage")
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await p.screenshot({ path: ".local/dicom-saved.png" });
  assert.deepEqual(errors, []);
  console.log("PDF + JPEG + saved DICOM OK, 3 requests for 3 slices");
} catch (e) {
  console.log(await p.locator("[role=alert]").allTextContents());
  throw e;
} finally {
  await browser.close();
}
