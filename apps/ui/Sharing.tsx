import React, { useEffect, useState } from "react";
import type { Study } from "../shared";
import { api, format, region } from "./api";
import { Modal } from "./Modal";
import { Detail } from "./Viewer";

type Grant = {
  id: string;
  studies: Study[];
  expiresAt: string;
  lastAccessAt: string | null;
  revokedAt: string | null;
};
const date = (value: string) => new Date(value).toLocaleString("es-AR");
function Description({ s }: { s: Study }) {
  return (
    <span>
      <strong>
        {s.type || "Estudio"} · {format(s.date)}
      </strong>
      <br />
      {[s.category, region(s), s.institution, s.physician, s.specialty]
        .filter(Boolean)
        .join(" · ")}
      <small>
        {[
          ...s.files.map((f) => f.name),
          s.seriesCount ? s.seriesCount + " series DICOM" : null,
        ]
          .filter(Boolean)
          .join(" · ") || "Sin archivos"}
      </small>
    </span>
  );
}
async function post<T>(path: string, data: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "X-Kiroku": "1", "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => ({}))).error ||
        "No se pudo completar la solicitud.",
    );
  return res.json();
}
export function Sharing({
  studies,
  visible,
  initial,
  manage,
}: {
  studies: Study[];
  visible: Study[];
  initial?: Study;
  manage: boolean;
}) {
  const [selected, select] = useState(initial ? [initial.id] : []),
    [minutes, duration] = useState("1440"),
    [result, created] = useState<{ link: string; expiresAt: string }>(),
    [message, notify] = useState(""),
    [busy, wait] = useState(false),
    [grants, load] = useState<Grant[]>(),
    [review, setReview] = useState(false);
  const chosen = studies.filter((s) => selected.includes(s.id));
  async function refresh() {
    try {
      load(await api<Grant[]>("/api/shares"));
    } catch {
      notify("No se pudieron consultar los enlaces.");
    }
  }
  useEffect(() => {
    if (manage) void refresh();
  }, [manage]);
  async function revoke(id: string) {
    try {
      await api("/api/shares/" + id, undefined, "DELETE");
      await refresh();
    } catch {
      notify("No se pudo revocar el enlace.");
    }
  }
  if (manage)
    return (
      <div className="sharing">
        {message && <p role="alert">{message}</p>}
        {!grants
          ? "Cargando…"
          : !grants.length
            ? "Todavía no compartiste estudios."
            : grants.map((g) => {
                const status = g.revokedAt
                  ? "Revocado"
                  : Date.parse(g.expiresAt) <= Date.now()
                    ? "Vencido"
                    : "Activo";
                return (
                  <section key={g.id}>
                    <div className="row">
                      <strong className="grow">
                        {status} · {date(g.expiresAt)}
                      </strong>
                      {status === "Activo" && (
                        <button onClick={() => revoke(g.id)}>Revocar</button>
                      )}
                    </div>
                    Última apertura del enlace ·{" "}
                    {g.lastAccessAt ? date(g.lastAccessAt) : "Sin aperturas"}
                    <details>
                      <summary>Estudios incluidos ({g.studies.length})</summary>
                      {g.studies.map((s) => (
                        <p key={s.id}>
                          <Description s={s} />
                        </p>
                      ))}
                    </details>
                  </section>
                );
              })}
      </div>
    );
  async function create() {
    wait(true);
    notify("");
    try {
      const data = await post<{ token: string; expiresAt: string }>(
        "/api/shares",
        {
          studies: chosen.map(({ id, version }) => ({ id, version })),
          all: chosen.length === studies.length,
          minutes: Number(minutes),
        },
      );
      created({
        link: location.origin + "/invitacion#" + data.token,
        expiresAt: data.expiresAt,
      });
    } catch (e) {
      notify((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (result)
    return (
      <div className="sharing">
        <strong>Vence el {date(result.expiresAt)}</strong>
        <p>
          Copiá el enlace ahora. Al cerrar solo podrás consultar su alcance o
          revocarlo desde Compartidos.
        </p>
        {location.hostname === "127.0.0.1" && (
          <p role="alert">Este enlace local solo funciona en este equipo.</p>
        )}
        <input
          readOnly
          aria-label="Enlace temporal"
          value={result.link}
          onFocus={(e) => e.target.select()}
        />
        <button
          className="primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(result.link);
              notify("Enlace copiado.");
            } catch {
              notify("Seleccioná el enlace y copialo manualmente.");
            }
          }}
        >
          Copiar enlace
        </button>
        <span role="status">{message}</span>
      </div>
    );
  return (
    <div className="sharing">
      {!review && (
        <div className="row wrap">
          <button onClick={() => select(studies.map((s) => s.id))}>
            Todo el historial ({studies.length})
          </button>
          {visible.length > 0 && visible.length < studies.length && (
            <button onClick={() => select(visible.map((s) => s.id))}>
              Resultados filtrados ({visible.length})
            </button>
          )}
          <button onClick={() => select([])}>Limpiar</button>
        </div>
      )}
      <strong>Estudios seleccionados ({chosen.length})</strong>
      <div className="choices">
        {(review ? chosen : studies).map((s) => (
          <label key={s.id}>
            {!review && (
              <input
                type="checkbox"
                checked={selected.includes(s.id)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...selected, s.id]
                      : selected.filter((id) => id !== s.id),
                  )
                }
              />
            )}
            <Description s={s} />
          </label>
        ))}
      </div>
      <label>
        Duración en minutos (máximo 365 días)
        <input
          type="number"
          min="1"
          max="525600"
          value={minutes}
          onChange={(e) => duration(e.target.value)}
        />
      </label>
      <div className="row wrap">
        {[
          [60, "1 hora"],
          [1440, "1 día"],
          [10080, "7 días"],
          [43200, "30 días"],
        ].map(([n, label]) => (
          <button
            key={n}
            aria-pressed={+minutes === n}
            onClick={() => duration(String(n))}
          >
            {label}
          </button>
        ))}
      </div>
      {review && (
        <p>
          Cualquier persona con el enlace podrá ver estos datos y guardar los
          originales, que pueden incluir información personal. No se agregarán
          estudios ni archivos futuros. Revocar el acceso no elimina las copias.
        </p>
      )}
      {message && <p role="alert">{message}</p>}
      <div className="row">
        {review && (
          <button disabled={busy} onClick={() => setReview(false)}>
            Volver
          </button>
        )}
        <button
          className="primary"
          disabled={
            busy ||
            !chosen.length ||
            !Number.isInteger(+minutes) ||
            +minutes < 1 ||
            +minutes > 525600
          }
          onClick={() => (review ? create() : setReview(true))}
        >
          {review ? "Generar enlace" : "Revisar selección"}
        </button>
      </div>
    </div>
  );
}
type Invitation = Pick<Grant, "id" | "studies" | "expiresAt"> & {
  until: number;
};
export function GuestView({ token }: { token: string }) {
  const [session, set] = useState<Invitation>(),
    [current, open] = useState<Study>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (!session) return;
    function end() {
      set(undefined);
      open(undefined);
      fail(
        "La sesión terminó. Volvé a abrir el enlace original si sigue vigente.",
      );
    }
    const timer = setTimeout(end, Math.max(0, session.until - Date.now()));
    const poll = setInterval(
      () => api("/guest/" + session.id).catch(end),
      30000,
    );
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [session]);
  async function redeem() {
    wait(true);
    try {
      set(await post<Invitation>("/guest", { token }));
    } catch {
      fail(
        "El enlace no está disponible. Puede haber vencido o sido revocado.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <main>
      <span className="brand">Kiroku</span>
      <h1>Estudios compartidos</h1>
      {!session ? (
        <section className="panel">
          {error && <p role="alert">{error}</p>}
          {token ? (
            <button disabled={busy} className="primary" onClick={redeem}>
              Abrir estudios
            </button>
          ) : (
            "Abrí el enlace completo que recibiste."
          )}
        </section>
      ) : (
        <>
          <p>
            El enlace vence el {date(session.expiresAt)}. Esta sesión se cierra
            a las {new Date(session.until).toLocaleTimeString("es-AR")}.
          </p>
          <div className="sharing">
            {session.studies.map((s) => (
              <button key={s.id} onClick={() => open(s)}>
                <Description s={s} />
              </button>
            ))}
          </div>
          {current && (
            <Modal
              detail
              title={current.type || "Estudio"}
              close={() => open(undefined)}
            >
              <Detail
                key={current.id}
                guest={session.id}
                s={current}
                all={session.studies}
                visible={session.studies}
                close={() => open(undefined)}
                refresh={async () => {}}
                open={open}
              />
            </Modal>
          )}
        </>
      )}
    </main>
  );
}
