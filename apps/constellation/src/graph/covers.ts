import { loadCoverImage } from '../services/artwork-image';
import { COVER_PX, COVER_LEVELS, type GlLayer } from './gl-layer';

const RETRY_MS = 60_000;
const LOADS_AT_ONCE = 24;
const QUEUE_MAX = 192;
const WRITES_PER_FRAME = 64;
const WAITING_MAX = 256;
// A cover on screen is touched only every few frames, so it stays safe from eviction for longer.
const STALE_FRAMES = 16;
const EVICT_BATCH = 256;

/**
 * Covers for the GPU layer: each one is loaded once, shrunk to a cell of the atlas texture and
 * shared by every node that shows it. Pending downloads and decoded images are bounded.
 */
export class CoverAtlas {
  private readonly cells = new Map<string, number>();
  private readonly urls: (string | undefined)[];
  private readonly seen: Uint32Array;
  private readonly free: number[] = [];
  private readonly asked = new Set<string>();
  private readonly failed = new Map<string, number>();
  private readonly queue: { url: string; original: string }[] = [];
  private readonly waiting: { url: string; image: HTMLImageElement }[] = [];
  private readonly scratch: CanvasRenderingContext2D[] = [];
  private loading = 0;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private frame = 1;
  private closed = false;

  constructor(
    private readonly layer: GlLayer,
    private readonly onLoaded: () => void,
  ) {
    const capacity = layer.atlasSide * layer.atlasSide;
    this.urls = new Array<string | undefined>(capacity);
    this.seen = new Uint32Array(capacity);
    for (let cell = capacity - 1; cell >= 0; cell -= 1) this.free.push(cell);
    for (let level = 0; level < COVER_LEVELS; level += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = COVER_PX >> level;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.imageSmoothingQuality = 'high';
      this.scratch.push(ctx);
    }
  }

  // Covers evicted since the last flush: the nodes showing them must let go of their cell.
  private dropped: string[] = [];

  cellOf(url: string): number {
    return this.cells.get(url) ?? -1;
  }

  /** Marks a cover as on screen this frame, which keeps its cell from being reused. */
  touch(cell: number): void {
    this.seen[cell] = this.frame;
  }

  /** True when this started a download, which is what a caller's per-frame budget counts. */
  request(url: string, original = url): boolean {
    if (this.closed || this.queue.length >= QUEUE_MAX || this.asked.has(url) || this.cells.has(url))
      return false;
    const retry = this.failed.get(url);
    if (retry && retry > Date.now()) {
      if (this.retryTimer === undefined) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = undefined;
          this.onLoaded();
        }, retry - Date.now());
      }
      return false;
    }
    this.failed.delete(url);
    this.asked.add(url);
    this.queue.push({ url, original });
    this.pump();
    return true;
  }

  private pump(): void {
    while (
      this.loading < LOADS_AT_ONCE &&
      this.loading + this.waiting.length < WAITING_MAX &&
      this.queue.length
    ) {
      const { url, original } = this.queue.shift()!;
      this.loading += 1;
      loadCoverImage(url, original, (image) => {
        this.loading -= 1;
        if (this.closed) return;
        if (image) this.waiting.push({ url, image });
        else {
          this.asked.delete(url);
          this.failed.set(url, Date.now() + RETRY_MS);
        }
        this.pump();
        this.onLoaded();
      });
    }
  }

  /** Once per frame: moves loaded covers into the atlas. True when any node's cell changed. */
  /** Once per frame: moves loaded covers into the atlas. Returns the covers placed or dropped. */
  flush(): string[] {
    this.frame += 1;
    const changed = this.dropped;
    this.dropped = [];
    for (let n = 0; n < WRITES_PER_FRAME && this.waiting.length; n += 1) {
      if (!this.free.length && !this.evict()) break;
      const cell = this.free.pop()!;
      const { url, image } = this.waiting.shift()!;
      this.layer.writeCover(cell, this.shrink(image));
      this.cells.set(url, cell);
      this.urls[cell] = url;
      this.seen[cell] = this.frame;
      this.asked.delete(url);
      changed.push(url);
    }
    this.pump();
    if (changed.length && this.waiting.length) this.onLoaded();
    return changed;
  }

  private evict(): boolean {
    const limit = this.frame - STALE_FRAMES;
    for (let cell = 0; cell < this.urls.length && this.free.length < EVICT_BATCH; cell += 1) {
      const url = this.urls[cell];
      if (url === undefined || this.seen[cell] > limit) continue;
      this.cells.delete(url);
      this.urls[cell] = undefined;
      this.free.push(cell);
      this.dropped.push(url);
    }
    return this.free.length > 0;
  }

  // Centre-cropped to a square, then halved step by step: one canvas per mip level.
  private shrink(image: HTMLImageElement): HTMLCanvasElement[] {
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const left = (image.naturalWidth - side) / 2;
    const top = (image.naturalHeight - side) / 2;
    return this.scratch.map((ctx, level) => {
      const px = COVER_PX >> level;
      if (level === 0) ctx.drawImage(image, left, top, side, side, 0, 0, px, px);
      else ctx.drawImage(this.scratch[level - 1].canvas, 0, 0, px, px);
      return ctx.canvas;
    });
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retryTimer);
    this.queue.length = 0;
    this.waiting.length = 0;
  }
}
