import "./history.css";
import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookUser,
  ChevronRight,
  ChevronLeft,
  FileText,
  HeartPulse,
  Hospital,
  Link2,
  Plus,
  Search,
  SlidersHorizontal,
  Stethoscope,
  Syringe,
  ClipboardList,
} from "lucide-react";
import { type Study, normalize } from "../shared";
import { type Entry, type Patient } from "../patient";
import {
  timeline,
  filterTimeline,
  facetKeys,
  facets,
  facetValue,
  typeNames,
  eventNames,
  type EventInfo,
  type EventKind,
  type SavedEvent,
  type Row,
  type Search as SearchState,
} from "../history";
import { api, format } from "./api";
import { Modal } from "./Modal";
import { describe } from "./Patient";
import { EventEditor, eventKinds } from "./EventEditor";
import "./history.css";

const icons = {
  study: FileText,
  consultation: Stethoscope,
  symptom: Activity,
  treatment: ClipboardList,
  surgery: Syringe,
  admission: Hospital,
};
const pageSize = 12;
const values = (list: string[]) =>
  [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
type EditorState = EventKind | SavedEvent | "choose" | Entry;
function Directory({
  rows,
  filter,
  close,
}: {
  rows: Row[];
  filter: (s: SearchState) => void;
  close: () => void;
}) {
  const [key, choose] = useState<"physician" | "institution">("physician"),
    [q, search] = useState("");
  const items = values(rows.map((r) => r[key])).filter((v) =>
    normalize(v).includes(normalize(q)),
  );
  return (
    <Modal title="Directorio" close={close}>
      <div className="care-directory">
        <div className="row wrap">
          {(["physician", "institution"] as const).map((k) => (
            <button
              key={k}
              aria-pressed={key === k}
              className={key === k ? "active" : ""}
              onClick={() => {
                choose(k);
                search("");
              }}
            >
              {k === "physician" ? "Profesionales" : "Instituciones"}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Buscar en el directorio"
          placeholder="Buscar en el directorio"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {items.map((name) => {
          const matches = rows.filter(
            (r) => normalize(r[key]) === normalize(name),
          );
          return (
            <button
              key={name}
              className="overview-row"
              onClick={() => filter({ [key]: name })}
            >
              <span className="grow">
                {name}
                <small>
                  {values(matches.map((r) => r.specialty)).join(" · ")}
                </small>
              </span>
              {matches.length}
              <ChevronRight />
            </button>
          );
        })}
        {!items.length && <p>Sin coincidencias.</p>}
      </div>
    </Modal>
  );
}

export function History({
  studies,
  open,
  importStudy,
  initialQuery,
  adding,
  stopAdding,
  viewingStudy,
}: {
  studies: Study[];
  open: (s: Study, visible: Study[]) => void;
  importStudy: () => void;
  initialQuery: string;
  adding: boolean;
  stopAdding: () => void;
  viewingStudy: boolean;
}) {
  const [events, setEvents] = useState<EventInfo[]>(),
    [entries, setEntries] = useState<Entry[]>([]);
  const [filters, setFilters] = useState<SearchState>({ q: initialQuery }),
    [advanced, toggle] = useState(false);
  const [page, setPage] = useState(0),
    [directory, showDirectory] = useState(false),
    [editor, setEditor] = useState<EditorState>();
  const [error, fail] = useState(""),
    [loading, wait] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([api<EventInfo[]>("/api/events"), api<Patient>("/api/patient")])
      .then(([list, profile]) => {
        if (live) {
          setEvents(list);
          setEntries(profile.entries);
        }
      })
      .catch(() => {
        if (live) fail("No se pudo cargar el historial.");
      });
    return () => {
      live = false;
    };
  }, []);
  const rows = useMemo(
    () => timeline(studies, events ?? [], entries),
    [studies, events, entries],
  );
  const options = useMemo(
    () => ({
      ...Object.fromEntries(
        facetKeys.map((k) => [k, values(rows.map((r) => facetValue(r, k)))]),
      ),
      region: values(rows.map((r) => r.region)),
    }),
    [rows],
  ) as Record<string, string[]>;
  const filtered = filterTimeline(rows, filters);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize)),
    current = Math.min(page, pages - 1);
  const slice = filtered.slice(current * pageSize, (current + 1) * pageSize);
  const studyMap = new Map(studies.map((s) => [s.id, s]));
  const visible = filtered.flatMap((r) =>
    r.kind === "study" && studyMap.has(r.id) ? [studyMap.get(r.id)!] : [],
  );
  const active = facetKeys.filter((k) => filters[k]);
  const addKind = eventKinds.find((k) => eventNames[k] === filters.kind);
  function update(next: SearchState) {
    setFilters(next);
    setPage(0);
  }
  function close() {
    setEditor(undefined);
    stopAdding();
  }
  function add() {
    if (filters.kind === typeNames.study) {
      importStudy();
      return;
    }
    setEditor(addKind ?? "choose");
  }
  async function detail(row: Row) {
    if (row.kind === "study") {
      open(studyMap.get(row.id)!, visible);
      return;
    }
    if (!Object.hasOwn(eventNames, row.kind)) {
      setEditor(entries.find((e) => e.id === row.id));
      return;
    }
    wait(true);
    fail("");
    try {
      setEditor(await api<SavedEvent>("/api/events/" + row.id));
    } catch {
      fail("No se pudo abrir el registro. Actualizá el historial.");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (adding && filters.kind === typeNames.study) {
      stopAdding();
      importStudy();
    }
  }, [adding, filters.kind, stopAdding, importStudy]);
  const initial =
    editor ??
    (adding && filters.kind !== typeNames.study
      ? (addKind ?? "choose")
      : undefined);
  return (
    <div className="care-history">
      <div className="row heading wrap">
        <h1 className="grow">Historial</h1>
        <button onClick={() => showDirectory(true)}>
          <BookUser />
          Directorio
        </button>
        <button className="primary" onClick={add}>
          <Plus />
          Agregar
        </button>
      </div>
      <div className="row tools">
        <label className="row search grow">
          <Search />
          <input
            type="search"
            aria-label="Buscar en el historial"
            placeholder="Buscar por estudio, motivo, región o profesional"
            value={filters.q ?? ""}
            onChange={(e) => update({ ...filters, q: e.target.value })}
          />
        </label>
        <button
          aria-expanded={advanced}
          className={advanced || active.length ? "active" : ""}
          onClick={() => toggle(!advanced)}
        >
          <SlidersHorizontal />
          Filtros {active.length || ""}
        </button>
        {(active.length > 0 || filters.q) && (
          <button onClick={() => update({})}>Limpiar</button>
        )}
      </div>
      {advanced && (
        <div className="panel advanced">
          <div className="grid">
            {facetKeys.map((k) => (
              <label key={k}>
                {facets[k]}
                <select
                  value={filters[k] ?? ""}
                  onChange={(e) => update({ ...filters, [k]: e.target.value })}
                >
                  <option value="">Todos</option>
                  {values([...options[k], filters[k] ?? ""]).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      )}
      {!advanced && active.length > 0 && (
        <div className="row wrap">
          {active.map((k) => (
            <button
              key={k}
              className="active"
              onClick={() => update({ ...filters, [k]: "" })}
            >
              {filters[k]} ×
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!events && !error ? (
        <p>Cargando historial…</p>
      ) : (
        events && (
          <>
            <div className="row care-count">
              <small aria-live="polite">
                {filtered.length}{" "}
                {filtered.length === 1 ? "registro" : "registros"}
              </small>
              <span className="grow" />
              <small>Más recientes primero</small>
            </div>
            {!slice.length && (
              <section className="empty panel">
                <h2>
                  {rows.length
                    ? "Sin coincidencias"
                    : "Tu historial está vacío"}
                </h2>
                <p>
                  {rows.length
                    ? "Probá cambiar la búsqueda o los filtros."
                    : "Agregá una consulta, un estudio u otro registro."}
                </p>
              </section>
            )}
            {slice.map((r, index) => {
              const year = r.date.slice(0, 4);
              const event = Object.hasOwn(eventNames, r.kind)
                ? events.find((e) => e.id === r.id)
                : undefined;
              const Icon = icons[r.kind as keyof typeof icons] ?? HeartPulse;
              return (
                <React.Fragment key={r.kind + ":" + r.id}>
                  {(!index || year !== slice[index - 1].date.slice(0, 4)) && (
                    <h2 className="year">{year || "Sin fecha"}</h2>
                  )}
                  <div className="entry">
                    <time dateTime={r.date || undefined}>
                      {r.date ? (
                        <>
                          <strong>{r.date.slice(8)}</strong>
                          {new Date(r.date + "T12:00:00")
                            .toLocaleDateString("es-AR", { month: "short" })
                            .toUpperCase()}
                        </>
                      ) : (
                        "—"
                      )}
                    </time>
                    <button
                      className="panel care-row"
                      disabled={loading}
                      onClick={() => detail(r)}
                    >
                      <span
                        className={
                          "overview-icon " +
                          (event ? "c1" : r.kind === "study" ? "c2" : "c3")
                        }
                      >
                        <Icon />
                      </span>
                      <span className="grow">
                        <small>{typeNames[r.kind]}</small>
                        <strong>{r.title}</strong>
                        <small>
                          {[r.region, r.specialty, r.physician, r.institution]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </span>
                      {!!event?.studyIds.length && (
                        <span className="row care-links">
                          <Link2 />
                          {event.studyIds.length}
                        </span>
                      )}
                      <ChevronRight />
                    </button>
                  </div>
                </React.Fragment>
              );
            })}
            {pages > 1 && (
              <div className="row care-pages">
                <button
                  disabled={!current}
                  onClick={() => {
                    setPage(current - 1);
                    window.scrollTo(0, 0);
                  }}
                >
                  <ChevronLeft />
                  Anterior
                </button>
                <small>
                  {current + 1} de {pages}
                </small>
                <button
                  disabled={current + 1 === pages}
                  onClick={() => {
                    setPage(current + 1);
                    window.scrollTo(0, 0);
                  }}
                >
                  Siguiente
                  <ChevronRight />
                </button>
              </div>
            )}
          </>
        )
      )}
      {directory && (
        <Directory
          rows={rows}
          close={() => showDirectory(false)}
          filter={(f) => {
            update(f);
            showDirectory(false);
            toggle(false);
          }}
        />
      )}
      {!viewingStudy &&
        initial &&
        (typeof initial === "object" && "data" in initial ? (
          <Modal
            title={
              typeNames[
                initial.data.kind === "none" ? "allergy" : initial.data.kind
              ]
            }
            close={close}
          >
            <div className="care-detail">
              <h2>{describe(initial)}</h2>
              <p>
                {format(initial.date || null)} · {initial.source}
              </p>
              {"notes" in initial.data && initial.data.notes && (
                <p>{initial.data.notes}</p>
              )}
              <button
                className="primary"
                onClick={() => {
                  location.hash =
                    "/profile/" +
                    (initial.data.kind === "none"
                      ? "allergy"
                      : initial.data.kind);
                  window.scrollTo(0, 0);
                }}
              >
                Ver en perfil
                <ArrowRight />
              </button>
            </div>
          </Modal>
        ) : (
          <EventEditor
            initial={initial}
            studies={studies}
            options={options}
            close={close}
            importStudy={() => {
              close();
              importStudy();
            }}
            openStudy={(s) => open(s, studies)}
            done={(id, value) => {
              setEvents((prev) => [
                ...(value ? [value] : []),
                ...(prev ?? []).filter((e) => e.id !== id),
              ]);
              close();
              if (value && typeof initial === "string") {
                update({});
                window.scrollTo(0, 0);
              }
            }}
          />
        ))}
    </div>
  );
}
