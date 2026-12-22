import { repulsion } from './repulsion';
import { packCircles, type Circle } from './bubble-packing';
import type { RenderNode, RenderLink } from '../render-data';
import { PHYSICS_DEFAULTS, type PhysicsParams } from './force-config';
import { forceX, forceY, forceLink, forceCollide, forceSimulation } from 'd3-force';
import { footprint, chooseHubs, type Spring, planClusters, seedPositions } from './cluster-layout';

const VELOCITY_DECAY = 0.42;
const ALPHA_DECAY = 0.04;
const REFINE_HEAT = 0.3;
// From this many bubbles on, packing decides the spacing, after about ten ticks of forces.
const LARGE_CORE = 1500;
const ALPHA_MIN = 0.001;
const LARGE_ALPHA_MIN = 0.66;
const BUBBLE_MARGIN = 11;
const BUBBLE_REST = 42;
const HOMING = 0.12;
const PACK_SLICE_MS = 5;
const RIDER_SNAP = 48;
const RIDER_EASE = 0.3;

const simulation = () =>
  forceSimulation<RenderNode>().velocityDecay(VELOCITY_DECAY).alphaDecay(ALPHA_DECAY).stop();

type BubbleCircle = Circle & { node: RenderNode };
type Homes = Map<RenderNode, { x: number; y: number }>;

export class ClusterForces {
  core: RenderNode[] = [];
  riders: RenderNode[] = [];
  private springs: Spring[] = [];
  private params: PhysicsParams = PHYSICS_DEFAULTS;
  private readonly layout = simulation().alpha(0);
  private readonly push = repulsion(
    ({ riderCount }) => this.params.repulsion * (1 + Math.sqrt(riderCount ?? 0)),
  );
  private pull = forceLink<RenderNode, Spring>();
  private readonly towardX = forceX<RenderNode>(0);
  private readonly towardY = forceY<RenderNode>(0);
  // Forces are set up on the first tick, which keeps that work out of the task that sets a graph.
  private bound = false;
  private drag: ReturnType<typeof simulation> | null = null;
  private held: RenderNode | null = null;
  // The last bubble picked up stays where it was put; what it overlaps gives way.
  private lead: RenderNode | null = null;
  private homes: Homes = new Map();
  private packFrame = 0;

  constructor(private readonly frozen: () => boolean) {}

  /** True when bubbles change size, so the graph must be set again. */
  configure(params: PhysicsParams): boolean {
    const resized = params.spacing !== this.params.spacing;
    this.params = params;
    // A setter makes d3 read the new value; repulsion reads its own on every tick.
    if (!resized) {
      this.pull.distance(this.restOf);
      this.towardX.strength(params.gravity);
      this.towardY.strength(params.gravity);
    }
    return resized;
  }

  setGraph(nodes: RenderNode[], links: RenderLink[], hubs = chooseHubs(nodes, links)): void {
    const before = this.core.length + this.riders.length;
    const churn = Math.abs(nodes.length - before) / Math.max(nodes.length, before, 1);
    const plan = planClusters(nodes, links, hubs, this.params.spacing / 2);
    Object.assign(this, plan);
    // A rider's place belongs to its bubble: a pin saved before it joined one no longer holds it.
    for (const rider of plan.riders) rider.fx = rider.fy = undefined;
    seedPositions(plan);
    this.bound = false;
    this.warm(before && this.large ? 0 : Math.min(1, REFINE_HEAT + churn));
    if (this.held) this.hold(this.held);
  }

  /** A layout still running keeps its own heat when that is higher. */
  warm(heat: number): void {
    // A packing pass still running would write back older places.
    this.cancelFinish();
    this.drag = null;
    this.layout
      .alpha(this.settling ? Math.max(this.layout.alpha(), heat) : heat)
      .alphaMin(this.large ? LARGE_ALPHA_MIN : ALPHA_MIN);
  }

  /** While a bubble is held, the others give way to it. Once let go, they return to their homes. */
  hold(node: RenderNode | null): void {
    this.cancelFinish();
    this.held = node;
    if (!node) {
      if (this.settling) this.drag = null;
      else if (this.large) this.drag?.alpha(0);
      return;
    }
    this.lead = node;
    // Bubbles still on their way home from the last drop keep those homes.
    if (!this.drag) this.homes = new Map(this.core.map((n) => [n, { x: n.x!, y: n.y! }]));
    this.drag = simulation()
      .nodes(this.core)
      .force('x', forceX<RenderNode>((n) => this.homes.get(n)!.x).strength(HOMING))
      .force('y', forceY<RenderNode>((n) => this.homes.get(n)!.y).strength(HOMING))
      .force('collide', this.large ? null : forceCollide(this.reachOf));
  }

