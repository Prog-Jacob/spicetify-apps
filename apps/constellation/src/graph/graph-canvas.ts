import ForceGraph from 'force-graph';
import { pickDot, wheelPan } from './map-pointer';
import { EDGE_TYPE } from '../constants';
import type { GraphPalette } from './theme';
import { openUriInClient } from '@shared/lib';
import type { MusicGraph } from './music-graph';
import { neighborhoodUris } from './node-query';
import { profilePinColor, showsProfileRim } from './profile-pins';
import { directFriends } from './social-path';
import type { GraphNode } from '../types/graph';
import { canExpand } from '../services/expand-node';
import { COVER_FROM_PX, GlLayer, parseColor } from './gl-layer';
import { CoverAtlas } from './covers';
import { coverUrl } from '../services/artwork-image';
import { Guides, type GuideOptions } from './guides';
import { BUBBLE_BACKDROP_PAD } from './cluster-layout';
import type { ArtworkRequest } from '../services/artwork-finder';
import type { RenderNode, RenderLink } from './render-data';
import type { PinnedPositions } from '../services/session-store';
import { ClusterForces, REFINE_HEAT, type PhysicsParams } from './force-config';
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
  effectiveRadius,
  LABEL_MIN_SCREEN_RADIUS,
  AVATAR_MIN_SCREEN_RADIUS,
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
const COVER_ASKS_PER_FRAME = 256;
const ARTWORK_WANTS_PER_FRAME = 32;

// Hovering highlights only after the pointer rests, so sweeping across a bubble does not flash.
const HOVER_REST_MS = 140;
const HOVER_LEAVE_MS = 90;
const FOCUS_FADE_MS = 160;
const PIN_MOVED = 0.5;

