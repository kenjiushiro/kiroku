import { z } from "zod";

export const groups = [
  "A+",
  "A−",
  "B+",
  "B−",
  "AB+",
  "AB−",
  "O+",
  "O−",
] as const;
export const sexes = [
  "Femenino",
  "Masculino",
  "Intersexual",
  "Prefiero no indicar",
] as const;
export const sections = {
  allergy: "Alergias y reacciones",
  medication: "Medicación",
  condition: "Condiciones",
  personal: "Antecedentes personales",
  family: "Antecedentes familiares",
  habit: "Hábitos",
  measurement: "Mediciones",
};
export type Kind = keyof typeof sections;
const short = z.string().trim().max(140);
const required = short.min(1);
const date = z
  .string()
  .date()
  .refine(
    (v) => v >= "0001-01-01" && v <= new Date().toISOString().slice(0, 10),
    "Revisá la fecha.",
  );
const optionalDate = z.union([date, z.literal("")]);
export const identitySchema = z
  .object({
    name: short,
    birth: optionalDate,
    sex: z.enum(["", ...sexes]),
    gender: short,
    blood: z.enum(["", ...groups]),
    insurance: short,
    member: short,
    contact: short,
    phone: short,
    doctor: short,
  })
  .strict()
  .partial();
const named = { name: required, notes: z.string().trim().max(600) };
export const clinicalData = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("allergy"), ...named, reaction: short }).strict(),
  z.object({ kind: z.literal("none") }).strict(),
  z
    .object({
      kind: z.literal("medication"),
      ...named,
      dose: short,
      frequency: short,
      status: z.enum(["Activa", "Suspendida", "Finalizada"]),
      end: optionalDate,
    })
    .strict(),
  z
    .object({
      kind: z.literal("condition"),
      ...named,
      status: z.enum(["Activa", "En seguimiento", "Resuelta"]),
    })
    .strict(),
  z.object({ kind: z.literal("personal"), ...named }).strict(),
  z
    .object({ kind: z.literal("family"), ...named, relative: required })
    .strict(),
  z.object({ kind: z.literal("habit"), ...named }).strict(),
  z
    .object({
      kind: z.literal("measurement"),
      metric: z.enum(["Peso", "Altura"]),
      value: z.number().positive().max(1000),
    })
    .strict(),
]);
const common = { version: z.number().int().positive().max(2147483646) };
export const changeSchema = z
  .discriminatedUnion("action", [
    z
      .object({
        ...common,
        action: z.literal("identity"),
        identity: identitySchema,
      })
      .strict(),
    z
      .object({ ...common, action: z.literal("remove"), id: z.string().uuid() })
      .strict(),
    z
      .object({
        ...common,
        action: z.literal("entry"),
        id: z.string().uuid().optional(),
        date: optionalDate,
        source: required,
        data: clinicalData,
      })
      .strict(),
  ])
  .superRefine((cmd, ctx) => {
    if (cmd.action !== "entry") return;
    const d = cmd.data;
    if (d.kind === "measurement" && !cmd.date)
      ctx.addIssue({
        code: "custom",
        message: "Indicá la fecha de la medición.",
      });
    if (
      d.kind === "medication" &&
      d.end &&
      (d.status === "Activa" || d.end < cmd.date)
    )
      ctx.addIssue({
        code: "custom",
        message: "Revisá el período y el estado de la medicación.",
      });
  });
export type Identity = z.infer<typeof identitySchema>;
export type ClinicalData = z.infer<typeof clinicalData>;
export type Change = z.infer<typeof changeSchema>;
export type Entry = {
  id: string;
  date: string;
  source: string;
  createdAt: string;
  updatedAt: string;
  data: ClinicalData;
};
export type Patient = {
  identity: Identity;
  version: number;
  updatedAt: string;
  entries: Entry[];
};

export function ageAt(birth: string, today: string) {
  return (
    Number(today.slice(0, 4)) -
    Number(birth.slice(0, 4)) -
    Number(today.slice(5) < birth.slice(5))
  );
}
