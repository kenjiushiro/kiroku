import { History } from "./History";
import { PatientArea } from "./Patient";
import React, { useEffect, useState } from "react";
import {
  FlaskConical,
  ScanLine,
  Microscope,
  Folder,
  Plus,
  Search,
  SlidersHorizontal,
  List,
  Table2,
  ChevronRight,
  Paperclip,
  Building2,
  Layers3,
  FileText,
} from "lucide-react";
import {
  categories,
  labels,
  matches,
  sides,
  type Study,
  type Filters,
  type Field,
} from "../shared";
import { url, region, format } from "./api";
import { Modal } from "./Modal";
import { Detail } from "./Viewer";
import { Editor } from "./Editor";
import { Sharing } from "./Sharing";
import { Navigation, Summary, readRoute } from "./Navigation";
const icons = [Layers3, FlaskConical, ScanLine, Microscope, Folder];
const filters = [
  "type",
  "physician",
  "institution",
  "specialty",
  "region",
  "side",
] as Field[];
const months = [
  "ENE",
  "FEB",
  "MAR",
  "ABR",
  "MAY",
  "JUN",
  "JUL",
  "AGO",
  "SEP",
  "OCT",
  "NOV",
  "DIC",
];
function Timeline({
  studies,
  open,
  table,
}: {
  studies: Study[];
  open: (s: Study) => void;
  table: boolean;
}) {
  if (table)
    return (
      <div className="scroll panel">
        <table>
          <thead>
            <tr>
              {[
                "Fecha",
                "Estudio",
                "Región",
                "Institución",
                "Profesional",
                "Archivos",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {studies.map((s) => (
              <tr key={s.id} onClick={() => open(s)}>
                <td>{format(s.date)}</td>
                <td>
                  <button>{s.type || "Sin tipo"}</button>
                </td>
                <td>{region(s) || "—"}</td>
                <td>{s.institution || "—"}</td>
                <td>{s.physician || "—"}</td>
                <td>
                  {s.files.length}
                  {s.seriesCount > 0 && " · " + s.seriesCount + " series DICOM"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <div className="timeline">
      {studies.map((s, i) => {
        const year = s.date?.slice(0, 4),
          idx = categories.findIndex((c) => c === s.category) + 1,
          Icon = icons[idx],
          img = s.files.find((f) => f.mime.startsWith("image/"));
        return (
          <React.Fragment key={s.id}>
            {(!i || year !== studies[i - 1].date?.slice(0, 4)) && (
              <h2 className="year">{year ?? "Sin fecha"}</h2>
            )}
            <div className="entry">
              <time>
                {s.date ? (
                  <>
                    <strong>{s.date.slice(8)}</strong>
                    {months[+s.date.slice(5, 7) - 1]}
                  </>
                ) : (
                  "—"
                )}
              </time>
              <button className="card" onClick={() => open(s)}>
                <span className={"thumb c" + idx}>
                  {img ? (
                    <img loading="lazy" alt="" src={url(s, img)} />
                  ) : (
                    <>
                      <FileText size={30} />
                      <i>
                        {s.files.length ? "PDF" : s.seriesCount ? "DCM" : "—"}
                      </i>
                    </>
                  )}
                </span>
                <span className="grow">
                  <strong>
                    {s.type || "Sin tipo"}
                    {s.region && <span className="region">{region(s)}</span>}
                  </strong>
                  <span className="place">
                    <Building2 />
                    {s.institution || "Institución sin indicar"}
                    {s.seriesCount > 0 && (
                      <span className="dicom-tag">DICOM · {s.seriesCount}</span>
                    )}
                  </span>
                </span>
                <span className={"badge c" + idx}>
                  <Icon />
                  {s.category ?? "Sin categoría"}
                </span>
                <span className="count">
                  <Paperclip />
                  {s.files.length}
                </span>
                <ChevronRight className="arrow" />
              </button>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

export function Studies({
  studies,
  loaded,
  refresh,
  demo,
  pilot,
}: {
  studies: Study[];
  loaded: boolean;
  refresh: () => Promise<void>;
  demo: boolean;
  pilot: boolean;
}) {
  const [sharing, setSharing] = useState<"new" | "manage">();
  const [f, set] = useState<Filters>({}),
    [advanced, toggle] = useState(false),
    [table, view] = useState(false),
    [route, select] = useState(() => readRoute(pilot)),
    [editing, edit] = useState(false);
  const update = (key: string, v: string) => set({ ...f, [key]: v });
  const { id, summary, patient, timeline } = route;
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState("");
  const [timelineIds, setTimelineIds] = useState<string[]>();
  const current = studies.find((s) => s.id === id);
  const { undated, ...criteria } = f;
  const visible =
    timeline && timelineIds
      ? studies.filter((s) => timelineIds.includes(s.id))
      : summary || timeline
        ? studies
        : studies.filter((s) => (!undated || !s.date) && matches(s, criteria));
  const active = Object.keys(f).filter(
    (k) => !["q", "category"].includes(k) && f[k],
  ).length;

  useEffect(() => {
    function restore() {
      const next = readRoute(pilot);
      if (!next.timeline) {
        setQuery("");
        setAdding(false);
        setTimelineIds(undefined);
      }
      select(next);
      edit(false);
      setSharing(undefined);
    }
    window.addEventListener("popstate", restore);
    window.addEventListener("hashchange", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("hashchange", restore);
    };
  }, [pilot]);

  function browse(filters?: Filters) {
    if (filters) {
      set(filters);
      toggle(!!filters.undated);
    }
    if (summary || patient || timeline) location.hash = "/studies";
    window.scrollTo(0, 0);
  }
  function show(study?: Study) {
    edit(false);
    if (study) {
      const hash = "#/study/" + study.id;
      if (location.hash === hash) return;
      const state = {
        kirokuFrom: timeline ? "history" : summary ? "summary" : "studies",
      };
      if (id) history.replaceState(history.state, "", hash);
      else history.pushState(state, "", hash);
    } else if (id && history.state?.kirokuFrom) {
      history.back();
      return;
    } else if (id) {
      history.replaceState(null, "", pilot ? "#/studies" : "/");
    }
    select(readRoute(pilot));
  }
  return (
    <>
      {pilot && (
        <Navigation
          timeline={timeline}
          patient={patient}
          summary={summary}
          browse={() => browse()}
          add={() => (timeline ? setAdding(true) : edit(true))}
          manage={() => setSharing("manage")}
        />
      )}
      <div className={pilot ? "pilot-content" : undefined}>
        {sharing && (
          <Modal
            title={sharing === "new" ? "Compartir estudios" : "Compartidos"}
            close={() => setSharing(undefined)}
          >
            <Sharing
              studies={studies}
              visible={visible}
              initial={current}
              manage={sharing === "manage"}
            />
          </Modal>
        )}
        {timeline ? (
          <History
            studies={studies}
            initialQuery={query}
            adding={adding}
            stopAdding={() => setAdding(false)}
            viewingStudy={!!current}
            open={(s, list) => {
              setTimelineIds(list.map((item) => item.id));
              show(s);
            }}
            importStudy={() => {
              setTimelineIds(undefined);
              edit(true);
            }}
          />
        ) : patient ? (
          <PatientArea view={patient} />
        ) : summary ? (
          <Summary
            search={(q) => {
              setQuery(q);
              location.hash = "/history";
              window.scrollTo(0, 0);
            }}
            studies={studies}
            loaded={loaded}
            open={show}
            browse={browse}
            add={() => edit(true)}
          />
        ) : (
          <>
            <div className="row heading wrap">
              <h1 className="grow">
                {pilot ? "Estudios" : "Historial médico"}
              </h1>
              <button
                className={pilot ? "mobile-shared" : undefined}
                onClick={() => setSharing("manage")}
              >
                Compartidos
              </button>
              <button
                disabled={!studies.length}
                onClick={() => setSharing("new")}
              >
                Compartir
              </button>
              <button
                aria-label="Importar estudio"
                className="primary"
                onClick={() => edit(true)}
              >
                <Plus />
                Importar<span> estudio</span>
              </button>
            </div>
            <div className="row tools">
              <label className="row search grow">
                <Search />
                <input
                  type="search"
                  placeholder="Buscar estudios o profesionales"
                  aria-label="Buscar estudios"
                  value={f.q ?? ""}
                  onChange={(e) => update("q", e.target.value)}
                />
              </label>
              <button
                className={advanced || active ? "active" : ""}
                onClick={() => toggle(!advanced)}
              >
                <SlidersHorizontal />
                Filtros {active || ""}
              </button>
              <div className="switch row">
                <button
                  aria-label="Cronología"
                  aria-pressed={!table}
                  onClick={() => view(false)}
                >
                  <List />
                </button>
                <button
                  aria-label="Tabla"
                  aria-pressed={table}
                  onClick={() => view(true)}
                >
                  <Table2 />
                </button>
              </div>
            </div>
            {advanced && (
              <section className="panel advanced">
                <div className="grid">
                  {["from", "to"].map((k, i) => (
                    <label key={k}>
                      {i ? "Hasta" : "Desde"}
                      <input
                        type="date"
                        value={f[k] ?? ""}
                        onChange={(e) => update(k, e.target.value)}
                      />
                    </label>
                  ))}
                  {filters.map((k) => (
                    <label key={k}>
                      {labels[k]}
                      <select
                        value={f[k] ?? ""}
                        onChange={(e) => update(k, e.target.value)}
                      >
                        <option value="">Todos</option>
                        {(k === "side"
                          ? sides
                          : [
                              ...new Set(
                                studies
                                  .map((s) => s[k])
                                  .filter(Boolean)
                                  .map(String),
                              ),
                            ]
                        ).map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                {pilot && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!undated}
                      onChange={(e) =>
                        update("undated", e.target.checked ? "1" : "")
                      }
                    />
                    Solo estudios sin fecha
                  </label>
                )}
                <button onClick={() => set({})}>Limpiar filtros</button>
              </section>
            )}
            <div className="row cats scroll">
              {["Todos", ...categories].map((c, i) => {
                const Icon = icons[i],
                  v = i ? c : "";
                return (
                  <button
                    key={c}
                    aria-pressed={(f.category ?? "") === v}
                    onClick={() => update("category", v)}
                  >
                    <Icon />
                    {c}
                  </button>
                );
              })}
            </div>
            {!loaded ? (
              <p>Cargando…</p>
            ) : visible.length ? (
              <Timeline studies={visible} table={table} open={show} />
            ) : (
              <section className="empty panel">
                {studies.length ? (
                  <>
                    <h2>No se encontraron estudios</h2>
                    <button onClick={() => set({})}>
                      Limpiar búsqueda y filtros
                    </button>
                  </>
                ) : (
                  <>
                    <h2>Tu historial está vacío</h2>
                    <p>Para empezar, usá el botón Importar estudio.</p>
                  </>
                )}
              </section>
            )}
          </>
        )}
        {(editing || current) && (
          <Modal
            detail={!editing}
            key={String(editing) + id}
            title={
              editing
                ? current
                  ? "Editar estudio"
                  : "Importar estudio"
                : (current?.type ?? "Sin tipo")
            }
            close={() => (editing ? edit(false) : show())}
          >
            {editing ? (
              <Editor
                demo={demo}
                s={current}
                done={async (rows) => {
                  await refresh();
                  if (!pilot || !current) set({});
                  show(rows.length === 1 ? rows[0] : undefined);
                }}
              />
            ) : (
              current && (
                <Detail
                  s={current}
                  all={studies}
                  visible={visible}
                  close={() => show()}
                  refresh={refresh}
                  share={() => setSharing("new")}
                  edit={() => edit(true)}
                  open={show}
                />
              )
            )}
          </Modal>
        )}
      </div>
    </>
  );
}
