import React, { useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  FilePlus2,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  eventNames,
  eventSchema,
  type EventInfo,
  type EventKind,
  type SavedEvent,
} from "../history";
import { matches, type Study } from "../shared";
import { format, region } from "./api";
import { Modal } from "./Modal";

const fields = {
  consultation: "Motivo de consulta",
  symptom: "Síntoma",
  treatment: "Tratamiento",
  surgery: "Cirugía",
  admission: "Motivo de internación",
};
const detailLabels = {
  diagnosis: "Diagnóstico informado",
  duration: "Duración",
  intensity: "Intensidad",
  end: "Fecha de fin o alta",
  reason: "Motivo y evolución",
  procedure: "Procedimiento",
  instructions: "Indicaciones documentadas",
  notes: "Notas personales",
};
export const eventKinds = Object.keys(eventNames) as EventKind[];

async function write(path: string, body?: unknown) {
  const result = await fetch("/api/events" + path, {
    method: body ? "POST" : "DELETE",
    headers: { "Content-Type": "application/json", "X-Kiroku": "1" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (result.status === 401) location.reload();
  if (result.status === 409)
    throw Error(
      "El registro cambió en otra pestaña. Recargá el historial antes de continuar.",
    );
  if (!result.ok)
    throw Error(
      "No se pudo guardar el cambio. Revisá los datos y los estudios vinculados.",
    );
  return result.json();
}
function StudyPicker({
  studies,
  initial,
}: {
  studies: Study[];
  initial: string[];
}) {
  const [search, set] = useState("");
  return (
    <fieldset className="study-picker">
      <legend>Estudios vinculados</legend>
      {studies.length ? (
        <>
          <input
            aria-label="Buscar estudio para vincular"
            type="search"
            placeholder="Buscar estudio para vincular"
            value={search}
            onChange={(e) => set(e.target.value)}
          />
          <div>
            {studies.map((s) => (
              <label key={s.id} hidden={!matches(s, { q: search })}>
                <input
                  type="checkbox"
                  name="studyIds"
                  value={s.id}
                  defaultChecked={initial.includes(s.id)}
                />
                <span>
                  {[s.type || "Estudio", region(s)].filter(Boolean).join(" · ")}
                  <small>
                    {[format(s.date), s.institution]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
              </label>
            ))}
          </div>
        </>
      ) : (
        <small>No hay estudios en el catálogo.</small>
      )}
    </fieldset>
  );
}

export function EventEditor({
  initial,
  studies,
  options,
  close,
  done,
  importStudy,
  openStudy,
}: {
  initial: EventKind | SavedEvent | "choose";
  studies: Study[];
  options: Record<string, string[]>;
  close: () => void;
  done: (id: string, value?: EventInfo) => void;
  importStudy: () => void;
  openStudy: (s: Study) => void;
}) {
  const event = typeof initial === "object" ? initial : undefined;
  const [kind, setKind] = useState(
    typeof initial === "string" ? initial : initial.kind,
  );
  const [editing, edit] = useState(!event),
    [removing, remove] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  if (kind === "choose")
    return (
      <Modal title="Agregar al historial" close={close}>
        <div className="event-choices">
          <button onClick={importStudy}>
            <FilePlus2 />
            Estudio
            <ChevronRight />
          </button>
          {eventKinds.map((k) => (
            <button key={k} onClick={() => setKind(k)}>
              {eventNames[k]}
              <ChevronRight />
            </button>
          ))}
        </div>
      </Modal>
    );
  const defaults: Record<string, unknown> = {
    source: "Registro personal",
    ...event,
    ...event?.details,
  };
  const title = eventNames[kind];
  const when =
    kind === "admission"
      ? "Ingreso"
      : kind === "treatment"
        ? "Inicio"
        : "Fecha";
  const input = (
    key: string,
    label: string,
    type = "text",
    required = false,
  ) => {
    const value = String(defaults[key] ?? "");
    const list = options[key] ? "values-" + key : undefined;
    return (
      <label>
        {label}
        {required ? " *" : ""}
        {type === "textarea" ? (
          <textarea rows={3} name={key} defaultValue={value} maxLength={3000} />
        ) : (
          <input
            type={type}
            list={list}
            required={required}
            name={key}
            defaultValue={value}
            maxLength={140}
            max={
              type === "date"
                ? new Date().toLocaleDateString("sv-SE")
                : undefined
            }
          />
        )}
        {list && (
          <datalist id={list}>
            {options[key].map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        )}
      </label>
    );
  };
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const {
      title,
      date,
      physician,
      institution,
      specialty,
      region,
      studyIds,
      ...details
    } = Object.fromEntries(form);
    const parsed = eventSchema.safeParse({
      title,
      date,
      physician,
      institution,
      specialty,
      region,
      studyIds: form.getAll("studyIds"),
      details: { kind, ...details },
      previous: event ? { id: event.id, version: event.version } : undefined,
    });
    if (!parsed.success) {
      fail(
        parsed.error.issues[0].code === "custom"
          ? parsed.error.issues[0].message
          : "Revisá los campos obligatorios, las fechas y los vínculos.",
      );
      return;
    }
    wait(true);
    fail("");
    try {
      const value: EventInfo = await write("", parsed.data);
      done(value.id, value);
    } catch (err) {
      fail((err as Error).message);
      wait(false);
    }
  }
  async function erase(row: SavedEvent) {
    wait(true);
    fail("");
    try {
      await write("/" + row.id + "/" + row.version);
      done(row.id);
    } catch (err) {
      fail((err as Error).message);
      wait(false);
    }
  }
  return (
    <Modal title={title} close={close}>
      {event && !editing ? (
        <div className="care-detail">
          <h2>{event.title}</h2>
          <p>
            {[format(event.date || null), event.specialty, event.region]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>
            {[event.physician, event.institution].filter(Boolean).join(" · ")}
          </p>
          <dl>
            {Object.entries(detailLabels).map(([key, label]) =>
              defaults[key] ? (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    {key === "end"
                      ? format(String(defaults[key]))
                      : String(defaults[key]) +
                        (key === "intensity" ? " / 10" : "")}
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
          <small>Fuente · {event.details.source}</small>
          {!!event.studyIds.length && (
            <>
              <h3>Estudios vinculados</h3>
              {studies
                .filter((s) => event.studyIds.includes(s.id))
                .map((s) => (
                  <button
                    key={s.id}
                    className="overview-row"
                    onClick={() => openStudy(s)}
                  >
                    <span className="grow">
                      {s.type || "Estudio"}
                      <small>{format(s.date)}</small>
                    </span>
                    <ArrowRight />
                  </button>
                ))}
            </>
          )}
          {removing && (
            <p>
              ¿Eliminar este registro y sus vínculos? Los estudios se
              conservarán.
            </p>
          )}
          <div className="row wrap patient-actions">
            <button disabled={busy} onClick={() => remove(!removing)}>
              {removing ? (
                "Cancelar"
              ) : (
                <>
                  <Trash2 />
                  Eliminar
                </>
              )}
            </button>
            <span className="grow" />
            {removing ? (
              <button
                className="primary"
                disabled={busy}
                onClick={() => erase(event)}
              >
                Confirmar eliminación
              </button>
            ) : (
              <button className="primary" onClick={() => edit(true)}>
                <Pencil />
                Editar
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="care-form">
          <fieldset disabled={busy}>
            <div className="grid">
              {input("title", fields[kind], "text", true)}
              {input("date", when, "date")}
              {input("specialty", "Especialidad")}
              {input("region", "Región y lado")}
              {input("physician", "Profesional")}
              {input("institution", "Institución")}
              {kind === "symptom" && (
                <>
                  <label>
                    Intensidad
                    <select
                      name="intensity"
                      defaultValue={String(defaults.intensity ?? "")}
                    >
                      <option value="">Sin indicar</option>
                      {Array.from({ length: 10 }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1} / 10
                        </option>
                      ))}
                    </select>
                  </label>
                  {input("duration", "Duración")}
                </>
              )}
              {(kind === "treatment" || kind === "admission") &&
                input("end", kind === "treatment" ? "Fin" : "Alta", "date")}
              {input("source", "Fuente", "text", true)}
            </div>
            {kind === "consultation" &&
              input("diagnosis", detailLabels.diagnosis, "textarea")}
            {kind === "surgery" &&
              input("procedure", detailLabels.procedure, "textarea")}
            {(kind === "treatment" || kind === "admission") &&
              input("reason", detailLabels.reason, "textarea")}
            {input("instructions", detailLabels.instructions, "textarea")}
            {input("notes", detailLabels.notes, "textarea")}
            <StudyPicker studies={studies} initial={event?.studyIds ?? []} />
            <small>
              * Campo obligatorio. Si desconocés la fecha, dejala en blanco.
            </small>
            <button className="primary save">
              {busy
                ? "Guardando…"
                : event
                  ? "Guardar cambios"
                  : "Guardar registro"}
            </button>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}
