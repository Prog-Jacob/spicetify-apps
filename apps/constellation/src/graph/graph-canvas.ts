import ForceGraph from 'force-graph';
import { pickDot, wheelPan } from './map-pointer';
import type { GraphPalette } from './theme';
import { connectionType, paintConnectionPath } from './connection-lines';
import { openUriInClient, withAlpha } from '@shared/lib';
import type { MusicGraph } from './music-graph';
import { neighborhoodUris } from './node-query';
import { profilePinColor, showsProfileRim } from './profile-pins';
import { directFriends } from './social-path';
import type { GraphNode, NodeType } from '../types/graph';
import { canExpand } from '../services/expand-node';
import { BIRTH_MS, COVER_FROM_PX, GlLayer, parseColor, type Rgba } from './gl-layer';
import { CoverAtlas } from './covers';
import { coverUrl } from '../services/artwork-image';
import { Guides, type GuideOptions } from './guides';
import { BUBBLE_BACKDROP_PAD } from './cluster-layout';
import type { ArtworkRequest } from '../services/artwork-finder';
import type { RenderNode, RenderLink } from './render-data';
import type { PinnedPositions } from '../services/session-store';
import { REFINE_HEAT, ClusterForces, type PendingPlan, type PhysicsParams } from './force-config';
import {
  paintNode,
  paintLabel,
  DIM_ALPHA,
  onSpriteReady,
  nextSpriteFrame,
  type PaintOptions,
} from './node-paint';
import {
  isDragSlop,
  NODE_REL_SIZE,
  nodeRadius,
  effectiveRadius,
  LABEL_MIN_SCREEN_RADIUS,
} from './node-style';

const DOUBLE_CLICK_MS = 350;
const FOCUS_MS = 600;
const FOCUS_ZOOM = 3;
const ZOOM_MS = 250;
const FIT_MS = 500;
const FIRST_FIT_MS = 600;
const FIT_PADDING = 60;
const TWO_PI = Math.PI * 2;

// Just enough margin to hover a dot, yet not so much that riders bury the hub between them.
const HIT_PAD_PX = 1;

// Labels claim cells of a grid that pans with the graph, so the survivors do not flicker.
const LABEL_CELL_W = 24;
const LABEL_CELL_H = 14;
const LABEL_CHAR_PX = 6.4;
const LABEL_REACH_PX = 120;
const MAX_LABELS = 360;
// Long links fade so the few that cross the whole graph do not bury it; small graphs keep theirs.
const LINK_FADE_LENGTH = 200;
const LINK_FADE_FLOOR = 0.14;
const LINK_FADE_FROM = 4000;
// The GPU layer must hand a node over a hair late rather than early, or it would vanish.
const HANDOVER_SLACK = 1.001;
// Links between two bubbles step back, so each bubble reads as a thing of its own.
const CROSS_LINK_ALPHA = 0.3;
const BACKDROP_ALPHA = 0.13;
const BACKDROP_RIM = 2.2;
// A cover is fetched once its node is this large on screen, and redrawn sharp from this size.
const CLOSE_UP_PX = 12;
// An avatar placeholder (colour and initial) is only legible from this radius on screen; below
// it the GPU draws the node as a plain disc, which costs nothing per frame.
const PLACEHOLDER_FROM_PX = 14;
// Below this radius on screen the 2D layer has nothing to add to a node that is not special.
const DETAIL_FROM_PX = Math.min(CLOSE_UP_PX, LABEL_MIN_SCREEN_RADIUS, PLACEHOLDER_FROM_PX);
const COVER_ASKS_PER_FRAME = 256;
const ARTWORK_WANTS_PER_FRAME = 32;

// Hovering highlights only after the pointer rests, so sweeping across a bubble does not flash.
const HOVER_REST_MS = 140;
const HOVER_LEAVE_MS = 90;
const FOCUS_FADE_MS = 160;
const PIN_MOVED = 0.5;

// Level of detail: below this size on screen (device pixels) a track is not drawn at all, and
// from the upper size on it is fully there. In between, the contents of every bubble fade.
const RIDER_HIDE_PX = 0.45;
const RIDER_SHOW_PX = 1.1;
const TRACK_RADIUS = nodeRadius('track');
// A bubble this large on screen (CSS pixels) keeps a sample of its faded contents, complete from
// the upper size on: as many dots as fit at FILL_SPACING_PX apart, so it never looks empty.
const FILL_FROM_PX = 6;
const FILL_TO_PX = 18;
const FILL_SPACING_PX = 3;
// A grab handle smaller than this on screen cannot be aimed at, so it is not painted for picking.
const MIN_GRAB_PX = 0.6;
// When a layout settles, nodes glide to where the final packing put them instead of jumping.
const GLIDE_MS = 420;
const GLIDE_FROM_PX = 0.75;
// Cover requests and keep-alives run on every this many painted frames.
const COVER_SCAN_FRAMES = 6;

const clock = () => performance.now() / 1000;
// The same node always lands at the same place in the sample, however the graph is reordered.
const seedOf = (node: RenderNode): number => {
  if (node.seed !== undefined) return node.seed;
  let hash = 0x811c9dc5;
  for (let i = 0; i < node.uri.length; i += 1)
    hash = Math.imul(hash ^ node.uri.charCodeAt(i), 0x01000193);
  return (node.seed = (hash >>> 0) / 0x100000000);
};
const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

const FLAG_DIM = 1;
const FLAG_ACTIVE = 2;
const FLAG_MARKED = 4;
const FLAG_HOVER = 8;
// Nodes the 2D layer decorates at any size.
const FLAG_SPECIAL = FLAG_ACTIVE | FLAG_MARKED | FLAG_HOVER;
// Connected to the focus: named and drawn at any zoom while the focus lasts.
const FLAG_NEAR = 16;
// At most this many connections of a focus get a name, people first and tracks last.
const NEAR_MAX = 240;
const NEAR_ORDER: Record<NodeType, number> = {
  user: 0,
  playlist: 1,
  artist: 2,
  album: 2,
  track: 3,
};

/** Everything the canvas reads at event time, refreshed by the view on every commit. */
export type LiveProps = {
  graph: MusicGraph;
  palette: GraphPalette;
  physics: PhysicsParams;
  sizeByDegree: boolean;
  frozen: boolean;
  reducedMotion: boolean;
  expanded: Set<string>;
  expandingUri: string | null;
  marked: Set<string>;
  selectedUri?: string;
  /** Ordered profile route from the signed-in user to the selected profile. */
  socialPath?: readonly string[];
  musicPaths?: readonly { type: NodeType; uris: readonly string[] }[];
  friendHighlight?: { profiles: ReadonlySet<string>; music: ReadonlySet<string> };
  pins: PinnedPositions;
  nodeColor: (node: RenderNode) => string;
  /** Tracks take the colour of their bubble instead of the one for their type. */
  tintGroups: boolean;
  /** Asks for the picture of a node on screen that has none yet. */
  onWantArtwork?: (uri: string) => ArtworkRequest;
  /** Your own node, which anchors the friend markers and connections. */
  rootUri?: string;
  /** Texts and free screen space for the chips that lead to people's profiles. */
  guides?: GuideOptions;
  onSelect: (node: GraphNode | null) => void;
  onToggleMark: (node: GraphNode) => void;
  onBackgroundClick: () => void;
  onExpand: (node: GraphNode) => void;
  onPin: (uri: string, x: number, y: number) => void;
};

type LinkEnd = string | number | RenderNode | undefined;
type Bounds = { left: number; top: number; right: number; bottom: number };

const endNode = (end: LinkEnd): RenderNode | undefined =>
  typeof end === 'object' && end !== null ? end : undefined;

const isIncident = (link: RenderLink, focus: string | null): boolean =>
  focus !== null && (endNode(link.source)?.uri === focus || endNode(link.target)?.uri === focus);

