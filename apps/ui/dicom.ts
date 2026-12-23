import {
  parseSlice,
  sortSlices,
  maxFiles,
  maxBytes,
  maxFile,
  type Geometry,
} from "../dicom";
type Slice = Geometry & { file: File };
export type Series = { number: number; description: string; slices: Slice[] };
export async function scan(
  files: File[],
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  if (
    files.length > maxFiles ||
    files.reduce((sum, f) => sum + f.size, 0) > maxBytes
  )
    throw Error(
      "Elegí una carpeta más pequeña (hasta 1500 archivos y 512 MiB).",
    );
  const series = new Map<string, Series>(),
    instances = new Map<string, File>(),
    studies = new Set<string>();
  let skipped = 0,
    conflict = false;
  for (const [i, file] of files.entries()) {
    signal.throwIfAborted();
    if (i % 10 === 0) progress(i);
    if (file.name.startsWith(".") || /^DICOMDIR$/i.test(file.name)) continue;
    try {
      if (file.size > maxFile || file.size < 132) throw Error();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { study, uid, sop, number, description, ...geometry } =
        parseSlice(bytes);
      const previous = instances.get(sop);
      if (previous) {
        const old = new Uint8Array(await previous.arrayBuffer());
        if (old.length !== bytes.length || !bytes.every((b, j) => old[j] === b))
          conflict = true;
        skipped++;
        continue;
      }
      instances.set(sop, file);
      studies.add(study);
      const group: Series = series.get(uid) ?? {
        number,
        description,
        slices: [],
      };
      group.slices.push({ file, ...geometry });
      series.set(uid, group);
    } catch {
      skipped++;
    }
  }
  signal.throwIfAborted();
  if (conflict)
    throw Error(
      "Hay distintos archivos con el mismo identificador de corte. Revisá la carpeta.",
    );
  if (!series.size)
    throw Error(
      "No se encontraron imágenes DICOM compatibles en esta carpeta.",
    );
  if (studies.size !== 1)
    throw Error(
      "Hay más de un estudio. Elegí la subcarpeta de una sola resonancia.",
    );
  for (const s of series.values()) sortSlices(s.slices);
  return {
    series: [...series.values()].sort((a, b) => a.number - b.number),
    skipped,
    count: instances.size,
  };
}
