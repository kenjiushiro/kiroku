import { chromium } from "playwright";
import assert from "node:assert/strict";
import path from "node:path";
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 1100, height: 950 } });
p.setDefaultTimeout(7000);
const errors = [],
  unexpected = [];
p.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.stack?.slice(0, 600));
});
p.on("console", (m) => {
  if (m.type() === "error") console.error(m.text().slice(0, 200));
});
const click = (name) => p.getByRole("button", { name, exact: true }).click();
const canvas = p.locator(".dicom-canvas canvas").first();
const center = () =>
  canvas.evaluate(
    (c) =>
      c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data[0],
  );
const ready = async () => {
  await p.locator(".dicom-stage").waitFor();
  await p.locator(".dicom-stage span").waitFor({ state: "detached" });
  await p.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
};
try {
  await p.goto("http://127.0.0.1:4317");
  await click("Entrar a la demo");
  await p
    .locator(".card")
    .filter({ hasText: "Resonancia magnética" })
    .first()
    .click();
  await p.getByText("Abrir carpeta DICOM").waitFor();
  p.on("request", (r) => {
    if (
      r.method() !== "GET" ||
      !r.url().startsWith("http://127.0.0.1:4317/") ||
      r.url().includes("Phantom")
    )
      unexpected.push(r.method());
  });
  await p
    .locator("input[webkitdirectory]")
    .setInputFiles(path.resolve(".local/dicom-samples"));
  await ready();
  assert.equal(await p.locator(".dicom-panel option").count(), 7);
  assert.equal(await p.locator("output").textContent(), "6 / 10");
  const start = await center();
  console.log("start", start);
  assert(start > 0);
  await click("Corte siguiente");
  await ready();
  assert((await center()) > start);
  const counts = [10, 15, 20, 20, 20, 24, 30];
  for (const [series, count] of counts.entries()) {
    await p.locator(".dicom-panel select").selectOption(String(series));
    await ready();
    const slider = p.getByRole("slider", { name: "Corte", exact: true });
    await slider.press("Home");
    let prev = 0;
    for (let i = 0; i < count; i++) {
      if (i) await slider.press("ArrowRight");
      await ready();
      const gray = await center();
      assert(gray > prev, "spatial order " + series + " " + i + " " + gray);
      prev = gray;
    }
  }
  console.log("139 synthetic slices verified");
  await p.locator(".dicom-panel select").selectOption("1");
  await ready();
  await p.locator(".dicom-panel select").selectOption("6");
  await ready();
  assert.equal(await p.locator("output").textContent(), "16 / 30");
  const edge = () =>
    canvas.evaluate(
      (c) =>
        c.getContext("2d").getImageData(c.width * 0.2, c.height * 0.2, 1, 1)
          .data[0],
    );
  const before = await edge();
  await click("Acercar");
  await ready();
  assert((await edge()) > before);
  const frame = await p.locator(".dicom-stage").boundingBox();
  await p.mouse.move(frame.x + 100, frame.y + 100);
  await p.mouse.down();
  await p.mouse.move(frame.x + 150, frame.y + 150);
  await p.mouse.up();
  await ready();
  assert.equal(await p.locator("output").textContent(), "16 / 30");
  await click("Restablecer vista");
  await ready();
  const level = await center();
  await p.getByRole("slider", { name: "Nivel" }).press("End");
  await ready();
  assert((await center()) < level);
  await click("Restablecer vista");
  await p.setViewportSize({ width: 390, height: 844 });
  await ready();
  await p.locator(".dicom-stage").scrollIntoViewIfNeeded();
  await p.screenshot({ path: ".local/dicom-mobile.png" });
  await p.locator(".dicom-stage").hover();
  await p.mouse.wheel(0, 100);
  await p.waitForFunction(
    () => document.querySelector("output").textContent === "17 / 30",
  );
  await ready();
  const rect = await p.locator(".dicom-stage").boundingBox();
  await p.mouse.move(rect.x + 100, rect.y + 120);
  await p.mouse.down();
  await p.mouse.move(rect.x + 100, rect.y + 72);
  await p.mouse.up();
  await ready();
  assert.equal(await p.locator("output").textContent(), "19 / 30");
  await click("Informe.pdf");
  await p.locator(".surface canvas").waitFor();
  await click("DICOM · 7 series");
  await ready();
  await click("Cerrar carpeta");
  await p.locator("canvas").waitFor();
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log("DICOM OK");
} catch (e) {
  console.log((await p.locator("body").innerText()).slice(-650));
  throw e;
} finally {
  await browser.close();
}
