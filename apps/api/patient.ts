import {
  Controller,
  Get,
  Post,
  Req,
  NotFoundException,
  ConflictException,
} from "@nestjs/common";
import type { Request } from "express";
import type { Prisma } from "@prisma/client";
import { accountId } from "./account.ts";
import { db } from "./catalog.ts";
import {
  changeSchema,
  clinicalData,
  identitySchema,
  type Patient,
} from "../patient.ts";
import { Invalid } from "./storage.ts";

async function read(tx: Prisma.TransactionClient): Promise<Patient> {
  const row = await tx.patientProfile.findUniqueOrThrow({
    where: { accountId: accountId() },
    include: {
      entries: {
        orderBy: [
          { date: { sort: "desc", nulls: "last" } },
          { createdAt: "desc" },
          { id: "asc" },
        ],
      },
    },
  });
  return {
    identity: identitySchema.parse(row.identity),
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
    entries: row.entries.map((e) => ({
      id: e.id,
      date: e.date?.toISOString().slice(0, 10) ?? "",
      source: e.source,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
      data: clinicalData.parse(e.data),
    })),
  };
}

export async function applyPatientChange(input: unknown) {
  const cmd = changeSchema.parse(input);
  const owner = accountId();
  return db.$transaction(async (tx) => {
    // One optimistic lock covers identity, entries and the explicit negative allergy history.
    const changed = await tx.patientProfile.updateMany({
      where: { accountId: owner, version: cmd.version },
      data: {
        version: { increment: 1 },
        ...(cmd.action === "identity" ? { identity: cmd.identity } : {}),
      },
    });
    if (!changed.count) throw new ConflictException();
    if (cmd.action !== "identity") {
      const profile = await tx.patientProfile.findUniqueOrThrow({
        where: { accountId: owner },
        select: { id: true },
      });
      const scope = { accountId: owner, profileId: profile.id };
      if (cmd.action === "remove") {
        await tx.clinicalEntry.delete({ where: { ...scope, id: cmd.id } });
      } else {
        const kind = cmd.data.kind;
        if (kind === "allergy" || kind === "none") {
          const incompatible = await tx.clinicalEntry.findFirst({
            where: {
              ...scope,
              kind: kind === "none" ? { in: ["allergy", "none"] } : "none",
              NOT: cmd.id ? { id: cmd.id } : undefined,
            },
          });
          if (incompatible)
            throw new Invalid("Revisá primero las alergias registradas.");
        }
        const values = {
          kind,
          source: cmd.source,
          date: cmd.date ? new Date(cmd.date) : null,
          data: cmd.data,
        };
        if (cmd.id) {
          await tx.clinicalEntry.update({
            where: { ...scope, id: cmd.id, kind },
            data: values,
          });
        } else await tx.clinicalEntry.create({ data: { ...scope, ...values } });
      }
    }
    return read(tx);
  });
}
@Controller("api/patient")
export class PatientController {
  @Get() get() {
    if (process.env.KIROKU_NAVIGATION !== "pilot")
      throw new NotFoundException();
    return db.$transaction((tx) => read(tx), {
      isolationLevel: "RepeatableRead",
    });
  }
  @Post() update(@Req() req: Request) {
    if (process.env.KIROKU_NAVIGATION !== "pilot")
      throw new NotFoundException();
    return applyPatientChange(req.body);
  }
}
