import test from "node:test";
import assert from "node:assert/strict";
import { origin } from "../apps/api/auth.ts";
import { db } from "../apps/api/catalog.ts";
import { hash } from "../apps/api/storage.ts";
import type { Study } from "../apps/shared.ts";
if (process.env.AUTH_MODE !== "demo") throw Error("Solo demo");
const headers = {
  Origin: origin,
  "X-Kiroku": "1",
  "Content-Type": "application/json",
};
const post = (path: string, data: unknown, cookie = "") =>
  fetch(origin + path, {
    method: "POST",
    headers: { ...headers, cookie },
    body: JSON.stringify(data),
  });
const cookie = (r: Response) => r.headers.get("set-cookie")!.split(";")[0];
test("Enlace limitado, sin acceso al historial privado y con revocación y vencimiento efectivos", async (t) => {
  const owner = cookie(await post("/auth/demo", {}));
  const all: Study[] = await (
    await fetch(origin + "/api/studies", { headers: { cookie: owner } })
  ).json();
  const s = all.find((s) => s.files.length)!;
  const other = all.find((a) => a.id !== s.id)!;
  const input = {
    studies: [{ id: s.id, version: s.version }],
    minutes: 30,
    all: false,
  };
  const create = (changes = {}) =>
    post("/api/shares", { ...input, ...changes }, owner);
  assert.equal((await post("/api/shares", input)).status, 401);
  for (const changes of [
    { minutes: 0 },
    { minutes: 525601 },
    { studies: [] },
    { all: true },
    { studies: [{ id: s.id, version: s.version + 1 }] },
  ])
    assert.equal((await create(changes)).status, 400);
  for (const expired of [false, true]) {
    const r = await create();
    assert.equal(r.status, 201);
    const { id, token } = await r.json();
    t.after(async () => {
      await db.shareGrant.deleteMany({ where: { id } });
    });
    const grant = await db.shareGrant.findUniqueOrThrow({ where: { id } });
    assert.equal(grant.tokenHash, hash(token));
    const redeem = () => post("/guest", { token });
    const guest = await redeem();
    assert.equal(guest.status, 201);
    const { studies } = await guest.json();
    assert.deepEqual(
      studies.map((a: Study) => a.id),
      [s.id],
    );
    assert.deepEqual(studies[0].sources, {});
    assert.deepEqual(studies[0].tags, []);
    const read = (path: string) =>
      fetch(origin + path, { headers: { cookie: cookie(guest) } });
    const base = "/guest/" + id + "/";
    const file = base + s.id + "/files/" + s.files[0].id;
    assert.equal((await read("/api/studies")).status, 401);
    assert.equal((await read("/api/shares")).status, 401);
    assert.equal((await read(base + other.id + "/dicom")).status, 404);
    assert.equal(
      (await read(base + other.id + "/files/" + s.files[0].id)).status,
      404,
    );
    assert.equal((await fetch(origin + file)).status, 404);
    assert.equal((await read(file)).status, 200);
    if (expired)
      await db.shareGrant.update({
        where: { id },
        data: { expiresAt: new Date(0) },
      });
    else
      assert.equal(
        (
          await fetch(origin + "/api/shares/" + id, {
            method: "DELETE",
            headers: { ...headers, cookie: owner },
          })
        ).status,
        200,
      );
    assert.equal((await read(file)).status, 404);
    assert.equal((await redeem()).status, 404);
  }
});
