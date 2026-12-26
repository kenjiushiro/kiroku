import assert from "node:assert/strict";
import { chromium } from "playwright";
assert.equal(process.env.BASELINE_ROOT, process.cwd());
const origin = "http://127.0.0.1:4317";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const p = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    colorScheme: "light",
  });
  p.setDefaultTimeout(6000);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const link = (name) => p.getByRole("link", { name, exact: true }).click();
  const dialog = p.getByRole("dialog");
  const fill = (name, value) => dialog.getByLabel(name).fill(value);
  async function save() {
    const result = p.waitForResponse(
      (r) =>
        r.url() === origin + "/api/patient" && r.request().method() === "POST",
    );
    await click("Guardar cambios");
    assert.equal((await result).status(), 201);
    await dialog.waitFor({ state: "detached" });
  }
  const endpoint = origin + "/api/patient";
  assert.equal((await p.request.get(endpoint)).status(), 401);
  await p.goto(origin);
  await click("Entrar a la demo");
  await p.locator(".key-data").waitFor();
  await click("Perfil");
  await click("Editar perfil");
  await fill("Nombre y apellido", "Marina Demo");
  await fill("Fecha de nacimiento", "1990-07-15");
  await fill("Contacto de emergencia", "Nora Demo");
  await dialog.getByLabel("Grupo y factor Rh").selectOption("A+");
  await save();
  await link("Alergias y reacciones");
  await click("Registrar sin alergias conocidas");
  await save();
  await p.getByText("Sin alergias conocidas", { exact: true }).waitFor();
  await click("Editar");
  await click("Eliminar");
  await click("Confirmar eliminación");
  await click("Agregar registro");
  await fill("Sustancia", "Penicilina");
  await fill("Reacción", "Sin especificar");
  await save();
  await click("Editar");
  await fill("Reacción", "Reacción de ejemplo");
  await save();
  await link("Medicación");
  await click("Agregar registro");
  await fill("Medicamento", "Medicación de demo");
  await fill("Dosis", "50 mg");
  await save();
  await link("Mediciones");
  for (const value of ["76", "77"]) {
    await click("Agregar registro");
    await fill("Valor en kg", value);
    await save();
  }
  assert.equal(await p.locator(".patient-entry").count(), 2);
  await click("Agregar registro");
  await dialog.getByLabel("Medición").selectOption("Altura");
  await fill("Valor en cm", "175");
  await save();
  for (const [section, description] of [
    ["Condiciones", "Condición de muestra"],
    ["Antecedentes personales", "Cirugía de muestra"],
    ["Antecedentes familiares", "Dato familiar de muestra"],
    ["Hábitos", "Natación"],
  ]) {
    await link(section);
    await click("Agregar registro");
    await fill("Descripción", description);
    if (section === "Antecedentes familiares")
      await fill("Parentesco", "Padre");
    await save();
    await p
      .locator(".patient-entry")
      .filter({ hasText: description })
      .waitFor();
  }
  await click("Resumen");
  await p.reload();
  await p.getByText("Penicilina · Reacción de ejemplo").waitFor();
  await p.getByText("77 kg", { exact: true }).waitFor();
  await p.getByText("25,1", { exact: true }).waitFor();
  await p.getByText(/Condición de muestra/).waitFor();
  await p.screenshot({ path: ".local/patient-summary.png", fullPage: true });
  await link("Emergencia");
  await p.getByText("Nora Demo").waitFor();
  await p.getByText(/Penicilina · Reacción de ejemplo/).waitFor();
  await p.emulateMedia({ media: "print" });
  assert.equal(await p.locator(".pilot-nav").isVisible(), false);
  await p.pdf({ path: ".local/emergency.pdf", format: "A4" });
  await p.emulateMedia({ media: "screen" });
  await p.setViewportSize({ width: 320, height: 680 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await click("Perfil");
  await p.getByText("Marina Demo", { exact: true }).first().waitFor();
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  const res = await p.request.get(endpoint);
  assert.match(res.headers()["cache-control"], /no-store/);
  assert.equal((await res.json()).entries.length, 9);
  const stale = await p.request.post(endpoint, {
    headers: { Origin: origin, "X-Kiroku": "1" },
    data: { action: "identity", version: 1, identity: {} },
  });
  assert.equal(stale.status(), 409);
  assert(
    !(await (await p.request.get(origin + "/api/studies")).text()).includes(
      "Marina Demo",
    ),
  );
  console.log(
    "Perfil, alergias, medicación, mediciones, impresión y conflicto OK",
  );
} finally {
  await browser.close();
}
