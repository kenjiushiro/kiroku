if (process.env.AUTH_MODE !== "demo")
  throw Error("Ejecutá las pruebas de integración solo sobre la demo.");
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const {
  zipSync,
}: {
  zipSync: (
    files: Record<string, Uint8Array>,
    opts: { level: number },
  ) => Uint8Array;
} = createRequire(import.meta.url)("fflate");
import { empty, zipChunk, zipLimit } from "../apps/shared.ts";
import { randomUUID } from "node:crypto";
import { origin } from "../apps/api/auth.ts";
import { db, saveBatch } from "../apps/api/catalog.ts";
import { storage } from "../apps/api/storage.ts";

const uid = () => "2.25." + BigInt("0x" + randomUUID().replaceAll("-", ""));
// Minimal Part 10 Explicit VR Little Endian fixture. Pixel order is deliberately
// opposite to InstanceNumber, so the manifest must use spatial positions.
function slice(
  study: string,
  series: string,
  sop: string,
  z: number,
  side = 2,
) {
  const tag = (
    group: number,
    element: number,
    vr: string,
    input: string | number | Buffer,
  ) => {
    const value =
      typeof input === "string"
        ? Buffer.from(
            input + (input.length % 2 ? (vr === "UI" ? "\0" : " ") : ""),
          )
        : typeof input === "number"
          ? Buffer.from([input & 255, input >> 8])
          : input;
    const h = Buffer.alloc(vr === "OW" ? 12 : 8);
    h.writeUInt16LE(group);
    h.writeUInt16LE(element, 2);
    h.write(vr, 4);
    if (vr === "OW") h.writeUInt32LE(value.length, 8);
    else h.writeUInt16LE(value.length, 6);
    return Buffer.concat([h, value]);
  };
  const mr = "1.2.840.10008.5.1.4.1.1.4";
  const head = Buffer.concat([
    tag(2, 2, "UI", mr),
    tag(2, 3, "UI", sop),
    tag(2, 16, "UI", "1.2.840.10008.1.2.1"),
  ]);
  const len = Buffer.alloc(4);
  len.writeUInt32LE(head.length);
  return Buffer.concat([
    Buffer.alloc(128),
    Buffer.from("DICM"),
    tag(2, 0, "UL", len),
    head,
    tag(8, 22, "UI", mr),
    tag(8, 24, "UI", sop),
    tag(8, 96, "CS", "MR"),
    tag(32, 13, "UI", study),
    tag(32, 14, "UI", series),
    tag(32, 17, "IS", "1"),
    tag(32, 19, "IS", String(10 - z)),
    tag(32, 50, "DS", "0\\0\\" + z),
    tag(32, 55, "DS", "1\\0\\0\\0\\1\\0"),
    tag(40, 2, "US", 1),
    tag(40, 4, "CS", "MONOCHROME2"),
    tag(40, 16, "US", side),
    tag(40, 17, "US", side),
    tag(40, 256, "US", 16),
    tag(40, 257, "US", 12),
    tag(40, 258, "US", 11),
    tag(40, 259, "US", 0),
    tag(0x7fe0, 16, "OW", Buffer.alloc(side * side * 2, z)),
  ]);
}

