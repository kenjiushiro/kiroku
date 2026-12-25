import React, { useEffect, useState } from "react";
import { Plug } from "lucide-react";
import { agentScopes, type AgentScope } from "../shared";
import { api } from "./api";
import { Modal } from "./Modal";
const labels: Record<AgentScope, string> = {
  "studies:read": "Consultar el catálogo de estudios",
  "documents:read": "Leer y buscar en informes completos",
  "results:read": "Consultar resultados de laboratorio",
  "studies:write": "Crear y editar estudios",
  "documents:write": "Agregar adjuntos",
};
type Grant = {
  id: string;
  name: string;
  scopes: AgentScope[];
  expiresAt: string;
  requests: number;
  lastUsedAt: string | null;
};
const path = "/api/agents";
export function Agents() {
  const [open, show] = useState(false);
  return (
    <>
      <button
        title="Conectar agente"
        aria-label="Conectar agente"
        onClick={() => show(true)}
      >
        <Plug />
      </button>
      {open && (
        <Modal title="Agentes conectados" close={() => show(false)}>
          <Connections />
        </Modal>
      )}
    </>
  );
}
function Connections() {
  const [grants, set] = useState<Grant[]>([]),
    [secret, reveal] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function refresh() {
    set(await api<Grant[]>(path));
  }
  useEffect(() => {
    refresh().catch(() => fail("No se pudieron consultar las conexiones."));
  }, []);
  async function run(action: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await action();
      await refresh();
    } catch {
      fail(
        "No se pudo confirmar la operación. Revisá las conexiones antes de repetirla.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="agents">
      <p>
        Servidor MCP · <code>{location.origin}/mcp</code>
      </p>
      {grants.map((g) => (
        <section key={g.id}>
          <div className="row">
            <strong className="grow">{g.name}</strong>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api(path + "/" + g.id, undefined, "DELETE");
                  reveal("");
                })
              }
            >
              Revocar
            </button>
          </div>
          <small>
            {g.scopes.map((s) => labels[s]).join(" · ")}
            <br />
            Vence el {new Date(g.expiresAt).toLocaleDateString("es-AR")} ·{" "}
            {g.requests} solicitudes{" "}
            {g.lastUsedAt &&
              " · Última el " + new Date(g.lastUsedAt).toLocaleString("es-AR")}
          </small>
        </section>
      ))}
      {secret ? (
        <section>
          <strong>Copiá la credencial ahora</strong>
          <p>
            Usala como encabezado Authorization. No vuelvas a compartirla. Al
            cerrar esta ventana se oculta.
          </p>
          <code>Bearer {secret}</code>
          <button onClick={() => reveal("")}>Listo</button>
        </section>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            if (!data.has("scope")) return fail("Elegí al menos un permiso.");
            run(async () => {
              const res = await fetch(path, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "X-Kiroku": "1",
                },
                body: JSON.stringify({
                  name: data.get("name"),
                  days: Number(data.get("days")),
                  scopes: data.getAll("scope"),
                }),
              });
              if (!res.ok) throw Error();
              reveal((await res.json()).token);
            });
          }}
        >
          <h3>Nueva conexión</h3>
          <label>
            Nombre del agente
            <input name="name" required maxLength={60} />
          </label>
          <label>
            Duración
            <select name="days" defaultValue="30">
              {[1, 7, 30, 90, 365].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "día" : "días"}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Permisos sobre todo tu historial</legend>
            {agentScopes.map((s) => (
              <label key={s}>
                <input type="checkbox" value={s} name="scope" />
                {labels[s]}
              </label>
            ))}
          </fieldset>
          <p>
            Los datos que lea el agente pueden quedar en su historial y enviarse
            a su proveedor de IA.
          </p>
          <button className="primary" disabled={busy}>
            Crear credencial
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
