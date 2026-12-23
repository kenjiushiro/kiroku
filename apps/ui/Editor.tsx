import React, { useRef, useState } from "react";
import { UploadCloud, X } from "lucide-react";
import {
  empty,
  fields,
  labels,
  categories,
  sides,
  type Study,
  type Meta,
  type Field,
} from "../shared";
import { api } from "./api";
import { extract } from "./Viewer";
export function Editor({
  s,
  done,
  demo,
}: {
  demo: boolean;
  s?: Study;
  done: (s: Study[]) => void;
}) {
  const [meta, set] = useState<Meta>(
    s ? (Object.fromEntries(fields.map((k) => [k, s[k]])) as Meta) : empty,
  );
  const [files, attach] = useState<File[]>([]),
    [busy, wait] = useState(false),
    [error, message] = useState("");
  const [verified, verify] = useState<Field[]>([]),
    [auto, mark] = useState<Field[]>([]),
    input = useRef<HTMLInputElement>(null);
  const [tags, setTags] = useState(meta.tags.join(", "));
  const zip = files.some((f) => /\.zip$/i.test(f.name));
  async function add(next: File[]) {
    if (!next.length || busy) return;
    message("");
    const batch = files.concat(next);
    if (batch.some((f) => f.size > 12 * 1024 * 1024) || batch.length > 8)
      return message("Máximo 8 archivos de hasta 12 MiB cada uno.");
    if (batch.some((f) => /\.zip$/i.test(f.name)) && (batch.length > 1 || s))
      return message("Importá un ZIP por separado en un estudio nuevo.");
    attach(batch);
    if (!s && !files.length && /\.pdf$/i.test(next[0].name)) {
      wait(true);
      try {
        const values = await extract(next[0]);
        const keys = fields.filter((k) => !meta[k] && values[k]);
        set({
          ...meta,
          ...Object.fromEntries(keys.map((k) => [k, values[k]])),
        });
        mark(keys);
      } catch {
        message("No se pudo extraer texto. Revisá el PDF.");
      } finally {
        wait(false);
      }
    }
  }
  async function submit() {
    wait(true);
    message("");
    const body = new FormData();
    for (const f of files) body.append("files", f);
    if (!zip)
      body.append(
        "data",
        JSON.stringify({
          id: s?.id,
          version: s?.version,
          meta: {
            ...meta,
            tags: tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
          },
          verified,
          extracted: auto,
        }),
      );
    try {
      done(await api<Study[]>("/api/studies", body));
    } catch (e) {
      message((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p>
        {demo && "Usá únicamente archivos sintéticos. "}
        {s
          ? "Los adjuntos se agregan a los existentes."
          : "Los archivos sueltos forman un estudio. Para varios, usá un ZIP con inventario."}
      </p>
      <input
        type="file"
        hidden
        multiple
        ref={input}
        accept={s ? ".pdf,.jpg,.jpeg,.png" : ".pdf,.jpg,.jpeg,.png,.zip"}
        onChange={(e) => {
          void add(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className="drop"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void add(Array.from(e.dataTransfer.files));
        }}
      >
        <UploadCloud /> Elegí archivos o arrastralos acá
        <small>
          PDF, JPG, PNG {s ? "" : "o ZIP"} · Hasta 12 MiB por archivo
        </small>
      </button>
      {files.map((f, i) => (
        <div key={i} className="row">
          <span className="grow">{f.name}</span>
          <button
            type="button"
            disabled={busy}
            aria-label="Quitar"
            onClick={() => {
              attach(files.filter((_, j) => i !== j));
              if (!i) {
                set({
                  ...meta,
                  ...Object.fromEntries(auto.map((k) => [k, null])),
                });
                mark([]);
              }
            }}
          >
            <X />
          </button>
        </div>
      ))}
      {!zip && (
        <>
          <div className="grid">
            {fields.map((k) => {
              const options =
                k === "category" ? categories : k === "side" ? sides : null;
              const change = (v: string) => {
                set({ ...meta, [k]: v || null });
                mark(auto.filter((a) => a !== k));
                verify(verified.filter((a) => a !== k));
              };
              return (
                <label key={k}>
                  {labels[k]} {auto.includes(k) && <small>· Extraído</small>}
                  {options ? (
                    <select
                      disabled={busy}
                      value={String(meta[k] ?? "")}
                      onChange={(e) => change(e.target.value)}
                    >
                      <option value="">Sin indicar</option>
                      {options.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      disabled={busy}
                      type={k === "date" ? "date" : "text"}
                      value={k === "tags" ? tags : String(meta[k] ?? "")}
                      maxLength={k === "tags" ? 400 : 140}
                      placeholder={
                        k === "tags" ? "Separadas por comas" : "Sin indicar"
                      }
                      onChange={(e) => {
                        if (k === "tags") {
                          setTags(e.target.value);
                          verify(verified.filter((a) => a !== k));
                        } else change(e.target.value);
                      }}
                    />
                  )}
                </label>
              );
            })}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={verified.length === fields.length}
              onChange={(e) => verify(e.target.checked ? fields : [])}
            />{" "}
            Verifiqué los datos completados
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        disabled={busy || (!s && !files.length && !meta.type)}
        className="primary save"
      >
        {busy
          ? "Procesando…"
          : zip
            ? "Importar inventario"
            : s
              ? "Guardar cambios"
              : "Guardar estudio"}
      </button>
    </form>
  );
}
