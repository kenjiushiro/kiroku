import React, { useRef, useState } from "react";
import { UploadCloud, X } from "lucide-react";
import {
  empty,
  zipChunk,
  zipLimit,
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
  const [dicom, setDicom] = useState(false);
  const [progress, setProgress] = useState("");
  const bigZip = zip && files[0].size > 12 * 1024 * 1024;
  const scanZip = zip && (dicom || !!s || bigZip);
  async function add(next: File[]) {
    if (!next.length || busy) return;
    message("");
    const batch = files.concat(next);
    if (batch.some((f) => /\.zip$/i.test(f.name))) {
      if (batch.length !== 1)
        return message(
          "Importá un ZIP por separado. Podés incluir el informe dentro del ZIP DICOM.",
        );
      if (!batch[0].size || batch[0].size > zipLimit)
        return message("El ZIP DICOM debe pesar hasta 512 MiB.");
      setDicom(!!s || batch[0].size > 12 * 1024 * 1024);
    } else if (batch.some((f) => f.size > 12 * 1024 * 1024) || batch.length > 8)
      return message("Máximo 8 documentos de hasta 12 MiB cada uno.");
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
    const data = JSON.stringify({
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
    });
    try {
      if (scanZip) {
        const file = files[0],
          id = crypto.randomUUID();
        for (let offset = 0; offset < file.size; offset += zipChunk) {
          const end = Math.min(offset + zipChunk, file.size);
          setProgress(
            end === file.size
              ? "Enviando última parte y verificando…"
              : "Subiendo ZIP · " +
                  Math.floor((offset / file.size) * 100) +
                  " %",
          );
          const part = new FormData();
          part.append("data", data);
          part.append("chunk", file.slice(offset, end), "part");
          const result = await api<Study[] | { received: number }>(
            `/api/studies/dicom-zip/${id}/${offset}/${file.size}`,
            part,
          );
          if (Array.isArray(result) && end === file.size) {
            done(result);
            return;
          }
          if (
            Array.isArray(result) ||
            result.received !== end ||
            end === file.size
          )
            throw Error("No se pudo confirmar la carga.");
        }
        return;
      }
      if (!zip) body.append("data", data);
      done(await api<Study[]>("/api/studies", body));
    } catch (e) {
      message((e as Error).message);
    } finally {
      setProgress("");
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
          : "Para una resonancia, subí un ZIP con los cortes DICOM y el informe. Para varios estudios, usá un ZIP con inventario."}
      </p>
      <input
        type="file"
        hidden
        multiple
        ref={input}
        accept=".pdf,.jpg,.jpeg,.png,.zip"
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
          ZIP DICOM hasta 512 MiB · PDF, JPG y PNG hasta 12 MiB cada uno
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
      {zip && !s && !bigZip && (
        <label>
          Contenido del ZIP
          <select
            disabled={busy}
            value={dicom ? "dicom" : "inventory"}
            onChange={(e) => setDicom(e.target.value === "dicom")}
          >
            <option value="inventory">
              Inventario de estudios (hasta 12 MiB)
            </option>
            <option value="dicom">Resonancia con cortes DICOM</option>
          </select>
        </label>
      )}
      {scanZip && (
        <p>
          Una resonancia por ZIP · Hasta 512 MiB descomprimidos y 1500 archivos.
          Incluí sólo DICOM e informes PDF o imágenes.
        </p>
      )}
      {(!zip || scanZip) && (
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
          ? progress || "Procesando…"
          : scanZip
            ? "Importar ZIP DICOM"
            : zip
              ? "Importar inventario"
              : s
                ? "Guardar cambios"
                : "Guardar estudio"}
      </button>
    </form>
  );
}
