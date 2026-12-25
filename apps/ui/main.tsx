import { Agents } from "./Agents";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  FlaskConical,
  ScanLine,
  Microscope,
  Folder,
  Plus,
  Moon,
  Sun,
  LogOut,
  Search,
  SlidersHorizontal,
  List,
  Table2,
  ChevronRight,
  Paperclip,
  Building2,
  Layers3,
  ArrowRight,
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
import { api, url, region, format } from "./api";
import { Modal } from "./Modal";
import { Detail } from "./Viewer";
import { Editor } from "./Editor";
import "./style.css";
import { Sharing, GuestView } from "./Sharing";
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
type Session = { mode: "demo" | "google"; owner: boolean; expires: number };
const loginResult = new URLSearchParams(location.search).get("login");
if (loginResult) history.replaceState(null, "", "/" + location.hash);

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
function App() {
  const [sharing, setSharing] = useState<"new" | "manage">();
  const [session, setSession] = useState<Session>(),
    [studies, setStudies] = useState<Study[]>([]),
    [loaded, ready] = useState(false),
    [error, fail] = useState("");
  const [dark, theme] = useState(
    localStorage.theme
      ? localStorage.theme === "dark"
      : matchMedia("(prefers-color-scheme:dark)").matches,
  );
  const [f, set] = useState<Filters>({}),
    [advanced, toggle] = useState(false),
    [table, view] = useState(false),
    [id, select] = useState(location.hash.split("/")[2]),
    [editing, edit] = useState(false);
  const update = (key: string, v: string) => set({ ...f, [key]: v });
  const current = studies.find((s) => s.id === id);
  const visible = studies.filter((s) => matches(s, f));
  const active = Object.keys(f).filter(
    (k) => !["q", "category"].includes(k) && f[k],
  ).length;
  const refresh = () =>
    api<Study[]>("/api/studies").then((data) => {
      setStudies(data);
      ready(true);
    });
  const show = (s?: Study) => {
    location.hash = s ? "/study/" + s.id : "";
    select(s?.id ?? "");
    edit(false);
  };
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    api<Session>("/auth/session")
      .then(async (s) => {
        setSession(s);
        if (s.owner) await refresh();
      })
      .catch(() => fail("No se pudo cargar Kiroku."));
    window.onhashchange = () => {
      select(location.hash.split("/")[2] ?? "");
      edit(false);
    };
    window.onpageshow = (e) => {
      if (e.persisted) location.reload();
    };
  }, []);
  useEffect(() => {
    if (!session?.owner) return;
    const lock = () => {
      setStudies([]);
      setSession({ ...session, owner: false });
      ready(false);
      location.replace("/");
    };
    const timer = setTimeout(lock, Math.max(0, session.expires - Date.now()));
    const channel = new BroadcastChannel("kiroku-session");
    channel.onmessage = lock;
    const check = async () => {
      if (document.hidden) return;
      try {
        const next = await api<Session>("/auth/session");
        if (
          !next.owner ||
          next.mode !== session.mode ||
          next.expires !== session.expires
        )
          lock();
      } catch {
        lock();
      }
    };
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      channel.close();
      document.removeEventListener("visibilitychange", check);
    };
  }, [session]);
  async function login() {
    try {
      if (session?.mode === "google") {
        sessionStorage.returnHash = location.hash;
        location.assign("/auth/google");
        return;
      }
      await api("/auth/demo", new FormData());
      location.reload();
    } catch {
      fail("No se pudo iniciar sesión.");
    }
  }
  return (
    <>
      <header>
        <nav className="row">
          <span className="brand">
            <span>
              <Activity size={24} />
            </span>
            Kiroku
          </span>
          <span className="grow" />
          <span className="demo">
            <i />
            {session?.mode === "google" ? "Privado" : "Demo local"}
          </span>
          <button aria-label="Cambiar tema" onClick={() => theme(!dark)}>
            {dark ? <Sun /> : <Moon />}
          </button>
          {session?.owner && session.mode === "google" && <Agents />}
          {session?.owner && (
            <button
              aria-label="Cerrar sesión"
              onClick={async () => {
                await api("/auth/logout", new FormData());
                const channel = new BroadcastChannel("kiroku-session");
                channel.postMessage("logout");
                channel.close();
                location.replace("/");
              }}
            >
              <LogOut />
            </button>
          )}
        </nav>
      </header>
      <main>
        {error && <p role="alert">{error}</p>}
        {!session ? null : !session.owner ? (
          <section className="login panel">
            <div className="mark">
              <Activity size={36} />
            </div>
            <h1>Tu historial médico</h1>
            <p>Estudios, informes e imágenes en un solo lugar.</p>
            <button className="primary" onClick={login}>
              {session.mode === "google"
                ? "Continuar con Google"
                : "Entrar a la demo"}
              <ArrowRight />
            </button>
            {session.mode === "demo" ? (
              <small>Entorno local · Solo datos sintéticos</small>
            ) : (
              <>
                <small>Acceso exclusivo para la cuenta autorizada</small>
                {loginResult === "pending" && (
                  <p role="status">
                    Google verificó tu cuenta. Para habilitar el primer acceso,
                    ejecutá <code>npm run google:approve</code> en Kiroku dentro
                    de 10 minutos y volvé a iniciar sesión.
                  </p>
                )}
                {loginResult === "denied" && (
                  <p role="alert">
                    No se pudo verificar el acceso. Revisá la cuenta elegida o
                    volvé a iniciar sesión.
                  </p>
                )}
              </>
            )}
          </section>
        ) : (
          <>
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
            <div className="row heading wrap">
              <h1 className="grow">Historial médico</h1>
              <button onClick={() => setSharing("manage")}>Compartidos</button>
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
                    demo={session.mode === "demo"}
                    s={current}
                    done={async (rows) => {
                      await refresh();
                      set({});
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
          </>
        )}
      </main>
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
if (location.pathname === "/invitacion") {
  let invitation = 0;
  function showInvitation() {
    const token = location.hash.slice(1);
    history.replaceState(null, "", location.pathname);
    root.render(<GuestView key={++invitation} token={token} />);
  }
  showInvitation();
  window.addEventListener("hashchange", showInvitation);
} else {
  if (sessionStorage.returnHash) {
    location.hash = sessionStorage.returnHash;
    sessionStorage.removeItem("returnHash");
  }
  root.render(<App />);
}
