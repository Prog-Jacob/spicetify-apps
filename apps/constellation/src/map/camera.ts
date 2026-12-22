import { select, type Selection } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomTransform } from 'd3-zoom';

export type Point = { x: number; y: number };
export type Bounds = { left: number; top: number; right: number; bottom: number };

// The least pan that puts the box inside the area, or the area inside a box too big for it.
const keepIn = (low: number, high: number, from: number, to: number): number => {
  const [a, b] = [from - low, to - high];
  return Math.min(Math.max(0, Math.min(a, b)), Math.max(a, b));
};

export const overlaps = (bounds: Bounds, x: number, y: number, r: number): boolean =>
  x + r >= bounds.left && x - r <= bounds.right && y + r >= bounds.top && y - r <= bounds.bottom;

/** A point of the graph in the middle of the safe area, and the zoom around it. */
export type Framing = Point & { k: number };
type Flight = { from: Framing; to: Framing; start: number; ms: number };

// A press that moves less than this is a click, and a drag that ends this close to its start pins nothing.
export const DRAG_SLOP_PX = 4;
const ZOOM_RANGE: [number, number] = [0.01, 1000];
// In powers of two, per wheel event.
const MAX_WHEEL_ZOOM = 0.3;
const PINCH_STEP_MAX = 0.1;
const MAC = typeof navigator !== 'undefined' && navigator.userAgent.includes('Mac');

export function wheelPan(event: WheelEvent, width: number, height: number, mac = MAC) {
  // Not Ctrl: browsers send a trackpad pinch as Ctrl plus wheel on every platform.
  const vertical = mac ? event.metaKey : event.altKey;
  if (!vertical && !event.shiftKey) return null;
  // macOS may already have turned Shift + wheel into a horizontal delta.
  const delta =
    !vertical && Math.abs(event.deltaX) > Math.abs(event.deltaY)
      ? event.deltaX
      : event.deltaY || event.deltaX;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (vertical ? height : width) : 1;
  return vertical ? { x: 0, y: delta * unit } : { x: delta * unit, y: 0 };
}

// A pinch arrives as Ctrl-wheel in small steps: those zoom tenfold, up to a cap a mouse notch passes.
export const wheelZoom = ({ deltaY, deltaMode, ctrlKey }: WheelEvent): number => {
  const step = -deltaY * (deltaMode === 1 ? 0.05 : deltaMode ? 1 : 0.002);
  const size = Math.abs(step);
  const zoom = ctrlKey && !deltaMode ? Math.min(size * 10, Math.max(size, PINCH_STEP_MAX)) : size;
  return Math.sign(step) * Math.min(MAX_WHEEL_ZOOM, zoom);
};

type ZoomEvent = { transform: ZoomTransform; sourceEvent: unknown };
export type CanvasView = Selection<HTMLCanvasElement, unknown, null, undefined>;

export class Camera {
  readonly surface = document.createElement('canvas');
  readonly context = this.surface.getContext('2d')!;
  t: ZoomTransform = zoomIdentity;
  width = 0;
  height = 0;
  pixelRatio = 1;
  /** The part of the view no panel covers, in view pixels. */
  safe: Bounds = { left: 0, top: 0, right: 0, bottom: 0 };
  /** Whether the view is where the last fit of the whole map put it: any other move clears it. */
  fitted = false;
  private flight: Flight | null = null;
  private readonly view: CanvasView = select(this.surface);
  private readonly observer: ResizeObserver;
  private readonly zoom = zoom<HTMLCanvasElement, unknown>()
    .scaleExtent(ZOOM_RANGE)
    .wheelDelta(wheelZoom)
    .filter((event: MouseEvent) =>
      event instanceof WheelEvent
        ? !wheelPan(event, this.width, this.height)
        : !event.ctrlKey && !event.button,
    )
    // Only the user's own moves carry a source event, and a press alone stops a flight.
    .on('start', ({ sourceEvent }: ZoomEvent) => {
      if (sourceEvent) this.stop();
    })
    .on('zoom', ({ transform, sourceEvent }: ZoomEvent) => {
      this.t = transform;
      if (sourceEvent) {
        this.flight = null;
        this.fitted = false;
      }
      this.onMove();
    });

  constructor(
    readonly host: HTMLElement,
    private readonly safeArea: HTMLElement,
    listen: (view: CanvasView) => void,
    private readonly onMove: () => void,
    onResize: () => void,
  ) {
    this.surface.className = 'tw:relative tw:block tw:size-full';
    host.append(this.surface);
    // Before the zoom, so a press on a node drags it instead of panning.
    listen(this.view);
    this.view
      .call(this.zoom)
      .on('dblclick.zoom', null)
      .on('wheel.pan', (event: WheelEvent) => this.pan(event), { passive: false });
    this.resize();
    this.observer = new ResizeObserver(() => {
      this.resize();
      onResize();
    });
    this.observer.observe(host);
    this.observer.observe(safeArea);
  }

