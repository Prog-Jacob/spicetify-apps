import { DIM_ALPHA } from './node-paint';
import type { Focus, LiveProps } from './live-props';
import { neighborhoodUris } from '../graph/node-query';

// Hovering highlights only after the pointer rests, so sweeping across a bubble does not flash.
const HOVER_REST_MS = 140;
const HOVER_LEAVE_MS = 90;
const FOCUS_FADE_MS = 160;

export class FocusFade {
  readonly focus: Focus = { uri: null, near: null, hot: null, hover: null };
  /** How far the dimming around the focus has come, from 0 to 1. */
  mix = 0;
  /** How far a selection's deeper dimming has come. */
  private held = 0;
  private shown: ReadonlySet<string> | null = null;
  private steppedAt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly source: { readonly live: LiveProps },
    /** `restyle`: other nodes than the hot one look different too. */
    private readonly changed: (restyle: boolean) => void,
  ) {}

  hover(uri: string | null): void {
    this.focus.hover = uri;
    if (!this.visible(this.source.live.selectedUri))
      this.settle(uri ? HOVER_REST_MS : HOVER_LEAVE_MS);
  }

  show(shown: ReadonlySet<string>): void {
    this.shown = shown;
    if (this.focus.uri && !shown.has(this.focus.uri)) {
      this.focus.hot = null;
      this.mix = 0;
      this.release();
    }
    this.settle();
  }

  /** Lights the selection, or else the hovered node, once `delay` has passed. */
  settle(delay = 0): void {
    clearTimeout(this.timer);
    if (delay) this.timer = setTimeout(() => this.settle(), delay);
    else
      this.light([this.source.live.selectedUri, this.focus.hover].find((uri) => this.visible(uri)));
  }

  step(): boolean {
    const { selectedUri, reducedMotion } = this.source.live;
    const { hot, uri } = this.focus;
    const mix = hot ? 1 : 0;
    const held = uri && uri === selectedUri ? 1 : 0;
    if (this.mix === mix && this.held === held) return false;
    const now = performance.now();
    const step = Math.min(64, now - this.steppedAt) / FOCUS_FADE_MS;
    this.steppedAt = now;
    const ease = (from: number, to: number) => {
      if (reducedMotion) return to;
      return to ? Math.min(1, from + step) : Math.max(0, from - step);
    };
    this.mix = ease(this.mix, mix);
    this.held = ease(this.held, held);
    if (!this.mix && !hot) this.release();
    return this.mix !== mix || this.held !== held;
  }

  refresh(): void {
    if (this.focus.uri) this.focus.near = neighborhoodUris(this.source.live.graph, this.focus.uri);
  }

  dimAlpha(): number {
    const { hover, held } = DIM_ALPHA;
    return 1 - (1 - hover + (hover - held) * this.held) * this.mix;
  }

  private visible(uri?: string | null): boolean {
    return Boolean(uri) && (!this.shown || this.shown.has(uri!));
  }

  private light(uri?: string | null): void {
    const { focus } = this;
    this.steppedAt = performance.now();
    if (focus.hot === (uri ?? null)) return;
    focus.hot = uri ?? null;
    if (uri) {
      focus.uri = uri;
      this.refresh();
    }
    // Without one, the old focus stays until its dimming fades out, so the picture eases back.
    this.changed(Boolean(uri));
  }

  private release(): void {
    this.held = 0;
    this.focus.uri = this.focus.near = null;
    this.changed(true);
  }
}
