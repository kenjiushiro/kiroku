import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Minus,
  Plus,
} from "lucide-react";
import {
  RenderingEngine,
  Enums,
  init,
  cache,
  type Types,
} from "@cornerstonejs/core";
import { init as initLoader, wadouri } from "@cornerstonejs/dicom-image-loader";
import type { Series } from "./dicom";
import type { StudyDownloads } from "./preload";
import type { SavedSeries } from "../shared";

import { utilities } from "@cornerstonejs/metadata";
let activeStacks = 0;
let initialized = false;
function setup() {
  if (initialized) return;
  init({ rendering: { useCPURendering: true }, debug: {} });
  initLoader({ maxWebWorkers: 2 });
  cache.setMaxCacheSize(128 * 1024 * 1024);
  initialized = true;
}
export default function Stack({
  series,
  downloads,
  retry,
}: {
  series: Series | SavedSeries;
  downloads?: StudyDownloads;
  retry: number;
}) {
  const element = useRef<HTMLDivElement>(null),
    viewport = useRef<Types.IStackViewport | null>(null);
  const max = series.slices.length - 1,
    first =
      downloads?.positions.get(series as SavedSeries) ??
      Math.floor((max + 1) / 2);
  const [index, setIndex] = useState(first),
    [displayed, setDisplayed] = useState(-1),
    [error, fail] = useState(false),
    [zoom, setZoom] = useState(1);
  const [voi, setVoi] = useState({ lower: 0, upper: 1 }),
    initial = useRef(voi);
  const target = useRef(first),
    pump = useRef(() => {});
  function go(i: number) {
    target.current = Math.max(0, Math.min(i, max));
    setIndex(target.current);
    pump.current();
  }
  useEffect(() => {
    activeStacks++;
    const node = element.current!;
    let engine: RenderingEngine | undefined,
      observer: ResizeObserver | undefined,
      disposed = false,
      busy = false,
      loaded = -1;
    let ids: string[] = [];
    function release() {
      if (--activeStacks === 0) utilities.clearCacheData();
      for (const id of ids) {
        if (cache.getImageLoadObject(id))
          cache.removeImageLoadObject(id, { force: true });
        if (id.startsWith("dicomfile:"))
          wadouri.fileManager.remove(Number(id.split(":")[1]));
      }
    }
    try {
      setup();
      engine = new RenderingEngine(crypto.randomUUID());
      engine.enableElement({
        viewportId: "slices",
        type: Enums.ViewportType.STACK,
        element: node,
      });
      const vp = engine.getViewport("slices") as Types.IStackViewport;
      viewport.current = vp;
      const prepared = new Set<string>();
      const scope = crypto.randomUUID();
      if (downloads) downloads.prioritize(series as SavedSeries);
      ids = series.slices.map((slice) =>
        "file" in slice
          ? wadouri.fileManager.add(slice.file)
          : "wadouri:" + scope + "/" + slice.id,
      );
      observer = new ResizeObserver(() => {
        if (!disposed && loaded >= 0) engine?.resize(true, true);
      });
      observer.observe(node);
      // Serialize decodes and coalesce rapid swipes to the last requested slice.
      pump.current = async () => {
        if (busy || disposed) return;
        busy = true;
        fail(false);
        try {
          while (!disposed && loaded !== target.current) {
            const next = target.current;
            const slice = series.slices[next];
            if ("id" in slice && !prepared.has(slice.id)) {
              const blob = await downloads!.read(slice.id);
              if (disposed) break;
              if (next !== target.current) continue;
              const buffer = await blob.arrayBuffer();
              if (disposed) break;
              await utilities.addDicomPart10Instance(ids[next], buffer);
              prepared.add(slice.id);
              if (disposed) break;
            }
            if (loaded < 0) await vp.setStack(ids, next);
            else await vp.setImageIdIndex(next);
            if (disposed) break;
            if (vp.getCurrentImageId() !== ids[next]) throw Error();
            if (loaded < 0) {
              const range = vp.getProperties().voiRange ?? {
                lower: 0,
                upper: 4095,
              };
              initial.current = { ...range };
              setVoi({ ...range });
            }
            downloads?.positions.set(series as SavedSeries, next);
            loaded = next;
            vp.render();
            setDisplayed(next);
          }
        } catch {
          if (!disposed) fail(true);
        } finally {
          busy = false;
          if (disposed) release();
        }
      };
      pump.current();
    } catch {
      fail(true);
    }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      if (e.deltaY) go(target.current + Math.sign(e.deltaY));
    }
    node.addEventListener("wheel", wheel, { passive: false });
    return () => {
      disposed = true;
      observer?.disconnect();
      node.removeEventListener("wheel", wheel);
      viewport.current = null;
      engine?.destroy();
      if (!busy) release();
    };
  }, [series, downloads]);
  useEffect(() => {
    if (retry) pump.current();
  }, [retry]);
  function scale(next: number) {
    const vp = viewport.current;
    if (!vp) return;
    if (next === 1) vp.resetCamera();
    else vp.setZoom((vp.getZoom() * next) / zoom);
    vp.render();
    setZoom(next);
  }
  function windowLevel(c: number, w: number) {
    const range = { lower: c - w / 2, upper: c + w / 2 };
    setVoi(range);
    viewport.current?.setProperties({ voiRange: range });
    viewport.current?.render();
  }
  const center = (voi.lower + voi.upper) / 2,
    width = voi.upper - voi.lower,
    span = Math.max(1, initial.current.upper - initial.current.lower);
  const drag = useRef<{
    x: number;
    y: number;
    start: number;
    point: Types.Point3;
  } | null>(null);
  return (
    <div className="dicom-view">
      <div
        className="dicom-stage"
        tabIndex={0}
        aria-label="Cortes de la serie"
        onKeyDown={(e) => {
          if (
            ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
          ) {
            e.preventDefault();
            go(index + (["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1));
          }
        }}
        onPointerDown={(e) => {
          if (!viewport.current || displayed < 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            start: index,
            point: viewport.current.getCamera().focalPoint!,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current,
            vp = viewport.current;
          if (!d || !vp) return;
          const dy = e.clientY - d.y;
          if (zoom === 1) go(d.start - Math.round(dy / 24));
          else {
            const origin = vp.canvasToWorld([0, 0]),
              offset = vp.canvasToWorld([e.clientX - d.x, dy]);
            vp.setCamera({
              focalPoint: d.point.map(
                (v, i) => v + origin[i] - offset[i],
              ) as Types.Point3,
            });
            vp.render();
          }
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <div ref={element} className="dicom-canvas" />
        {displayed >= 0 && displayed !== index && !error && (
          <small className="opening">Abriendo corte {index + 1}…</small>
        )}
        {error ? (
          <span role="alert">No se pudo leer el corte. Probá otro.</span>
        ) : (
          displayed < 0 && <span>Abriendo corte…</span>
        )}
      </div>
      <div className="row slices">
        <button
          aria-label="Corte anterior"
          disabled={!index}
          onClick={() => go(index - 1)}
        >
          <ChevronLeft />
        </button>
        <input
          aria-label="Corte"
          type="range"
          min={0}
          max={max}
          value={index}
          onChange={(e) => go(+e.target.value)}
        />
        <output>
          {index + 1} / {max + 1}
        </output>
        <button
          aria-label="Corte siguiente"
          disabled={index === max}
          onClick={() => go(index + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="row wrap adjust">
        <button
          aria-label="Alejar"
          disabled={zoom <= 1}
          onClick={() => scale(zoom - 0.5)}
        >
          <Minus />
        </button>
        {zoom}×
        <button
          aria-label="Acercar"
          disabled={zoom >= 5 || displayed < 0}
          onClick={() => scale(zoom + 0.5)}
        >
          <Plus />
        </button>
        <button
          aria-label="Restablecer vista"
          disabled={displayed < 0}
          onClick={() => {
            scale(1);
            const { lower, upper } = initial.current;
            windowLevel((lower + upper) / 2, upper - lower);
          }}
        >
          <RotateCcw />
        </button>
        <label>
          Nivel
          <input
            type="range"
            min={initial.current.lower - span}
            max={initial.current.upper + span}
            value={center}
            onChange={(e) => windowLevel(+e.target.value, width)}
          />
        </label>
        <label>
          Ventana
          <input
            type="range"
            min={1}
            max={span * 3}
            value={width}
            onChange={(e) => windowLevel(center, +e.target.value)}
          />
        </label>
      </div>
    </div>
  );
}
