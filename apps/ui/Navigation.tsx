import { sections } from "../patient";
import { PatientArea } from "./Patient";
import React from "react";
import {
  ArrowRight,
  ChevronRight,
  FileText,
  FlaskConical,
  Folder,
  History,
  UserRound,
  LayoutDashboard,
  Layers3,
  Microscope,
  Plus,
  ScanLine,
  Search,
  Share2,
} from "lucide-react";
import { categories, type Filters, type Study } from "../shared";
import { format, region } from "./api";
import "./navigation.css";

export function readRoute(pilot: boolean) {
  const id = /^#\/study\/([^/?#]+)$/.exec(location.hash)?.[1];
  const profile = /^#\/profile(?:\/([a-z]+))?$/.exec(location.hash);
  const patient = !pilot
    ? undefined
    : location.hash === "#/emergency"
      ? "emergency"
      : profile
        ? Object.hasOwn(sections, profile[1])
          ? profile[1]
          : "identity"
        : undefined;
  const timeline =
    pilot &&
    (id
      ? history.state?.kirokuFrom === "history"
      : location.hash === "#/history");
  const summary =
    !timeline &&
    !patient &&
    pilot &&
    (id
      ? history.state?.kirokuFrom === "summary"
      : location.hash !== "#/studies");
  return { id, summary, patient, timeline };
}

export function Navigation({
  timeline,
  patient,
  summary,
  browse,
  add,
  manage,
}: {
  patient?: string;
  timeline: boolean;
  summary: boolean;
  browse: () => void;
  add: () => void;
  manage: () => void;
}) {
  return (
    <nav className="pilot-nav" aria-label="Historia médica">
      <button
        aria-current={summary ? "page" : undefined}
        onClick={() => {
          if (!summary) location.hash = "/summary";
          window.scrollTo(0, 0);
        }}
      >
        <LayoutDashboard />
        Resumen
      </button>
      <button
        aria-current={timeline ? "page" : undefined}
        onClick={() => {
          if (!timeline) location.hash = "/history";
          window.scrollTo(0, 0);
        }}
      >
        <History />
        Historial
      </button>
      <button
        aria-current={!summary && !patient && !timeline ? "page" : undefined}
        onClick={browse}
      >
        <Layers3 />
        Estudios
      </button>
      <button className="pilot-add" onClick={add}>
        <Plus />
        Agregar
      </button>
      <button
        aria-current={patient ? "page" : undefined}
        onClick={() => {
          location.hash = "/profile";
          window.scrollTo(0, 0);
        }}
      >
        <UserRound />
        Perfil
      </button>
      <button className="nav-shared" onClick={manage}>
        <Share2 />
        Compartidos
      </button>
    </nav>
  );
}

const icons = [FileText, FlaskConical, ScanLine, Microscope, Folder];
function RecordArt() {
  return (
    <svg
      className="record-art"
      viewBox="0 0 178 110"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="89" cy="55" r="49" opacity=".2" strokeDasharray="2 5" />
      <g transform="rotate(-14 67 56)">
        <rect x="32" y="18" width="68" height="79" rx="9" fill="var(--tint)" />
        <path d="M45 37h28M45 45h35M45 53h24M45 73h25M45 81h27" opacity=".55" />
      </g>
      <g transform="rotate(9 111 52)">
        <rect
          x="73"
          y="10"
          width="72"
          height="88"
          rx="10"
          fill="var(--paper)"
        />
        <rect
          x="81"
          y="19"
          width="56"
          height="49"
          rx="6"
          fill="var(--tint)"
          stroke="none"
        />
        <path d="M87 46h10l6-14 9 24 6-15 4 5h9" strokeWidth="2.6" />
        <path d="M84 78h35M84 85h23" opacity=".65" />
      </g>
      <path d="M158 42h10m-5-5v10M12 68h9m-4.5-4.5v9" />
    </svg>
  );
}

export function Summary({
  search,
  studies,
  loaded,
  browse,
  open,
  add,
}: {
  studies: Study[];
  loaded: boolean;
  search: (q: string) => void;
  browse: (filters: Filters) => void;
  open: (s: Study) => void;
  add: () => void;
}) {
  const recent = studies.filter((s) => s.date).slice(0, 5);
  const [latest, ...rest] = recent;
  const withoutDate = studies.filter((s) => !s.date).length;
  return (
    <div className="overview">
      <div className="row heading wrap">
        <h1 className="grow">Resumen</h1>
        <button className="primary" onClick={add}>
          <Plus />
          Importar estudio
        </button>
      </div>
      <PatientArea />
      <form
        role="search"
        className="row search"
        onSubmit={(event) => {
          event.preventDefault();
          search(
            String(new FormData(event.currentTarget).get("q") ?? "").trim(),
          );
        }}
      >
        <Search />
        <input
          type="search"
          name="q"
          aria-label="Buscar en el historial"
          placeholder="Buscar estudios, consultas o profesionales"
        />
        <button aria-label="Buscar">
          <ArrowRight />
        </button>
      </form>
      {!loaded ? (
        <p>Cargando…</p>
      ) : !studies.length ? (
        <section className="panel empty">
          <h2>Todavía no hay estudios</h2>
          <p>Importá tu primer estudio para verlo en el resumen.</p>
        </section>
      ) : (
        <div className="overview-grid">
          <section className="panel">
            <div className="row wrap">
              <h2 className="grow">Estudios recientes</h2>
              <button className="see-all" onClick={() => browse({})}>
                Ver todos
                <ArrowRight />
              </button>
            </div>
            {latest ? (
              <button className="latest" onClick={() => open(latest)}>
                <span className="grow">
                  <small>Último estudio · {format(latest.date)}</small>
                  <strong>
                    {[latest.type || "Estudio", region(latest)]
                      .filter(Boolean)
                      .join(" · ")}
                  </strong>
                  {latest.institution && <small>{latest.institution}</small>}
                  <span className="row">
                    Abrir estudio <ArrowRight />
                  </span>
                </span>
                <RecordArt />
              </button>
            ) : (
              <p>No hay estudios con fecha registrada.</p>
            )}
            {rest.map((s) => {
              const index = categories.findIndex((c) => c === s.category) + 1;
              const Icon = icons[index];
              return (
                <button
                  className="overview-row"
                  key={s.id}
                  onClick={() => open(s)}
                >
                  <span className={"overview-icon c" + index}>
                    <Icon />
                  </span>
                  <span className="grow">
                    {[s.type || "Estudio", region(s)]
                      .filter(Boolean)
                      .join(" · ")}
                    <small>
                      {[format(s.date), s.institution]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              );
            })}
            {!!withoutDate && (
              <button
                className="overview-row"
                onClick={() => browse({ undated: "1" })}
              >
                <FileText />
                <span className="grow">Sin fecha registrada</span>
                {withoutDate}
                <ChevronRight />
              </button>
            )}
          </section>
          <section className="panel">
            <h2>Por categoría</h2>
            {categories.map((category, i) => {
              const count = studies.filter(
                (s) => s.category === category,
              ).length;
              const Icon = icons[i + 1];
              return (
                count > 0 && (
                  <button
                    key={category}
                    className="overview-row"
                    onClick={() => browse({ category })}
                  >
                    <span className={"overview-icon c" + (i + 1)}>
                      <Icon />
                    </span>
                    <span className="grow">{category}</span>
                    {count}
                    <ChevronRight />
                  </button>
                )
              );
            })}
            <button className="overview-row" onClick={() => browse({})}>
              <Layers3 />
              <span className="grow">Todos los estudios</span>
              {studies.length}
              <ChevronRight />
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
