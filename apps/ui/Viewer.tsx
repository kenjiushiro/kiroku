import React, { useEffect, useState, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  FolderOpen,
  Trash2,
  FolderInput,
} from "lucide-react";
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { labels, fields, normalize, type Meta, type Study } from "../shared";
import type { SavedSeries } from "../shared";
import { api, url, format, region } from "./api";
GlobalWorkerOptions.workerSrc = worker;
const load = (source: Uint8Array | string) =>
  getDocument({
    ...(typeof source === "string" ? { url: source } : { data: source }),
    isEvalSupported: false,
    stopAtErrors: true,
    maxImageSize: 24000000,
  });
export async function extract(file: File) {
  const task = load(new Uint8Array(await file.arrayBuffer()));
  try {
    const doc = await task.promise;
    const data = await (await doc.getPage(1)).getTextContent();
    const text = data.items.map((i) => ("str" in i ? i.str : "")).join(" ");
    const date = text.match(
      /\bFecha(?: del estudio)?\s*:\s*(\d{4}-\d\d-\d\d)\b/i,
    )?.[1];
    const meta: Partial<Meta> = {};
    if (date && !isNaN(Date.parse(date))) meta.date = date;
    for (const item of data.items)
      if ("str" in item) {
        const pair = item.str.match(
          /^(Institución|Tipo de estudio|Especialidad|Profesional|Región)\s*:\s*(.{2,100})$/i,
        );
        if (pair) {
          const mapping: Record<
            string,
            "institution" | "type" | "specialty" | "physician" | "region"
          > = {
            institucion: "institution",
            "tipo de estudio": "type",
            especialidad: "specialty",
            profesional: "physician",
            region: "region",
          };
          const key = mapping[normalize(pair[1])];
          if (key) meta[key] = pair[2];
        }
      }
    return meta;
  } finally {
    await task.destroy();
  }
}
function Preview({ src, pdf }: { src: string; pdf: boolean }) {
  const [doc, setDoc] = useState<PDFDocumentProxy>(),
    [page, setPage] = useState(1),
    [zoom, setZoom] = useState(1),
    [error, setError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!pdf) return;
    const task = load(src);
    let active = true;
    task.promise
      .then((d) => {
        if (active) setDoc(d);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
      void task.destroy();
    };
  }, [src, pdf]);
  useEffect(() => {
    if (!doc) return;
    let off = false,
      cancel = () => {};
    doc
      .getPage(page)
      .then(async (p) => {
        if (off) return;
        const el = canvas.current!,
          base = p.getViewport({ scale: 1 });
        const viewport = p.getViewport({
          scale: Math.min(1400 / base.width, 2400 / base.height),
        });
        el.width = viewport.width;
        el.height = viewport.height;
        const job = p.render({ canvas: el, viewport });
        cancel = () => job.cancel();
        await job.promise;
      })
      .catch(() => {
        if (!off) setError(true);
      });
    return () => {
      off = true;
      cancel();
    };
  }, [doc, page]);
  return (
    <div className="viewer">
      <div className="row controls">
        {doc && (
          <>
            <button
              aria-label="Página anterior"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </button>
            {page} / {doc.numPages}
            <button
              aria-label="Página siguiente"
              disabled={page === doc.numPages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
        <span className="grow" />
        <button
          aria-label="Alejar"
          disabled={zoom <= 1}
          onClick={() => setZoom(zoom - 0.25)}
        >
          <Minus />
        </button>
        {zoom * 100}%
        <button
          aria-label="Acercar"
          disabled={zoom >= 3}
          onClick={() => setZoom(zoom + 0.25)}
        >
          <Plus />
        </button>
      </div>
      <div className="surface">
        {error ? (
          "No se pudo abrir el archivo."
        ) : pdf ? (
          <canvas style={{ width: zoom * 100 + "%" }} ref={canvas} />
        ) : (
          <img
            alt="Captura del estudio"
            style={{ width: zoom * 100 + "%" }}
            src={src}
          />
        )}
      </div>
    </div>
  );
}
const Stack = React.lazy(() =>
  import("./Stack").catch(() => ({
    default: () => (
      <p role="alert">
        No se pudo iniciar Cornerstone. Recargá Kiroku y volvé a abrir la
        carpeta.
      </p>
    ),
  })),
);
type Folder = Awaited<ReturnType<typeof import("./dicom").scan>>;
export function Detail({
  s,
  all,
  refresh,
  edit,
  open,
}: {
  s: Study;
  all: Study[];
  refresh: () => Promise<void>;
  edit: () => void;
  open: (s: Study) => void;
}) {
  const [idx, setIdx] = useState(!s.files.length && s.seriesCount ? -2 : 0),
    f = s.files[idx];
  const revision = useRef(0);
  const picker = useRef<HTMLInputElement>(null),
    pending = useRef<AbortController | null>(null);
  const [folder, setFolder] = useState<Folder>(),
    [series, selectSeries] = useState(0),
    [progress, setProgress] = useState(""),
    [error, setError] = useState("");
  useEffect(() => () => pending.current?.abort(), []);
  async function read(files: File[]) {
    if (!files.length) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    setReceipt("");
    setProgress("Leyendo la carpeta…");
    try {
      const { scan } = await import("./dicom");
      const result = await scan(files, controller.signal, (n) =>
        setProgress("Leyendo " + n + " de " + files.length + " archivos…"),
      );
      if (controller.signal.aborted) return;
      revision.current++;
      setFolder(result);
      selectSeries(0);
      setIdx(-1);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error ? e.message : "No se pudo abrir la carpeta.",
        );
    } finally {
      if (!controller.signal.aborted) setProgress("");
    }
  }
  const [saved, setSaved] = useState<SavedSeries[]>([]);
  const loadingManifest = useRef(true);
  const [receipt, setReceipt] = useState("");
  const endpoint = "/api/studies/" + s.id + "/dicom";
  useEffect(() => {
    let current = true;
    api<SavedSeries[]>(endpoint)
      .then((data) => {
        if (current && loadingManifest.current) setSaved(data);
      })
      .catch(() => {
        if (current) setError("No se pudieron consultar las series guardadas.");
      });
    return () => {
      current = false;
    };
  }, [endpoint]);
  async function persist() {
    if (!folder || progress) return;
    setError("");
    setReceipt("");
    setProgress("Guardando " + folder.count + " imágenes…");
    const body = new FormData();
    for (const group of folder.series)
      for (const slice of group.slices)
        body.append("files", slice.file, "slice.dcm");
    try {
      const result = await api<{
        series: SavedSeries[];
        added: number;
        duplicates: number;
      }>(endpoint, body);
      loadingManifest.current = false;
      setSaved(result.series);
      setIdx(-2);
      selectSeries(0);
      setFolder(undefined);
      setReceipt(
        result.added
          ? result.added + " imágenes guardadas en este estudio."
          : "Las imágenes ya estaban guardadas.",
      );
      await refresh().catch(() =>
        setError("Recargá el historial para actualizar el contador."),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress("");
    }
  }
  const [moving, setMoving] = useState("");
  const [destination, setDestination] = useState("");
  const target = all.find((r) => r.id === destination && r.id !== s.id);
  const describe = (study: Study) =>
    [study.type, region(study), format(study.date), study.institution]
      .filter(Boolean)
      .join(" · ");
  async function changeFile(to?: Study) {
    if (!f || progress) return;
    const question = to
      ? `¿Mover «${f.name}» a ${describe(to)}?`
      : `¿Eliminar definitivamente «${f.name}» de ${describe(s)}? Se conservarán el estudio, los demás adjuntos y las series DICOM.`;
    if (!window.confirm(question)) return;
    setProgress(to ? "Moviendo adjunto…" : "Eliminando adjunto…");
    setError("");
    setReceipt("");
    try {
      const path = url(s, f) + "/" + s.version;
      const result = await api<{ warning?: string }>(
        to ? path + "/move/" + to.id + "/" + to.version : path,
        undefined,
        to ? "POST" : "DELETE",
      );
      setMoving("");
      setDestination("");
      setReceipt(
        to ? "Adjunto movido a " + describe(to) : "Adjunto eliminado.",
      );
      if (result.warning) setError(result.warning);
      selectSeries(0);
      setIdx(s.files.length === 1 && s.seriesCount ? -2 : 0);
      await refresh().catch(() =>
        setError("El cambio se guardó. Recargá el historial para verlo."),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress("");
    }
  }
  const viewing = idx === -2 ? saved : idx === -1 ? folder?.series : undefined;
  const related = all.filter(
    (r) =>
      r.id !== s.id &&
      s.region &&
      normalize(s.region) === normalize(r.region ?? "") &&
      (!s.date || (r.date && r.date < s.date)),
  );
  return (
    <>
      <div className="row wrap">
        <p className="grow">
          {format(s.date)} · {region(s) || s.category}
        </p>
        <button onClick={edit}>Editar o adjuntar</button>
      </div>
      <input
        hidden
        ref={(el) => {
          picker.current = el;
          el?.setAttribute("webkitdirectory", "");
        }}
        type="file"
        multiple
        aria-label="Carpeta DICOM"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          void read(files);
        }}
      />
      <div className="dicom-open">
        <button onClick={() => picker.current?.click()} disabled={!!progress}>
          <FolderOpen />
          {folder ? "Cambiar carpeta DICOM" : "Abrir carpeta DICOM"}
        </button>
        <small>
          {progress ||
            "Vista previa local. Solo se importa al pulsar Guardar series. Usá datos sintéticos en la demo."}
        </small>
      </div>
      {error && <p role="alert">{error}</p>}
      {receipt && (
        <p className="dicom-receipt" role="status">
          {receipt}
        </p>
      )}
      <div className="row scroll">
        {saved.length > 0 && (
          <button
            className={idx === -2 ? "active" : ""}
            onClick={() => {
              selectSeries(0);
              setIdx(-2);
            }}
          >
            DICOM guardado · {saved.length}{" "}
            {saved.length === 1 ? "serie" : "series"}
          </button>
        )}
        {folder && (
          <button
            className={idx === -1 ? "active" : ""}
            onClick={() => {
              selectSeries(0);
              setIdx(-1);
            }}
          >
            DICOM · {folder.series.length} series
          </button>
        )}
        {s.files.map((a, i) => (
          <button
            key={a.id}
            className={i === idx ? "active" : ""}
            onClick={() => setIdx(i)}
          >
            {a.name}
          </button>
        ))}
      </div>
      {f && (
        <div className="row wrap attachment-actions">
          {moving === f.id ? (
            <>
              <select
                className="grow"
                aria-label="Estudio de destino"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
              >
                <option value="">Elegí el estudio de destino</option>
                {all
                  .filter((r) => r.id !== s.id)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {describe(r)}
                    </option>
                  ))}
              </select>
              <button disabled={!!progress} onClick={() => setMoving("")}>
                Cancelar
              </button>
              <button
                className="primary"
                disabled={!target || !!progress}
                onClick={() => changeFile(target)}
              >
                Mover
              </button>
            </>
          ) : (
            <>
              {all.length > 1 && (
                <button
                  disabled={!!progress}
                  onClick={() => {
                    setMoving(f.id);
                    setDestination("");
                  }}
                >
                  <FolderInput />
                  Mover a otro estudio
                </button>
              )}
              <button
                className="remove-file"
                disabled={!!progress}
                onClick={() => changeFile()}
              >
                <Trash2 />
                Eliminar adjunto
              </button>
            </>
          )}
        </div>
      )}
      {viewing?.[series] ? (
        <section className="dicom-panel">
          {idx === -1 && folder && (
            <div className="dicom-save">
              <div>
                <strong>Vista previa · {folder.count} imágenes</strong>
                <small>
                  Confirmá que corresponden a {s.type || "este estudio"} (
                  {format(s.date)}). Se guardarán los originales en Kiroku.
                  {folder.skipped > 0 &&
                    " Se omitirán " + folder.skipped + " archivos."}
                </small>
              </div>
              <button
                className="primary"
                disabled={!!progress}
                onClick={persist}
              >
                Guardar series
              </button>
            </div>
          )}
          <div className="row wrap">
            <select
              aria-label="Serie DICOM"
              value={series}
              onChange={(e) => selectSeries(+e.target.value)}
            >
              {viewing.map((g, i) => (
                <option key={i} value={i}>
                  Serie {g.number}
                  {g.description ? " · " + g.description : ""} ·{" "}
                  {g.slices.length} cortes
                </option>
              ))}
            </select>
            {idx === -1 && (
              <button
                disabled={!!progress}
                onClick={() => {
                  setFolder(undefined);
                  setIdx(0);
                  setError("");
                }}
              >
                Cerrar carpeta
              </button>
            )}
          </div>
          <React.Suspense fallback={<p>Preparando el visor…</p>}>
            <Stack
              key={revision.current + "-" + idx + "-" + series}
              studyId={s.id}
              series={viewing[series]}
            />
          </React.Suspense>
          <small>
            {viewing.reduce((n, g) => n + g.slices.length, 0)} imágenes. Usá la
            rueda o deslizá para recorrer cortes. Con zoom, arrastrá para mover.
            Sin uso diagnóstico.
          </small>
        </section>
      ) : f ? (
        <Preview
          key={f.id}
          src={url(s, f)}
          pdf={f.mime === "application/pdf"}
        />
      ) : (
        <p>{idx === -2 ? "Cargando series…" : "Sin archivos"}</p>
      )}
      <h3>Información del estudio</h3>
      <div className="grid">
        {fields.map((k) => (
          <div key={k}>
            <small>
              {labels[k]} · {s.sources[k] ?? "Sin dato"}
            </small>
            <div>{String(s[k] ?? "") || "—"}</div>
          </div>
        ))}
      </div>
      {!!related.length && (
        <>
          <h3>
            {s.date ? "Estudios anteriores" : "Relacionados"} · {s.region}
          </h3>
          {related.map((r) => (
            <button className="related" key={r.id} onClick={() => open(r)}>
              {r.type} · {format(r.date)} <ChevronRight />
            </button>
          ))}
        </>
      )}
    </>
  );
}
