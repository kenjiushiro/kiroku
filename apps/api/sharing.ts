import { accountId } from "./account.ts";
import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Req,
  Res,
  NotFoundException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db, list } from "./catalog.ts";
import { manifest } from "./dicom.ts";
import { hash, Invalid, storage } from "./storage.ts";
import { production } from "./profile.ts";
import type { Study, SavedSeries } from "../shared.ts";

const secret = () => randomBytes(32).toString("base64url");
const selection = z
  .object({
    studies: z
      .array(
        z.object({
          id: z.string().uuid(),
          version: z.number().int().positive(),
        }),
      )
      .min(1),
    all: z.boolean(),
    minutes: z.number().int().min(1).max(525600),
  })
  .strict();
const summary = {
  id: true,
  studies: true,
  createdAt: true,
  expiresAt: true,
  revokedAt: true,
  lastAccessAt: true,
} as const;
@Controller("api/shares")
export class Shares {
  @Get() listGrants() {
    return db.shareGrant.findMany({
      where: { accountId: accountId() },
      select: summary,
      orderBy: { createdAt: "desc" },
    });
  }
  @Delete(":id") async revoke(@Param("id") id: string) {
    await db.shareGrant.updateMany({
      where: { accountId: accountId(), id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
  @Post() async create(@Req() req: Request) {
    const input = selection.parse(req.body);
    const token = secret();
    return db.$transaction(
      async (tx) => {
        const wanted = new Map(input.studies.map((s) => [s.id, s.version]));
        const studies = (await list(tx))
          .filter((s) => input.all || wanted.has(s.id))
          .map((s) => ({ ...s, sources: {}, tags: [] }));
        if (
          studies.length !== input.studies.length ||
          studies.some((s) => wanted.get(s.id) !== s.version)
        )
          throw new Invalid(
            "El historial cambió. Recargá la página y revisá la selección.",
          );
        const manifests: Record<string, SavedSeries[]> = {};
        for (const s of studies)
          if (s.seriesCount) manifests[s.id] = await manifest(s.id, tx);
        const grant = await tx.shareGrant.create({
          data: {
            accountId: accountId(),
            tokenHash: hash(token),
            studies,
            manifests,
            expiresAt: new Date(Date.now() + input.minutes * 60000),
          },
          select: { id: true, expiresAt: true },
        });
        return { ...grant, token };
      },
      { isolationLevel: "RepeatableRead", timeout: 30000 },
    );
  }
}

const sessions = new Map<
  string,
  {
    id: string;
    accountId: number;
    until: number;
    studies: Study[];
    manifests: Record<string, SavedSeries[]>;
  }
>();
setInterval(() => {
  for (const [key, value] of sessions)
    if (value.until <= Date.now()) sessions.delete(key);
}, 60000).unref();
const active = () => ({ revokedAt: null, expiresAt: { gt: new Date() } });
async function access(req: Request, id: string) {
  const cookie = req.headers.cookie
    ?.split(/;\s*/)
    .find((c) => c.startsWith("guest="))
    ?.slice(6);
  const session = cookie && sessions.get(hash(cookie));
  if (
    !session ||
    session.id !== id ||
    session.until <= Date.now() ||
    !(await db.shareGrant.findFirst({
      where: { id, ...active() },
      select: { id: true },
    }))
  )
    throw new NotFoundException();
  return session;
}
@Controller("guest")
export class Guest {
  @Post() async redeem(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = z
      .string()
      .regex(/^[\w-]{43}$/)
      .parse(req.body?.token);
    const grant = await db.shareGrant.update({
      where: { tokenHash: hash(token), ...active() },
      data: { lastAccessAt: new Date() },
    });
    const { id, expiresAt } = grant;
    const key = secret(),
      until = Math.min(+expiresAt, Date.now() + 1800000);
    if (sessions.size >= 512) sessions.delete(sessions.keys().next().value!);
    const studies = grant.studies as unknown as Study[];
    sessions.set(hash(key), {
      accountId: grant.accountId,
      id,
      until,
      studies,
      manifests: grant.manifests as unknown as Record<string, SavedSeries[]>,
    });
    res.cookie("guest", key, {
      httpOnly: true,
      secure: production,
      sameSite: "strict",
      path: "/guest/" + id,
      expires: new Date(until),
    });
    return { id, studies, until, expiresAt };
  }
  @Get(":id") async check(@Req() req: Request, @Param("id") id: string) {
    await access(req, id);
    return { ok: true };
  }
  @Get(":id/:study/dicom") async series(
    @Req() req: Request,
    @Param("id") id: string,
    @Param("study") study: string,
  ) {
    const session = await access(req, id);
    if (!session.studies.some((s) => s.id === study))
      throw new NotFoundException();
    return session.manifests[study] ?? [];
  }
  @Get(":id/:study/:kind/:file") async read(
    @Req() req: Request,
    @Res() res: Response,
    @Param() p: Record<string, string>,
  ) {
    const session = await access(req, p.id);
    const study = session.studies.find((s) => s.id === p.study);
    if (!study) throw new NotFoundException();
    let mime: string;
    if (p.kind === "files") {
      const file = study.files.find((f) => f.id === p.file);
      if (
        !file ||
        !(await db.attachment.findFirst({
          where: {
            accountId: session.accountId,
            id: file.id,
            studyId: study.id,
          },
          select: { id: true },
        }))
      )
        throw new NotFoundException();
      mime = file.mime;
    } else if (
      p.kind === "dicom" &&
      session.manifests[study.id]?.some((series) =>
        series.slices.some((s) => s.id === p.file),
      )
    )
      mime = "application/dicom";
    else throw new NotFoundException();
    res
      .set({
        "Content-Type": mime,
        "Content-Disposition": "attachment",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      })
      .send(await storage.read(p.file));
  }
}
