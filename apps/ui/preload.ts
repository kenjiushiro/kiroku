import type { SavedSeries } from "../shared";

export type Counts = { ready: number; failed: number; total: number };

// Keep original blobs only for this detail view. Cornerstone decodes on demand.
export class StudyDownloads {
  readonly positions = new WeakMap<SavedSeries, number>();
  activeSeries = 0;
  private controller = new AbortController();
  private pending = new Map<string, (blob?: Blob) => void>();
  private results = new Map<string, Promise<Blob | undefined>>();
  private failed = new Set<string>();
  private order: string[] = [];
  private running = 0;
  private ready = 0;
  constructor(
    private endpoint: string,
    private groups: SavedSeries[],
    private update: (value: Counts) => void,
  ) {}

  private enqueue(id: string) {
    if (this.results.has(id)) return;
    this.results.set(
      id,
      new Promise((resolve) => this.pending.set(id, resolve)),
    );
  }
  private report() {
    this.update({
      ready: this.ready,
      failed: this.failed.size,
      total: this.results.size,
    });
  }
  prioritize(group: SavedSeries) {
    // Start at the last viewed or middle slice, then work outwards on both sides.
    const center =
      this.positions.get(group) ?? Math.floor(group.slices.length / 2);
    const nearest = group.slices
      .map(({ id }, i) => ({ id, d: Math.abs(i - center) }))
      .sort((a, b) => a.d - b.d);
    this.order = [
      ...new Set([
        ...nearest.map((x) => x.id),
        ...this.groups.flatMap((g) => g.slices.map((x) => x.id)),
      ]),
    ];
    for (const id of this.order) this.enqueue(id);
    this.report();
    this.run();
  }
  async read(id: string) {
    if (this.pending.has(id)) {
      this.order = [id, ...this.order.filter((x) => x !== id)];
      this.run();
    }
    const blob = await this.results.get(id);
    if (!blob) throw Error("Corte no disponible");
    return blob;
  }
  retry() {
    for (const id of this.failed) {
      this.results.delete(id);
      this.enqueue(id);
      this.order.push(id);
    }
    this.failed.clear();
    this.report();
    this.run();
  }
  close() {
    this.controller.abort();
    for (const resolve of this.pending.values()) resolve();
    this.pending.clear();
    this.results.clear();
  }
  private run() {
    while (
      this.running < 6 &&
      this.order.length &&
      !this.controller.signal.aborted
    ) {
      const id = this.order.shift()!;
      const resolve = this.pending.get(id);
      if (!resolve) continue;
      this.pending.delete(id);
      this.running++;
      void this.download(id).then((blob) => {
        resolve(blob);
        this.running--;
        if (this.controller.signal.aborted) return;
        if (blob) this.ready++;
        else this.failed.add(id);
        this.report();
        this.run();
      });
    }
  }
  private async download(id: string) {
    const { signal } = this.controller;
    try {
      const response = await fetch(this.endpoint + "/" + id, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
        cache: "no-store",
      });
      if (response.status === 401) {
        this.close();
        location.reload();
        return;
      }
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("application/dicom")
      )
        return;
      const blob = await response.blob();
      if (blob.size) return blob;
    } catch {
      /* The viewer offers a retry for failed slices. */
    }
  }
}
