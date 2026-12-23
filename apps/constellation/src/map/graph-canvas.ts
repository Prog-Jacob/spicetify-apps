import { drag } from 'd3-drag';
import { Scene } from './scene';
import { nodeAt } from './picking';
import { GlLayer } from './gl-layer';
import { FocusFade } from './focus-fade';
import { DetailLayer } from './detail-layer';
import { openUriInClient } from '@shared/lib';
import { Glide, nodePositions } from './glide';
import type { Focus, LiveProps } from './live-props';
import type { GraphView } from '../graph/music-graph';
import { neighborhoodUris } from '../graph/node-query';
import { clock, BIRTH_S, COVER_FADE_S } from './clock';
import { ClusterForces } from './layout/cluster-forces';
import { edgeChips, moveChips, type EdgeChip } from './edge-chips';
import { footprint, chooseHubs } from './layout/cluster-layout';
import type { GraphEdge, PinnedPositions } from '../types/graph';
import { nodeRadius, LABEL_MIN_SCREEN_RADIUS } from './node-style';
import { SPRITE_PX, labelHalfPx, LABEL_DROP_PX } from './node-paint';
import { type RenderData, type RenderNode, RenderProjector } from './render-data';
import {
  Camera,
  type Point,
  overlaps,
  type Bounds,
  type Framing,
  DRAG_SLOP_PX,
  type CanvasView,
} from './camera';

const FOCUS_MS = 600;
const FOCUS_ZOOM = 3;
const ZOOM_MS = 250;
const FIT_MS = 500;
const FIT_PADDING = 24;
// A fresh graph settles out of sight in slices this long, so its first frame is its final layout.
const LAYOUT_SLICE_MS = 12;
const PIN_MOVED = 0.5;
// Device pixels: below the first a track is not drawn, from the second it is fully there.
const RIDER_HIDE_PX = 0.45;
const RIDER_SHOW_PX = 1.1;
const TRACK_RADIUS = nodeRadius('track');

const smoothstep = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

// `x` and `y` make d3 report how far the pointer moved; `from` is set once that passes the slop.
type Dragged = Point & { node: RenderNode; from?: Point };
type NodeDrag = Point & { subject: Dragged };

export class GraphCanvas {
  gl: GlLayer | null = null;
  readonly detail: DetailLayer;
  private readonly camera: Camera;
  private readonly scene: Scene;
  private readonly forces = new ClusterForces(() => this.live.frozen);
  private readonly projector = new RenderProjector();
  private readonly renderNodes = this.projector.byUri;
  private readonly glide = new Glide();
  private readonly fade = new FocusFade(this, (restyle) => {
    if (restyle) this.restyleFlags();
    else this.restyleNodes([]);
  });
  private chips: readonly EdgeChip[] = [];
  private readonly chipWatchers = new Set<() => void>();

  private data: RenderData = { nodes: [], links: [] };
  /** The data the layout holds: older than `data` while its plan is made. */
  private landed = this.data;
  private planTimer?: ReturnType<typeof setTimeout>;
  private running = false;
  // Until the first layout lands and is fitted, nothing is drawn.
  private unseen = true;
  // The last camera move asked for before the layout landed; it runs once the layout lands.
  private pendingMove: (() => void) | null = null;
  // Set by a data change until its layout lands: whether the selection was in view before it.
  private selectionFramed: boolean | null = null;

  private frameId = 0;
  private stale: 'all' | 'flags' | null = 'all';
  private placesStale = true;
  private bornAt = 0;
  private riderAlpha = 1;
  private pointer: Point | null = null;
  private clicked: RenderNode | null = null;
  private dragged: RenderNode | null = null;
  private sizedByDegree?: boolean;
  private destroyed = false;

  constructor(
    el: HTMLElement,
    safeArea: HTMLElement,
    private readonly latest: { readonly current: LiveProps },
  ) {
    this.camera = new Camera(
      el,
      safeArea,
      (view) => this.listen(view),
      () => this.requestFrame(),
      // Drawn at once, so the browser never paints the canvas its new size just cleared.
      () => {
        this.revealSelected();
        if (this.unseen) return;
        cancelAnimationFrame(this.frameId);
        this.frame();
      },
    );
    this.scene = new Scene(this, this.renderNodes);
    const onCover = (url: string) => {
      this.scene.coverChanged(url);
      this.requestFrame();
    };
    this.detail = new DetailLayer(this.camera, this.scene, this, onCover);
    this.useGl(GlLayer.create(this.camera.host, (gl) => this.useGl(gl), onCover));
    this.applyPhysics();
  }

