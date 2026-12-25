import React, { useEffect, useState, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  FolderOpen,
  Trash2,
  FolderInput,
  Activity,
  CalendarDays,
  Layers,
  Image,
  FileText,
  Check,
  Pencil,
  Share2,
  X,
  Maximize,
  Minimize,
  PanelLeft,
  Ellipsis,
  Scan,
  ScanLine,
  FlaskConical,
} from "lucide-react";
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
} from "pdfjs-dist";
import worker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { StudyDownloads, type Counts } from "./preload";
import { labels, fields, normalize, type Meta, type Study } from "../shared";
import type { SavedSeries } from "../shared";
import { api, url, format, region } from "./api";
GlobalWorkerOptions.workerSrc = worker;
const load = (source: Uint8Array) =>
  getDocument({
    data: source,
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
function Preview({
  src,
  pdf,
  toolbar,
  actions,
}: {
  src: string;
  pdf: boolean;
  toolbar: React.ReactNode;
  actions: React.ReactNode;
}) {
  const [doc, setDoc] = useState<PDFDocumentProxy>(),
    [page, setPage] = useState(1),
    [zoom, setZoom] = useState(1),
    [error, setError] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!pdf) return;
    const controller = new AbortController();
    const { signal } = controller;
    let task: ReturnType<typeof load> | undefined;
    async function openPdf() {
      try {
        const response = await fetch(src, { signal });
        if (!response.ok) throw Error();
        const data = new Uint8Array(await response.arrayBuffer());
        if (signal.aborted) return;
        task = load(data);
        const result = await task.promise;
        if (!signal.aborted) setDoc(result);
      } catch {
        if (!signal.aborted) setError(true);
      }
    }
    const opened = openPdf();
    return () => {
      controller.abort();
      void opened.then(() => task?.destroy());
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
        {toolbar}
        <span className="grow" />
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
        <button
          aria-label="Alejar"
          disabled={zoom <= 0.5}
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
        <button aria-label="Ajustar a la vista" onClick={() => setZoom(1)}>
          <Scan />
        </button>
        {actions}
      </div>
      <div className="surface" key={page}>
        {error ? (
          "No se pudo abrir el archivo."
        ) : pdf && !doc ? (
          "Abriendo PDF…"
        ) : pdf ? (
          <canvas
            style={{ width: zoom * 100 + "%", maxWidth: zoom * 900 + "px" }}
            ref={canvas}
          />
        ) : (
          <img
            alt="Captura del estudio"
            style={{
              width: zoom * 100 + "%",
              height: zoom * 100 + "%",
              objectFit: "contain",
            }}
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
  close,
  visible,
  refresh,
  edit,
  guest,
  share,
  open,
}: {
  s: Study;
  all: Study[];
  visible: Study[];
  close: () => void;
  refresh: () => Promise<void>;
  edit?: () => void;
  guest?: string;
  share?: () => void;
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
  const [counts, setCounts] = useState<Counts>(),
    [retry, setRetry] = useState(0);
  const [collapsed, collapse] = useState(false),
    [full, expand] = useState<boolean>();
  const loadingManifest = useRef(true);
  const [receipt, setReceipt] = useState("");
  const base = (guest ? "/guest/" + guest + "/" : "/api/studies/") + s.id;
  const endpoint = base + "/dicom";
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
  const downloads = React.useMemo(
    () => new StudyDownloads(endpoint, saved, setCounts),
    [endpoint, saved],
  );
  useEffect(() => () => downloads.close(), [downloads]);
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
      setCounts(undefined);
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
    collapse(false);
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

  const position = visible.findIndex((row) => row.id === s.id);
  const wide = full ?? !!viewing;
  const toggle = (
    <button
      className="panel-toggle"
      title={collapsed ? "Mostrar detalles" : "Ocultar detalles"}
      aria-expanded={!collapsed}
      onClick={() => collapse(!collapsed)}
    >
      <PanelLeft />
    </button>
  );
  const choose = (index: number) => {
    setMoving("");
    setDestination("");
    setIdx(index);
    if (index < 0 && index !== idx)
      selectSeries(index === -2 ? downloads.activeSeries : 0);
  };
  const attachment = (
    index: number,
    name: string,
    description: string,
    Icon: typeof Layers,
  ) => (
    <button
      key={index}
      aria-label={name}
      aria-pressed={idx === index}
      className="study-file"
      onClick={() => choose(index)}
    >
      <span
        className={
          Icon === FileText
            ? "file-pdf"
            : index < 0
              ? "file-scan"
              : "file-photo"
        }
      >
        <Icon />
      </span>
      <span className="grow">
        {name}
        <small>{description}</small>
      </span>
      {idx === index && <Check />}
    </button>
  );
  return (
    <div
      className={
        "study-layout" + (wide ? " wide" : "") + (collapsed ? " collapsed" : "")
      }
    >
      <div className="study-head row">
        <span className="brand">
          <span>
            <Activity size={24} />
          </span>
          Kiroku
        </span>
        <button className="back-list" onClick={close}>
          Estudios
        </button>
        <span className="head-name grow">
          <span className="head-desktop">
            {collapsed
              ? (s.type || "Estudio") + " · " + format(s.date)
              : "Detalle del estudio"}
          </span>
          <span className="head-mobile">{s.type || "Estudio"}</span>
        </span>
        <button
          aria-label="Estudio anterior"
          disabled={!!progress || position <= 0}
          onClick={() => open(visible[position - 1])}
        >
          <ChevronLeft />
        </button>
        <button
          aria-label="Estudio siguiente"
          disabled={
            !!progress || position < 0 || position >= visible.length - 1
          }
          onClick={() => open(visible[position + 1])}
        >
          <ChevronRight />
        </button>
        {share && (
          <button
            onClick={share}
            disabled={!!progress}
            aria-label="Compartir"
            title="Compartir"
          >
            <Share2 />
          </button>
        )}
        {edit && (
          <button
            aria-label="Editar o adjuntar"
            className="primary"
            disabled={!!progress}
            onClick={edit}
          >
            <Pencil />
            <span>Editar o adjuntar</span>
          </button>
        )}
        <button
          className="expand-study"
          aria-label={wide ? "Restaurar tamaño" : "Ampliar estudio"}
          onClick={() => expand(!wide)}
        >
          {wide ? <Minimize /> : <Maximize />}
        </button>
        <button onClick={close} aria-label="Cerrar">
          <X />
        </button>
      </div>
      <div className="study-content">
        <aside className="study-sidebar">
          <div className="badge">
            {s.category === "Laboratorio" ? <FlaskConical /> : <ScanLine />}
            {s.category || "Estudio"}
          </div>
          <h2 title={s.sources.type}>{s.type || "Sin tipo"}</h2>
          <div className="study-date row" title={s.sources.date}>
            <CalendarDays />
            {format(s.date)}
          </div>
          <section>
            <h3>Detalles</h3>
            {fields.map(
              (k) =>
                k !== "type" &&
                k !== "date" &&
                k !== "category" &&
                k !== "tags" &&
                s[k] &&
                s[k] !== "No aplica" && (
                  <div className="study-field" key={k} title={s.sources[k]}>
                    <span>{k === "region" ? "Región" : labels[k]}</span>
                    {s[k]}
                  </div>
                ),
            )}
            <div className="row wrap study-tags">
              {s.tags.map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
            <details className="sources">
              <summary>Procedencia de los datos</summary>
              {fields.map((k) => (
                <small key={k}>
                  {labels[k]} · {s.sources[k] ?? "Sin dato"}
                </small>
              ))}
            </details>
          </section>
          <section>
            <h3>
              Archivos{" "}
              <small>
                {s.files.length + Number(!!saved.length) + Number(!!folder)}
              </small>
            </h3>
            {!!saved.length &&
              attachment(
                -2,
                "DICOM guardado · " +
                  saved.length +
                  (saved.length === 1 ? " serie" : " series"),
                saved.reduce((a, g) => a + g.slices.length, 0) + " cortes",
                Layers,
              )}
            {folder &&
              attachment(
                -1,
                "DICOM · " + folder.series.length + " series",
                "Vista previa local",
                Layers,
              )}
            {s.files.map((a, i) =>
              attachment(
                i,
                a.name,
                (a.mime.split("/")[1]?.toUpperCase() || "Archivo") +
                  " · " +
                  Math.ceil(a.bytes / 1024).toLocaleString("es-AR") +
                  " KB",
                a.mime === "application/pdf" ? FileText : Image,
              ),
            )}
          </section>
          {!guest && (
            <>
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
                <button
                  onClick={() => picker.current?.click()}
                  disabled={!!progress}
                >
                  <FolderOpen />
                  {folder ? "Cambiar carpeta DICOM" : "Abrir carpeta DICOM"}
                </button>
                <small>
                  {progress ||
                    "Vista previa local. Solo se importa al pulsar Guardar series. Usá datos sintéticos en la demo."}
                </small>
              </div>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          {receipt && (
            <p className="dicom-receipt" role="status">
              {receipt}
            </p>
          )}

          {!!related.length && (
            <section>
              <h3>
                {s.date ? "Estudios anteriores" : "Relacionados"} · {s.region}
              </h3>
              {related.map((r) => (
                <button
                  key={r.id}
                  className="related"
                  disabled={!!progress}
                  onClick={() => open(r)}
                >
                  <span className="grow">
                    {r.type}
                    <small>
                      {format(r.date)} · {r.institution}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </section>
          )}
        </aside>
        <div className="study-pane">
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

              <div className="row series-bar">
                {toggle}
                <select
                  aria-label="Serie DICOM"
                  value={series}
                  onChange={(e) => {
                    if (idx === -2) downloads.activeSeries = +e.target.value;
                    selectSeries(+e.target.value);
                  }}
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
                      setIdx(!s.files.length && saved.length ? -2 : 0);
                      selectSeries(0);
                      setError("");
                    }}
                  >
                    Cerrar carpeta
                  </button>
                )}

                {idx === -2 && counts && (
                  <div className="download-state" role="status">
                    {counts.ready === counts.total ? (
                      <>
                        <Check /> {counts.total} cortes listos
                      </>
                    ) : (
                      <>
                        {" "}
                        {counts.ready} / {counts.total} cortes{" "}
                        {counts.failed > 0 && (
                          <button
                            onClick={() => {
                              downloads.retry();
                              setRetry((x) => x + 1);
                            }}
                          >
                            Reintentar ({counts.failed})
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
              <React.Suspense fallback={<p>Preparando el visor…</p>}>
                <Stack
                  key={revision.current + "-" + idx + "-" + series}
                  downloads={idx === -2 ? downloads : undefined}
                  retry={retry}
                  series={viewing[series]}
                />
              </React.Suspense>
              <small className="study-hint">
                Usá la rueda o deslizá para recorrer cortes. Con zoom, arrastrá
                para mover. Sin uso diagnóstico.
              </small>
            </section>
          ) : f ? (
            <Preview
              key={f.id}
              src={base + "/files/" + f.id}
              pdf={f.mime === "application/pdf"}
              toolbar={
                <>
                  {toggle}
                  <strong>{f.name}</strong>
                </>
              }
              actions={
                guest ? (
                  <a href={base + "/files/" + f.id} download={f.name}>
                    Descargar
                  </a>
                ) : (
                  <div
                    className={
                      "row wrap attachment-actions" +
                      (moving === f.id ? " moving" : "")
                    }
                  >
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
                        <button
                          disabled={!!progress}
                          onClick={() => setMoving("")}
                        >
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
                      <details key={f.id}>
                        <summary aria-label="Opciones del archivo">
                          <Ellipsis />
                        </summary>
                        <div className="file-menu">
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
                        </div>
                      </details>
                    )}
                  </div>
                )
              }
            />
          ) : (
            <div className="row">
              {toggle}
              <p>{idx === -2 ? "Cargando series…" : "Sin archivos"}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
