import { z } from "zod";
import { sections, type Entry } from "./patient.ts";
import { normalize, type Study } from "./shared.ts";

export const eventNames = {
  consultation: "Consulta",
  symptom: "Síntoma",
  treatment: "Tratamiento",
  surgery: "Cirugía",
  admission: "Internación",
};
export type EventKind = keyof typeof eventNames;
const text = z.string().trim().max(140);
const long = z.string().trim().max(3000);
const date = z.union([
  z.literal(""),
  z
    .string()
    .date()
    .refine(
      (v) => v >= "0001-01-01" && v <= new Date().toISOString().slice(0, 10),
    ),
]);
const common = { source: text.min(1), notes: long, instructions: long };
export const detailsSchema = z.discriminatedUnion("kind", [
  z
    .object({ ...common, kind: z.literal("consultation"), diagnosis: long })
    .strict(),
  z
    .object({
      ...common,
      kind: z.literal("symptom"),
      intensity: z.enum([
        "",
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
        "8",
        "9",
        "10",
      ]),
      duration: text,
    })
    .strict(),
  z
    .object({
      ...common,
      kind: z.literal("treatment"),
      end: date,
      reason: long,
    })
    .strict(),
  z.object({ ...common, kind: z.literal("surgery"), procedure: long }).strict(),
  z
    .object({
      ...common,
      kind: z.literal("admission"),
      end: date,
      reason: long,
    })
    .strict(),
]);
export const eventSchema = z
  .object({
    title: text.min(1),
    date,
    physician: text,
    institution: text,
    specialty: text,
    region: text,
    details: detailsSchema,
    studyIds: z
      .array(z.string().uuid())
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length),
    previous: z
      .object({ id: z.string().uuid(), version: z.number().int().positive() })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (v) =>
      !("end" in v.details) ||
      !v.details.end ||
      (!!v.date && v.details.end >= v.date),
    "Revisá las fechas de inicio y fin.",
  );
export type EventInput = z.infer<typeof eventSchema>;
export type EventInfo = Omit<EventInput, "previous" | "details"> & {
  id: string;
  version: number;
  kind: EventKind;
};
export type SavedEvent = EventInfo & { details: EventInput["details"] };

export const typeNames = { study: "Estudio", ...eventNames, ...sections };
export type Row = {
  id: string;
  kind: keyof typeof typeNames;
  date: string;
  title: string;
  extra: string;
  physician: string;
  institution: string;
  specialty: string;
  region: string;
};
const clinicalTitle = (d: Entry["data"]) => {
  switch (d.kind) {
    case "measurement":
      return (
        d.metric +
        " · " +
        d.value.toLocaleString("es-AR") +
        (d.metric === "Peso" ? " kg" : " cm")
      );
    case "none":
      return "Sin alergias conocidas";
    case "family":
      return d.name + " · " + d.relative;
    default:
      return d.name;
  }
};
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function timeline(
  studies: Study[],
  events: EventInfo[],
  entries: Entry[],
) {
  const rows: Row[] = [
    ...studies.map((s): Row => ({
      kind: "study",
      id: s.id,
      title: s.type || "Estudio",
      date: s.date || "",
      physician: s.physician || "",
      institution: s.institution || "",
      specialty: s.specialty || "",
      region: [s.region, s.side === "No aplica" ? null : s.side]
        .filter(Boolean)
        .join(" "),
      extra: [s.category, ...s.tags, ...s.files.map((f) => f.name)].join(" "),
    })),
    ...events.map((e) => ({ ...e, extra: "" })),
    ...entries.map((e): Row => ({
      kind: e.data.kind === "none" ? "allergy" : e.data.kind,
      id: e.id,
      title: clinicalTitle(e.data),
      date: e.date,
      physician: "",
      institution: "",
      specialty: "",
      region: "",
      extra: e.source,
    })),
  ];
  return rows.sort(
    (a, b) =>
      compare(b.date, a.date) || compare(a.kind, b.kind) || compare(a.id, b.id),
  );
}
export const facets = {
  kind: "Tipo",
  year: "Año",
  specialty: "Especialidad",
  physician: "Profesional",
  institution: "Institución",
};
export type Facet = keyof typeof facets;
export type Search = Partial<Record<Facet | "q", string>>;
export const facetKeys = Object.keys(facets) as Facet[];
export const facetValue = (r: Row, k: Facet) =>
  k === "year"
    ? r.date.slice(0, 4) || "Sin fecha"
    : k === "kind"
      ? typeNames[r.kind]
      : r[k];
export function filterTimeline(rows: Row[], filters: Search) {
  const words = normalize(filters.q || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return rows.filter((row) => {
    if (
      !facetKeys.every(
        (k) =>
          !filters[k] ||
          normalize(facetValue(row, k)) === normalize(filters[k]!),
      )
    )
      return false;
    const hay = normalize(
      [
        typeNames[row.kind],
        row.title,
        row.physician,
        row.institution,
        row.specialty,
        row.region,
        row.date,
        row.extra,
      ].join(" "),
    );
    return words.every((w) => hay.includes(w));
  });
}
