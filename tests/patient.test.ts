import test from "node:test";
import assert from "node:assert/strict";
import { asAccount } from "../apps/api/account.ts";
import { db } from "../apps/api/catalog.ts";
import { applyPatientChange } from "../apps/api/patient.ts";
import { ageAt, changeSchema } from "../apps/patient.ts";
import { randomUUID } from "node:crypto";
if (process.env.AUTH_MODE !== "demo") throw Error("Solo demo");

const entry = {
  action: "entry",
  version: 1,
  date: "",
  source: "Registro personal",
  data: { kind: "allergy", name: "Ejemplo", reaction: "Prueba", notes: "" },
};
test("Edad, fechas, períodos y autor controlados", () => {
  assert.equal(ageAt("2000-04-13", "2026-04-12"), 25);
  assert.equal(ageAt("2000-04-13", "2026-04-13"), 26);
  for (const input of [
    { ...entry, profileId: randomUUID() },
    { ...entry, accountId: 1 },
    { ...entry, createdAt: "2020-04-01" },
    { ...entry, date: "2023-02-29" },
    { ...entry, date: "2999-01-01" },
    { ...entry, data: { kind: "measurement", metric: "Peso", value: 78 } },
    {
      ...entry,
      date: "2025-01-01",
      data: { kind: "measurement", metric: "Peso", value: -1 },
    },
    {
      ...entry,
      date: "2025-01-01",
      data: {
        kind: "medication",
        name: "Ejemplo",
        notes: "",
        dose: "",
        frequency: "",
        status: "Finalizada",
        end: "2024-01-01",
      },
    },
    { action: "identity", version: 1, identity: { birth: "2999-01-01" } },
  ])
    assert.equal(changeSchema.safeParse(input).success, false);
});
test("Un perfil por cuenta, compatibilidad de altas, sin cruces ni escrituras perdidas", async (t) => {
  const ids: number[] = [];
  t.after(async () => {
    await db.study.deleteMany({ where: { accountId: { in: ids } } });
    await db.account.deleteMany({ where: { id: { in: ids } } });
  });
  for (let i = 0; i < 2; i++)
    ids.push((await db.account.create({ data: {} })).id);
  const profiles = await db.patientProfile.findMany({
    where: { accountId: { in: ids } },
    orderBy: { accountId: "asc" },
    include: { entries: true },
  });
  assert.equal(profiles.length, 2);
  assert.deepEqual(
    profiles.map((p) => [p.identity, p.entries]),
    [
      [{}, []],
      [{}, []],
    ],
  );
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "Study" (id,"accountId",sources,tags) VALUES (${id},${ids[0]},'{}',ARRAY[]::text[])`;
  assert.equal(
    (await db.study.findUniqueOrThrow({ where: { id } })).profileId,
    profiles[0].id,
  );
  await assert.rejects(
    db.study.update({ where: { id }, data: { profileId: profiles[1].id } }),
  );
  const mutate = (i: number, data: unknown) =>
    asAccount(ids[i], () => applyPatientChange(data));
  const result = await Promise.allSettled([mutate(0, entry), mutate(0, entry)]);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  const saved = await db.clinicalEntry.findFirstOrThrow({
    where: { accountId: ids[0] },
  });
  await assert.rejects(mutate(1, { ...entry, id: saved.id }));
  await assert.rejects(
    mutate(1, { action: "remove", version: 1, id: saved.id }),
  );
  await assert.rejects(
    mutate(0, { ...entry, version: 2, data: { kind: "none" } }),
  );
  const clean = await mutate(0, { action: "remove", version: 2, id: saved.id });
  assert.deepEqual(clean.entries, []);
  const none = await mutate(1, { ...entry, data: { kind: "none" } });
  assert.equal(none.entries[0].data.kind, "none");
  await assert.rejects(mutate(1, { ...entry, version: 2 }));
});
