import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { report } from "../apps/api/seed.ts";
const cwd = ".local/ejemplos";
mkdirSync(cwd, { recursive: true });
writeFileSync(
  cwd + "/Ejemplo.pdf",
  await report("Espirometría", "2026-07-21", "Centro de Ejemplo"),
);
const rows = ["studyKey,path,date,type,category,institution"];
for (const [i, type] of ["Hemograma", "Hepatograma"].entries()) {
  const date = "2026-08-0" + (i + 1);
  writeFileSync(
    cwd + "/" + i + ".pdf",
    await report(type, date, "Laboratorio Demo"),
  );
  rows.push(
    [i, i + ".pdf", date, type, "Laboratorio", "Laboratorio Demo"].join(","),
  );
}
writeFileSync(cwd + "/inventario.csv", rows.join("\n"));
writeFileSync(
  cwd + "/Lote.zip",
  execFileSync("zip", ["-q", "-", "inventario.csv", "0.pdf", "1.pdf"], { cwd }),
);