  get bounds(): Bounds {
    const [left, top] = this.t.invert([0, 0]);
    const [right, bottom] = this.t.invert([this.width, this.height]);
    return { left, top, right, bottom };
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  /** `fit` says the move frames the whole map. */
  flyTo(to: Framing, ms = 0, fit = false): void {
    const [min, max] = ZOOM_RANGE;
    const k = Math.min(max, Math.max(min, to.k));
    const from = this.framing();
    this.flight = { from, to: { ...to, k }, start: performance.now(), ms };
    this.fitted = fit;
    this.step();
  }

  /** Ends a flight where it is, short of the fit it was heading for. */
  stop(): void {
    if (!this.flight) return;
    this.flight = null;
    this.fitted = false;
  }

  /** Moves a flight on; false once there is none. */
  step(): boolean {
    if (!this.flight) return false;
    const { from, to, start, ms } = this.flight;
    const t = ms ? Math.min(1, (performance.now() - start) / ms) : 1;
    if (t === 1) this.flight = null;
    // Center and width ease on their own, so a flight never swoops out and back in.
    const ease = (a: number, b: number) => (t < 1 ? a + (b - a) * t * (2 - t) : b);
    const k = 1 / ease(1 / from.k, 1 / to.k);
    const { left, top, right, bottom } = this.safe;
    const x = (left + right) / 2 - ease(from.x, to.x) * k;
    const y = (top + bottom) / 2 - ease(from.y, to.y) * k;
    this.zoom.transform(this.view, zoomIdentity.translate(x, y).scale(k));
    return this.flying;
  }

  zoomBy(factor: number, ms: number): void {
    const { x, y, k } = this.framing();
    this.flyTo({ x, y, k: k * factor }, ms);
  }

  fitScale({ left, top, right, bottom }: Bounds, padding: number): number {
    const safe = this.readSafe();
    return Math.min(
      Math.max(1, safe.right - safe.left - padding * 2) / Math.max(right - left, 1e-6),
      Math.max(1, safe.bottom - safe.top - padding * 2) / Math.max(bottom - top, 1e-6),
    );
  }

  /** Pans the least that keeps a box of the graph and the safe area inside one another. */
  reveal(box: Bounds, ms = 0): void {
    const { x, y, k } = this.framing();
    const { t, safe } = this;
    const dx = keepIn(t.applyX(box.left), t.applyX(box.right), safe.left, safe.right);
    const dy = keepIn(t.applyY(box.top), t.applyY(box.bottom), safe.top, safe.bottom);
    if (dx || dy) this.flyTo({ x: x - dx / k, y: y - dy / k, k }, ms);
  }

  destroy(): void {
    this.observer.disconnect();
    this.host.replaceChildren();
  }

  private framing(): Framing {
    const { left, top, right, bottom } = this.readSafe();
    const [x, y] = this.t.invert([(left + right) / 2, (top + bottom) / 2]);
    return { x, y, k: this.t.k };
  }

  private pan(event: WheelEvent): void {
    const pan = wheelPan(event, this.width, this.height);
    if (!pan) return;
    event.preventDefault();
    this.flight = null;
    this.fitted = false;
    this.zoom.translateBy(this.view, -pan.x / this.t.k, -pan.y / this.t.k);
  }

  // Read when a move starts too, ahead of the observer; what the old area showed stays in view.
  private readSafe(pan: Point = { x: 0, y: 0 }): Bounds {
    const { offsetLeft: x, offsetTop: y, clientWidth: w, clientHeight: h } = this.safeArea;
    const was = this.safe;
    this.safe = { left: x, top: y, right: x + w, bottom: y + h };
    const dx = pan.x + keepIn(was.left + pan.x, was.right + pan.x, x, x + w);
    const dy = pan.y + keepIn(was.top + pan.y, was.bottom + pan.y, y, y + h);
    if (dx || dy) this.zoom.translateBy(this.view, dx / this.t.k, dy / this.t.k);
    return this.safe;
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    const grew = { x: (width - this.width) / 2, y: (height - this.height) / 2 };
    this.width = width;
    this.height = height;
    this.pixelRatio = window.devicePixelRatio || 1;
    this.surface.width = Math.round(width * this.pixelRatio);
    this.surface.height = Math.round(height * this.pixelRatio);
    // The middle of the view stays in place, and a flight heads for the middle of the new safe area.
    this.readSafe(grew);
    const { flight } = this;
    if (!flight) return;
    const left = Math.max(0, flight.start + flight.ms - performance.now());
    this.flyTo(flight.to, left, this.fitted);
  }
}
