import React, { useEffect, useState } from "react";
import {
  HeartPulse,
  Pill,
  TriangleAlert,
  Printer,
  ChevronRight,
  UserRound,
  Plus,
  Pencil,
  ArrowLeft,
  ShieldPlus,
} from "lucide-react";
import {
  ageAt,
  changeSchema,
  groups,
  sections,
  sexes,
  type Patient,
  type Kind,
  type Entry,
  type Change,
  type Identity,
} from "../patient";
import { api, format } from "./api";
import { Modal } from "./Modal";
import "./patient.css";

const endpoint = "/api/patient";
const keyKinds = ["allergy", "medication", "condition"] as const;
const keyIcons = {
  allergy: TriangleAlert,
  medication: Pill,
  condition: HeartPulse,
};
const today = () => new Date().toLocaleDateString("sv-SE");
const names: Record<keyof Identity, string> = {
  name: "Nombre y apellido",
  birth: "Fecha de nacimiento",
  sex: "Sexo al nacer",
  gender: "Identidad de género",
  blood: "Grupo y factor Rh",
  insurance: "Cobertura médica",
  member: "N.º de afiliado",
  contact: "Contacto de emergencia",
  phone: "Teléfono del contacto",
  doctor: "Médico de cabecera",
};
const join = (...parts: (string | undefined)[]) =>
  parts.filter(Boolean).join(" · ");
