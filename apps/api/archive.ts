import { fromBuffer, type ZipFile, type Entry } from "yauzl";
import { parse } from "csv-parse/sync";
import { Invalid, limit, type Upload } from "./storage.ts";
import { schema, fields, type Meta } from "../shared.ts";
import type { Input } from "./catalog.ts";
import { z } from "zod";
function unpack(buffer: Buffer) {
  return new Promise<Map<string, Buffer>>((resolve, reject) => {
    fromBuffer(
      buffer,
      { lazyEntries: true, strictFileNames: true },
      (err, zip: ZipFile) => {
        if (err) return reject(err);
        let total = 0;
        const files = new Map<string, Buffer>();
        const fail = (e: unknown) => {
          zip.close();
          reject(e);
        };
        zip.on("error", fail);
        zip.on("end", () => resolve(files));
        zip.on("entry", (entry: Entry) => {
          const name = entry.fileName;
          const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
          if (
            mode === 0xa000 ||
            entry.isEncrypted() ||
            zip.entryCount > 52 ||
            entry.uncompressedSize > limit ||
            entry.uncompressedSize >
              Math.max(100000, entry.compressedSize * 150) ||
            files.has(name) ||
            name.split("/").some((s) => s === "." || s === "..") ||
            name.includes("\0")
          )
            return fail(Error());
          if (name.endsWith("/")) return zip.readEntry();
          if (
            !/\.(pdf|png|jpe?g)$/i.test(name) &&
            !/^invent(ory|ario)\.(csv|json)$/.test(name)
          )
            return fail(Error());
          zip.openReadStream(entry, (error, stream) => {
            if (error) return fail(error);
            const chunks: Buffer[] = [];
            let size = 0;
            stream.on("error", fail);
            stream.on("data", (chunk: Buffer) => {
              total += chunk.length;
              size += chunk.length;
              if (total > 40 * 1024 * 1024 || size > limit) {
                stream.destroy();
                return fail(Error());
              }
              chunks.push(chunk);
            });
            stream.on("end", () => {
              files.set(name, Buffer.concat(chunks));
              zip.readEntry();
            });
          });
        });
        zip.readEntry();
      },
    );
  });
}
export async function inventory(buffer: Buffer) {
  try {
    const files = await unpack(buffer);
    const manifests = [...files.keys()].filter((k) => /\.(csv|json)$/.test(k));
    if (manifests.length !== 1) throw Error();
    const name = manifests[0],
      raw = files.get(name)!;
    if (raw.length > 128000) throw Error();
    files.delete(name);
    const content = raw.toString("utf8");
    const rows = z
      .array(z.record(z.unknown()))
      .min(1)
      .max(50)
      .parse(
        name.endsWith("csv")
          ? parse(content, { columns: true, bom: true, skip_empty_lines: true })
          : JSON.parse(content),
      );
    const groups = new Map<string, Input>();
    for (const row of rows) {
      const { path, studyKey, ...rest } = row;
      if (
        typeof path !== "string" ||
        !files.has(path) ||
        typeof studyKey !== "string" ||
        !studyKey.trim()
      )
        throw Error();
      const item: Input = groups.get(studyKey) ?? { meta: {}, files: [] };
      const meta = schema.partial().parse(
        Object.fromEntries(
          Object.entries(rest)
            .filter(([, v]) => v !== "" && v != null)
            .map(([k, v]) => [
              k,
              k === "tags" && typeof v === "string" ? v.split("|") : v,
            ]),
        ),
      );
      for (const k of fields)
        if (
          k in meta &&
          k in item.meta &&
          JSON.stringify(item.meta[k]) !== JSON.stringify(meta[k])
        )
          throw Error();
      Object.assign(item.meta, meta);
      item.files.push({
        name: path.split("/").pop()!,
        buffer: files.get(path)!,
      });
      files.delete(path);
      groups.set(studyKey, item);
    }
    if (files.size) throw Error();
    return [...groups.values()];
  } catch {
    throw new Invalid(
      "ZIP inválido. Revisá el inventario, las rutas, los tamaños y la agrupación.",
    );
  }
}
