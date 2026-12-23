if (process.env.AUTH_MODE !== "demo")
  throw Error("Ejecutá las pruebas de integración solo sobre la demo.");
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { tools } from "../apps/api/mcp.ts";
import { isOwner, origin } from "../apps/api/auth.ts";
import { db, get } from "../apps/api/catalog.ts";
import { hash, storage, inspect } from "../apps/api/storage.ts";
import { report } from "../apps/api/seed.ts";
import { matches, empty, type Study } from "../apps/shared.ts";
import { inventory } from "../apps/api/archive.ts";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const request = (path: string, opts: RequestInit = {}) =>
  fetch(origin + path, opts);
const headers = { Origin: origin, "X-Kiroku": "1" };
async function login() {
  const res = await request("/auth/demo", { method: "POST", headers });
  assert.equal(res.status, 200);
  return { cookie: res.headers.get("set-cookie")!.split(";")[0] };
}
test("Cuenta Google exacta, verificada y vinculada al intento", () => {
  const owner = {
    sub: "001",
    email: "owner@example.invalid",
    email_verified: true,
    nonce: "abc",
  };
  const valid = (p: typeof owner) => isOwner(p, "abc", owner.email, owner.sub);
  assert(valid(owner));
  for (const patch of [
    { email_verified: false },
    { sub: "999" },
    { nonce: "x" },
    { email: "other@example.invalid" },
  ])
    assert(!valid({ ...owner, ...patch }));
});
test("Sesión obligatoria, origen, archivos, cierre de sesión", async () => {
  const base = "/api/studies";
  assert.equal((await request(base)).status, 401);
  assert.equal(
    (
      await request("/auth/demo", {
        method: "POST",
        headers: { ...headers, Origin: "https://example.invalid" },
      })
    ).status,
    403,
  );
  const auth = await login();
  const rows: Study[] = await (await request(base, { headers: auth })).json();
  const [s, t] = rows.filter((row) => row.files.length);
  const path = base + "/" + s.id + "/files/" + s.files[0].id;
  for (const method of ["GET", "HEAD"])
    assert.equal(
      (await request(path, { method, headers: { Range: "bytes=0-10" } }))
        .status,
      401,
    );
  assert.equal(
    (await request(path.replace(s.id, t.id), { headers: auth })).status,
    404,
  );
  const file = await request(path, { headers: auth });
  assert.equal(file.status, 200);
  assert.match(file.headers.get("Cache-Control")!, /no-store/);
  assert.equal(
    (
      await request("/auth/logout", {
        method: "POST",
        headers: { ...headers, ...auth },
      })
    ).status,
    200,
  );
  assert.equal((await request(path, { headers: auth })).status, 401);
});
test("Carga, integridad, edición, conflicto de versiones y duplicados", async (t) => {
  const name = randomUUID(),
    pdf = await report(name, "2025-09-11", "Demo");
  const auth = await login();
  const post = (data: unknown, file = false) => {
    const body = new FormData();
    body.append("data", JSON.stringify(data));
    if (file)
      body.append("files", new Blob([new Uint8Array(pdf)]), "original.pdf");
    return request("/api/studies", {
      headers: { ...headers, ...auth },
      method: "POST",
      body,
    });
  };
  const meta = { ...empty, type: name };
  const response = await post({ meta, verified: ["type"] }, true);
  assert.equal(response.status, 201);
  const [s]: Study[] = await response.json();
  t.after(() => cleanup(s.id));
  const bytes = await (
    await request("/api/studies/" + s.id + "/files/" + s.files[0].id, {
      headers: auth,
    })
  ).arrayBuffer();
  assert.equal(hash(Buffer.from(bytes)), hash(pdf));
  assert.equal(s.date, null);
  assert.equal((await post({ meta }, true)).status, 400);
  const change = {
    id: s.id,
    version: s.version,
    meta: { ...meta, tags: ["ejemplo"] },
  };
  assert.equal((await post(change)).status, 201);
  assert.equal((await get(s.id)).sources.type, "Verificado");
  assert.equal((await post(change)).status, 400);
  assert(matches(await get(s.id), { q: "ejemplo" }));
  const [target]: Study[] = await (
    await post({ meta: { ...meta, type: "Destino" } })
  ).json();
  t.after(() => cleanup(target.id));
  const file = s.files[0].id;
  const path = (study: Study) =>
    "/api/studies/" + study.id + "/files/" + file + "/" + study.version;
  const current = await get(s.id);
  const remove = (study: Study) =>
    request(path(study), {
      method: "DELETE",
      headers: { ...headers, ...auth },
    });
  assert.equal(
    (await request(path(current), { method: "DELETE", headers })).status,
    401,
  );
  assert.equal(
    (await request(path(current), { method: "DELETE", headers: auth })).status,
    403,
  );
  assert.equal((await remove(s)).status, 400);
  assert.equal((await remove(target)).status, 404);
  assert.equal((await get(target.id)).version, target.version);
  const move = (version: number) =>
    request(path(current) + "/move/" + target.id + "/" + version, {
      method: "POST",
      headers: { ...headers, ...auth },
    });
  assert.equal((await move(target.version + 1)).status, 400);
  assert.equal((await move(target.version)).status, 201);
  assert.equal((await get(s.id)).files.length, 0);
  const moved = await get(target.id);
  assert.equal(moved.files[0].id, file);
  assert.equal(hash(await storage.read(file)), hash(pdf));
  assert.equal((await post({ meta }, true)).status, 400);
  assert.equal((await remove(moved)).status, 200);
  assert.equal((await get(target.id)).files.length, 0);
  await assert.rejects(storage.read(file), { code: "ENOENT" });
  const reupload = await post(
    { meta, id: s.id, version: (await get(s.id)).version },
    true,
  );
  assert.equal(reupload.status, 201);
});
async function cleanup(id: string) {
  const study = await get(id);
  await db.$transaction([
    db.attachment.deleteMany({ where: { studyId: id } }),
    db.study.delete({ where: { id } }),
  ]);
  for (const file of study.files) await storage.remove(file.id);
}
test("ZIP CSV y JSON, inventario inconsistente, extensiones falsas", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "kiroku-test-"));
  writeFileSync(
    join(cwd, "a.pdf"),
    await report("Prueba", "2024-01-02", "Test"),
  );
  for (const ext of ["csv", "json"]) {
    const name = "inventory." + ext;
    writeFileSync(
      join(cwd, name),
      ext === "csv"
        ? "studyKey,path,type\n1,a.pdf,Prueba"
        : JSON.stringify([{ studyKey: "1", path: "a.pdf", type: "Prueba" }]),
    );
    const zip = () => execFileSync("zip", ["-q", "-", name, "a.pdf"], { cwd });
    assert.equal((await inventory(zip()))[0].meta.type, "Prueba");
    writeFileSync(join(cwd, name), "[]");
    await assert.rejects(inventory(zip()));
  }
  await assert.rejects(
    inspect({ name: "fake.pdf", buffer: Buffer.from("fake") }),
  );
  await assert.rejects(
    inspect({ name: "../file.png", buffer: Buffer.from("fake") }),
  );
});
test("MCP separa permisos y permite consultar y registrar adjuntos sin compartir", async (t) => {
  const connect = async (r: boolean, w: boolean) => {
    const server = tools(r, w),
      client = new Client({ name: "prueba", version: "1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    await client.connect(b);
    t.after(() => client.close());
    return client;
  };
  const read = await connect(true, false),
    write = await connect(false, true);
  assert.deepEqual((await read.listTools()).tools.map((t) => t.name).sort(), [
    "get_study",
    "get_study_url",
    "search_studies",
  ]);
  assert.deepEqual((await write.listTools()).tools.map((t) => t.name).sort(), [
    "create_study",
    "update_study",
    "upload_attachment",
  ]);
  assert.equal(
    (await read.callTool({ name: "create_study", arguments: { meta: {} } }))
      .isError,
    true,
  );
  assert.equal(
    (await write.callTool({ name: "search_studies", arguments: {} })).isError,
    true,
  );
  const call = async (c: Client, name: string, args: object) => {
    const res = await c.callTool({ name, arguments: { ...args } });
    assert(!res.isError);
    return JSON.parse((res.content as { text: string }[])[0].text);
  };
  const type = randomUUID();
  const { id, version } = await call(write, "create_study", { meta: { type } });
  t.after(() => cleanup(id));
  const updated = await call(write, "update_study", {
    id,
    version,
    meta: { tags: ["demo"] },
  });
  const pdf = await report(type, "2026-04-03", "MCP");
  await call(write, "upload_attachment", {
    ...updated,
    name: "sample.pdf",
    base64: pdf.toString("base64"),
  });
  assert.equal((await call(read, "get_study", { id })).files.length, 1);
  assert.equal(
    (await call(read, "search_studies", { filters: { type } }))[0].id,
    id,
  );
  assert.equal(
    await call(read, "get_study_url", { id }),
    origin + "/#/study/" + id,
  );
});
test("MCP HTTP requiere credencial incluso en loopback", async (t) => {
  const { startMcp } = await import("../apps/api/mcp.ts");
  const { StreamableHTTPClientTransport } =
    await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const token = randomUUID();
  process.env.MCP_READ_HASH = hash(token);
  delete process.env.MCP_WRITE_HASH;
  const server = startMcp(14318)!;
  t.after(() => {
    server.close();
  });
  const endpoint = new URL("http://127.0.0.1:14318/mcp");
  assert.equal((await fetch(endpoint, { method: "POST" })).status, 401);
  assert.equal(
    (
      await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: "Bearer " + randomUUID() },
      })
    ).status,
    401,
  );
  const client = new Client({ name: "prueba-local", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }),
  );
  t.after(() => client.close());
  assert.equal((await client.listTools()).tools.length, 3);
});
