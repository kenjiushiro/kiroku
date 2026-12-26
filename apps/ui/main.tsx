import { Agents } from "./Agents";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity, Moon, Sun, LogOut, ArrowRight } from "lucide-react";
import type { Study } from "../shared";
import { api } from "./api";
import "./style.css";
import { GuestView } from "./Sharing";
import { Studies } from "./Studies";
type Session = {
  navigation?: "pilot";
  mode: "demo" | "google";
  owner: boolean;
  expires: number;
};
const loginResult = new URLSearchParams(location.search).get("login");
if (loginResult) history.replaceState(null, "", "/" + location.hash);

function App() {
  const [session, setSession] = useState<Session>(),
    [studies, setStudies] = useState<Study[]>([]),
    [loaded, ready] = useState(false),
    [error, fail] = useState("");
  const [dark, theme] = useState(
    localStorage.theme
      ? localStorage.theme === "dark"
      : matchMedia("(prefers-color-scheme:dark)").matches,
  );
  const refresh = () =>
    api<Study[]>("/api/studies").then((data) => {
      setStudies(data);
      ready(true);
    });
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
      <main
        className={
          session?.owner && session.navigation === "pilot"
            ? "pilot-shell"
            : undefined
        }
      >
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
            <Studies
              studies={studies}
              loaded={loaded}
              refresh={refresh}
              demo={session.mode === "demo"}
              pilot={session.navigation === "pilot"}
            />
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