  dragTo(x: number, y: number): void {
    const { held } = this;
    if (!held) return;
    held.fx = held.x = x;
    held.fy = held.y = y;
    this.drag!.alpha(1);
  }

  // Riders nobody sees are left behind: `finish` puts every one on its slot.
  tick(moveRiders = true): boolean {
    const active = this.drag ?? this.layout;
    const moving = !this.frozen() && active.alpha() >= active.alphaMin();
    if (moving) {
      if (!this.drag && !this.bound) this.bind();
      active.tick();
      if (this.drag) this.partPins();
    }
    if (moveRiders) this.placeRiders(this.drag ? 1 : RIDER_EASE);
    return moving;
  }

  cancelFinish(): void {
    cancelAnimationFrame(this.packFrame);
  }

  /** Parts every overlap that is left, a slice per frame. After a drop the rest is back home. */
  finish(onDone: () => void, sliceMs = PACK_SLICE_MS): void {
    this.cancelFinish();
    if (this.held) return;
    const homes = this.drag && this.homes;
    const circles = this.core.map((node) => ({
      ...this.circleOf(node),
      ...(node.fx == null && homes?.get(node)),
    }));
    const packing = packCircles(this.byRank(circles));
    const advance = () => {
      const until = performance.now() + sliceMs;
      while (!this.frozen() && !packing.next().done)
        if (performance.now() > until) {
          this.packFrame = requestAnimationFrame(advance);
          return;
        }
      // Committed at the end, so a cancelled pass leaves no half-packed layout on the map.
      if (!this.frozen()) circles.forEach(settle);
      this.drag = null;
      this.layout.alpha(0);
      this.placeRiders(1);
      onDone();
    };
    advance();
  }

  private get large(): boolean {
    return this.core.length >= LARGE_CORE;
  }

  private get settling(): boolean {
    return this.layout.alpha() >= this.layout.alphaMin();
  }

  // The room a node keeps free around it, half of the gap to its neighbour.
  private readonly reachOf = (node: RenderNode): number => {
    const { spacing } = this.params;
    return node.discRadius
      ? node.discRadius + BUBBLE_MARGIN + spacing * 1.5
      : node.radius + spacing / 4;
  };

  private readonly circleOf = (node: RenderNode): BubbleCircle => ({
    node,
    x: node.fx ?? node.x!,
    y: node.fy ?? node.y!,
    radius: this.reachOf(node),
  });

  private byRank(circles: BubbleCircle[]): BubbleCircle[] {
    const rank = ({ node }: BubbleCircle) => (node === this.lead ? 2 : node.fx == null ? 0 : 1);
    return circles.sort((a, b) => rank(b) - rank(a) || b.radius - a.radius);
  }

  // No force can move a pin.
  private partPins(): void {
    const pins = this.byRank(this.core.filter((node) => node.fx != null).map(this.circleOf));
    Array.from(packCircles(pins));
    pins.forEach(settle);
  }

  private readonly restOf = ({ source, target }: Spring): number =>
    footprint(source) + footprint(target) + BUBBLE_REST * this.params.linkLength;

  private bind(): void {
    this.bound = true;
    this.pull = forceLink<RenderNode, Spring>(this.springs).distance(this.restOf);
    this.layout
      .force('link', null)
      .nodes(this.core)
      .force('charge', this.push)
      .force('link', this.pull)
      .force('x', this.towardX.strength(this.params.gravity))
      .force('y', this.towardY.strength(this.params.gravity))
      .force('collide', this.large ? null : forceCollide(this.reachOf));
  }

  private placeRiders(ease: number): void {
    for (const rider of this.riders) {
      const dx = rider.hub!.x! + rider.slotX! - rider.x!;
      const dy = rider.hub!.y! + rider.slotY! - rider.y!;
      const step = Math.min(1, Math.max(ease, RIDER_SNAP / Math.hypot(dx, dy)));
      rider.x! += dx * step;
      rider.y! += dy * step;
    }
  }
}

const settle = ({ node, x, y }: BubbleCircle): void => {
  node.x = x;
  node.y = y;
  node.vx = node.vy = 0;
  if (node.fx == null) return;
  node.fx = x;
  node.fy = y;
};
