import { accountId } from "./account.ts";
import { local } from "./profile.ts";
import { persistDicom } from "./persist-dicom.ts";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import multer from "multer";
import { Prisma } from "@prisma/client";
import type { Request, Response } from "express";
import { db } from "./catalog.ts";
import { Invalid, storage } from "./storage.ts";
import { sortSlices, maxFiles, maxBytes, maxFile } from "../dicom.ts";

export async function manifest(
  studyId: string,
  client: Prisma.TransactionClient = db,
) {
  const study = await client.study.findUniqueOrThrow({
    where: { accountId: accountId(), id: studyId },
    select: {
      series: {
        orderBy: [{ number: "asc" }, { id: "asc" }],
        select: {
          number: true,
          description: true,
          instances: {
            select: { id: true, normal: true, position: true, instance: true },
            orderBy: { id: "asc" },
          },
        },
      },
    },
  });
  return study.series.map(({ instances, ...series }) => {
    sortSlices(instances);
    return { ...series, slices: instances.map(({ id }) => ({ id })) };
  });
}

export async function uploadDicom(
  studyId: string,
  req: Request,
  res: Response,
) {
  const length = Number(req.headers["content-length"]);
  if (
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > maxBytes + 2 * 1024 * 1024
  )
    throw new Invalid(
      "El lote debe tener un tamaño conocido de hasta 512 MiB.",
    );
  await db.study.findUniqueOrThrow({
    where: { accountId: accountId(), id: studyId },
    select: { id: true },
  });
  await mkdir(local.root + "/incoming", { recursive: true, mode: 0o700 });
  const dest = await mkdtemp(local.root + "/incoming/dicom-");
  try {
    const receive = multer({
      dest,
      limits: {
        files: maxFiles,
        fileSize: maxFile + 1,
        fields: 0,
        parts: maxFiles + 1,
      },
    }).array("files", maxFiles);
    await new Promise<void>((resolve, reject) =>
      receive(req, res, (e) =>
        e
          ? reject(
              new Invalid(
                "No se pudo recibir el lote DICOM. Revisá los límites.",
              ),
            )
          : resolve(),
      ),
    );
    const files = req.files as Express.Multer.File[] | undefined;
    if (
      !files?.length ||
      files.reduce((total, f) => total + f.size, 0) > maxBytes
    )
      throw new Invalid("Lote vacío o demasiado grande.");
    const written: string[] = [];
    let added: number;
    try {
      added = await db.$transaction(
        async (tx) => {
          const count = await persistDicom(tx, studyId, files, written);
          if (count)
            await tx.study.update({
              where: { accountId: accountId(), id: studyId },
              data: { version: { increment: 1 } },
            });
          return count;
        },
        { timeout: 120000 },
      );
    } catch (e) {
      await Promise.allSettled(written.map((id) => storage.remove(id)));
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2002"
      )
        throw new Invalid(
          "La resonancia o uno de sus cortes ya está registrado. No se duplicó.",
        );
      throw e;
    }
    return {
      added,
      duplicates: files.length - added,
      series: await manifest(studyId),
    };
  } finally {
    await rm(dest, { recursive: true, force: true });
  }
}
