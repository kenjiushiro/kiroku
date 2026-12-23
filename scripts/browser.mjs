import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => console.error(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text().slice(0, 120));
  });
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("http://127.0.0.1:4317");
  await button("Entrar a la demo");
  await page.waitForSelector(".card");
  await page.waitForFunction(() =>
    [...document.images].slice(0, 2).every((i) => i.complete),
  );
  await page.screenshot({ path: ".local/desktop.png" });
  await button("Laboratorio");
  await button("Tabla");
  assert.ok(await page.locator("tbody tr").count());
  await button("Cronología");
  await button("Todos");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () => innerWidth === 390 && document.body.scrollWidth === 390,
  );
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await page.screenshot({ path: ".local/mobile.png" });
  await page
    .locator(".card")
    .filter({ hasText: "Resonancia magnética" })
    .first()
    .click();
  await page.waitForFunction(
    () => document.querySelector("canvas")?.width > 400,
  );
  await page.waitForFunction(() => {
    const c = document.querySelector("canvas");
    return c
      .getContext("2d")
      .getImageData(0, 0, c.width, c.height)
      .data.some((v, i) => i % 4 === 0 && v > 0 && v < 180);
  });
  await button("Muestra.png");
  await page.waitForFunction(
    () => document.querySelector(".surface img")?.naturalWidth > 0,
  );
  await button("Editar o adjuntar");
  await page.waitForSelector(".drop");
  await button("Cerrar");
  await button("Cerrar");
  await button("Cambiar tema");
  await button("Importar estudio");
  await page.locator("input[type=file]").setInputFiles({
    name: "test.pdf",
    mimeType: "application/pdf",
    buffer: await page
      .evaluate(async () => {
        const s = (await (await fetch("/api/studies")).json()).find(
          (row) => row.type === "Resonancia magnética",
        );
        return [
          ...new Uint8Array(
            await (
              await fetch(
                "/api/studies/" +
                  s.id +
                  "/files/" +
                  s.files.find((f) => f.mime === "application/pdf").id,
              )
            ).arrayBuffer(),
          ),
        ];
      })
      .then((a) => Buffer.from(a)),
  });
  await page.getByText("· Extraído").first().waitFor();
  await button("Guardar estudio");
  await page.getByText(/Archivo duplicado/).waitFor();
  await button("Cerrar");
  await button("Cerrar sesión");
  await page.getByText("Entrar a la demo").waitFor();
  console.log("Recorrido de navegador OK");
} finally {
  await browser.close();
}
