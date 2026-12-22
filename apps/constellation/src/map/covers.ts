import { clock } from './clock';
import { coverSources } from '@shared/lib';

const KEEP_FRAMES = 90;
const RETRY_MS = 60_000;

// Spotify serves its images with a six-month max-age, so the HTTP cache keeps them across visits.
const loadSquare = async (url: string, px: number): Promise<ImageBitmap> => {
  for (const src of coverSources(url, px > 64 ? 'large' : 'small')) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = src;
    const loaded = await image.decode().then(
      () => true,
      () => false,
    );
    if (!loaded) continue;
    const { naturalWidth: width, naturalHeight: height } = image;
    const side = Math.min(width, height);
    return createImageBitmap(image, (width - side) / 2, (height - side) / 2, side, side, {
      resizeWidth: px,
      resizeHeight: px,
      resizeQuality: 'high',
    });
  }
  throw new Error(`no cover at ${url}`);
};

type Cover<T> = { picture: T; cell: number; seen: number; at: number };

/** Square covers of one size by address. A full cache gives up those no frame has used lately. */
export class CoverCache<T> {
  /** Seconds on the canvas clock when the newest cover arrived. */
  lastAt = 0;
  // `null` marks a cover that is loading, or that failed and waits for its next try.
  private readonly covers = new Map<string, Cover<T> | null>();
  private readonly freeCells: number[] = [];
  private cellsUsed = 0;
  private loading = 0;
  private frame = 0;
  private closed = false;

  constructor(
    private readonly limits: { px: number; room: number; loadsAtOnce: number },
    /** Turns a loaded cover into what the cache holds. No two covers it holds share a cell. */
    private readonly store: (picture: ImageBitmap, cell: number) => T,
    /** A cover came, went, or may be asked for again. */
    private readonly onChange: (url: string) => void,
  ) {}

  peek(url: string | undefined): Cover<T> | undefined {
    return (url && this.covers.get(url)) || undefined;
  }

  /** Keeps the cover for the frames to come, or starts to load it. */
  use(url: string): Cover<T> | undefined {
    const { loadsAtOnce, room } = this.limits;
    const cover = this.covers.get(url);
    if (cover) cover.seen = this.frame;
    else if (cover === undefined && this.loading < loadsAtOnce && this.covers.size < room)
      void this.load(url);
    return cover ?? undefined;
  }

  nextFrame(): void {
    this.frame += 1;
    for (const [url, cover] of this.covers) {
      if (this.covers.size <= this.limits.room - this.limits.loadsAtOnce) return;
      if (!cover || this.frame - cover.seen < KEEP_FRAMES) continue;
      this.covers.delete(url);
      this.freeCells.push(cover.cell);
      this.onChange(url);
    }
  }

  close(): void {
    this.closed = true;
    this.covers.clear();
  }

  private async load(url: string): Promise<void> {
    this.covers.set(url, null);
    this.loading += 1;
    const picture = await loadSquare(url, this.limits.px).catch(() => null);
    this.loading -= 1;
    if (this.closed) return picture?.close();
    if (picture) {
      const cell = this.freeCells.pop() ?? this.cellsUsed++;
      this.lastAt = clock();
      const stored = this.store(picture, cell);
      this.covers.set(url, { picture: stored, cell, seen: this.frame, at: this.lastAt });
    } else {
      setTimeout(() => {
        this.covers.delete(url);
        this.onChange(url);
      }, RETRY_MS);
    }
    this.onChange(url);
  }
}
