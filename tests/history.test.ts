import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { asAccount } from "../apps/api/account.ts";
import { db, saveBatch } from "../apps/api/catalog.ts";
import { saveEvent, eventList, eventDetail } from "../apps/api/history.ts";
import {
  timeline,
  filterTimeline,
  eventSchema,
  type EventInfo,
} from "../apps/history.ts";
import { empty, type Study } from "../apps/shared.ts";

if (process.env.AUTH_MODE !== "demo") throw Error("Solo demo");

const visit = {
  title: "Control de hombro",
  date: "2025-04-02",
  physician: "Dra. Ejemplo",
  specialty: "Traumatología",
  institution: "Clínica",
  region: "Hombro",
  studyIds: [],
  details: {
    kind: "consultation",
    source: "Registro personal",
    diagnosis: "",
    instructions: "Nota documentada",
    notes: "Texto privado",
  },
};
test("Historial ordenado por fecha, tipo e ID, con entradas sin fecha al final", () => {
  const study: Study = {
    ...empty,
    id: "a",
    version: 1,
    date: visit.date,
    files: [],
    sources: {},
    seriesCount: 0,
    type: "Resonancia",
    region: "Hombro",
  };
  const event: EventInfo = {
    ...visit,
    kind: "consultation",
    studyIds: [study.id],
    version: 1,
    id: "b",
  };
  const rows = timeline(
    [study],
    [event, { ...event, id: "a" }, { ...event, id: "c", date: "" }],
    [],
  );
  assert.deepEqual(
    rows.map((r) => r.kind + "/" + r.id),
    ["consultation/a", "consultation/b", "study/a", "consultation/c"],
  );
  assert.equal(
    filterTimeline(rows, {
      q: "hombro",
      specialty: "traumatologia",
      institution: "clinica",
      physician: "dra. ejemplo",
      year: "2025",
      kind: "Consulta",
    }).length,
    2,
  );
  assert.equal(filterTimeline(rows, { q: "privado" }).length, 0);
  assert.equal(filterTimeline(rows, { year: "Sin fecha" }).length, 1);
  assert.equal(filterTimeline(rows, { kind: "Estudio" }).length, 1);
});
test("Validación estricta del tipo, fechas y vínculos", () => {
  const id = randomUUID();
  for (const data of [
    { ...visit, studyIds: [id, id] },
    { ...visit, accountId: 1 },
    { ...visit, title: " " },
    { ...visit, date: "2025-02-29" },
    { ...visit, details: { ...visit.details, kind: "surgery" } },
    {
      ...visit,
      details: {
        kind: "admission",
        end: "2025-01-10",
        source: "x",
        reason: "",
        notes: "",
        instructions: "",
      },
    },
  ])
    assert(!eventSchema.safeParse(data).success);
});
test("Solo se vinculan estudios del perfil. Editar, desvincular y borrar conservan los originales", async (t) => {
  const ids: number[] = [];
  t.after(async () => {
    const where = { accountId: { in: ids } };
    await db.$transaction([
      db.careEvent.deleteMany({ where }),
      db.study.deleteMany({ where }),
      db.physician.deleteMany({ where }),
      db.institution.deleteMany({ where }),
      db.anatomicalRegion.deleteMany({ where }),
      db.account.deleteMany({ where: { id: { in: ids } } }),
    ]);
  });
  for (let i = 0; i < 2; i++)
    ids.push((await db.account.create({ data: {} })).id);
  const [a, b] = await Promise.all(
    ids.map((id) =>
      asAccount(
        id,
        async () =>
          (await saveBatch([{ files: [], meta: { type: "Resonancia" } }]))[0],
      ),
    ),
  );
  const own = (studyIds: string[]) =>
    asAccount(ids[0], () => saveEvent({ ...visit, studyIds }));
  await assert.rejects(own([a.id, b.id]));
  const first = await own([a.id]);
  const previous = { id: first.id, version: first.version };
  await asAccount(ids[1], async () => {
    assert.deepEqual(await eventList(), []);
    await assert.rejects(eventDetail(first.id));
    await assert.rejects(saveEvent({ ...visit, previous }));
  });
  const { profileId } = await db.careEvent.findUniqueOrThrow({
    where: { id: first.id },
  });
  await assert.rejects(
    db.eventStudy.create({
      data: { profileId, accountId: ids[0], eventId: first.id, studyId: b.id },
    }),
  );
  await asAccount(ids[0], async () => {
    assert.equal((await eventDetail(first.id)).details.notes, "Texto privado");
    assert(!JSON.stringify(await eventList()).includes("Texto privado"));
    const edited = await saveEvent({ ...visit, previous });
    assert.deepEqual(edited.studyIds, []);
    await assert.rejects(saveEvent({ ...visit, previous, studyIds: [a.id] }));
    assert.deepEqual((await eventDetail(first.id)).studyIds, []);
  });
  await own([a.id]);
  await db.careEvent.deleteMany({ where: { accountId: ids[0] } });
  assert.equal(await db.eventStudy.count({ where: { accountId: ids[0] } }), 0);
  assert.equal(
    (await db.study.findUniqueOrThrow({ where: { id: a.id } })).version,
    a.version,
  );
});