const boundsOf = (ctx: CanvasRenderingContext2D): Bounds => {
  const { a, d, e, f } = ctx.getTransform();
  return {
    left: -e / a,
    top: -f / d,
    right: (ctx.canvas.width - e) / a,
    bottom: (ctx.canvas.height - f) / d,
  };
};

/**
 * Owns force-graph + pointer state (hover/drag) outside React: it mutates at frame rate and only
 * repaints. Props arrive via the `latest` ref so the instance survives callback identity changes.
 * force-graph keeps the simulation, zoom and picking; painting is split between the GPU layer
 * (bubbles, links, dots, covers) and its 2D canvas on top (close-ups, rings, badges, labels).
 */
export class GraphCanvas {
  private readonly fg: ForceGraph<RenderNode, RenderLink>;
  private readonly observer: ResizeObserver;
  private readonly renderNodes: Map<string, RenderNode>;
  private readonly images: Map<string, string>;
  private readonly latest: { readonly current: LiveProps };
  private readonly forces = new ClusterForces(() => this.live.frozen);
  private readonly surface: HTMLCanvasElement;
  private readonly input = new AbortController();
  private pointer: { x: number; y: number } | null = null;
  private pickDirty = true;
  private readonly paint: PaintOptions;
  private gl: GlLayer | null = null;
  private atlas: CoverAtlas | null = null;

  // Bubbles first, then the contents of each bubble in one run: `riderStart[c]` to
  // `riderStart[c + 1]` are what rides with `nodes[c]`. Links between bubbles come first as well.
  private nodes: RenderNode[] = [];
  private links: RenderLink[] = [];
  private bubbles: RenderNode[] = [];
  private coreCount = 0;
  private coreLinkCount = 0;
  private riderStart = new Int32Array(1);
  // Contents decorated at any zoom: selected, hovered, marked, pinned or being expanded.
  private specialIdx: number[] = [];
  // Largest radius among each bubble's contents, so a bubble of dots can be skipped whole.
  private riderMax = new Float32Array(0);
  private painted = new Uint32Array(0);
  private paintStamp = 0;
  private riderAlpha = 1;
  // The widest bubble, so the GPU layer knows whether any of them can show its contents far out.
  private largestDisc = 0;
  private nearIdx: number[] = [];
  private ridersPlaced = false;
  private fadeUntil = 0;
  private queuedData: { nodes: RenderNode[]; links: RenderLink[]; fresh: boolean } | null = null;
  private applying = false;
  private fitQueued: ReadonlySet<string> | null = null;
  private centerQueued: string | null = null;
  // Only what the packing moved glides: `index` into `nodes`, two coordinates each in from and to.
  private glide: {
    nodes: RenderNode[];
    index: Int32Array;
    from: Float64Array;
    to: Float64Array;
    start: number;
    ms: number;
  } | null = null;
  private frame = {
    scale: 1,
    view: { left: 0, top: 0, right: 0, bottom: 0 } as Bounds,
    reach: 0,
    pixelRatio: 1,
    asks: 0,
    coverPass: true,
  };
  // Per node, rebuilt by restyle so the per-frame loop only reads numbers.
  private flags = new Uint8Array(0);
  private radii = new Float32Array(0);
  private handover = new Float32Array(0);
  private cells = new Int32Array(0);
  // Which nodes show which cover, so a cover that arrives updates only those.
  private artIndex: Map<string, number[]> | null = null;
  private artworkStale = false;
  private readonly artworkFound: string[] = [];
  private readonly missingArtwork: string[] = [];
  private artworkOffset = 0;
  private readonly labels: number[] = [];
  private readonly labelCells = new Set<number>();
  private looksStale = true;
  // Lighter than a full restyle: the focus moved, or only the hovered node changed.
  private focusStale = false;
  private readonly hoverStale: (string | null)[] = [];
  private litHot: string | null = null;
  private branch: ReadonlySet<string> = new Set();
  private placesStale = true;
  // Set while a glide is all that moved, so the GPU layer only reads those nodes again.
  private glidePlaces: Int32Array | null = null;
  private mainPass = false;
  private hitBounds: Bounds | null = null;
  private applied: { physics: PhysicsParams; sizeByDegree: boolean } | null = null;

  private hoverUri: string | null = null;
  private selectedUri: string | null = null;
  // What the dimming is centred on. It outlives `focusLive` by the time it takes to fade out.
  private focusUri: string | null = null;
  private focusSet: Set<string> | null = null;
  private focusLive = false;
  private dimMix = 0;
  private fadeAt = 0;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  private guides: Guides | null = null;
  private people: RenderNode[] = [];
  private lastClick = { uri: '', at: 0 };
  private fitted = false;
  private settling = false;
  private heat = 1;
  private heatAfterDrag: number | null = null;
  private destroyed = false;

  constructor(
    el: HTMLDivElement,
    latest: { readonly current: LiveProps },
    renderNodes: Map<string, RenderNode>,
    images: Map<string, string>,
  ) {
    this.latest = latest;
    this.renderNodes = renderNodes;
    this.images = images;

    // Reused and mutated per node so the per-frame paint path allocates nothing.
    this.paint = {
      color: '',
      palette: latest.current.palette,
      images,
      sizeByDegree: false,
      emphasis: 'none',
      expandable: false,
      expanding: false,
      pinned: false,
      marked: false,
      dimAlpha: DIM_ALPHA.hover,
      base: true,
      closeUp: false,
    };

    this.fg = new ForceGraph<RenderNode, RenderLink>(el)
      .nodeRelSize(NODE_REL_SIZE)
      // force-graph only holds the bubbles; their whole disc is what fitting the view must include.
      .nodeVal((node) => ((node.discRadius || this.radiusOf(node)) / NODE_REL_SIZE) ** 2)
      // Nodes are painted in onRenderFramePost; force-graph only draws them for picking.
      .nodeVisibility(() => !this.mainPass)
      .nodePointerAreaPaint((node, color, ctx, scale) => this.paintHitArea(node, color, ctx, scale))
      .linkVisibility(() => this.gl === null)
      .linkColor((link) => {
        const { palette } = this.live;
        const color = palette.color[connectionType(link.type, endNode(link.target)?.type)];
        return isIncident(link, this.hotUri) ? color : withAlpha(color, 0.32);
      })
      .linkWidth((link) => (isIncident(link, this.hotUri) ? 1.4 : 0.85))
      .showPointerCursor(false)
      .onNodeClick((_node, event) => this.clickAt(event))
      .onLinkClick((_link, event) => this.clickAt(event))
      .onBackgroundClick((event) => this.clickAt(event))
      .onNodeRightClick((_node, event) => this.openAt(event))
      .onLinkRightClick((_link, event) => this.openAt(event))
      .onBackgroundRightClick((event) => this.openAt(event))
      .onZoom(() => {
        this.pickDirty = true;
      })
      .onNodeDrag((node) => {
        if (this.heatAfterDrag !== null) return;
        this.endGlide();
        // What is dragged pushes its neighbours aside as it goes, and nothing else: the rest
        // of the graph is held in place instead of starting to relax all over.
        this.heatAfterDrag = this.settling ? this.heat : 0;
        this.heat = 0;
        this.settling = true;
        this.forces.setHeat(0);
        this.forces.hold(node);
      })
      .onNodeDragEnd((node, moved) => {
        // A layout that was still settling carries on; a settled one is left as arranged.
        this.heat = this.heatAfterDrag ?? 0;
        this.heatAfterDrag = null;
        this.forces.setHeat(this.heat);
        this.forces.hold(null);
        // A click with a shaky hand must not silently pin: pins persist across sessions. Measured
        // over the whole drag: its last step is tiny whenever the pointer stops before letting go.
        if (node.hub?.type === 'user') {
          if (!this.live.frozen) node.fx = node.fy = undefined;
          return;
        }
        if (isDragSlop(moved.x, moved.y, this.fg.zoom())) {
          if (this.live.pins[node.uri] || this.live.frozen) return;
          node.fx = undefined;
          node.fy = undefined;
          return;
        }
        node.fx = node.x;
        node.fy = node.y;
        this.live.onPin(node.uri, node.x ?? 0, node.y ?? 0);
      })
      .onEngineTick(() => {
        this.pickDirty = true;
        this.touchPlaces();
      })
      .onEngineStop(() => {
        if (this.heatAfterDrag !== null) return;
        const from = this.capturePositions();
        this.forces.finish(() => {
          this.settling = false;
          this.startGlide(from);
          this.pickDirty = true;
          // Packing only moved things: new positions, the styles stay as they are.
          this.touchPlaces();
          this.nudge();
          this.keepMovedPins();
          if (this.fitted) return;
          this.fitted = true;
          this.fg.zoomToFit(this.duration(FIRST_FIT_MS), FIT_PADDING);
        });
      })
      .onRenderFramePre((ctx) => this.paintBase(ctx))
      .onRenderFramePost((ctx, scale) => this.paintDetail(ctx, scale));

    this.surface = el.querySelector('canvas')!;
    this.surface.style.position = 'relative';
    const { signal } = this.input;
    for (const type of ['pointermove', 'pointerenter', 'pointerup'] as const)
      this.surface.addEventListener(type, this.trackPointer, { signal });
    this.surface.addEventListener('pointerleave', () => this.clearPointer(), { signal });
    this.surface.addEventListener('pointercancel', () => this.clearPointer(), { signal });
    el.addEventListener(
      'wheel',
      (event) => {
        const pan = wheelPan(event, this.surface.clientWidth, this.surface.clientHeight);
        if (!pan) return;
        event.preventDefault();
        event.stopPropagation();
        const center = this.fg.centerAt();
        const k = this.fg.zoom();
        this.fg.centerAt(center.x + pan.x / k, center.y + pan.y / k, 0);
      },
      { capture: true, passive: false, signal },
    );
    const host = this.surface.parentElement;
    this.gl = host ? GlLayer.create(host, () => this.dropGl()) : null;
    this.atlas = this.gl ? new CoverAtlas(this.gl, () => this.nudge()) : null;
    this.guides = host
      ? new Guides(
          host,
          (uri, event) => {
            const node = this.renderNodes.get(uri);
            if (node && event.shiftKey) return this.live.onToggleMark(node);
            if (node) this.live.onSelect(node);
            this.centerOn(uri);
          },
          (uri) => this.clearPointer(uri),
        )
      : null;
    onSpriteReady(() => this.nudge());
    this.applyBackground();

    this.forces.attach(this.fg);
    this.applyPhysics();

    const resize = () => this.fg.width(el.clientWidth).height(el.clientHeight);
    resize();
    this.observer = new ResizeObserver(resize);
    this.observer.observe(el);
  }

