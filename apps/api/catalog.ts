import { accountId } from "./account.ts";
import { persistDicom } from "./persist-dicom.ts";
import { PrismaClient, Prisma } from "@prisma/client";
import { fields, schema, empty, type Meta, type Study } from "../shared.ts";
import { storage, inspect, Invalid, type Upload } from "./storage.ts";
import { local } from "./profile.ts";
export const db = new PrismaClient({ datasourceUrl: local.database });
const include = {
  _count: { select: { series: true } },
  files: {
    select: { id: true, name: true, bytes: true, mime: true },
    orderBy: { name: "asc" },
  },
  physician: true,
  institution: true,
  region: true,
} as const;
function view(s: Prisma.StudyGetPayload<{ include: typeof include }>): Study {
  const { id, version, sources, files } = s;
  return {
    id,
    seriesCount: s._count.series,
    version,
    sources: sources as Record<string, string>,
    files,
    ...schema.parse({
      type: s.type,
      category: s.category,
      side: s.side,
      specialty: s.specialty,
      tags: s.tags,
      date: s.date?.toISOString().slice(0, 10) ?? null,
      physician: s.physician?.name ?? null,
      institution: s.institution?.name ?? null,
      region: s.region?.name ?? null,
    }),
  };
}
export async function list(client: Prisma.TransactionClient = db) {
  return (
    await client.study.findMany({
      where: { accountId: accountId() },
      include,
      orderBy: [{ date: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    })
  ).map(view);
}
export async function get(id: string) {
  return view(
    await db.study.findUniqueOrThrow({
      where: { id, accountId: accountId() },
      include,
    }),
  );
}
export const link = (name: string) => {
  const create = { accountId: accountId(), name };
  return {
    where: { accountId_name: create },
    create,
    update: {},
    select: { id: true },
  };
};
export type Input = {
  meta: Partial<Meta>;
  files: Upload[];
  dicom?: { path: string }[];
  id?: string;
  version?: number;
  verified?: string[];
  extracted?: string[];
};
export async function saveBatch(
  entries: Input[],
  actor: "owner" | "agent" | "inventory" = "owner",
) {
  const written: string[] = [];
  try {
    const jobs = [];
    for (const entry of entries) {
      const old = entry.id ? await get(entry.id) : null;
      if (old && entry.version !== old.version)
        throw new Invalid("El estudio cambió. Volvé a abrirlo.");
      const values = schema.parse({
        ...empty,
        ...(old ? Object.fromEntries(fields.map((k) => [k, old[k]])) : {}),
        ...schema.partial().parse(entry.meta),
      });
      const sources = { ...old?.sources };
      for (const k of fields) {
        const changed = JSON.stringify(old?.[k]) !== JSON.stringify(values[k]);
        if (actor === "agent" && changed && sources[k] === "Verificado")
          throw new Invalid("Campo verificado.");
        if (!values[k] || !String(values[k])) delete sources[k];
        else if (entry.verified?.includes(k) && actor === "owner")
          sources[k] = "Verificado";
        else if (changed)
          sources[k] =
            actor === "agent"
              ? "Agente"
              : actor === "inventory"
                ? "Inventario"
                : entry.extracted?.includes(k)
                  ? "Extraído"
                  : "Manual";
      }
      const files = [];
      for (const file of entry.files) {
        const record = await inspect(file);
        await storage.save(record.id, file.buffer);
        written.push(record.id);
        files.push(record);
      }
      const { date, physician, institution, region, ...rest } = values;
      const data = {
        ...rest,
        sources,
        date: date ? new Date(date) : null,
        files: { create: files },
      };
      jobs.push({
        old,
        data,
        physician,
        institution,
        region,
        dicom: entry.dicom,
      });
    }
    const prepared = jobs;
    return await db.$transaction(
      async (tx) => {
        const results = [];
        const patient = prepared.some((job) => !job.old)
          ? await tx.patientProfile.findUniqueOrThrow({
              where: { accountId: accountId() },
              select: { id: true },
            })
          : null;
        for (const {
          old,
          data,
          physician,
          institution,
          region,
          dicom,
        } of prepared) {
          const relations = {
            physicianId: physician
              ? (await tx.physician.upsert(link(physician))).id
              : null,
            institutionId: institution
              ? (await tx.institution.upsert(link(institution))).id
              : null,
            regionId: region
              ? (await tx.anatomicalRegion.upsert(link(region))).id
              : null,
          };
          const row = old
            ? await tx.study.update({
                where: {
                  accountId: accountId(),
                  id: old.id,
                  version: old.version,
                },
                data: {
                  ...data,
                  version: { increment: 1 },
                  ...relations,
                },
                include,
              })
            : await tx.study.create({
                data: {
                  accountId: accountId(),
                  profileId: patient!.id,
                  ...data,
                  ...relations,
                },
                include,
              });
          if (dicom?.length) {
            await persistDicom(tx, row.id, dicom, written);
            results.push(
              view(
                await tx.study.findUniqueOrThrow({
                  where: { id: row.id, accountId: accountId() },
                  include,
                }),
              ),
            );
          } else results.push(view(row));
        }
        return results;
      },
      { timeout: entries.some((e) => e.dicom?.length) ? 120000 : 15000 },
    );
  } catch (e) {
    await Promise.allSettled(written.map((id) => storage.remove(id)));
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new Invalid("Archivo duplicado. No se guardaron cambios.");
    throw e;
  }
}

export async function changeAttachment({
  id,
  file,
  version,
  target,
  targetVersion,
}: {
  id: string;
  file: string;
  version: number;
  target?: string;
  targetVersion?: number;
}) {
  if (target === id || (target && !targetVersion))
    throw new Invalid("Elegí otro estudio.");
  await db.$transaction(async (tx) => {
    // Lock both studies in consistent order, including for opposite moves.
    const studies = [{ id, version }];
    if (target && targetVersion)
      studies.push({ id: target, version: targetVersion });
    for (const where of studies.sort((a, b) => a.id.localeCompare(b.id))) {
      const updated = await tx.study.updateMany({
        where: { ...where, accountId: accountId() },
        data: { version: { increment: 1 } },
      });
      if (!updated.count)
        throw new Invalid("El estudio cambió. Recargá el historial.");
    }
    const where = { accountId: accountId(), id: file, studyId: id };
    if (target)
      await tx.attachment.update({ where, data: { studyId: target } });
    else await tx.attachment.delete({ where });
  });
  // Never unlink before commit. A rollback must leave the original readable.
  if (!target) {
    try {
      await storage.remove(file);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("No se pudo limpiar el adjunto sin referencia", file);
        return {
          warning:
            "Se quitó el adjunto del estudio pero no se pudo borrar la copia del disco.",
        };
      }
    }
  }
  return { ok: true };
}
