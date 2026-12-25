import { asAccount, originalAccount } from "./account.ts";
// Separate process. Only attached to the private agent and database networks.
import express from "express";
import multer from "multer";
import { mkdir, mkdtemp, open, readFile, rm } from "node:fs/promises";
import { timingSafeEqual } from "node:crypto";
import { saveBatch } from "./catalog.ts";
import { local, production } from "./profile.ts";
import { hash, Invalid, limit, type Upload } from "./storage.ts";
import { maxBytes, maxFile, maxFiles } from "../dicom.ts";
import { schema } from "../shared.ts";

const digest = process.env.KIROKU_IMPORT_HASH;
if (
  !production ||
  !local.privateMode ||
  !digest ||
  !/^[a-f0-9]{64}$/.test(digest)
)
  throw Error("Importador sin configurar");
const app = express();
app.disable("x-powered-by");
let busy = false;
app.post("/import", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const token = req.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (
    req.headers.host !== "kiroku-ingest:4319" ||
    req.headers.origin ||
    req.headers["x-forwarded-for"] ||
    !token ||
    !timingSafeEqual(Buffer.from(hash(token)), Buffer.from(digest))
  )
    return res.sendStatus(403);
  const length = Number(req.headers["content-length"]);
  if (
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > maxBytes + 3 * 1024 * 1024 ||
    !req.is("multipart/form-data")
  )
    return res.sendStatus(413);
  if (busy) return res.sendStatus(429);
  busy = true;
  let dest;
  try {
    const base = local.root + "/incoming";
    await mkdir(base, { recursive: true, mode: 0o700 });
    dest = await mkdtemp(base + "/agent-");
    const receive = multer({
      dest,
      limits: {
        files: maxFiles,
        fileSize: maxFile + 1,
        fields: 1,
        fieldSize: 16000,
        parts: maxFiles + 2,
      },
    }).array("files", maxFiles);
    await new Promise<void>((resolve, reject) =>
      receive(req, res, (e) => (e ? reject(e) : resolve())),
    );
    const incoming = req.files as Express.Multer.File[];
    if (
      !incoming?.length ||
      incoming.reduce((sum, f) => sum + f.size, 0) > maxBytes
    )
      throw new Invalid("Lote vacío o demasiado grande.");
    const meta = schema.partial().parse(JSON.parse(req.body.meta));
    const files: Upload[] = [];
    const dicom: { path: string }[] = [];
    let total = 0;
    for (const f of incoming) {
      const fd = await open(f.path, "r");
      const magic = Buffer.alloc(4);
      try {
        await fd.read(magic, 0, 4, 128);
      } finally {
        await fd.close();
      }
      if (magic.toString() === "DICM") {
        dicom.push(f);
        continue;
      }
      if (
        files.length >= 50 ||
        f.size > limit ||
        (total += f.size) > 48 * 1024 * 1024
      )
        throw new Invalid("Límite de adjuntos superado.");
      files.push({
        name: Buffer.from(f.originalname, "latin1").toString("utf8"),
        buffer: await readFile(f.path),
      });
    }
    const [study] = await asAccount(originalAccount, () =>
      saveBatch([{ meta, files, dicom }], "agent"),
    );
    res.status(201).json({
      id: study.id,
      attachments: study.files.length,
      series: study.seriesCount,
      received: incoming.length,
    });
  } catch (e) {
    res.status(400).json({
      error:
        e instanceof Invalid
          ? e.message
          : "No se pudo importar el estudio. Revisá los archivos y metadatos.",
    });
  } finally {
    if (dest) await rm(dest, { recursive: true, force: true }).catch(() => {});
    busy = false;
  }
});
app.listen(4319, "0.0.0.0");