  get live(): LiveProps {
    return this.latest.current;
  }

  get focus(): Focus {
    return this.fade.focus;
  }

  requestFrame(): void {
    if (!this.frameId && !this.destroyed) this.frameId = requestAnimationFrame(this.frame);
  }

  redraw(): void {
    this.camera.host.style.background = this.live.palette.background;
    this.stale = 'all';
    this.requestFrame();
  }

  restyleFlags(): void {
    this.stale ??= 'flags';
    this.requestFrame();
  }

  artworkChanged(found: readonly string[]): void {
    this.scene.artworkFound(found);
    this.requestFrame();
  }

  readonly readChips = () => this.chips;

  readonly watchChips = (onChips: () => void) => {
    this.chipWatchers.add(onChips);
    return () => void this.chipWatchers.delete(onChips);
  };

  /** The pointer or the keyboard focus is off the map, on the chip of `uri` if there is one. */
  hoverChip(uri: string | null): void {
    this.pointer = null;
    this.setHover(uri);
  }

  leaveChip(uri: string): void {
    if (this.focus.hover === uri) this.hoverChip(null);
  }

  select(): void {
    this.fade.settle();
    this.revealSelected();
  }

  // A new graph, such as a refresh, is a revision too: it glides from where the old one was drawn.
  setData(view: GraphView, links: readonly GraphEdge[], shown: ReadonlySet<string>): void {
    if (this.focus.hover && !shown.has(this.focus.hover)) this.setHover(null);
    this.fade.show(shown);
    this.data = this.projector.project(view, links, shown);
    this.sizeNodes();
    this.applyPins();
    this.plan();
  }

  applyPhysics(reheat = false): void {
    const resized = this.live.sizeByDegree !== this.sizedByDegree;
    if (resized) this.sizeNodes();
    // A new plan runs the layout itself once it lands.
    if (this.forces.configure(this.live.physics) || resized) this.plan();
    else if (reheat) {
      this.forces.warm(1);
      this.animate();
    }
  }

  resume(): void {
    // Pins hold the current spot, so a glide must land first.
    this.glide.end();
    this.applyPins();
    this.placesStale = true;
    this.requestFrame();
  }

  centerOn(uri: string): void {
    // An unknown node, such as one just added, is on its way; a known one not shown is filtered out.
    if (this.waiting || !this.renderNodes.has(uri)) {
      this.pendingMove = () => this.centerOn(uri);
      return;
    }
    const node = this.scene.nodeOf(uri);
    if (!node) return;
    // Framed with what it links to while it keeps its label, never so close its cover turns soft.
    const r = node.radius;
    const maxK = Math.min(FOCUS_ZOOM, SPRITE_PX / (2 * r * this.camera.pixelRatio));
    const frame = (uris: Iterable<string>) =>
      this.framingOf(this.shownNodes(uris), FIT_PADDING * 2, maxK);
    const around = frame(neighborhoodUris(this.live.graph, uri));
    this.flyTo(around && around.k * r >= LABEL_MIN_SCREEN_RADIUS ? around : frame([uri]), FOCUS_MS);
  }

  zoomBy(factor: number): void {
    this.camera.zoomBy(factor, this.duration(ZOOM_MS));
  }

  fitView(ms = FIT_MS): void {
    this.flyTo(this.framingOf(this.forces.core, FIT_PADDING, Infinity, footprint), ms, true);
  }

  fitNodes(uris: ReadonlySet<string>): void {
    if (this.waiting) {
      this.pendingMove = () => this.fitNodes(uris);
      return;
    }
    this.flyTo(this.framingOf(this.shownNodes(uris), FIT_PADDING * 2), FIT_MS);
  }