function valueWithUnit(value: number, metric: string) {
  return (
    value.toLocaleString("es-AR") + " " + (metric === "Peso" ? "kg" : "cm")
  );
}
export function describe(e: Entry) {
  const d = e.data;
  switch (d.kind) {
    case "none":
      return "Sin alergias conocidas";
    case "measurement":
      return join(d.metric, valueWithUnit(d.value, d.metric));
    case "allergy":
      return join(d.name, d.reaction);
    case "medication":
      return join(
        d.name,
        d.dose,
        d.frequency,
        d.status,
        d.end ? "Hasta " + format(d.end) : "",
      );
    case "condition":
      return join(d.name, d.status);
    case "family":
      return join(d.relative, d.name);
    default:
      return d.name;
  }
}
function entriesFor(patient: Patient, kind: Kind) {
  return patient.entries.filter(
    ({ data }) =>
      data.kind === kind || (kind === "allergy" && data.kind === "none"),
  );
}
function KeyData({
  patient,
  emergency = false,
}: {
  patient: Patient;
  emergency?: boolean;
}) {
  return (
    <div className="key-data">
      {keyKinds.map((k) => {
        const Icon = keyIcons[k];
        const all = entriesFor(patient, k);
        const visible = all.filter(({ data: d }) =>
          d.kind === "medication"
            ? d.status === "Activa"
            : d.kind !== "condition" || d.status !== "Resuelta",
        );
        const label =
          k === "medication"
            ? "Medicación activa"
            : k === "condition"
              ? "Condiciones actuales"
              : sections[k];
        const content = (
          <>
            <span className={"key-icon " + k}>
              <Icon />
            </span>
            <span className="grow">
              <b>{label}</b>
              {visible.length ? (
                visible.map((e) => (
                  <span className="key-detail" key={e.id}>
                    {describe(e)}
                    {emergency && (
                      <small>
                        {join(
                          "notes" in e.data ? e.data.notes : "",
                          e.source,
                          e.date ? format(e.date) : "",
                        )}
                      </small>
                    )}
                  </span>
                ))
              ) : (
                <span className="key-detail">
                  {all.length ? "Sin registros activos" : "Sin datos"}
                </span>
              )}
            </span>
          </>
        );
        return emergency ? (
          <div key={k} className="key-line">
            {content}
          </div>
        ) : (
          <a className="key-line" href={"#/profile/" + k} key={k}>
            {content}
            <ChevronRight />
          </a>
        );
      })}
    </div>
  );
}
function Card({
  patient,
  emergency = false,
}: {
  patient: Patient;
  emergency?: boolean;
}) {
  const i = patient.identity;
  const measures = entriesFor(patient, "measurement");
  const latest = (metric: string) =>
    measures.find(
      (e) => e.data.kind === "measurement" && e.data.metric === metric,
    );
  const weight = latest("Peso")?.data;
  const height = latest("Altura")?.data;
  const bmi =
    weight?.kind === "measurement" && height?.kind === "measurement"
      ? weight.value / (height.value / 100) ** 2
      : null;
  const age = i.birth ? ageAt(i.birth, today()) : null;
  return (
    <div className="patient-id">
      <span className="patient-avatar">
        <UserRound />
      </span>
      <div className="patient-name">
        <h2>{i.name || "Mi perfil"}</h2>
        <small>
          {join(
            age === null ? "" : age + (age === 1 ? " año" : " años"),
            i.sex,
            i.birth && format(i.birth),
          ) || "Datos personales sin completar"}
        </small>
      </div>
      <div className="patient-stat">
        <small>Grupo y Rh</small>
        <strong>{i.blood || "Sin datos"}</strong>
      </div>
      {!emergency &&
        ["Altura", "Peso"].map((metric) => {
          const e = latest(metric);
          return (
            <a
              key={metric}
              className="patient-stat"
              href="#/profile/measurement"
            >
              <small>{metric}</small>
              <strong>
                {e?.data.kind === "measurement"
                  ? valueWithUnit(e.data.value, e.data.metric)
                  : "—"}
              </strong>
              {e && (
                <small>
                  {new Date(e.date + "T12:00:00").toLocaleDateString("es-AR")}
                </small>
              )}
            </a>
          );
        })}
      {!emergency && bmi !== null && (
        <div className="patient-stat">
          <small>IMC</small>
          <strong>
            {bmi.toLocaleString("es-AR", { maximumFractionDigits: 1 })}
          </strong>
        </div>
      )}
    </div>
  );
}
function Emergency({ patient }: { patient: Patient }) {
  const i = patient.identity;
  return (
    <section className="patient emergency">
      <div className="row wrap">
        <h1 className="grow">Ficha de emergencia</h1>
        <button className="primary" onClick={() => window.print()}>
          <Printer />
          Imprimir
        </button>
      </div>
      <article className="panel">
        <Card patient={patient} emergency />
        <KeyData patient={patient} emergency />
        <h2>Contacto de emergencia</h2>
        <p>{join(i.contact, i.phone) || "Sin datos"}</p>
        <h2>Cobertura y atención</h2>
        <p>{join(i.insurance, i.member, i.doctor) || "Sin datos"}</p>
        <small>
          Datos informados por el titular · Última actualización{" "}
          {new Date(patient.updatedAt).toLocaleDateString("es-AR")}
        </small>
      </article>
      <a href="#/summary">
        <ArrowLeft />
        Volver al resumen
      </a>
    </section>
  );
}
type Edit = "identity" | Kind | "none" | Entry;
function Fields({ edit, patient }: { edit: Edit; patient: Patient }) {
  const original = typeof edit === "object" ? edit : undefined;
  const data = original?.data;
  const kind = typeof edit === "string" ? edit : edit.data.kind;
  const defaults: Record<string, unknown> =
    kind === "identity"
      ? patient.identity
      : {
          ...data,
          date:
            original?.date ??
            (kind === "measurement" || kind === "none" ? today() : ""),
          source: original?.source ?? "Registro personal",
        };
  const [metric, setMetric] = useState(
    data?.kind === "measurement" ? data.metric : "Peso",
  );
  function field(
    name: string,
    label: string,
    type: string | readonly string[] = "text",
    required = false,
  ) {
    const value = String(defaults[name] ?? "");
    return (
      <label key={name}>
        {label}
        {required ? " *" : ""}
        {typeof type === "string" ? (
          <input
            name={name}
            type={type}
            defaultValue={value}
            required={required}
            maxLength={name === "notes" ? 600 : 140}
            max={
              type === "date" ? today() : type === "number" ? 1000 : undefined
            }
            min={type === "number" ? 0.01 : undefined}
            step={type === "number" ? 0.01 : undefined}
          />
        ) : (
          <select
            name={name}
            defaultValue={value || type[0]}
            onChange={
              name === "metric"
                ? (e) =>
                    setMetric(e.target.value === "Altura" ? "Altura" : "Peso")
                : undefined
            }
          >
            {type.map((x) => (
              <option value={x} key={x}>
                {x || "Sin indicar"}
              </option>
            ))}
          </select>
        )}
      </label>
    );
  }
  if (kind === "identity")
    return (
      <div className="grid">
        {(Object.keys(names) as (keyof Identity)[]).map((k) =>
          field(
            k,
            names[k],
            k === "birth"
              ? "date"
              : k === "sex"
                ? ["", ...sexes]
                : k === "blood"
                  ? ["", ...groups]
                  : k === "phone"
                    ? "tel"
                    : "text",
          ),
        )}
      </div>
    );
  return (
    <>
      {kind === "none" && (
        <p>Vas a registrar que no conocés alergias o reacciones adversas.</p>
      )}
      <div className="grid">
        {kind === "measurement" ? (
          <>
            {field("metric", "Medición", ["Peso", "Altura"])}
            {field(
              "value",
              metric === "Peso" ? "Valor en kg" : "Valor en cm",
              "number",
              true,
            )}
          </>
        ) : (
          kind !== "none" &&
          field(
            "name",
            kind === "allergy"
              ? "Sustancia"
              : kind === "medication"
                ? "Medicamento"
                : "Descripción",
            "text",
            true,
          )
        )}
        {kind === "allergy" && field("reaction", "Reacción")}
        {kind === "family" && field("relative", "Parentesco", "text", true)}
        {kind === "condition" &&
          field("status", "Estado", ["Activa", "En seguimiento", "Resuelta"])}
        {kind === "medication" && (
          <>
            {field("dose", "Dosis")}
            {field("frequency", "Frecuencia")}
            {field("status", "Estado", ["Activa", "Suspendida", "Finalizada"])}
          </>
        )}
        {field(
          "date",
          kind === "medication" ? "Inicio" : "Fecha clínica",
          "date",
          kind === "measurement",
        )}
        {kind === "medication" && field("end", "Fin", "date")}
        {field("source", "Fuente", "text", true)}
        {kind !== "none" && kind !== "measurement" && field("notes", "Notas")}
      </div>
      <small>
        * Campo obligatorio. Si desconocés la fecha clínica, dejala en blanco
        cuando sea opcional.
      </small>
    </>
  );
}
function Editor({
  patient,
  edit,
  close,
  done,
}: {
  patient: Patient;
  edit: Edit;
  close: () => void;
  done: (p: Patient) => void;
}) {
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [removing, remove] = useState(false);
  const kind = typeof edit === "string" ? edit : edit.data.kind;
  const id = typeof edit === "object" ? edit.id : undefined;
  const title =
    kind === "identity"
      ? "Datos personales"
      : kind === "none"
        ? "Sin alergias conocidas"
        : sections[kind];
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { date, source, ...fields } = Object.fromEntries(
      new FormData(event.currentTarget),
    );
    const input = changeSchema.safeParse({
      version: patient.version,
      ...(removing
        ? { action: "remove", id }
        : kind === "identity"
          ? { action: "identity", identity: fields }
          : {
              action: "entry",
              id,
              date,
              source,
              data: {
                kind,
                ...fields,
                ...(kind === "measurement"
                  ? { value: Number(fields.value) }
                  : {}),
              },
            }),
    });
    if (!input.success) {
      fail(
        input.error.issues[0].code === "custom"
          ? input.error.issues[0].message
          : "Revisá los datos obligatorios, las fechas y los valores.",
      );
      return;
    }
    wait(true);
    fail("");
    try {
      done(await save(input.data));
    } catch (e) {
      fail((e as Error).message);
      wait(false);
    }
  }
  return (
    <Modal title={title} close={close}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} hidden={removing}>
          <Fields edit={edit} patient={patient} />
        </fieldset>
        {removing && (
          <p>
            ¿Eliminar este registro de la ficha? Esta acción no se puede
            deshacer.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="row wrap patient-actions">
          {id && (
            <button
              type="button"
              disabled={busy}
              onClick={() => remove(!removing)}
            >
              {removing ? "Cancelar" : "Eliminar"}
            </button>
          )}
          <span className="grow" />
          <button className="primary" formNoValidate={removing} disabled={busy}>
            {busy
              ? "Guardando…"
              : removing
                ? "Confirmar eliminación"
                : "Guardar cambios"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
async function save(command: Change): Promise<Patient> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "X-Kiroku": "1", "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  if (response.status === 401) location.reload();
  if (response.status === 409)
    throw Error(
      "La ficha cambió en otra pestaña. Recargá antes de volver a editar.",
    );
  if (!response.ok)
    throw Error("No se pudo guardar el cambio. Revisá los datos.");
  return response.json();
}

function Profile({
  patient,
  section,
  update,
}: {
  patient: Patient;
  section: string;
  update: (p: Patient) => void;
}) {
  const [edit, setEdit] = useState<Edit>();
  const kind = Object.hasOwn(sections, section) ? (section as Kind) : undefined;
  const entries = kind ? entriesFor(patient, kind) : [];
  const none = entries.some((e) => e.data.kind === "none");
  return (
    <div className="patient">
      <div className="row wrap">
        <h1 className="grow">Perfil médico</h1>
        <a href="#/emergency">
          <ShieldPlus />
          Emergencia
        </a>
      </div>
      <div className="panel">
        <Card patient={patient} />
      </div>
      <div className="profile-tabs">
        {Object.entries({ identity: "Datos personales", ...sections }).map(
          ([k, v]) => (
            <a
              key={k}
              href={"#/profile/" + k}
              aria-current={(kind ?? "identity") === k ? "page" : undefined}
            >
              {v}
            </a>
          ),
        )}
      </div>
      <section className="panel patient-list">
        <div className="row wrap">
          <h2 className="grow">{kind ? sections[kind] : "Datos personales"}</h2>
          {!none && (
            <button
              className="primary"
              onClick={() => setEdit(kind ?? "identity")}
            >
              {kind ? <Plus /> : <Pencil />}
              {kind ? "Agregar registro" : "Editar perfil"}
            </button>
          )}
        </div>
        {!kind ? (
          <>
            <dl className="grid">
              {(Object.keys(names) as (keyof Identity)[]).map((k) => (
                <div key={k}>
                  <dt>{names[k]}</dt>
                  <dd>
                    {patient.identity[k]
                      ? k === "birth"
                        ? format(patient.identity[k])
                        : patient.identity[k]
                      : "Sin datos"}
                  </dd>
                </div>
              ))}
            </dl>
            <small>
              Los estudios de la cuenta se vincularon al perfil principal.
              Revisá que correspondan a la misma persona.
            </small>
          </>
        ) : entries.length ? (
          entries.map((e) => (
            <div className="row patient-entry" key={e.id}>
              <div className="grow">
                <strong>{describe(e)}</strong>
                {"notes" in e.data && e.data.notes && <p>{e.data.notes}</p>}
                <small>
                  {join(
                    e.date ? format(e.date) : "Sin fecha clínica",
                    e.source,
                  )}
                </small>
                <small>
                  Cargado el {new Date(e.createdAt).toLocaleDateString("es-AR")}{" "}
                  por el titular
                </small>
              </div>
              <button onClick={() => setEdit(e)}>
                <Pencil />
                Editar
              </button>
            </div>
          ))
        ) : (
          <>
            <p>Sin datos</p>
            {kind === "allergy" && (
              <button onClick={() => setEdit("none")}>
                Registrar sin alergias conocidas
              </button>
            )}
          </>
        )}
        {none && (
          <p>
            Para agregar una alergia, eliminá primero la declaración anterior.
          </p>
        )}
      </section>
      {edit && (
        <Editor
          patient={patient}
          edit={edit}
          close={() => setEdit(undefined)}
          done={(p) => {
            update(p);
            setEdit(undefined);
          }}
        />
      )}
    </div>
  );
}

export function PatientArea({ view = "summary" }: { view?: string }) {
  const [patient, set] = useState<Patient>(),
    [failed, fail] = useState(false);
  useEffect(() => {
    let live = true;
    api<Patient>(endpoint)
      .then((p) => {
        if (live) set(p);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, []);
  if (failed)
    return (
      <p role="alert">
        No se pudo cargar la ficha médica.{" "}
        <button onClick={() => location.reload()}>Reintentar</button>
      </p>
    );
  if (!patient) return <p role="status">Cargando ficha…</p>;
  if (view === "emergency") return <Emergency patient={patient} />;
  if (view !== "summary")
    return <Profile key={view} patient={patient} section={view} update={set} />;
  return (
    <section className="panel patient">
      <div className="row wrap">
        <div className="grow">
          <Card patient={patient} />
        </div>
        <div className="row wrap patient-links">
          <a href="#/profile">
            <UserRound />
            Perfil
          </a>
          <a href="#/emergency">
            <ShieldPlus />
            Emergencia
          </a>
        </div>
      </div>
      <KeyData patient={patient} />
    </section>
  );
}
