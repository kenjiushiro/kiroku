import {
  Controller,
  Get,
  Post,
  Delete,
  Req,
  Param,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { accountId } from "./account.ts";
import { db, link } from "./catalog.ts";
import { Invalid } from "./storage.ts";
import {
  eventSchema,
  detailsSchema,
  type EventInfo,
  type EventKind,
  type SavedEvent,
} from "../history.ts";
import type { Prisma } from "@prisma/client";

const named = { select: { name: true } };
const select = {
  id: true,
  kind: true,
  title: true,
  date: true,
  specialty: true,
  version: true,
  physician: named,
  institution: named,
  region: named,
  links: { select: { studyId: true }, orderBy: { studyId: "asc" } },
} as const;
function info(
  row: Prisma.CareEventGetPayload<{ select: typeof select }>,
): EventInfo {
  return {
    id: row.id,
    kind: row.kind as EventKind,
    title: row.title,
    date: row.date?.toISOString().slice(0, 10) || "",
    version: row.version,
    specialty: row.specialty,
    physician: row.physician?.name || "",
    institution: row.institution?.name || "",
    region: row.region?.name || "",
    studyIds: row.links.map((l) => l.studyId),
  };
}
export async function eventList() {
  return (
    await db.careEvent.findMany({ where: { accountId: accountId() }, select })
  ).map(info);
}
export async function eventDetail(id: string): Promise<SavedEvent> {
  const row = await db.careEvent.findUniqueOrThrow({
    where: { id, accountId: accountId() },
    select: { ...select, details: true },
  });
  return { ...info(row), details: detailsSchema.parse(row.details) };
}
export async function saveEvent(input: unknown) {
  const {
    previous,
    title,
    date,
    details,
    physician,
    institution,
    specialty,
    region,
    studyIds,
  } = eventSchema.parse(input);
  const owner = accountId();
  return db.$transaction(async (tx) => {
    const patient = await tx.patientProfile.findUniqueOrThrow({
      where: { accountId: owner },
      select: { id: true },
    });
    const scope = { accountId: owner, profileId: patient.id };
    if (
      studyIds.length &&
      (await tx.study.count({ where: { ...scope, id: { in: studyIds } } })) !==
        studyIds.length
    )
      throw new Invalid("Revisá los estudios vinculados.");
    const data = {
      title,
      date: date ? new Date(date) : null,
      kind: details.kind,
      details,
      specialty,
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
    let eventId: string;
    if (previous) {
      const result = await tx.careEvent.updateMany({
        where: { ...scope, ...previous, kind: details.kind },
        data: { ...data, version: { increment: 1 } },
      });
      if (!result.count) throw new ConflictException();
      eventId = previous.id;
      await tx.eventStudy.deleteMany({ where: { ...scope, eventId } });
    } else
      eventId = (
        await tx.careEvent.create({
          data: { ...scope, ...data },
          select: { id: true },
        })
      ).id;
    if (studyIds.length)
      await tx.eventStudy.createMany({
        data: studyIds.map((studyId) => ({ ...scope, eventId, studyId })),
      });
    return info(
      await tx.careEvent.findUniqueOrThrow({
        where: { id: eventId, accountId: owner },
        select,
      }),
    );
  });
}
function pilot() {
  if (process.env.KIROKU_NAVIGATION !== "pilot") throw new NotFoundException();
}
@Controller("api/events")
export class Events {
  @Get() list() {
    pilot();
    return eventList();
  }
  @Get(":id") detail(@Param("id") id: string) {
    pilot();
    return eventDetail(z.string().uuid().parse(id));
  }
  @Post() save(@Req() req: Request) {
    pilot();
    return saveEvent(req.body);
  }
  @Delete(":id/:version") async remove(
    @Param() params: Record<string, string>,
  ) {
    pilot();
    const { id, version } = z
      .object({
        id: z.string().uuid(),
        version: z.coerce.number().int().positive(),
      })
      .parse(params);
    const result = await db.careEvent.deleteMany({
      where: { id, version, accountId: accountId() },
    });
    if (!result.count) throw new ConflictException();
    return { ok: true };
  }
}
