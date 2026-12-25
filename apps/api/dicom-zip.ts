import { accountId } from "./account.ts";
import { appendFile, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { join } from "node:path";
import yauzl, { type Entry } from "yauzl";
import { z } from "zod";
import { maxBytes, maxFile, maxFiles } from "../dicom.ts";
import { zipChunk } from "../shared.ts";
import { local } from "./profile.ts";
import { Invalid, limit, type Upload } from "./storage.ts";

// yauzl 3.4 exposes the async iterator ahead of its DefinitelyTyped declarations.
const { openPromise } = yauzl as typeof yauzl & {
  openPromise(
    path: string,
    options: { strictFileNames: boolean },
  ): Promise<{
    entryCount: number;
    eachEntry(): AsyncIterable<Entry>;
    openReadStreamPromise(entry: Entry): Promise<AsyncIterable<Buffer>>;
    close(): void;
  }>;
};
export async function unpackStudy(dir: string) {
  const dicom: { path: string }[] = [];
  const files: Upload[] = [];
  let total = 0,
    docs = 0;
  try {
    const zip = await openPromise(join(dir, "upload.zip"), {
      strictFileNames: true,
    });
    try {
      if (zip.entryCount > 3000)
        throw new Invalid("El ZIP tiene demasiadas entradas.");
      for await (const entry of zip.eachEntry()) {
        const parts = entry.fileName.split("/");
        const name = parts.at(-1)!;
        if (
          entry.isEncrypted() ||
          ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000 ||
          parts.includes("..") ||
          entry.fileName.includes("\0")
        )
          throw Error();
        if (
          !name ||
          parts.includes("__MACOSX") ||
          name.startsWith("._") ||
          /^(DICOMDIR|\.DS_Store|Thumbs\.db)$/i.test(name)
        )
          continue;
        if (
          files.length + dicom.length >= maxFiles ||
          entry.uncompressedSize > maxFile ||
          (total += entry.uncompressedSize) > maxBytes
        )
          throw new Invalid(
            "Máximo 1500 archivos, 20 MiB por corte y 512 MiB descomprimidos.",
          );
        const stream = await zip.openReadStreamPromise(entry);
        const buffers: Buffer[] = [];
        let size = 0;
        for await (const chunk of stream) {
          if ((size += chunk.length) > entry.uncompressedSize) throw Error();
          buffers.push(chunk);
        }
        const buffer = Buffer.concat(buffers);
        if (
          !size ||
          size !== entry.uncompressedSize ||
          crc32(buffer) !== entry.crc32
        )
          throw Error();
        // Archive paths are never used to create files on disk.
        if (buffer.toString("ascii", 128, 132) === "DICM") {
          const path = join(dir, String(dicom.length));
          await writeFile(path, buffer, { flag: "wx", mode: 0o600 });
          dicom.push({ path });
        } else if (/\.(pdf|png|jpe?g)$/i.test(name)) {
          if (
            size > limit ||
            files.length >= 50 ||
            (docs += size) > 48 * 1024 * 1024
          )
            throw new Invalid(
              "Los informes del ZIP admiten 12 MiB por archivo y 48 MiB en total.",
            );
          files.push({ name, buffer });
        } else
          throw new Invalid(
            "El ZIP contiene archivos incompatibles. Incluí sólo cortes DICOM e informes PDF, JPG o PNG.",
          );
      }
    } finally {
      zip.close();
    }
  } catch (e) {
    if (e instanceof Invalid) throw e;
    throw new Invalid(
      "No se pudo leer el ZIP. Revisá que esté completo y sin contraseña.",
    );
  }
  if (!dicom.length)
    throw new Invalid(
      "El ZIP no contiene cortes DICOM. Para varios estudios usá un ZIP con inventario.",
    );
  return { dicom, files };
}

const root = join(local.root, "incoming", "web-zip");
const pending = new Map<
  string,
  { offset: number; total: number; busy: boolean; expires: number }
>();
const remove = (id: string) =>
  rm(join(root, id), { recursive: true, force: true });
export async function initUploads() {
  await mkdir(root, { recursive: true, mode: 0o700 });
  for (const id of await readdir(root))
    if (/^[0-9a-f]{64}$/.test(id) || z.string().uuid().safeParse(id).success)
      await remove(id);
  setInterval(() => {
    for (const [id, item] of pending)
      if (!item.busy && item.expires < Date.now()) {
        pending.delete(id);
        void remove(id).catch(() => {});
      }
  }, 60000).unref();
}
export async function acceptPart<T>(
  id: string,
  offset: number,
  total: number,
  chunk: Buffer,
  finish: (data: Awaited<ReturnType<typeof unpackStudy>>) => Promise<T>,
) {
  z.string().uuid().parse(id);
  id = createHash("sha256")
    .update(accountId() + "/" + id)
    .digest("hex");
  if (
    !Number.isSafeInteger(total) ||
    total < 1 ||
    total > maxBytes ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !chunk?.length ||
    chunk.length !== Math.min(zipChunk, total - offset)
  )
    throw new Invalid("Parte o tamaño del ZIP inválido.");
  const item = pending.get(id) ?? { offset: 0, total, busy: false, expires: 0 };
  if (item.busy || item.offset !== offset || total !== item.total)
    throw new Invalid("La carga se interrumpió. Volvé a enviar el ZIP.");
  if (!offset && pending.size >= 3)
    throw new Invalid("Hay otras cargas en curso. Esperá unos minutos.");
  item.busy = true;
  pending.set(id, item);
  const dir = join(root, id);
  let keep = false;
  try {
    if (!offset) await mkdir(dir, { mode: 0o700 });
    await appendFile(join(dir, "upload.zip"), chunk, { mode: 0o600 });
    item.offset += chunk.length;
    if (item.offset === total) return await finish(await unpackStudy(dir));
    item.expires = Date.now() + 10 * 60000;
    keep = true;
    return { received: item.offset };
  } finally {
    if (keep) item.busy = false;
    else {
      pending.delete(id);
      await remove(id).catch(() => {});
    }
  }
}
