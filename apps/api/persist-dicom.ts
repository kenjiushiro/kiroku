import { accountId } from "./account.ts";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { hash, Invalid, storage } from "./storage.ts";
import { parseSlice } from "../dicom.ts";

export async function persistDicom(
  tx: Prisma.TransactionClient,
  studyId: string,
  files: { path: string }[],
  written: string[],
) {
  const study = await tx.study.findUniqueOrThrow({
    where: { accountId: accountId(), id: studyId },
    select: {
      dicomUid: true,
      series: {
        select: {
          id: true,
          uid: true,
          instances: { select: { uid: true, sha256: true } },
        },
      },
    },
  });
  let dicomUid = study.dicomUid;
  const seriesIds = new Map(study.series.map((s) => [s.uid, s.id]));
  const known = new Map(
    study.series.flatMap((s) =>
      s.instances.map((i) => [i.uid, i.sha256] as const),
    ),
  );
  const groups: Prisma.SeriesCreateManyInput[] = [];
  const records: Prisma.DicomInstanceCreateManyInput[] = [];
  for (const f of files) {
    const bytes = await readFile(f.path);
    let parsed;
    try {
      parsed = parseSlice(bytes);
    } catch {
      throw new Invalid(
        "Hay un corte DICOM inválido o incompatible. No se guardó el lote.",
      );
    }
    const {
      study: source,
      uid,
      sop,
      number,
      description,
      instance,
      position,
      normal,
    } = parsed;
    if (dicomUid && dicomUid !== source)
      throw new Invalid(
        "Las imágenes corresponden a otra resonancia. Elegí un estudio separado.",
      );
    dicomUid = source;
    const sha256 = hash(bytes);
    if (known.has(sop)) {
      if (known.get(sop) !== sha256)
        throw new Invalid(
          "Un corte tiene el mismo identificador y otro contenido. Revisá los originales.",
        );
      continue;
    }
    known.set(sop, sha256);
    let seriesId = seriesIds.get(uid);
    if (!seriesId) {
      seriesId = randomUUID();
      groups.push({
        accountId: accountId(),
        id: seriesId,
        uid,
        studyId,
        number,
        description,
      });
      seriesIds.set(uid, seriesId);
    }
    const id = randomUUID();
    await storage.save(id, bytes);
    written.push(id);
    records.push({
      accountId: accountId(),
      id,
      uid: sop,
      seriesId,
      sha256,
      bytes: bytes.length,
      instance,
      normal: normal ?? [],
      position: position ?? [],
    });
  }
  if (records.length) {
    // An import may add slices to the same scan but never replace a different scan.
    const updated = await tx.study.updateMany({
      where: {
        accountId: accountId(),
        id: studyId,
        OR: [{ dicomUid: null }, { dicomUid }],
      },
      data: { dicomUid },
    });
    if (updated.count !== 1)
      throw new Invalid("El estudio cambió. Volvé a abrirlo.");
    if (groups.length) await tx.series.createMany({ data: groups });
    await tx.dicomInstance.createMany({ data: records });
  }
  return records.length;
}