  private get live(): LiveProps {
    return this.latest.current;
  }

  private duration(ms: number): number {
    return this.live.reducedMotion ? 0 : ms;
  }

  private radiusOf = (node: RenderNode): number =>
    effectiveRadius(node.radius, node.degree, this.live.sizeByDegree);

  private localPoint(event: MouseEvent) {
    const rect = this.surface.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) * this.surface.clientWidth) / rect.width,
      y: ((event.clientY - rect.top) * this.surface.clientHeight) / rect.height,
    };
  }

  // Bubble by bubble, like painting: only the contents of a bubble under the pointer are tested.
  private nodeAt(point: { x: number; y: number }): RenderNode | null {
    const { x, y } = this.fg.screen2GraphCoords(point.x, point.y);
    const zoom = this.fg.zoom();
    const { nodes, radii, riderStart, coreCount } = this;
    if (this.riderAlpha > 0) {
      const pad = 2 / zoom;
      for (let c = coreCount - 1; c >= 0; c -= 1) {
        const hub = nodes[c];
        const disc = hub.discRadius;
        if (!disc || hub.x === undefined || hub.y === undefined) continue;
        const dx = x - hub.x;
        const dy = y - hub.y;
        if (dx * dx + dy * dy > (disc + pad) ** 2) continue;
        const hit = pickDot(nodes, radii, x, y, zoom, riderStart[c + 1], riderStart[c]);
        if (hit) return hit;
      }
    }
    return pickDot(nodes, radii, x, y, zoom, coreCount);
  }

  private trackPointer = (event: PointerEvent): void => {
    if (event.buttons || event.pointerType === 'touch') return this.clearPointer();
    this.pointer = this.localPoint(event);
    if (!this.pickDirty) this.nudge();
    this.pickDirty = true;
  };

  private clearPointer(uri: string | null = null): void {
    this.pointer = null;
    this.setHover(uri);
  }

  private setHover(uri: string | null): void {
    if (this.hoverUri === uri) return;
    this.hoverStale.push(this.hoverUri, uri);
    this.hoverUri = uri;
    this.surface.style.cursor = this.pointer && uri ? 'pointer' : '';
    this.nudge();
    if (!this.selectedUri) this.settleFocus(uri ? HOVER_REST_MS : HOVER_LEAVE_MS);
  }

  private clickAt(event: MouseEvent): void {
    const node = this.nodeAt(this.localPoint(event));
    if (!node) return this.live.onBackgroundClick();
    if (event.shiftKey) return this.live.onToggleMark(node);
    const now = Date.now();
    const doubled = this.lastClick.uri === node.uri && now - this.lastClick.at < DOUBLE_CLICK_MS;
    this.lastClick = { uri: node.uri, at: now };
    if (doubled) this.live.onExpand(node);
    else this.live.onSelect(node);
  }

  private openAt(event: MouseEvent): void {
    const node = this.nodeAt(this.localPoint(event));
    if (node) openUriInClient(node.uri);
  }

  // A run already in progress keeps the hotter of the two, so a refine cannot cut a layout short.
  private warm(heat: number): void {
    this.heat = this.settling ? Math.max(this.heat, heat) : heat;
    this.settling = true;
    this.forces.setHeat(this.heat);
  }

  private dropGl(): void {
    if (this.destroyed || !this.gl) return;
    this.atlas?.close();
    this.atlas = null;
    this.gl.destroy();
    this.gl = null;
    // force-graph draws the links itself from now on.
    this.fg.graphData({ nodes: this.forces.core, links: this.links });
    this.applyBackground();
  }

  private capturePositions(): Float64Array {
    const { nodes } = this;
    const at = new Float64Array(nodes.length * 2);
    for (let i = 0; i < nodes.length; i++) {
      at[i * 2] = nodes[i].x ?? NaN;
      at[i * 2 + 1] = nodes[i].y ?? NaN;
    }
    return at;
  }

  // The final packing moved things in one go; they are put back and eased to their new place.
  private startGlide(from: Float64Array): void {
    const ms = this.duration(GLIDE_MS);
    const { nodes } = this;
    if (!ms || from.length !== nodes.length * 2) return;
    // Contents nobody can see go straight to their place: hidden at this zoom, or in a bubble
    // well outside the view. Bubbles themselves always glide; there are few of them.
    const { view } = this.frame;
    const marginX = view.right - view.left;
    const marginY = view.bottom - view.top;
    const ridersShown = this.riderAlpha > 0;
    const seen = new Uint8Array(this.coreCount);
    const inView = (hub: RenderNode): boolean => {
      const c = hub.slot!;
      if (!seen[c]) {
        const x = hub.x ?? 0;
        const y = hub.y ?? 0;
        const extent = hub.discRadius || this.radiusOf(hub);
        const near =
          x + extent > view.left - marginX &&
          x - extent < view.right + marginX &&
          y + extent > view.top - marginY &&
          y - extent < view.bottom + marginY;
        seen[c] = near ? 1 : 2;
      }
      return seen[c] === 1;
    };
    // A step too short to see on screen is taken at once.
    const least = Math.max(0.5, GLIDE_FROM_PX / this.frame.scale);
    const moved: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const was = from[i * 2];
      if (Number.isNaN(was)) continue;
      const dx = Math.abs(was - (nodes[i].x ?? was));
      const dy = Math.abs(from[i * 2 + 1] - (nodes[i].y ?? from[i * 2 + 1]));
      if (dx <= least && dy <= least) continue;
      const hub = i < this.coreCount ? undefined : nodes[i].hub;
      if (hub && (!ridersShown || !inView(hub))) continue;
      moved.push(i);
    }
    if (!moved.length) return;
    const index = Int32Array.from(moved);
    const start = new Float64Array(index.length * 2);
    const end = new Float64Array(index.length * 2);
    index.forEach((i, k) => {
      start[k * 2] = from[i * 2];
      start[k * 2 + 1] = from[i * 2 + 1];
      end[k * 2] = nodes[i].x!;
      end[k * 2 + 1] = nodes[i].y!;
    });
    this.glide = { nodes, index, from: start, to: end, start: performance.now(), ms };
    this.stepGlide();
  }

  private stepGlide(): void {
    const glide = this.glide;
    if (!glide) return;
    // The graph was rearranged since: whatever was gliding goes straight to where it was headed.
    if (glide.nodes !== this.nodes) return this.endGlide();
    const t = Math.min(1, (performance.now() - glide.start) / glide.ms);
    const ease = 1 - (1 - t) ** 3;
    const { index, from, to, nodes } = glide;
    for (let k = 0; k < index.length; k++) {
      const node = nodes[index[k]];
      node.x = from[k * 2] + (to[k * 2] - from[k * 2]) * ease;
      node.y = from[k * 2 + 1] + (to[k * 2 + 1] - from[k * 2 + 1]) * ease;
    }
    if (!this.placesStale) this.glidePlaces = index;
    this.placesStale = true;
    this.pickDirty = true;
    if (t < 1) this.nudge();
    else this.glide = null;
  }

  private endGlide(): void {
    const glide = this.glide;
    if (!glide) return;
    this.glide = null;
    const { index, to, nodes } = glide;
    for (let k = 0; k < index.length; k++) {
      nodes[index[k]].x = to[k * 2];
      nodes[index[k]].y = to[k * 2 + 1];
    }
    this.touchPlaces();
  }

  private touchPlaces(): void {
    this.placesStale = true;
    this.glidePlaces = null;
  }

  private dimAlpha(): number {
    const depth =
      this.focusUri && this.focusUri === this.selectedUri ? DIM_ALPHA.held : DIM_ALPHA.hover;
    return 1 - (1 - depth) * this.dimMix;
  }

  // A frame without restyling: enough for a cover that has just arrived.
  nudge(): void {
    if (!this.destroyed) this.fg.nodeColor(this.fg.nodeColor());
  }

  /** The node whose links light up: the focus, unless it is already on its way out. */
  private get hotUri(): string | null {
    return this.focusLive ? this.focusUri : null;
  }

  // The focus follows the selection, or else whatever the pointer has come to rest on.
  private settleFocus(delay: number): void {
    clearTimeout(this.hoverTimer);
    const settle = () => this.focusOn(this.selectedUri ?? this.hoverUri);
    if (delay) this.hoverTimer = setTimeout(settle, delay);
    else settle();
  }

  private focusOn(uri: string | null): void {
    if (this.destroyed) return;
    if (!uri) {
      // Kept until the dimming has faded out, so the picture eases back instead of snapping.
      if (!this.focusLive) return;
      this.focusLive = false;
    } else {
      if (this.focusLive && uri === this.focusUri) return;
      this.focusUri = uri;
      this.focusSet = neighborhoodUris(this.live.graph, uri);
      this.focusLive = true;
    }
    this.focusStale = true;
    this.nudge();
  }

  // One step of the fade between the plain picture and the dimmed one.
  private fadeFocus(): void {
    const target = this.focusLive ? 1 : 0;
    if (this.dimMix === target) return;
    const now = performance.now();
    const step = (this.fadeAt ? Math.min(64, now - this.fadeAt) : 16) / FOCUS_FADE_MS;
    this.fadeAt = now;
    this.dimMix = this.live.reducedMotion
      ? target
      : Math.min(1, Math.max(0, this.dimMix + (target ? step : -step)));
    // The fade itself is a uniform; the styles are only rewritten once it is over.
    if (this.dimMix !== target) return this.nudge();
    this.fadeAt = 0;
    if (target) return;
    this.focusUri = null;
    this.focusSet = null;
    this.focusStale = true;
  }

  // Two pins that overlapped were moved apart; their new places are what should be kept.
  private keepMovedPins(): void {
    const { pins, onPin } = this.live;
    for (const [uri, pin] of Object.entries(pins)) {
      const node = this.renderNodes.get(uri);
      if (node?.fx == null || node.fy == null || node.hub?.type === 'user') continue;
      if (Math.abs(node.fx - pin.x) > PIN_MOVED || Math.abs(node.fy - pin.y) > PIN_MOVED)
        onPin(uri, node.fx, node.fy);
    }
  }

  private colorOf(node: RenderNode): string {
    const { live } = this;
    const tint =
      live.tintGroups && node.type === 'track' ? (node.hub?.tint ?? node.tint) : undefined;
    return tint ?? live.nodeColor(node);
  }

  private flagsOf(node: RenderNode): number {
    const { live, focusUri, focusSet } = this;
    const active = node.uri === this.hotUri;
    const hovered = !active && node.uri === this.hoverUri;
    const dimmed =
      focusUri !== null &&
      !hovered &&
      !this.branch.has(node.uri) &&
      !live.friendHighlight?.music.has(node.uri) &&
      !focusSet!.has(node.uri);
    const near = focusUri !== null && !dimmed && !active && !hovered;
    return (
      (dimmed ? FLAG_DIM : 0) |
      (active ? FLAG_ACTIVE : 0) |
      (hovered ? FLAG_HOVER : 0) |
      (near ? FLAG_NEAR : 0) |
      (live.marked.has(node.uri) ? FLAG_MARKED : 0)
    );
  }

  private restyle(): void {
    const { nodes, links, bubbles, gl, live } = this;
    if (this.flags.length < nodes.length) {
      const room = nodes.length + 1024;
      this.flags = new Uint8Array(room);
      this.radii = new Float32Array(room);
      this.handover = new Float32Array(room);
      this.cells = new Int32Array(room);
    }
    const { flags, radii, handover, cells, coreCount } = this;
    // The order of the nodes may have changed, and with it every index the cover lookup holds.
    this.artIndex = null;
    const specials: number[] = [];
    const branch = new Set(live.socialPath);
    for (const path of live.musicPaths ?? []) for (const uri of path.uris) branch.add(uri);
    this.branch = branch;

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      node.slot = i;
      flags[i] = this.flagsOf(node);
      radii[i] = this.radiusOf(node);
      if (
        i >= coreCount &&
        (flags[i] & FLAG_SPECIAL ||
          live.expandingUri === node.uri ||
          (live.pins[node.uri] !== undefined && node.hub?.type !== 'user'))
      )
        specials.push(i);

      this.updateCover(i);
      const hub = i >= coreCount ? node.hub : undefined;
      gl?.styleNode(
        i,
        radii[i],
        parseColor(this.colorOf(node)),
        handover[i] * HANDOVER_SLACK,
        cells[i],
        node.born ?? 0,
        (flags[i] & FLAG_DIM) !== 0,
        hub ? (hub.discRadius ?? 0) : 0,
        hub ? (hub.discRadius ?? 0) * Math.sqrt(Math.PI / Math.max(1, hub.riderCount ?? 1)) : 0,
        seedOf(node),
      );
    }
    this.specialIdx = specials;
    this.litHot = this.hotUri;
    let largest = 0;
    for (const hub of bubbles) largest = Math.max(largest, hub.discRadius ?? 0);
    this.largestDisc = largest;
    this.collectNear();
    if (this.riderMax.length < coreCount) this.riderMax = new Float32Array(coreCount + 256);
    for (let c = 0; c < coreCount; c += 1) {
      let largest = 0;
      for (let i = this.riderStart[c]; i < this.riderStart[c + 1]; i += 1)
        largest = Math.max(largest, radii[i]);
      this.riderMax[c] = largest;
    }
    if (!gl) return;

    bubbles.forEach((hub, k) =>
      gl.styleBackdrop(
        k,
        (hub.discRadius ?? 0) + BUBBLE_BACKDROP_PAD,
        parseColor(hub.tint ?? live.palette.link),
        live.tintGroups ? BACKDROP_ALPHA : 0,
      ),
    );

    const colors = new Map<string, Rgba>();
    for (let i = 0; i < links.length; i += 1) this.styleLinkAt(i, colors);
    gl.commitStyles();
  }

  private styleLinkAt(i: number, colors: Map<string, Rgba>): void {
    const link = this.links[i];
    const source = link.source as RenderNode;
    const target = link.target as RenderNode;
    const hot = this.hotUri;
    const lit = hot !== null && (source.uri === hot || target.uri === hot);
    const within = source.hub === target || target.hub === source;
    const kind = connectionType(link.type, target.type);
    let color = colors.get(kind);
    if (!color) colors.set(kind, (color = parseColor(this.live.palette.color[kind])));
    this.gl!.styleLink(
      i,
      color,
      lit ? 0.85 : within ? 0.32 : 0.32 * CROSS_LINK_ALPHA,
      lit ? 1.4 : 0.85,
      !lit,
    );
  }

  /** Recomputes one node's flags; the GPU learns only what changed. */
  private restyleFlags(i: number): boolean {
    const node = this.nodes[i];
    const next = this.flagsOf(node);
    const before = this.flags[i];
    if (next === before) return false;
    this.flags[i] = next;
    if ((next ^ before) & FLAG_DIM) this.gl?.styleDim(i, (next & FLAG_DIM) !== 0);
    this.restyleCover(i);
    if (i >= this.coreCount && next & FLAG_SPECIAL && !this.specialIdx.includes(i))
      this.specialIdx.push(i);
    return true;
  }

  // A focus change touches every node's dimming but only the links around the old and new focus.
  private restyleFocus(): void {
    const { nodes, links, gl } = this;
    let changed = false;
    for (let i = 0; i < nodes.length; i += 1) changed = this.restyleFlags(i) || changed;
    if (changed) gl?.commitCovers();
    this.collectNear();
    const hot = this.hotUri;
    const before = this.litHot;
    this.litHot = hot;
    if (!gl || hot === before) return;
    const colors = new Map<string, Rgba>();
    for (let i = 0; i < links.length; i += 1) {
      const { source, target } = links[i] as { source: RenderNode; target: RenderNode };
      if (
        source.uri === hot ||
        target.uri === hot ||
        source.uri === before ||
        target.uri === before
      )
        this.styleLinkAt(i, colors);
    }
    gl.commitLinkStyles();
  }

  // The connections of the focus that get a name, looked up once per focus instead of per frame.
  private collectNear(): void {
    const { focusSet, nodes, flags } = this;
    // In buckets rather than sorted: a profile can be connected to tens of thousands of tracks.
    const buckets: number[][] = [[], [], [], []];
    for (const uri of focusSet ?? []) {
      const node = this.renderNodes.get(uri);
      const i = node?.slot;
      if (i === undefined || nodes[i] !== node || !(flags[i] & FLAG_NEAR)) continue;
      const bucket = buckets[NEAR_ORDER[node.type]];
      if (bucket.length < NEAR_MAX) bucket.push(i);
    }
    this.nearIdx = buckets.flat().slice(0, NEAR_MAX);
  }

  private restyleHover(): void {
    let changed = false;
    for (const uri of this.hoverStale) {
      const node = uri ? this.renderNodes.get(uri) : undefined;
      const i = node?.slot;
      if (i === undefined || this.nodes[i] !== node) continue;
      changed = this.restyleFlags(i) || changed;
    }
    this.hoverStale.length = 0;
    if (changed) this.gl?.commitCovers();
  }

  private paintBase(ctx: CanvasRenderingContext2D): void {
    this.mainPass = true;
    this.hitBounds = null;
    this.stepGlide();
    this.fadeFocus();
    const uploaded = this.atlas?.flush() ?? [];
    const restyled = this.looksStale;
    if (restyled) {
      this.restyle();
      this.looksStale = false;
      this.focusStale = false;
      this.hoverStale.length = 0;
    } else if (this.focusStale) {
      this.restyleFocus();
      this.focusStale = false;
      this.hoverStale.length = 0;
    } else if (this.hoverStale.length) this.restyleHover();
    if (restyled) {
      // A full restyle has already read every cover.
    } else if (this.artworkStale) {
      // New addresses can belong to any node, so all of them are looked at once.
      this.artIndex = null;
      let changed = false;
      for (let i = 0; i < this.nodes.length; i++) changed = this.restyleCover(i) || changed;
      if (changed) this.gl?.commitCovers();
    } else if (uploaded.length || this.artworkFound.length) {
      let changed = false;
      for (const uri of this.artworkFound) {
        const node = this.renderNodes.get(uri);
        const i = node?.slot;
        if (i !== undefined && this.nodes[i] === node) changed = this.restyleCover(i) || changed;
      }
      if (uploaded.length) {
        const index = (this.artIndex ??= this.indexArt());
        for (const url of uploaded)
          for (const i of index.get(url) ?? []) changed = this.restyleCover(i) || changed;
      }
      if (changed) this.gl?.commitCovers();
    }
    this.artworkStale = false;
    this.artworkFound.length = 0;
    this.drawGl(ctx);
    // New arrivals grow in on the GPU; it only needs frames for as long as that lasts.
    if (performance.now() < this.fadeUntil) this.nudge();
  }

  private indexArt(): Map<string, number[]> {
    const index = new Map<string, number[]>();
    this.nodes.forEach((node, i) => {
      if (!node.art) return;
      const list = index.get(node.art);
      if (list) list.push(i);
      else index.set(node.art, [i]);
    });
    return index;
  }

  private restyleCover(i: number): boolean {
    if (!this.updateCover(i)) return false;
    this.gl?.styleCover(i, this.handover[i] * HANDOVER_SLACK, this.cells[i]);
    return true;
  }

  private updateCover(i: number): boolean {
    const node = this.nodes[i];
    const url = this.images.get(node.uri);
    // Kept on the node, not by index: the order of the nodes changes with every update.
    if (url !== node.artFor || node.art === undefined) {
      node.artFor = url;
      node.art = url ? coverUrl(url, 'small') : '';
      // A stale entry under the old address only costs a look at this node; no rebuild needed.
      if (node.art && this.artIndex) {
        const list = this.artIndex.get(node.art);
        if (list) list.push(i);
        else this.artIndex.set(node.art, [i]);
      }
    }
    const cell = node.art ? (this.atlas?.cellOf(node.art) ?? -1) : -1;
    const handover =
      cell >= 0
        ? 0
        : this.flags[i] & FLAG_SPECIAL
          ? -1
          : node.type !== 'track'
            ? PLACEHOLDER_FROM_PX
            : 0;
    const changed = cell !== this.cells[i] || handover !== this.handover[i];
    this.cells[i] = cell;
    this.handover[i] = handover;
    return changed;
  }

  /** `found` names the nodes that got a cover address; without it every node is looked at. */
  artworkChanged(found?: readonly string[]): void {
    if (found) this.artworkFound.push(...found);
    else this.artworkStale = true;
    this.nudge();
  }

  private drawGl(ctx: CanvasRenderingContext2D): void {
    const { gl, surface } = this;
    const { a, e, f } = ctx.getTransform();
    this.riderAlpha = smoothstep(RIDER_HIDE_PX, RIDER_SHOW_PX, TRACK_RADIUS * a);
    if (!gl) return;
    gl.resize(surface.width, surface.height);
    const pixelRatio = surface.width / (surface.clientWidth || surface.width);
    // Only worth drawing the contents for while some bubble is large enough to show a sample.
    const fill = this.riderAlpha < 1 && this.largestDisc * a > FILL_FROM_PX * pixelRatio;
    const focus = this.focusUri !== null ? this.dimMix : 0;
    const riders = this.riderAlpha > 0 || fill || focus > 0;
    if (this.placesStale || (riders && !this.ridersPlaced)) {
      // Far out only the bubbles move on screen; their contents are written once they show.
      const limit = riders ? Infinity : this.coreCount;
      const only = riders && !this.ridersPlaced ? null : this.glidePlaces;
      if (only) gl.syncSome(only, limit);
      else gl.syncPositions(limit);
      this.ridersPlaced = riders;
      this.placesStale = false;
      this.glidePlaces = null;
    }
    const crowd = this.links.length / LINK_FADE_FROM;
    gl.draw({
      now: clock(),
      dimAlpha: this.dimAlpha(),
      riderFrom: this.coreCount,
      linkRiderFrom: this.coreLinkCount,
      riderAlpha: this.riderAlpha,
      fill,
      fillFrom: FILL_FROM_PX * pixelRatio,
      fillTo: FILL_TO_PX * pixelRatio,
      fillSpacing: FILL_SPACING_PX * pixelRatio,
      focus,
      scale: a,
      x: e,
      y: f,
      pixelRatio,
      background: parseColor(this.live.palette.background),
      link: parseColor(this.live.palette.link),
      fadeLength: LINK_FADE_LENGTH,
      fadeFloor: Math.min(1, Math.max(LINK_FADE_FLOOR, 1 / crowd)),
      backdropRim: BACKDROP_RIM,
    });
  }

  private paintDetail(ctx: CanvasRenderingContext2D, scale: number): void {
    this.mainPass = false;
    if (this.pickDirty && this.pointer) this.setHover(this.nodeAt(this.pointer)?.uri ?? null);
    this.pickDirty = false;
    const { nodes, gl, live, paint, labels, frame, coreCount, riderStart } = this;
    const view = boundsOf(ctx);
    const pixelRatio = this.surface.width / (this.surface.clientWidth || this.surface.width);
    // Without the GPU layer drawGl does not run, so the level of detail is worked out here.
    if (!gl)
      this.riderAlpha = smoothstep(RIDER_HIDE_PX, RIDER_SHOW_PX, TRACK_RADIUS * scale * pixelRatio);
    Object.assign(frame, {
      scale,
      view,
      reach: LABEL_REACH_PX / scale,
      pixelRatio,
      asks: COVER_ASKS_PER_FRAME,
    });
    paint.palette = live.palette;
    paint.sizeByDegree = live.sizeByDegree;
    paint.dimAlpha = this.dimAlpha();
    labels.length = 0;
    nextSpriteFrame();
    this.missingArtwork.length = 0;
    if (!gl) this.paintBackdrops(ctx);
    if (live.socialPath?.length) this.paintPath(ctx, scale, live.socialPath, 'user', false);
    if (live.rootUri && (!live.selectedUri || live.selectedUri === live.rootUri)) {
      for (const uri of live.friendHighlight?.profiles ?? [])
        this.paintPath(ctx, scale, [live.rootUri, uri], 'user', true);
    }
    for (const path of live.musicPaths ?? [])
      this.paintPath(ctx, scale, path.uris, path.type, true);

    if (this.painted.length < nodes.length) this.painted = new Uint32Array(nodes.length + 1024);
    const stamp = ++this.paintStamp;
    const ridersShown = this.riderAlpha > 0;
    const { reach } = frame;
    // Covers are asked for and kept alive every few frames; in between, contents too small for
    // an avatar or a label have nothing for this layer to do.
    const coverPass = stamp % COVER_SCAN_FRAMES === 0;
    frame.coverPass = coverPass;
    const smallest = gl
      ? Math.min(coverPass ? COVER_FROM_PX / pixelRatio : Infinity, DETAIL_FROM_PX)
      : 0;
    // Culled bubble by bubble: what lies outside the view is skipped with all of its contents.
    for (let c = 0; c < coreCount; c += 1) {
      const hub = nodes[c];
      const { x, y } = hub;
      if (x === undefined || y === undefined) continue;
      const extent = (hub.discRadius || this.radii[c]) + reach;
      if (
        x + extent < view.left ||
        x - extent > view.right ||
        y + extent < view.top ||
        y - extent > view.bottom
      )
        continue;
      this.paintOne(ctx, c, stamp);
      // Contents too small for a cover, a label or an avatar leave nothing for this layer to do.
      // They come largest first, so the loop stops at the first one that small.
      if (!ridersShown || this.riderMax[c] * scale < smallest) continue;
      for (let i = riderStart[c]; i < riderStart[c + 1]; i += 1) {
        if (this.radii[i] * scale < smallest) break;
        this.paintOne(ctx, i, stamp);
      }
    }
    // Selected, marked or pinned contents are decorated even when their bubble is a dot.
    for (const i of this.specialIdx) if (i < nodes.length) this.paintOne(ctx, i, stamp);
    // What the focus is connected to is named even where it is too small to see otherwise.
    for (const i of this.nearIdx) if (i < nodes.length) this.paintOne(ctx, i, stamp);

    this.requestMissingArtwork();
    this.paintLabels(ctx, scale);
    this.placeGuides(ctx);
  }

  private paintOne(ctx: CanvasRenderingContext2D, i: number, stamp: number): void {
    if (this.painted[i] === stamp) return;
    this.painted[i] = stamp;
    const { nodes, flags, radii, handover, cells, gl, atlas, live, paint, labels, frame } = this;
    const { scale, view, reach, pixelRatio } = frame;
    const node = nodes[i];
    const { x, y } = node;
    if (x === undefined || y === undefined) return;
    const r = radii[i];
    if (
      x + r < view.left - reach ||
      x - r > view.right + reach ||
      y + r < view.top - reach ||
      y - r > view.bottom
    )
      return;

    const px = r * scale;
    const flag = flags[i];
    const special = (flag & FLAG_SPECIAL) !== 0;
    const inView =
      x + r >= view.left && x - r <= view.right && y + r >= view.top && y - r <= view.bottom;
    if (frame.coverPass && inView && px * pixelRatio >= COVER_FROM_PX) {
      // Only what is looked at is fetched: its cover if the address is known, else the address.
      if (cells[i] >= 0) atlas!.touch(cells[i]);
      else if (node.art && atlas && frame.asks > 0) {
        if (atlas.request(node.art, node.artFor)) frame.asks -= 1;
      } else if (!node.art && live.onWantArtwork) {
        this.missingArtwork.push(node.uri);
      }
    }
    const near = (flag & FLAG_NEAR) !== 0;
    // Nearly every node of a wide view leaves here: the GPU layer has drawn all there is.
    if (gl && !special && !near && px < DETAIL_FROM_PX) return;

    if (px >= LABEL_MIN_SCREEN_RADIUS || special || near) labels.push(i);
    const handed = handover[i] < 0 || (handover[i] > 0 && px >= handover[i]);
    // Up close the atlas thumbnail turns soft, so a full-size cover goes on top.
    const closeUp = px >= CLOSE_UP_PX && (handed || (cells[i] >= 0 && !(flag & FLAG_DIM)));
    const pinned = live.pins[node.uri] !== undefined && node.hub?.type !== 'user';
    const expanding = live.expandingUri === node.uri;
    if (!inView) return;
    const profileRim =
      node.type === 'user' && live.guides && showsProfileRim(px)
        ? profilePinColor(node.uri, live.rootUri, live.guides)
        : undefined;
    if (gl && !handed && !special && !closeUp && !pinned && !expanding && !profileRim) return;
    paint.profileRim = profileRim;

    paint.color = this.colorOf(node);
    paint.emphasis =
      flag & FLAG_ACTIVE
        ? 'active'
        : flag & FLAG_HOVER
          ? 'hover'
          : flag & FLAG_DIM
            ? 'dim'
            : 'none';
    paint.marked = (flag & FLAG_MARKED) !== 0;
    paint.expandable = canExpand(node) && !live.expanded.has(node.uri);
    paint.expanding = expanding;
    paint.pinned = pinned;
    paint.base = !gl || handed;
    paint.closeUp = gl ? closeUp : px >= COVER_FROM_PX;
    // What has just arrived grows in on the GPU; its decorations fade in with it.
    const age = node.born ? (clock() - node.born) / (BIRTH_MS / 1000) : 1;
    if (age < 1) ctx.globalAlpha = Math.max(0, age);
    paintNode(node, ctx, scale, paint);
    if (age < 1) ctx.globalAlpha = 1;
  }

  private requestMissingArtwork(): void {
    const request = this.live.onWantArtwork;
    const missing = this.missingArtwork;
    if (!request || !missing.length) return;
    let remaining = ARTWORK_WANTS_PER_FRAME;
    let index = this.artworkOffset % missing.length;
    for (let i = 0; i < missing.length && remaining; i++) {
      const result = request(missing[index]);
      if (result === 'busy') break;
      if (result) remaining--;
      index = (index + 1) % missing.length;
    }
    // Alternate regions of the view as slots free up, even if thousands of nodes need artwork.
    if (remaining < ARTWORK_WANTS_PER_FRAME)
      this.artworkOffset = index + Math.floor(missing.length * 0.618);
  }

  private placeGuides(ctx: CanvasRenderingContext2D): void {
    const { guides, live, surface } = this;
    if (!guides || !live.guides) return;
    const { a, e, f } = ctx.getTransform();
    const pixelRatio = surface.width / (surface.clientWidth || surface.width);
    guides.update(
      this.people,
      live.rootUri,
      {
        scale: a / pixelRatio,
        x: e / pixelRatio,
        y: f / pixelRatio,
        width: surface.clientWidth,
        height: surface.clientHeight,
      },
      live.guides,
      this.radiusOf,
      this.images,
      live.palette,
    );
  }

  private paintPath(
    ctx: CanvasRenderingContext2D,
    scale: number,
    uris: readonly string[],
    type: NodeType,
    glow: boolean,
  ): void {
    paintConnectionPath(
      ctx,
      scale,
      uris,
      this.renderNodes,
      this.radiusOf,
      this.live.palette.color[type],
      type,
      glow,
    );
  }

  // Without the GPU layer the bubbles' backdrops are a handful of plain discs.
  private paintBackdrops(ctx: CanvasRenderingContext2D): void {
    if (!this.live.tintGroups) return;
    ctx.globalAlpha = BACKDROP_ALPHA;
    for (const hub of this.bubbles) {
      if (hub.x === undefined || hub.y === undefined || !hub.tint) continue;
      ctx.fillStyle = hub.tint;
      ctx.beginPath();
      ctx.arc(hub.x, hub.y, (hub.discRadius ?? 0) + BUBBLE_BACKDROP_PAD, 0, TWO_PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Emphasised nodes first, then the largest: whoever claims its cells first keeps its label.
  private paintLabels(ctx: CanvasRenderingContext2D, scale: number): void {
    const { nodes, flags, radii, labels, labelCells, live, paint } = this;
    if (!labels.length) return;
    const rank = (i: number) =>
      (flags[i] & FLAG_SPECIAL ? 1e6 : flags[i] & FLAG_NEAR ? 5e5 - NEAR_ORDER[nodes[i].type] : 0) +
      radii[i];
    labels.sort((a, b) => rank(b) - rank(a) || a - b);
    labelCells.clear();
    let painted = 0;

    for (const i of labels) {
      const node = nodes[i];
      const special = (flags[i] & FLAG_SPECIAL) !== 0;
      const r = radii[i];
      const half = (node.shortLabel.length * LABEL_CHAR_PX) / 2;
      const top = (node.y! + r) * scale;
      const firstColumn = Math.floor((node.x! * scale - half) / LABEL_CELL_W);
      const lastColumn = Math.floor((node.x! * scale + half) / LABEL_CELL_W);
      const row = Math.floor(top / LABEL_CELL_H);
      let free = true;
      for (let column = firstColumn; free && column <= lastColumn; column += 1)
        free = !labelCells.has(column + row * 65536) && !labelCells.has(column + (row + 1) * 65536);
      if (!free && !special) continue;
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        labelCells.add(column + row * 65536);
        labelCells.add(column + (row + 1) * 65536);
      }
      const dimmed = (flags[i] & FLAG_DIM) !== 0 && !(flags[i] & FLAG_MARKED);
      // A name shown only because of the focus comes and goes with it.
      const onlyNear = (flags[i] & FLAG_NEAR) !== 0 && radii[i] * scale < LABEL_MIN_SCREEN_RADIUS;
      ctx.globalAlpha = dimmed ? paint.dimAlpha : onlyNear ? this.dimMix : 1;
      paintLabel(node, ctx, scale, r, live.palette);
      if (++painted >= MAX_LABELS) break;
    }
    ctx.globalAlpha = 1;
  }

  private paintHitArea(
    node: RenderNode,
    color: string,
    ctx: CanvasRenderingContext2D,
    scale: number,
  ): void {
    const { x, y } = node;
    if (x === undefined || y === undefined) return;
    const view = (this.hitBounds ??= boundsOf(ctx));
    // A bubble is grabbed by its anchor; the space between its contents pans the view.
    const r = this.radiusOf(node) + HIT_PAD_PX / scale;
    if (r * scale < MIN_GRAB_PX) return;
    if (x + r < view.left || x - r > view.right || y + r < view.top || y - r > view.bottom) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.fill();
  }

  /** force-graph has no redraw hook; re-setting nodeColor repaints without touching the sim. */
  redraw(): void {
    this.looksStale = true;
    this.fg.nodeColor(this.fg.nodeColor());
  }

  /** The node the view has selected. It holds the highlight until it is deselected. */
  select(uri: string | null): void {
    this.selectedUri = uri;
    this.settleFocus(0);
  }

  /** Drops hover and focus that the current filters have taken off screen. */
  dropHiddenFocus(shown: Set<string>): void {
    this.focusStale = true;
    if (this.hoverUri && !shown.has(this.hoverUri)) this.hoverUri = null;
    if (this.focusUri && !shown.has(this.focusUri)) {
      this.focusUri = null;
      this.focusSet = null;
      this.focusLive = false;
      this.dimMix = 0;
    }
    this.settleFocus(0);
  }

  /**
   * `fresh` lays the graph out from scratch; otherwise the settled layout is only relaxed.
   * The grouping is worked out on a worker while the current picture keeps moving; updates that
   * arrive meanwhile are merged and applied after it.
   */
  setData(nodes: RenderNode[], links: RenderLink[], fresh: boolean): void {
    const queued = this.queuedData;
    this.queuedData = { nodes, links, fresh: fresh || Boolean(queued?.fresh) };
    if (queued || this.applying) return;
    setTimeout(() => void this.applyQueuedData(), 0);
  }

  private async applyQueuedData(): Promise<void> {
    const queued = this.queuedData;
    if (!queued || this.applying || this.destroyed) return;
    this.queuedData = null;
    this.applying = true;
    try {
      const pending = await this.forces.planGraph(queued.nodes, queued.links, this.renderNodes);
      if (!this.destroyed) this.applyData(queued.nodes, queued.links, queued.fresh, pending);
    } finally {
      this.applying = false;
    }
    if (this.destroyed) return;
    if (this.queuedData) {
      setTimeout(() => void this.applyQueuedData(), 0);
      return;
    }
    const center = this.centerQueued;
    const fit = this.fitQueued;
    this.centerQueued = null;
    this.fitQueued = null;
    if (fit) this.fitNodes(fit);
    if (center) this.centerOn(center);
  }

  private applyData(
    nodes: RenderNode[],
    links: RenderLink[],
    fresh: boolean,
    pending: PendingPlan,
  ): void {
    this.endGlide();
    const before = this.nodes.length;
    const churn = Math.abs(nodes.length - before) / Math.max(nodes.length, before, 1);
    // Whatever turns up after the first picture grows in; the first picture is just there.
    const born = before && !fresh ? clock() : 0;
    let arrived = false;
    for (const node of nodes) {
      if (node.born !== undefined) continue;
      node.born = born;
      arrived ||= born > 0;
    }
    if (arrived) this.fadeUntil = performance.now() + this.duration(BIRTH_MS);
    this.nodes = nodes;
    this.links = links;
    this.forces.adoptGraph(nodes, links, pending);
    this.warm(fresh || !before ? 1 : Math.min(1, REFINE_HEAT + churn));
    // force-graph runs the simulation, zoom and dragging for the bubbles only; their contents
    // follow by hand, and links are drawn by the GPU layer.
    this.fg.graphData({ nodes: this.forces.core, links: this.gl ? [] : links });
    this.followBubbles(Boolean(before) && !fresh);
    const { graph, rootUri } = this.live;
    const guideUris = new Set(rootUri ? [rootUri, ...directFriends(graph, rootUri)] : []);
    this.people = guideUris.size ? nodes.filter((node) => guideUris.has(node.uri)) : [];
    // The seeded layout is already close, so frame it now instead of after it settles.
    if (!this.fitted && nodes.length) this.fg.zoomToFit(0, FIT_PADDING);
    this.fg.resumeAnimation();
  }

  // Bubbles first and every bubble's contents in one run after them, links between bubbles
  // first: far out the GPU layer then draws a prefix, and culling skips a bubble at once.
  private arrange(): void {
    const { core, riders } = this.forces;
    // Bubbles come first, so a bubble's index in the plan is already its slot in the draw order.
    core.forEach((node, i) => (node.slot = i));
    const start = new Int32Array(core.length + 1);
    for (const rider of riders) start[rider.hub!.slot! + 1] += 1;
    for (let c = 0; c < core.length; c += 1) start[c + 1] += start[c];
    const ordered = new Array<RenderNode>(core.length + riders.length);
    core.forEach((node, i) => (ordered[i] = node));
    // The plan lists each bubble's riders largest first; the fill keeps that order.
    const fill = start.slice();
    for (const rider of riders) ordered[core.length + fill[rider.hub!.slot!]++] = rider;
    for (let c = 0; c <= core.length; c += 1) start[c] += core.length;
    this.nodes = ordered;
    this.coreCount = core.length;
    this.riderStart = start;

    const between: RenderLink[] = [];
    const inside: RenderLink[] = [];
    for (const link of this.links) {
      const source = endNode(link.source);
      const target = endNode(link.target);
      (source?.hub || target?.hub ? inside : between).push(link);
    }
    this.coreLinkCount = between.length;
    this.links = between.concat(inside);
  }

  // The bubbles are whatever the last plan made of the graph, so the layers re-read them after it.
  private followBubbles(refine = false): void {
    this.arrange();
    this.pickDirty = true;
    this.ridersPlaced = false;
    this.fg.cooldownTicks(this.forces.settleTicks(refine));
    this.bubbles = this.forces.bubbles;
    this.gl?.setGraph(this.nodes, this.links, this.bubbles);
    this.looksStale = true;
    this.touchPlaces();
  }

  applyPhysics(reheat = false): void {
    const { physics, sizeByDegree } = this.live;
    if (this.applied?.physics !== physics || this.applied.sizeByDegree !== sizeByDegree) {
      this.applied = { physics, sizeByDegree };
      this.forces.configure(physics, this.radiusOf);
      this.followBubbles();
    }
    if (reheat) {
      this.warm(1);
      this.fg.d3ReheatSimulation();
    }
    this.fg.resumeAnimation();
  }

  applyBackground(): void {
    const { background } = this.live.palette;
    // With the GPU layer underneath, force-graph's own canvas has to stay see-through.
    if (this.gl) this.surface.style.background = 'transparent';
    else this.fg.backgroundColor(background);
    if (this.surface.parentElement) this.surface.parentElement.style.background = background;
    this.fg.resumeAnimation();
    this.redraw();
  }

  resetFit(): void {
    this.fitted = false;
  }

  resume(): void {
    if (this.destroyed) return;
    this.looksStale = true;
    this.touchPlaces();
    this.fg.resumeAnimation();
    this.redraw();
  }

  /** False when the node has no projected position yet, so the caller can retry after a frame. */
  centerOn(uri: string): boolean {
    if (this.destroyed) return false;
    // A node from an update still on its way gets its place with that update.
    if (this.queuedData || this.applying) {
      this.centerQueued = uri;
      return true;
    }
    const node = this.renderNodes.get(uri);
    if (node?.x === undefined || node.y === undefined) return false;
    const ms = this.duration(FOCUS_MS);
    this.fg.centerAt(node.x, node.y, ms).zoom(FOCUS_ZOOM, ms);
    return true;
  }

  zoomBy(factor: number): void {
    this.fg.zoom(this.fg.zoom() * factor, this.duration(ZOOM_MS));
  }

  fitView(): void {
    this.fg.zoomToFit(this.duration(FIT_MS), FIT_PADDING);
  }

  // force-graph only knows the bubbles, so fitting a set that may hold their contents is done here.
  fitNodes(uris: ReadonlySet<string>): void {
    // What is to be framed may have arrived with an update still on its way.
    if (this.queuedData || this.applying) {
      this.fitQueued = uris;
      void this.applyQueuedData();
      return;
    }
    this.fitted = true;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const uri of uris) {
      const node = this.renderNodes.get(uri);
      if (node?.x === undefined || node.y === undefined) continue;
      const r = this.radiusOf(node);
      left = Math.min(left, node.x - r);
      right = Math.max(right, node.x + r);
      top = Math.min(top, node.y - r);
      bottom = Math.max(bottom, node.y + r);
    }
    if (!Number.isFinite(left)) return;
    const pad = FIT_PADDING * 2;
    const k = Math.max(
      1e-6,
      Math.min(
        (this.surface.clientWidth - pad * 2) / Math.max(right - left, 1e-6),
        (this.surface.clientHeight - pad * 2) / Math.max(bottom - top, 1e-6),
      ),
    );
    const ms = this.duration(FIT_MS);
    this.fg.centerAt((left + right) / 2, (top + bottom) / 2, ms).zoom(k, ms);
  }

  capturePng(): Promise<Blob | null> {
    return new Promise((resolve, reject) => {
      const { surface, gl } = this;
      try {
        const sheet = document.createElement('canvas');
        sheet.width = surface.width;
        sheet.height = surface.height;
        const ctx = sheet.getContext('2d');
        const source = surface.getContext('2d');
        if (!ctx || !source) return resolve(null);
        ctx.fillStyle = this.live.palette.background;
        ctx.fillRect(0, 0, sheet.width, sheet.height);
        if (gl) {
          // A WebGL canvas only holds its picture until the browser composites it.
          this.drawGl(source);
          ctx.drawImage(gl.canvas, 0, 0);
        }
        ctx.drawImage(surface, 0, 0);
        sheet.toBlob(resolve, 'image/png');
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.input.abort();
    this.forces.cancelFinish();
    this.observer.disconnect();
    onSpriteReady(() => undefined);
    clearTimeout(this.hoverTimer);
    this.guides?.destroy();
    this.atlas?.close();
    this.gl?.destroy();
    this.fg._destructor();
  }
}
