import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
assert.equal(process.env.BASELINE_ROOT, process.cwd());
const origin = "http://127.0.0.1:4317";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    colorScheme: "light",
  });
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  p.setDefaultTimeout(6500);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const field = p.getByRole("searchbox", { name: "Buscar en el historial" });
  const dialog = p.getByRole("dialog");
  const rows = p.locator(".care-row");
  const consultation = rows.filter({ hasText: "Control del hombro" });
  const scan = rows.filter({ hasText: "Resonancia magnética" });
  const fill = (label, value) =>
    dialog
      .getByLabel(label)
      .and(dialog.locator("input:not([type=checkbox]),textarea"))
      .fill(value);
  const close = async () => {
    await click("Cerrar");
    await dialog.waitFor({ state: "detached" });
  };
  const save = async (name) => {
    const response = p.waitForResponse(
      (r) =>
        r.url() === origin + "/api/events" && r.request().method() === "POST",
    );
    await click(name);
    assert.equal((await response).status(), 201);
    await dialog.waitFor({ state: "detached" });
  };
  await p.goto(origin);
  await click("Entrar a la demo");
  await click("Historial");
  await rows.first().waitFor();
  if (process.argv.includes("--edit-study")) {
    await field.fill("hombro");
    await consultation.waitFor();
    await scan.click();
    await click("Editar o adjuntar");
    await fill("Fecha", "2026-06-16");
    await click("Guardar cambios");
    await p.locator(".surface canvas").waitFor();
    await close();
    assert.equal(await field.inputValue(), "hombro");
    assert.equal(await scan.count(), 1);
    assert.equal(await consultation.count(), 1);
    assert.match(await rows.first().innerText(), /Control del hombro/);
    await p.reload();
    await rows.first().waitFor();
    await field.fill("hombro");
    assert.equal(await scan.count(), 1);
    assert.equal(await consultation.count(), 1);
    assert.match(await rows.first().innerText(), /Control del hombro/);
  } else {
    await click("Siguiente");
    await p.getByRole("heading", { name: "Sin fecha" }).waitFor();
    await click("Anterior");
    await click("Agregar");
    await click("Consulta");
    await fill("Motivo de consulta", "Control del hombro");
    await fill("Fecha", "2026-06-17");
    await fill("Profesional", "Dra. Referencia");
    await fill("Institución", "Centro de prueba");
    await fill("Especialidad", "Traumatología");
    await fill("Región y lado", "Hombro izquierdo");
    await fill("Indicaciones documentadas", "Indicación de ejemplo");
    await fill("Notas personales", "Anotación privada");
    await dialog
      .getByRole("checkbox", { name: /Resonancia magnética/ })
      .check();
    await save("Guardar registro");
    await field.fill("hombro");
    await consultation.click();
    await dialog.getByText("Indicación de ejemplo").waitFor();
    await dialog.getByText("Anotación privada").waitFor();
    await click("Editar");
    await fill("Diagnóstico informado", "Ejemplo");
    await save("Guardar cambios");
    await consultation.click();
    await dialog.getByRole("button", { name: /Resonancia magnética/ }).click();
    await p.locator(".surface canvas").waitFor();
    await p.goBack();
    await dialog.getByText("Anotación privada").waitFor();
    await close();
    assert.equal(await field.inputValue(), "hombro");
    assert.match(await rows.first().innerText(), /Resonancia magnética/);
    await click("Filtros");
    await p
      .getByRole("combobox", { name: "Tipo", exact: true })
      .selectOption("Consulta");
    await p
      .getByRole("combobox", { name: "Año", exact: true })
      .selectOption("2026");
    await p
      .getByRole("combobox", { name: "Especialidad", exact: true })
      .selectOption("Traumatología");
    await p
      .getByRole("combobox", { name: "Profesional", exact: true })
      .selectOption("Dra. Referencia");
    await p
      .getByRole("combobox", { name: "Institución", exact: true })
      .selectOption("Centro de prueba");
    assert.equal(await rows.count(), 1);
    await click("Agregar");
    await dialog.getByLabel("Motivo de consulta").waitFor();
    await close();
    await click("Directorio");
    await dialog.getByRole("button", { name: /Dra. Referencia/ }).click();
    assert.equal(await rows.count(), 2);
    await click("Limpiar");
    await field.fill("hombro");
    await p.screenshot({ path: ".local/history.png", fullPage: true });
    await p.setViewportSize({ width: 360, height: 750 });
    const add = p.getByRole("button", { name: "Agregar", exact: true });
    await add.click({ trial: true });
    assert((await add.boundingBox()).y > 650);
    await p.screenshot({ path: ".local/history-mobile.png" });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    for (const [kind, label] of [
      ["Síntoma", "Síntoma"],
      ["Tratamiento", "Tratamiento"],
      ["Cirugía", "Cirugía"],
      ["Internación", "Motivo de internación"],
    ]) {
      await click("Agregar");
      await click(kind);
      await fill(label, kind + " de ejemplo");
      await save("Guardar registro");
    }
    const { token } = JSON.parse(
      await readFile(".local/invitation.json", "utf8"),
    );
    const guest = await browser.newPage();
    await guest.goto(origin + "/invitacion#" + token);
    await guest.getByRole("button", { name: "Abrir estudios" }).click();
    await guest.locator(".sharing button").waitFor();
    assert.equal(
      (await guest.request.get(origin + "/api/events")).status(),
      401,
    );
    assert(
      !(await (await p.request.get(origin + "/api/events")).text()).includes(
        "Anotación privada",
      ),
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "Historial OK",
    process.argv.includes("--edit-study")
      ? "edición y orden tras reinicio"
      : "cinco tipos, filtros, directorio, invitación y vínculos",
  );
} finally {
  await browser.close();
}