test("DICOM privado, orden espacial, reimportación, integridad y lotes atómicos", async (t) => {
  const headers = { Origin: origin, "X-Kiroku": "1" };
  const login = await fetch(origin + "/auth/demo", { method: "POST", headers });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const [a, b] = await saveBatch(
    [1, 2].map(() => ({ meta: { type: "DICOM " + randomUUID() }, files: [] })),
  );
  const ids = [a.id, b.id];
  t.after(async () => {
    const where = { series: { studyId: { in: ids } } };
    const files = await db.dicomInstance.findMany({
      where,
      select: { id: true },
    });
    await db.$transaction([
      db.dicomInstance.deleteMany({ where }),
      db.series.deleteMany({ where: { studyId: { in: ids } } }),
      db.study.deleteMany({ where: { id: { in: ids } } }),
    ]);
    await Promise.all(files.map((f) => storage.remove(f.id)));
  });
  const base = origin + "/api/studies/" + a.id + "/dicom";
  const other = base.replace(a.id, b.id);
  const read = (path: string) => fetch(path, { headers: { cookie } });
  const send = (path: string, files: Buffer[], auth = true) => {
    const body = new FormData();
    for (const file of files)
      body.append("files", new Blob([new Uint8Array(file)]), "original.dcm");
    return fetch(path, {
      method: "POST",
      body,
      headers: auth ? { ...headers, cookie } : headers,
    });
  };
  const study = uid(),
    series = uid(),
    sop = uid();
  const first = slice(study, series, sop, 1),
    second = slice(study, series, uid(), 2);
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await send(base, [first], false)).status, 401);
  for (const wrong of [
    Buffer.from("invalid"),
    first.subarray(0, -4),
    slice(uid(), uid(), uid(), 3),
    slice(study, series, sop, 4),
  ]) {
    assert.equal((await send(base, [first, wrong])).status, 400);
    assert.deepEqual(await (await read(base)).json(), []);
  }
  const initial = await send(base, [second, first, second]);
  assert.equal(initial.status, 201);
  const result = await initial.json();
  assert.equal(result.added, 2);
  assert.equal(result.duplicates, 1);
  assert.equal((await (await send(base, [first, second])).json()).added, 0);
  assert.equal((await send(other, [first])).status, 400);
  assert.deepEqual(await (await read(other)).json(), []);
  assert.equal((await send(base, [slice(uid(), uid(), uid(), 3)])).status, 400);
  assert.equal((await send(base, [slice(study, series, sop, 4)])).status, 400);
  assert.equal((await send(base, [slice(study, uid(), uid(), 5)])).status, 201);
  const manifest = await (await read(base)).json();
  assert.equal(manifest.length, 2);
  const url = base + "/" + result.series[0].slices[0].id;
  // A slice ID must never be accepted as an attachment, even with a valid version.
  const studyUrl = origin + "/api/studies/" + a.id;
  const { version } = await (await read(studyUrl)).json();
  const attempted = await fetch(
    url.replace("/dicom/", "/files/") + "/" + version,
    {
      method: "DELETE",
      headers: { ...headers, cookie },
    },
  );
  assert.equal(attempted.status, 404);
  assert.deepEqual(await (await read(base)).json(), manifest);
  assert.equal((await (await read(studyUrl)).json()).version, version);
  // A later import must not expand a previously reviewed invitation.
  const invitation = await fetch(origin + "/api/shares", {
    method: "POST",
    headers: { ...headers, cookie, "Content-Type": "application/json" },
    body: JSON.stringify({
      studies: [{ id: a.id, version }],
      minutes: 10,
      all: false,
    }),
  });
  assert.equal(invitation.status, 201);
  const grant = await invitation.json();
  t.after(async () => {
    await db.shareGrant.delete({ where: { id: grant.id } });
  });
  const access = await fetch(origin + "/guest", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ token: grant.token }),
  });
  const guest = (suffix: string) =>
    fetch(origin + "/guest/" + grant.id + "/" + a.id + "/dicom" + suffix, {
      headers: { cookie: access.headers.get("set-cookie")!.split(";")[0] },
    });
  assert.deepEqual(
    Buffer.from(
      await (await guest("/" + result.series[0].slices[0].id)).arrayBuffer(),
    ),
    first,
  );
  assert.equal(
    (await send(base, [slice(study, series, uid(), 7)])).status,
    201,
  );
  const expanded = await (await read(base)).json();
  const newSlice = expanded
    .flatMap((group: { slices: { id: string }[] }) => group.slices)
    .find((s: { id: string }) => !JSON.stringify(manifest).includes(s.id));
  assert.deepEqual(await (await guest("")).json(), manifest);
  assert.equal((await guest("/" + newSlice.id)).status, 404);
  const file = await read(url);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "application/dicom");
  assert.match(file.headers.get("cache-control")!, /no-store/);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), first);
  assert.equal((await read(url.replace(a.id, b.id))).status, 404);
  for (const method of ["GET", "HEAD"])
    assert.equal(
      (await fetch(url, { method, headers: { Range: "bytes=0-3" } })).status,
      401,
    );
  await fetch(origin + "/auth/logout", {
    method: "POST",
    headers: { ...headers, cookie },
  });
  assert.equal((await read(url)).status, 401);
});

test("ZIP DICOM de más de 20 MiB en partes, con sesión y sin guardar lotes truncados", async (t) => {
  const headers = { Origin: origin, "X-Kiroku": "1" };
  const login = await fetch(origin + "/auth/demo", { method: "POST", headers });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const study = uid(),
    series = uid(),
    id = randomUUID();
  const files = Array.from({ length: 4 }, (_, i) =>
    slice(study, series, uid(), i + 1, 1700),
  );
  const archive = zipSync(
    Object.fromEntries(
      files.map((f, i) => ["folder/" + i + ".dci", new Uint8Array(f)]),
    ),
    { level: 0 },
  );
  assert(archive.length > 20 * 1024 ** 2);
  const send = (
    offset: number,
    total = archive.length,
    auth = true,
    data = archive,
  ) => {
    const body = new FormData();
    body.append(
      "data",
      JSON.stringify({ meta: { ...empty, type: "Resonancia ZIP de prueba" } }),
    );
    body.append(
      "chunk",
      new Blob([data.slice(offset, offset + zipChunk)]),
      "part",
    );
    return fetch(
      origin + "/api/studies/dicom-zip/" + id + "/" + offset + "/" + total,
      {
        method: "POST",
        body,
        headers: auth ? { ...headers, cookie } : headers,
      },
    );
  };
  const tiny = new Uint8Array(24);
  assert.equal((await send(0, 24, false, tiny)).status, 401);
  assert.equal((await send(0, zipLimit + 1, true, tiny)).status, 400);
  assert.equal((await send(0, 24, true, tiny)).status, 400);
  assert.equal((await send(zipChunk)).status, 400);
  t.after(async () => {
    const row = await db.study.findUnique({
      where: { accountId_dicomUid: { accountId: 1, dicomUid: study } },
      include: { series: { include: { instances: true } } },
    });
    if (!row) return;
    await db.dicomInstance.deleteMany({
      where: { series: { studyId: row.id } },
    });
    await db.series.deleteMany({ where: { studyId: row.id } });
    await db.study.delete({ where: { id: row.id } });
    for (const series of row.series)
      for (const file of series.instances) await storage.remove(file.id);
  });
  for (let offset = 0; offset < archive.length; offset += zipChunk) {
    const res = await send(offset);
    const body = await res.json();
    assert.equal(res.status, 201, JSON.stringify(body));
    if (offset + zipChunk < archive.length) {
      assert.equal(body.received, offset + zipChunk);
      assert.equal(
        await db.study.count({ where: { accountId: 1, dicomUid: study } }),
        0,
      );
    } else {
      assert.equal(body[0].seriesCount, 1);
      const instances = await db.dicomInstance.findMany({
        where: { series: { studyId: body[0].id } },
      });
      assert.equal(instances.length, 4);
      for (const file of instances)
        assert.deepEqual(
          await storage.read(file.id),
          files[file.instance === null ? 0 : 9 - file.instance],
        );
    }
  }
});