const FLAG_DIM = 1;
const FLAG_ACTIVE = 2;
const FLAG_MARKED = 4;
const FLAG_HOVER = 8;
// Nodes the 2D layer decorates at any size.
const FLAG_SPECIAL = FLAG_ACTIVE | FLAG_MARKED | FLAG_HOVER;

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
  musicPaths?: readonly (readonly string[])[];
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

  private nodes: RenderNode[] = [];
  private links: RenderLink[] = [];
  private bubbles: RenderNode[] = [];
  // Per node, rebuilt by restyle so the per-frame loop only reads numbers.
  private flags = new Uint8Array(0);
  private radii = new Float32Array(0);
  private handover = new Float32Array(0);
  private cells = new Int32Array(0);
  private artSource: (string | undefined)[] = [];
  private art: string[] = [];
  private artworkStale = false;
  private readonly missingArtwork: string[] = [];
  private artworkOffset = 0;
  private readonly labels: number[] = [];
  private readonly labelCells = new Set<number>();
  private looksStale = true;
  private placesStale = true;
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
  private dimNow = 1;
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
      .nodeVal((node) => (this.radiusOf(node) / NODE_REL_SIZE) ** 2)
      // Nodes are painted in onRenderFramePost; force-graph only draws them for picking.
      .nodeVisibility(() => !this.mainPass)
      .nodePointerAreaPaint((node, color, ctx, scale) => this.paintHitArea(node, color, ctx, scale))
      .linkVisibility(() => this.gl === null)
      .linkColor((link) => {
        const { palette } = this.live;
        if (this.isStrongFriendLink(link)) return palette.accent;
        if (isIncident(link, this.hotUri)) return palette.color.artist;
        return link.type === EDGE_TYPE.COLLABORATED ? palette.color.artist : palette.link;
      })
      .linkWidth((link) => {
        if (this.isStrongFriendLink(link)) return 3;
        if (isIncident(link, this.hotUri)) return 2;
        return link.type === EDGE_TYPE.COLLABORATED ? 1.5 : 1;
      })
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
        this.placesStale = true;
      })
      .onEngineStop(() => {
        if (this.heatAfterDrag !== null) return;
        this.forces.finish(() => {
          this.settling = false;
          this.pickDirty = true;
          this.placesStale = true;
          this.redraw();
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
          (uri) => {
            const node = this.renderNodes.get(uri);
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

  private nodeAt(point: { x: number; y: number }): RenderNode | null {
    const { x, y } = this.fg.screen2GraphCoords(point.x, point.y);
    return pickDot(this.nodes, this.radii, x, y, this.fg.zoom());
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
    this.hoverUri = uri;
    this.surface.style.cursor = this.pointer && uri ? 'pointer' : '';
    this.redraw();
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
    this.applyBackground();
  }

  // A frame without restyling: enough for a cover that has just arrived.
  nudge(): void {
    if (!this.destroyed) this.fg.nodeColor(this.fg.nodeColor());
  }

  /** The node whose links light up: the focus, unless it is already on its way out. */
  private get hotUri(): string | null {
    return this.focusLive ? this.focusUri : null;
  }

  private isStrongFriendLink(link: RenderLink): boolean {
    const { rootUri, friendHighlight } = this.live;
    if (!rootUri || !friendHighlight?.profiles.size || link.type !== EDGE_TYPE.FOLLOWS)
      return false;
    const source = endNode(link.source)?.uri;
    const target = endNode(link.target)?.uri;
    return (
      (source === rootUri && target !== undefined && friendHighlight.profiles.has(target)) ||
      (target === rootUri && source !== undefined && friendHighlight.profiles.has(source))
    );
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
    this.redraw();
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
    this.looksStale = true;
    if (this.dimMix !== target) return this.nudge();
    this.fadeAt = 0;
    if (target) return;
    this.focusUri = null;
    this.focusSet = null;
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

  private restyle(): void {
    const { nodes, links, bubbles, gl, live } = this;
    if (this.flags.length < nodes.length) {
      const room = nodes.length + 1024;
      this.flags = new Uint8Array(room);
      this.radii = new Float32Array(room);
      this.handover = new Float32Array(room);
      this.cells = new Int32Array(room);
    }
    const { flags, radii, handover, cells, focusUri, focusSet } = this;
    // A held selection dims harder than a passing hover; either way it fades in and out.
    const depth = focusUri && focusUri === this.selectedUri ? DIM_ALPHA.held : DIM_ALPHA.hover;
    const dim = 1 - (1 - depth) * this.dimMix;
    this.dimNow = dim;
    const hot = this.hotUri;
    const branch = new Set(live.socialPath);
    for (const path of live.musicPaths ?? []) for (const uri of path) branch.add(uri);

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const active = node.uri === hot;
      const hovered = !active && node.uri === this.hoverUri;
      const dimmed =
        focusUri !== null &&
        !hovered &&
        !branch.has(node.uri) &&
        !live.friendHighlight?.music.has(node.uri) &&
        !focusSet!.has(node.uri);
      const marked = live.marked.has(node.uri);
      flags[i] =
        (dimmed ? FLAG_DIM : 0) |
        (active ? FLAG_ACTIVE : 0) |
        (hovered ? FLAG_HOVER : 0) |
        (marked ? FLAG_MARKED : 0);
      radii[i] = this.radiusOf(node);

      this.updateCover(i);
      gl?.styleNode(
        i,
        radii[i],
        parseColor(this.colorOf(node)),
        dimmed ? dim : 1,
        handover[i] * HANDOVER_SLACK,
        cells[i],
      );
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

    const plain = parseColor(live.palette.link);
    const accent = parseColor(live.palette.color.artist);
    const matched = parseColor(live.palette.accent);
    for (let i = 0; i < links.length; i += 1) {
      const link = links[i];
      const source = endNode(link.source);
      const target = endNode(link.target);
      const lit = isIncident(link, hot);
      const strong = this.isStrongFriendLink(link);
      const joined = link.type === EDGE_TYPE.COLLABORATED;
      const within = source?.hub === target || target?.hub === source;
      gl.styleLink(
        i,
        strong ? matched : lit || joined ? accent : plain,
        strong || lit || within ? 1 : CROSS_LINK_ALPHA,
        strong ? 3 : lit ? 2 : joined ? 1.5 : 1,
        !strong && !lit,
      );
    }
    gl.commitStyles();
  }

  private paintBase(ctx: CanvasRenderingContext2D): void {
    this.mainPass = true;
    this.hitBounds = null;
    this.fadeFocus();
    const uploaded = this.atlas?.flush();
    if (this.looksStale) {
      this.restyle();
      this.looksStale = false;
    } else if (uploaded || this.artworkStale) {
      let changed = false;
      for (let i = 0; i < this.nodes.length; i++) {
        if (!this.updateCover(i)) continue;
        changed = true;
        this.gl?.styleCover(i, this.handover[i] * HANDOVER_SLACK, this.cells[i]);
      }
      if (changed) this.gl?.commitCovers();
    }
    this.artworkStale = false;
    this.drawGl(ctx);
  }

  private updateCover(i: number): boolean {
    const node = this.nodes[i];
    const url = this.images.get(node.uri);
    if (url !== this.artSource[i]) {
      this.artSource[i] = url;
      this.art[i] = url ? coverUrl(url, 'small') : '';
    }
    const cell = this.art[i] ? (this.atlas?.cellOf(this.art[i]) ?? -1) : -1;
    const handover =
      cell >= 0
        ? 0
        : this.flags[i] & FLAG_SPECIAL
          ? -1
          : node.type !== 'track'
            ? AVATAR_MIN_SCREEN_RADIUS
            : 0;
    const changed = cell !== this.cells[i] || handover !== this.handover[i];
    this.cells[i] = cell;
    this.handover[i] = handover;
    return changed;
  }

  artworkChanged(): void {
    this.artworkStale = true;
    this.nudge();
  }

  private drawGl(ctx: CanvasRenderingContext2D): void {
    const { gl, surface } = this;
    if (!gl) return;
    gl.resize(surface.width, surface.height);
    if (this.placesStale) {
      gl.syncPositions();
      this.placesStale = false;
    }
    const { a, e, f } = ctx.getTransform();
    const pixelRatio = surface.width / (surface.clientWidth || surface.width);
    const crowd = this.links.length / LINK_FADE_FROM;
    gl.draw({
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
    const { nodes, flags, radii, handover, cells, art, gl, atlas, live, paint, labels } = this;
    const view = boundsOf(ctx);
    const reach = LABEL_REACH_PX / scale;
    paint.palette = live.palette;
    paint.sizeByDegree = live.sizeByDegree;
    paint.dimAlpha = this.dimNow;
    labels.length = 0;
    nextSpriteFrame();
    let asks = COVER_ASKS_PER_FRAME;
    const pixelRatio = this.surface.width / (this.surface.clientWidth || this.surface.width);
    this.missingArtwork.length = 0;
    if (!gl) this.paintBackdrops(ctx);
    if (live.socialPath?.length)
      this.paintPaths(ctx, scale, [live.socialPath], live.palette.accent);
    if (live.musicPaths?.length)
      this.paintPaths(ctx, scale, live.musicPaths, live.palette.color.album);

    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const { x, y } = node;
      if (x === undefined || y === undefined) continue;
      const r = radii[i];
      if (
        x + r < view.left - reach ||
        x - r > view.right + reach ||
        y + r < view.top - reach ||
        y - r > view.bottom
      )
        continue;

      const px = r * scale;
      const flag = flags[i];
      const special = (flag & FLAG_SPECIAL) !== 0;
      const inView =
        x + r >= view.left && x - r <= view.right && y + r >= view.top && y - r <= view.bottom;
      if (inView && px * pixelRatio >= COVER_FROM_PX) {
        // Only what is looked at is fetched: its cover if the address is known, else the address.
        if (cells[i] >= 0) atlas!.touch(cells[i]);
        else if (art[i] && atlas && asks > 0) {
          if (atlas.request(art[i], this.artSource[i])) asks -= 1;
        } else if (!art[i] && live.onWantArtwork) {
          this.missingArtwork.push(node.uri);
        }
      }
      // Nearly every node of a wide view leaves here: the GPU layer has drawn all there is.
      if (gl && !special && px < AVATAR_MIN_SCREEN_RADIUS) continue;

      if (px >= LABEL_MIN_SCREEN_RADIUS || special) labels.push(i);
      const handed = handover[i] < 0 || (handover[i] > 0 && px >= handover[i]);
      // Up close the atlas thumbnail turns soft, so a full-size cover goes on top.
      const closeUp = px >= CLOSE_UP_PX && (handed || (cells[i] >= 0 && !(flag & FLAG_DIM)));
      const pinned = live.pins[node.uri] !== undefined && node.hub?.type !== 'user';
      const expanding = live.expandingUri === node.uri;
      if (!inView) continue;
      const profileRim =
        node.type === 'user' && live.guides && showsProfileRim(px)
          ? profilePinColor(node.uri, live.rootUri, live.guides)
          : undefined;
      if (gl && !handed && !special && !closeUp && !pinned && !expanding && !profileRim) continue;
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
      paintNode(node, ctx, scale, paint);
    }

    this.requestMissingArtwork();
    this.paintLabels(ctx, scale);
    this.placeGuides(ctx);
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

  private paintPaths(
    ctx: CanvasRenderingContext2D,
    scale: number,
    paths: readonly (readonly string[])[],
    color: string,
  ): void {
    ctx.save();
    ctx.beginPath();
    for (const path of paths) {
      let connected = false;
      for (const uri of path) {
        const node = this.renderNodes.get(uri);
        if (node?.x === undefined || node.y === undefined) {
          connected = false;
          continue;
        }
        if (connected) ctx.lineTo(node.x, node.y);
        else ctx.moveTo(node.x, node.y);
        connected = true;
      }
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 6 / scale;
    ctx.strokeStyle = this.live.palette.background;
    ctx.stroke();
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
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
    const rank = (i: number) => (flags[i] & FLAG_SPECIAL ? 1e6 : 0) + radii[i];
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
      ctx.globalAlpha = dimmed ? paint.dimAlpha : 1;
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
    const r = this.radiusOf(node) + HIT_PAD_PX / scale;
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
    if (this.hoverUri && !shown.has(this.hoverUri)) this.hoverUri = null;
    if (this.focusUri && !shown.has(this.focusUri)) {
      this.focusUri = null;
      this.focusSet = null;
      this.focusLive = false;
      this.dimMix = 0;
    }
    this.settleFocus(0);
  }

  /** `fresh` lays the graph out from scratch; otherwise the settled layout is only relaxed. */
  setData(nodes: RenderNode[], links: RenderLink[], fresh: boolean): void {
    const before = this.nodes.length;
    const churn = Math.abs(nodes.length - before) / Math.max(nodes.length, before, 1);
    this.nodes = nodes;
    this.links = links;
    this.forces.setGraph(nodes, links);
    this.warm(fresh || !before ? 1 : Math.min(1, REFINE_HEAT + churn));
    this.fg.graphData({ nodes, links });
    this.followBubbles();
    const { graph, rootUri } = this.live;
    const guideUris = new Set(rootUri ? [rootUri, ...directFriends(graph, rootUri)] : []);
    this.people = guideUris.size ? nodes.filter((node) => guideUris.has(node.uri)) : [];
    // The seeded layout is already close, so frame it now instead of after it settles.
    if (!this.fitted && nodes.length) this.fg.zoomToFit(0, FIT_PADDING);
    this.fg.resumeAnimation();
  }

  // The bubbles are whatever the last plan made of the graph, so the layers re-read them after it.
  private followBubbles(): void {
    this.pickDirty = true;
    this.fg.cooldownTicks(this.forces.settleTicks);
    this.bubbles = this.forces.bubbles;
    this.gl?.setGraph(this.nodes, this.links, this.bubbles);
    this.looksStale = true;
    this.placesStale = true;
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
    this.placesStale = true;
    this.fg.resumeAnimation();
    this.redraw();
  }

  /** False when the node has no projected position yet, so the caller can retry after a frame. */
  centerOn(uri: string): boolean {
    if (this.destroyed) return false;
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

  fitNodes(uris: ReadonlySet<string>): void {
    this.fitted = true;
    this.fg.zoomToFit(this.duration(FIT_MS), FIT_PADDING * 2, (node) => uris.has(node.uri));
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
