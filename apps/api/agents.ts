import { Controller, Get, Post, Delete, Param, Req } from "@nestjs/common";
import { randomBytes } from "node:crypto";
import type { Request } from "express";
import { z } from "zod";
import { agentScopes } from "../shared.ts";
import { accountId } from "./account.ts";
import { db } from "./catalog.ts";
import { hash } from "./storage.ts";

const selection = {
  id: true,
  name: true,
  scopes: true,
  expiresAt: true,
  lastUsedAt: true,
  requests: true,
} as const;
@Controller("api/agents")
export class Agents {
  @Get() list() {
    return db.agentGrant.findMany({
      where: {
        accountId: accountId(),
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: selection,
      orderBy: { expiresAt: "asc" },
    });
  }
  @Post() async issue(@Req() req: Request) {
    const { name, scopes, days } = z
      .object({
        name: z.string().trim().min(1).max(60),
        scopes: z.array(z.enum(agentScopes)).min(1).max(agentScopes.length),
        days: z.number().int().min(1).max(365),
      })
      .strict()
      .parse(req.body);
    const token = randomBytes(32).toString("base64url");
    const grant = await db.agentGrant.create({
      data: {
        accountId: accountId(),
        name,
        scopes,
        tokenHash: hash(token),
        expiresAt: new Date(Date.now() + days * 86400000),
      },
      select: selection,
    });
    return { ...grant, token };
  }
  @Delete(":id") async revoke(@Param("id") id: string) {
    await db.agentGrant.updateMany({
      where: { id, accountId: accountId(), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }
}
