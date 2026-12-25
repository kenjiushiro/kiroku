import { z } from "zod";
export const categories = [
  "Laboratorio",
  "Imágenes",
  "Endoscopías",
  "Otros",
] as const;
export const sides = [
  "Izquierdo",
  "Derecho",
  "Bilateral",
  "No aplica",
] as const;
export const labels = {
  type: "Tipo de estudio",
  date: "Fecha",
  category: "Categoría",
  region: "Región anatómica",
  side: "Lateralidad",
  institution: "Institución",
  physician: "Profesional",
  specialty: "Especialidad",
  tags: "Etiquetas",
};
export type Field = keyof typeof labels;
export const fields = Object.keys(labels) as Field[];
const text = z.string().trim().min(1).max(140);
export const schema = z
  .object({
    type: text.nullable(),
    date: z.string().date().nullable(),
    category: z.enum(categories).nullable(),
    region: text.nullable(),
    side: z.enum(sides).nullable(),
    institution: text.nullable(),
    physician: text.nullable(),
    specialty: text.nullable(),
    tags: z.array(text).max(24),
  })
  .strict();
export type Meta = z.infer<typeof schema>;
export const empty: Meta = {
  date: null,
  type: null,
  category: null,
  region: null,
  side: null,
  institution: null,
  physician: null,
  specialty: null,
  tags: [],
};
export type SavedSeries = {
  number: number;
  description: string;
  slices: { id: string }[];
};
export type Study = Meta & {
  seriesCount: number;
  id: string;
  version: number;
  sources: Record<string, string>;
  files: { id: string; name: string; bytes: number; mime: string }[];
};
export const filterSchema = z
  .object({
    q: text,
    from: z.string().date(),
    to: z.string().date(),
    ...Object.fromEntries(
      fields.filter((k) => k !== "date" && k !== "tags").map((k) => [k, text]),
    ),
  })
  .partial()
  .strict();
export type Filters = Record<string, string>;
export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export function matches(s: Study, f: Filters) {
  const hay = normalize(
    fields.map((k) => s[k]).join(" ") +
      " " +
      s.files.map((a) => a.name).join(" "),
  );
  return Object.entries(f).every(
    ([k, v]) =>
      !v ||
      (k === "q"
        ? normalize(v)
            .split(/\s+/)
            .every((word) => hay.includes(word))
        : k === "from"
          ? s.date && s.date >= v
          : k === "to"
            ? s.date && s.date <= v
            : k === "side" &&
                s.side === "Bilateral" &&
                ["Izquierdo", "Derecho"].includes(v)
              ? true
              : normalize(String(s[k as Field] ?? "")) === normalize(v)),
  );
}

export const zipChunk = 8 * 1024 * 1024;
export const zipLimit = 512 * 1024 * 1024;

export const agentScopes = [
  "studies:read",
  "documents:read",
  "results:read",
  "studies:write",
  "documents:write",
] as const;
export type AgentScope = (typeof agentScopes)[number];