  /** Nothing before the first layout, when the map is still blank. */
  async capturePng(): Promise<Blob | null> {
    if (this.unseen) return null;
    const { surface } = this.camera;
    const sheet = new OffscreenCanvas(surface.width, surface.height);
    const ctx = sheet.getContext('2d')!;
    ctx.fillStyle = this.live.palette.background;
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    // A WebGL canvas only holds its picture until the browser composites it, so draw it now.
    this.draw(false);
    if (this.gl) ctx.drawImage(this.gl.canvas, 0, 0);
    ctx.drawImage(surface, 0, 0);
    return sheet.convertToBlob();
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.planTimer);
    cancelAnimationFrame(this.frameId);
    this.forces.cancelFinish();
    this.detail.sprites.close();
    this.gl?.destroy();
    this.camera.destroy();
  }

  private sizeNodes(): void {
    const { sizeByDegree } = this.live;
    this.sizedByDegree = sizeByDegree;
    for (const node of this.renderNodes.values())
      node.radius = nodeRadius(node.type, sizeByDegree ? node.degree : 0);
  }

  private shownNodes(uris: Iterable<string>): RenderNode[] {
    return Array.from(uris).flatMap((uri) => this.scene.nodeOf(uri) ?? []);
  }

  private listen(view: CanvasView): void {
    const at = (event: MouseEvent): Point => ({ x: event.offsetX, y: event.offsetY });
    const hover = (event: PointerEvent) => {
      this.pointer = event.buttons || event.pointerType === 'touch' ? null : at(event);
      this.hoverUnderPointer();
    };
    view
      .call(
        drag<HTMLCanvasElement, unknown, Dragged | null>()
          .clickDistance(DRAG_SLOP_PX)
          // A Shift + drag is left to the zoom, which pans from anywhere.
          .filter((event: MouseEvent) => !event.ctrlKey && !event.button && !event.shiftKey)
          .subject((event: Point) => {
            const node = this.pick(event);
            return node && { node: node.hub ?? node, x: 0, y: 0 };
          })
          .on('drag', (event: NodeDrag) => this.dragBy(event))
          .on('end', (event: NodeDrag) => this.drop(event)),
      )
      .on('click', (event: MouseEvent) => this.click(at(event), event))
      .on('contextmenu', (event: MouseEvent) => {
        event.preventDefault();
        const node = this.pick(at(event));
        if (node) openUriInClient(node.uri);
      })
      .on('pointermove', hover)
      .on('pointerup', hover)
      // A chip takes the hover before this fires, and leaves no pointer on the map.
      .on('pointerleave', () => this.pointer && this.hoverChip(null));
  }

  // The first click of a double-click moves the camera, so the second acts on what the first hit.
  private click(point: Point, event: MouseEvent): void {
    const node = event.detail >= 2 ? this.clicked : this.pick(point);
    this.clicked = node;
    if (!node) return this.live.onBackgroundClick();
    if (event.shiftKey) return this.live.onToggleMark(node);
    if (event.detail >= 2) this.live.onExpand(node);
    else this.live.onSelect(node);
  }

  private dragBy({ subject, x, y }: NodeDrag): void {
    const { node } = subject;
    if (!subject.from) {
      if (Math.hypot(x, y) <= DRAG_SLOP_PX) return;
      this.glide.end();
      this.camera.stop();
      this.forces.hold(node);
      this.dragged = node;
      subject.from = { x: node.x!, y: node.y! };
    }
    const { k } = this.camera.t;
    this.forces.dragTo(subject.from.x + x / k, subject.from.y + y / k);
    this.placesStale = true;
    this.animate();
  }

  private drop({ subject, x, y }: NodeDrag): void {
    const { node, from } = subject;
    if (!from) return;
    this.dragged = null;
    this.forces.hold(null);
    this.animate();
    // Pins persist across sessions, so a drag that ends where it began must not set one.
    if (Math.hypot(x, y) >= DRAG_SLOP_PX)
      return this.live.onPins({ [node.uri]: { x: node.x!, y: node.y! } });
    Object.assign(node, from);
    this.applyPins();
  }

  private applyPins(): void {
    const { pins, frozen } = this.live;
    for (const node of this.renderNodes.values()) {
      if (node === this.dragged) continue;
      // A rider follows its bubble; its saved pin applies again if the bubble is filtered out.
      const pin = node.hub ? undefined : pins[node.uri];
      // A frozen layout never ticks, so nothing else moves a node to its pin.
      if (pin && (frozen || node.x === undefined)) Object.assign(node, pin);
      node.fx = pin?.x ?? (frozen ? node.x : undefined);
      node.fy = pin?.y ?? (frozen ? node.y : undefined);
    }
  }

  // Two pins that overlapped were moved apart; their new places are what should be kept.
  private keepMovedPins(): void {
    const moved: PinnedPositions = {};
    for (const [uri, pin] of Object.entries(this.live.pins)) {
      const node = this.renderNodes.get(uri);
      if (node?.fx == null || node.fy == null || node.hub) continue;
      if (Math.abs(node.fx - pin.x) > PIN_MOVED || Math.abs(node.fy - pin.y) > PIN_MOVED)
        moved[uri] = { x: node.fx, y: node.fy };
    }
    if (Object.keys(moved).length) this.live.onPins(moved);
  }

  private pick({ x, y }: Point): RenderNode | null {
    const { t } = this.camera;
    const riders = this.riderAlpha > 0 ? 'all' : this.focus.uri ? 'lit' : 'none';
    return nodeAt(this.scene, t.invertX(x), t.invertY(y), t.k, riders);
  }

  private hoverUnderPointer(): void {
    this.setHover((this.pointer && this.pick(this.pointer)?.uri) ?? null);
  }

  private setHover(uri: string | null): void {
    const before = this.focus.hover;
    if (before === uri) return;
    this.fade.hover(uri);
    this.restyleNodes([before, uri]);
    this.camera.surface.style.cursor = this.pointer && uri ? 'pointer' : '';
  }

  private restyleNodes(uris: readonly (string | null)[]): void {
    this.scene.restyleNodes(uris);
    this.requestFrame();
  }

  private duration(ms: number): number {
    return this.live.reducedMotion ? 0 : ms;
  }

  private flyTo(to: Framing | null, ms: number, fit = false): void {
    if (to) this.camera.flyTo(to, this.duration(ms), fit);
  }

  private framingOf(
    nodes: readonly RenderNode[],
    padding: number,
    maxK = Infinity,
    extent = (node: RenderNode) => node.radius,
  ): Framing | null {
    if (!nodes.length) return null;
    const box = { left: 0, top: 0, right: 0, bottom: 0 };
    let k = 0;
    // The second pass makes room for the labels the first one's zoom shows.
    for (let pass = 0; pass < 2; pass += 1) {
      box.left = box.top = Infinity;
      box.right = box.bottom = -Infinity;
      for (const node of nodes) {
        const labelled = node.radius * k >= LABEL_MIN_SCREEN_RADIUS;
        const { left, top, right, bottom } = this.boxOf(node, k, extent(node), labelled);
        box.left = Math.min(box.left, left);
        box.top = Math.min(box.top, top);
        box.right = Math.max(box.right, right);
        box.bottom = Math.max(box.bottom, bottom);
      }
      k = Math.min(maxK, this.camera.fitScale(box, padding));
    }
    return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2, k };
  }

  // Labels keep their screen size, so the room they need in graph units follows the zoom.
  private boxOf(node: RenderNode, k: number, r: number, labelled: boolean): Bounds {
    const [x, y] = [node.x!, node.y!];
    const half = labelled ? Math.max(r, labelHalfPx(node) / k) : r;
    const below = labelled ? Math.max(r, node.radius + LABEL_DROP_PX / k) : r;
    return { left: x - half, right: x + half, top: y - r, bottom: y + below };
  }

  private get selected(): RenderNode | undefined {
    return this.scene.nodeOf(this.live.selectedUri ?? null);
  }

  // The selected node, its label and some air stay clear of the panels, whichever opened last.
  private revealSelected(): void {
    const { selected, camera } = this;
    if (!selected || this.unseen || camera.flying) return;
    const { k } = camera.t;
    const air = FIT_PADDING / k;
    const { left, top, right, bottom } = this.boxOf(selected, k, selected.radius, true);
    camera.reveal(
      { left: left - air, top: top - air, right: right + air, bottom: bottom + air },
      this.duration(ZOOM_MS),
    );
  }

  private selectionInView(): boolean {
    const { selected } = this;
    const { t, safe } = this.camera;
    if (!selected) return false;
    const r = selected.radius * t.k + FIT_PADDING;
    return overlaps(safe, t.applyX(selected.x!), t.applyY(selected.y!), r);
  }

  private useGl(gl: GlLayer | null): void {
    if (this.destroyed) return;
    this.gl?.covers.close();
    this.gl = gl;
    this.placesStale = true;
    this.redraw();
  }

  private get waiting(): boolean {
    return this.unseen || this.data !== this.landed;
  }

  // Out of the React commit, and in two tasks: a large library planned in one would drop frames.
  private plan(): void {
    clearTimeout(this.planTimer);
    this.planTimer = setTimeout(() => {
      const { data } = this;
      const hubs = chooseHubs(data.nodes, data.links);
      setTimeout(() => {
        if (data === this.data && !this.destroyed) this.land(data, hubs);
      });
    });
  }

  private land(data: RenderData, hubs: Int32Array): void {
    const { nodes, links } = data;
    const before = this.scene.nodes.length;
    const revised = data !== this.landed && before > 0;
    this.glide.end();
    if (revised) this.selectionFramed ??= this.selectionInView();
    this.forces.setGraph(nodes, links, hubs);
    // The new plan decides which nodes ride in a bubble, and so which pins hold.
    this.applyPins();
    if (data !== this.landed) {
      this.bornAt = before && !this.live.reducedMotion ? clock() : 0;
      for (const node of nodes) node.born ??= this.bornAt;
      this.landed = data;
    }
    const { core, riders } = this.forces;
    this.scene.arrange(core, riders, links);
    this.fade.refresh();
    this.stale = 'all';
    this.placesStale = true;
    this.animate();
  }

  private animate(): void {
    this.running = true;
    this.requestFrame();
  }

  // One tick a frame, or a slice of them when nobody watches it move; true while there are more.
  private tick(): boolean {
    const hurry = this.unseen || (this.live.reducedMotion && !this.dragged);
    const until = hurry ? performance.now() + LAYOUT_SLICE_MS : 0;
    do {
      if (this.forces.tick(!this.unseen)) continue;
      this.running = false;
      this.settle();
      return false;
    } while (performance.now() < until);
    return true;
  }

  private settle(): void {
    const glideFrom =
      this.unseen || this.live.reducedMotion ? null : nodePositions(this.scene.nodes);
    this.forces.finish(
      () => {
        // Nodes stand at their final places until the glide, so the camera frames those.
        if (this.unseen && this.scene.nodes.length) {
          this.unseen = false;
          this.fitView(0);
        }
        if (!this.waiting) this.frameLanded();
        if (glideFrom) this.glide.begin(this.scene.nodes, glideFrom);
        this.placesStale = true;
        this.requestFrame();
        this.keepMovedPins();
      },
      this.unseen ? LAYOUT_SLICE_MS : undefined,
    );
  }

  // A view the user has not moved since the last fit fits again; any other view stays.
  private frameLanded(): void {
    const { selectionFramed, pendingMove } = this;
    this.selectionFramed = this.pendingMove = null;
    if (selectionFramed !== null && this.camera.fitted) this.fitView();
    else if (selectionFramed) this.revealSelected();
    pendingMove?.();
  }

  private get fadingIn(): boolean {
    const lastCover = Math.max(this.gl?.covers.lastAt ?? 0, this.detail.sprites.lastAt);
    return clock() < Math.max(this.bornAt + BIRTH_S, lastCover + COVER_FADE_S);
  }

  // In this order: what moves, then what is under the pointer, then the picture.
  private readonly frame = (): void => {
    this.frameId = 0;
    const ticking = this.running && this.tick();
    if (this.unseen) {
      if (ticking) this.requestFrame();
      return;
    }
    const gliding = this.glide.step();
    this.placesStale ||= ticking || gliding;
    const moving = [ticking, gliding, this.camera.step(), this.fade.step(), this.fadingIn];
    if (this.pointer) this.hoverUnderPointer();
    const again = moving.includes(true);
    // Covers are looked for every few frames, so the last frame before sleep looks once more.
    this.draw(!again);
    if (again || this.fadingIn) this.requestFrame();
  };

  private draw(scanCovers: boolean): void {
    const { camera, gl, scene, live, fade } = this;
    const scale = camera.t.k * camera.pixelRatio;
    this.riderAlpha = smoothstep(RIDER_HIDE_PX, RIDER_SHOW_PX, TRACK_RADIUS * scale);
    this.restyle();
    const fading = {
      riderAlpha: this.riderAlpha,
      dimAlpha: fade.dimAlpha(),
      focus: fade.mix,
      now: clock(),
    };
    if (gl) {
      if (this.placesStale) gl.syncPositions(scene.nodes);
      this.placesStale = false;
      gl.draw(fading, camera, scene, live.palette);
    }
    this.detail.draw(fading, scanCovers);
    const profiles = this.shownNodes(live.groups.keys());
    this.chips = moveChips(this.chips, edgeChips(this, camera, profiles, scene.bubbles));
    for (const onChips of this.chipWatchers) onChips();
  }

  private restyle(): void {
    const { scene, stale } = this;
    this.stale = null;
    if (stale === 'all') return scene.restyle();
    if (stale === 'flags') scene.restyleFlags();
  }
}
