import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import sharp from "sharp";
import { db, saveBatch } from "./catalog.ts";
import type { Meta } from "../shared.ts";
export async function report(type: string, date: string, place: string) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([480, 620]),
    font = await doc.embedFont(StandardFonts.Helvetica);
  const line = (text: string, y: number, size = 13) =>
    page.drawText(text, { x: 38, y, size, font, color: rgb(0.12, 0.24, 0.32) });
  line("KIROKU    /    MUESTRA SINTÉTICA", 566, 11);
  line(type, 500, 21);
  line("Tipo de estudio: " + type, 480);
  line("Fecha: " + date, 456);
  line("Institución: " + place, 430);
  line("Documento de prueba", 360, 16);
  line("Este archivo fue generado para la demostración local.", 326);
  line("No contiene datos de pacientes ni resultados clínicos.", 302);
  line("Fin del informe   /   1 de 1", 42, 10);
  return Buffer.from(await doc.save());
}
export async function seed() {
  if (await db.study.count()) return;
  const rows: Meta[] = [
    {
      type: "Resonancia magnética",
      category: "Imágenes",
      date: "2026-06-18",
      region: "Hombro",
      side: "Izquierdo",
      institution: "Instituto del Parque",
      physician: "Dra. Ana Ejemplo",
      specialty: "Traumatología",
      tags: ["RM", "Control"],
    },
    {
      type: "Análisis de sangre",
      category: "Laboratorio",
      date: "2026-05-04",
      region: null,
      side: null,
      institution: "Laboratorio Horizonte",
      physician: "Dr. Leo Demo",
      specialty: "Clínica médica",
      tags: ["Hemograma"],
    },
    {
      type: "Ecografía",
      category: "Imágenes",
      date: "2026-03-22",
      region: "Rodilla",
      side: "Derecho",
      institution: "Centro del Sur",
      physician: null,
      specialty: "Traumatología",
      tags: [],
    },
    {
      type: "Endoscopía digestiva alta",
      category: "Endoscopías",
      date: "2025-11-07",
      region: "Estómago",
      side: "No aplica",
      institution: "Clínica del Lago",
      physician: null,
      specialty: "Gastroenterología",
      tags: [],
    },
    {
      type: "Radiografía",
      category: "Imágenes",
      date: "2025-09-13",
      region: "Hombro",
      side: "Bilateral",
      institution: "Instituto del Parque",
      physician: "Dra. Ana Ejemplo",
      specialty: "Traumatología",
      tags: ["RX"],
    },
    {
      type: "Electrocardiograma",
      category: "Otros",
      date: null,
      region: "Corazón",
      side: null,
      institution: "Centro del Sur",
      physician: null,
      specialty: "Cardiología",
      tags: [],
    },
  ];
  const entries = [];
  for (const [i, meta] of rows.entries()) {
    const files: import("./storage.ts").Upload[] = [
      {
        name: "Informe.pdf",
        buffer: await report(
          meta.type!,
          meta.date ?? "Desconocida",
          meta.institution!,
        ),
      },
    ];
    if (meta.category === "Imágenes") {
      const svg = `<svg width="640" height="640" xmlns="http://www.w3.org/2000/svg"><rect width="640" height="640" fill="#15232e"/><g transform="rotate(${i * 21} 320 320)">${Array.from({ length: 22 }, (_, j) => `<ellipse cx="320" cy="320" rx="${260 - j * 8}" ry="${200 - j * 6}" fill="none" stroke="#d9e9ff" stroke-width="${1 + (j % 6)}" transform="rotate(${j * 5} 320 320)"/>`).join("")}</g><text x="25" y="610" font-size="20" fill="white">SIMULACIÓN · ${meta.region}</text></svg>`;
      files.push({
        name: "Muestra.png",
        buffer: await sharp(Buffer.from(svg)).png().toBuffer(),
      });
    }
    entries.push({ meta, files, verified: ["date", "type"] });
  }
  await saveBatch(entries);
}
