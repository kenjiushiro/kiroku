import { local } from "./profile.ts";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import sharp from "sharp";
import { z } from "zod";
export type Upload = { name: string; buffer: Buffer };
export class Invalid extends Error {}
export const limit = 12 * 1024 * 1024;
export const hash = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
const pathFor = (id: string) =>
  local.root + "/files/" + z.string().uuid().parse(id);
export const storage = {
  async save(id: string, data: Buffer) {
    await mkdir(local.root + "/files", { recursive: true, mode: 0o700 });
    await writeFile(pathFor(id), data, { flag: "wx", mode: 0o600 });
  },
  read: (id: string) => readFile(pathFor(id)),
  remove: (id: string) => unlink(pathFor(id)),
};
async function validatePdf(buffer: Buffer) {
  if (buffer.subarray(0, 5).toString() !== "%PDF-")
    throw new Invalid("El archivo no tiene una cabecera PDF válida.");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // PDF.js may transfer the backing buffer. Keep the original for hashing and storage.
  const task = getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    stopAtErrors: true,
    maxImageSize: 24000000,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    if (
      !Number.isInteger(doc.numPages) ||
      doc.numPages < 1 ||
      doc.numPages > 100
    )
      throw new Invalid("El PDF debe tener entre 1 y 100 páginas.");
    for (let page = 1; page <= doc.numPages; page++) await doc.getPage(page);
  } catch (error) {
    if (error instanceof Invalid) throw error;
    if (error instanceof Error && error.name === "PasswordException")
      throw new Invalid(
        "El PDF requiere una contraseña para abrirse. Usá una copia que abra sin contraseña.",
      );
    throw new Invalid(
      "No se pudo abrir el PDF. Revisá que esté completo y sea válido.",
    );
  } finally {
    await task.destroy();
  }
}

export async function inspect({ name, buffer }: Upload) {
  if (
    !name ||
    name.length > 180 ||
    /[\/\\\x00-\x1f]/.test(name) ||
    !buffer.length ||
    buffer.length > limit
  )
    throw new Invalid("Nombre o tamaño de archivo inválido.");
  let mime: string;
  if (/\.pdf$/i.test(name)) {
    await validatePdf(buffer);
    mime = "application/pdf";
  } else {
    try {
      const image = sharp(buffer, {
        limitInputPixels: 24000000,
        failOn: "warning",
      });
      const { format } = await image.metadata();
      if (format === "png" && /\.png$/i.test(name)) mime = "image/png";
      else if (format === "jpeg" && /\.jpe?g$/i.test(name)) mime = "image/jpeg";
      else throw Error();
      await image.resize(64).toBuffer();
    } catch {
      throw new Invalid(
        "Usá una imagen JPG o PNG válida de hasta 24 MP, o un archivo con extensión .pdf.",
      );
    }
  }
  return {
    id: randomUUID(),
    name,
    mime,
    bytes: buffer.length,
    sha256: hash(buffer),
  };
}
