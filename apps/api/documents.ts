import { execFile } from "node:child_process";
import { accountId } from "./account.ts";
import { db } from "./catalog.ts";
import { storage, Invalid } from "./storage.ts";
import sharp from "sharp";

// Only pipe bytes to fixed programs. Never pass database credentials or file names.
function convert(
  program: string,
  args: string[],
  input: Buffer,
  maxBuffer = 512000,
) {
  return new Promise<Buffer>((resolve, reject) => {
    const worker = execFile(
      program,
      args,
      {
        encoding: "buffer",
        maxBuffer,
        timeout: 12000,
        killSignal: "SIGKILL",
        env: { PATH: process.env.PATH, OMP_THREAD_LIMIT: "1", LANG: "C.UTF-8" },
      },
      (error, output) => {
        if (error) reject(new Invalid("Página ilegible."));
        else resolve(output);
      },
    );
    worker.stdin!.on("error", () => {}).end(input);
  });
}
type Source = { id: string; mime: string };
class PageFailure extends Invalid {
  constructor(readonly total: number) {
    super("No se pudo procesar esta página.");
  }
}
let active = 0;
async function extract(file: Source, page: number) {
  const input = await storage.read(file.id);
  let total = 1,
    content = "",
    ocr = false;
  const pdf = file.mime === "application/pdf";
  const range = ["-f", String(page), "-l", String(page)];
  if (pdf) {
    const info = await convert("pdfinfo", ["-"], input);
    total = Number(/^Pages:\s+(\d+)/m.exec(info.toString())?.[1]);
    if (!Number.isInteger(total) || total < 1 || total > 100)
      throw new Invalid("PDF ilegible.");
  }
  if (page > total) throw new Invalid("Página inexistente.");
  try {
    if (pdf) {
      content = (
        await convert("pdftotext", [...range, "-layout", "-", "-"], input)
      )
        .toString()
        .trim();
    }
    // Also OCR scanned pages with a selectable header.
    const images =
      pdf && content.length >= 80
        ? (
            await convert("pdfimages", [...range, "-list", "-"], input)
          ).toString()
        : "";
    const scanned = images.split("\n").some((line) => {
      const parts = line.trim().split(/\s+/);
      return (
        parts[2] === "image" && Number(parts[3]) * Number(parts[4]) >= 500000
      );
    });
    if (!pdf || content.length < 80 || scanned) {
      const png = pdf
        ? await convert(
            "pdftoppm",
            [...range, "-singlefile", "-scale-to", "2400", "-png", "-"],
            input,
            24000000,
          )
        : await sharp(input, { limitInputPixels: 24000000 })
            .rotate()
            .resize({
              width: 3000,
              height: 3000,
              fit: "inside",
              withoutEnlargement: true,
            })
            .png()
            .toBuffer();
      const recognized = (
        await convert("tesseract", ["stdin", "stdout", "-l", "spa"], png)
      )
        .toString()
        .trim();
      if (
        recognized &&
        (!content || scanned || recognized.length > content.length * 2)
      ) {
        content = recognized;
        ocr = true;
      }
    }
  } catch {
    if (!content) throw new PageFailure(total);
  }
  // An empty page is a completed OCR attempt. A failed process is retried later.

  return {
    fileId: file.id,
    page,
    total,
    content: content.replaceAll("\0", ""),
    ocr: ocr || !content,
  };
}
async function indexed(file: Source, page: number) {
  const fileId_page = { fileId: file.id, page };
  const cached = await db.documentPage.findUnique({ where: { fileId_page } });
  if (cached) return cached;
  if (active >= 2) throw new Invalid("Lector ocupado.");
  active++;
  try {
    const create = await extract(file, page);
    return await db.documentPage.upsert({
      where: { fileId_page },
      create,
      update: {},
    });
  } finally {
    active--;
  }
}
export async function readPage(
  studyId: string,
  id: string,
  page: number,
  offset: number,
) {
  const file = await db.attachment.findFirst({
    where: { id, studyId, accountId: accountId() },
    select: { id: true, mime: true },
  });
  if (!file) throw new Invalid("Documento no disponible.");
  const { content, ...source } = await indexed(file, page);
  return {
    ...source,
    unreadable: !content,
    text: content.slice(offset, offset + 12000),
    nextOffset: content.length > offset + 12000 ? offset + 12000 : null,
  };
}
const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
export const analytes = [
  "leucocitos",
  "hemoglobina",
  "plaquetas",
  "glucosa",
  "creatinina",
] as const;
type Analyte = (typeof analytes)[number];
const aliases: Record<Analyte, RegExp> = {
  leucocitos:
    /\b(leucocitos(?: totales)?|globulos blancos|wbc|white blood cells?)\b/,
  hemoglobina: /\b(hemoglobina|hgb|hb)\b/,
  plaquetas: /\b(plaquetas|plt)\b/,
  glucosa: /\b(glucemia|glucosa)\b/,
  creatinina: /\bcreatinina\b/,
};
// Return candidates, never infer a decimal convention, an absent unit or a diagnosis.
export function candidate(line: string, analyte: Analyte) {
  const normalized = normalize(line);
  const match = aliases[analyte].exec(normalized);
  if (!match) return;
  const tail = normalized.slice(match.index + match[0].length);
  const result =
    /^[\s.:]*(?:[=*]\s*)?([<>]?\s*\d+(?:[.,]\d+)*)\s*((?:[x×]\s*)?10\^?[369]\s*\/\s*(?:[uµμ]?l|mm3)|(?:cel(?:ulas)?\.?\s*)?\/\s*(?:[uµμ]?l|mm[³3])|(?:mg|g|mmol|umol)\/(?:dl|l))/i.exec(
      tail,
    );
  return result
    ? { value: result[1].trim(), unit: result[2], verify: true }
    : { verify: true };
}
export async function searchPages(
  cursor: { fileId: string; page: number } | undefined,
  query: { terms: string[] } | { analyte: Analyte },
) {
  const files = await db.attachment.findMany({
    where: { accountId: accountId() },
    select: {
      id: true,
      mime: true,
      studyId: true,
      study: { select: { date: true } },
    },
    orderBy: [
      { study: { date: { sort: "asc", nulls: "last" } } },
      { id: "asc" },
    ],
  });
  let index = cursor ? files.findIndex((f) => f.id === cursor.fileId) : 0,
    page = cursor?.page ?? 1;
  if (index < 0) throw new Invalid("El catálogo cambió. Reiniciá la búsqueda.");
  const matches = [],
    unreadable = [];
  const until = Date.now() + 12000;
  let checked = 0;
  while (
    index < files.length &&
    checked < 10 &&
    Date.now() < until &&
    matches.length < 20
  ) {
    const file = files[index];
    const source = {
      studyId: file.studyId,
      fileId: file.id,
      date: file.study.date?.toISOString().slice(0, 10) ?? null,
      page,
    };
    checked++;
    try {
      const record = await indexed(file, page);
      if (!record.content)
        unreadable.push({
          ...source,
          remainingPagesSkipped: false,
          reason: "Sin texto legible",
        });
      const hits = [];
      for (const line of record.content.split(/\r?\n/)) {
        const hit =
          "terms" in query
            ? query.terms.some((term) =>
                normalize(line).includes(normalize(term)),
              )
              ? line.trim().slice(0, 300)
              : undefined
            : candidate(line, query.analyte);
        if (hit) hits.push(hit);
      }
      if (hits.length)
        matches.push({
          ...source,
          ocr: record.ocr,
          hits: hits.slice(0, 10),
          truncated: hits.length > 10,
        });
      if (page < record.total) {
        page++;
        continue;
      }
    } catch (error) {
      unreadable.push({
        ...source,
        remainingPagesSkipped: !(error instanceof PageFailure),
        reason: "No se pudo procesar",
      });
      if (error instanceof PageFailure && page < error.total) {
        page++;
        continue;
      }
    }
    index++;
    page = 1;
  }
  return {
    checked,
    matches,
    unreadable,
    next: files[index] ? { fileId: files[index].id, page } : null,
  };
}
