import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { asAccount } from "../apps/api/account.ts";
import {
  db,
  get,
  list,
  saveBatch,
  changeAttachment,
} from "../apps/api/catalog.ts";
import { storage } from "../apps/api/storage.ts";
import { report } from "../apps/api/seed.ts";
import { Shares } from "../apps/api/sharing.ts";
import { manifest } from "../apps/api/dicom.ts";
import type { Request } from "express";

if (process.env.AUTH_MODE !== "demo") throw Error("Sólo demo");
test("Aislamiento del catálogo, duplicados, adjuntos, DICOM e invitaciones", async (t) => {
  const ids: number[] = [];
  t.after(async () => {
    for (const accountId of ids) {
      const where = { accountId };
      const files = await db.attachment.findMany({ where });
      await db.$transaction([
        db.shareGrant.deleteMany({ where }),
        db.attachment.deleteMany({ where }),
        db.study.deleteMany({ where }),
        db.physician.deleteMany({ where }),
        db.account.delete({ where: { id: accountId } }),
      ]);
      for (const file of files) await storage.remove(file.id);
    }
  });
  for (let i = 0; i < 2; i++)
    ids.push((await db.account.create({ data: {} })).id);
  const entry = {
    meta: { type: randomUUID(), physician: "Dra. Prueba" },
    files: [
      {
        name: "test.pdf",
        buffer: await report(randomUUID(), "2026-01-01", "Prueba"),
      },
    ],
  };
  const [a, b] = await Promise.all(
    ids.map((id) =>
      asAccount(id, async () => {
        const [study] = await saveBatch([entry]);
        assert.deepEqual(await list(), [study]);
        await assert.rejects(saveBatch([entry]), /duplicado/);
        return study;
      }),
    ),
  );
  const shares = new Shares();
  const request = {
    body: {
      studies: [{ id: a.id, version: a.version }],
      all: false,
      minutes: 5,
    },
  } as Request;
  const grant = await asAccount(ids[0], () => shares.create(request));
  await asAccount(ids[1], async () => {
    await assert.rejects(get(a.id));
    await assert.rejects(manifest(a.id));
    await assert.rejects(
      saveBatch([{ ...entry, id: a.id, version: 1, files: [] }]),
    );
    await assert.rejects(
      changeAttachment({
        id: b.id,
        file: b.files[0].id,
        version: 1,
        target: a.id,
        targetVersion: 1,
      }),
    );
    await assert.rejects(
      db.attachment.update({
        where: { id: b.files[0].id },
        data: { studyId: a.id },
      }),
    );
    assert.deepEqual(await shares.listGrants(), []);
    await assert.rejects(shares.create(request));
    await shares.revoke(grant.id);
    assert.deepEqual(await get(b.id), b);
  });
  await asAccount(ids[0], async () => {
    assert.equal((await shares.listGrants())[0].revokedAt, null);
    assert.deepEqual(await get(a.id), a);
  });
});

import { Agents } from "../apps/api/agents.ts";
import { candidate, readPage } from "../apps/api/documents.ts";
import { origin } from "../apps/api/auth.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
test("Candidatos de laboratorio conservan el formato y no inventan una unidad", () => {
  for (const name of ["Glóbulos blancos", "WBC", "Leucocitos"]) {
    assert.deepEqual(candidate(name + ": 6.500 /mm3", "leucocitos"), {
      value: "6.500",
      unit: "/mm3",
      verify: true,
    });
  }
  assert.deepEqual(candidate("WBC 6,2", "leucocitos"), { verify: true });
  assert.equal(candidate("Hemoglobina 12 g/dL", "leucocitos"), undefined);
});
test("MCP por cuenta, lectura local, OCR de PDF escaneado y revocación", async (t) => {
  const { id } = await db.account.create({ data: {} });
  const where = { accountId: id };
  t.after(async () => {
    const files = await db.attachment.findMany({ where });
    await db.$transaction([
      db.agentGrant.deleteMany({ where }),
      db.attachment.deleteMany({ where }),
      db.study.deleteMany({ where }),
      db.account.delete({ where: { id } }),
    ]);
    for (const f of files) await storage.remove(f.id);
  });
  const agents = new Agents();
  const grant = await asAccount(id, () =>
    agents.issue({
      body: {
        name: "Ejemplo",
        days: 1,
        scopes: ["studies:read", "documents:read", "results:read"],
      },
    } as Request),
  );
  const pdf = await report("Leucocitos 6500 /mm3", "2024-04-01", "Ejemplo");
  const files = [{ name: "ejemplo.pdf", buffer: pdf }];
  if (process.env.TEST_OCR) {
    const doc = await PDFDocument.create();
    const png = await sharp(
      Buffer.from(
        '<svg width="1400" height="400" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><text x="40" y="200" font-size="65" font-family="DejaVu Sans">Leucocitos 7200</text></svg>',
      ),
    )
      .png()
      .toBuffer();
    doc.addPage([1400, 400]);
    doc.addPage([1400, 400]).drawImage(await doc.embedPng(png));
    files.push({ name: "scan.pdf", buffer: Buffer.from(await doc.save()) });
  }
  const [study] = await asAccount(id, () =>
    saveBatch([{ files, meta: { type: "Otro" } }]),
  );
  await assert.rejects(readPage(study.id, study.files[0].id, 1, 0));
  const client = new Client({ name: "prueba", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + grant.token } },
    }),
  );
  t.after(() => client.close());
  await agents.revoke(grant.id);
  assert.equal((await client.listTools()).tools.length, 6);
  assert.equal(
    (await client.callTool({ name: "create_study", arguments: { meta: {} } }))
      .isError,
    true,
  );
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args });
    assert(!res.isError, JSON.stringify(res.content));
    return JSON.parse((res.content as { text: string }[])[0].text);
  };
  assert.deepEqual(await call("search_studies"), [study]);
  if (process.env.TEST_OCR) {
    const history = await call("get_lab_history", { analyte: "leucocitos" });
    assert.equal(history.unreadable.length, 1);
    assert.equal(history.unreadable[0].page, 1);
    assert.equal(history.unreadable[0].remainingPagesSkipped, false);
    assert.equal(history.checked, 3);
    assert.equal(history.matches.length, 2);
    assert(history.matches.some((m: { ocr: boolean }) => m.ocr));
    assert.equal(
      (await call("search_document_content", { terms: ["7200"] })).matches
        .length,
      1,
    );
    assert.match(
      (
        await call("read_attachment", {
          studyId: study.id,
          fileId: study.files[0].id,
        })
      ).text,
      /6500/,
    );
  }
  await asAccount(id, () => agents.revoke(grant.id));
  await assert.rejects(client.listTools());
});
