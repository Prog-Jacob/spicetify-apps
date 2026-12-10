import type ForceGraph from 'force-graph';
import { CoreSolver } from './core-solver';
import { packBubbles } from './bubble-packing';
import { clusterColor } from './node-style';
import type { RenderNode, RenderLink } from './render-data';
import {
  BUBBLE_BACKDROP_PAD,
  footprint,
  applyPlan,
  preparePlan,
  planClusters,
  seedPositions,
  computePlanAsync,
  type PlanOutput,
  type ClusterPlan,
} from './cluster-layout';

export type PhysicsParams = {
  repulsion: number;
  linkLength: number;
  gravity: number;
  spacing: number;
};

type Knob = { min: number; max: number; step: number; default: number };

export const PHYSICS: Record<keyof PhysicsParams, Knob> = {
  repulsion: { min: 20, max: 400, step: 5, default: 140 },
  linkLength: { min: 0.4, max: 2.5, step: 0.05, default: 1 },
  gravity: { min: 0, max: 0.3, step: 0.005, default: 0.055 },
  spacing: { min: 0, max: 20, step: 1, default: 4 },
};

export const PHYSICS_DEFAULTS = Object.fromEntries(
  Object.entries(PHYSICS).map(([key, knob]) => [key, knob.default]),
) as PhysicsParams;

const VELOCITY_DECAY = 0.42;
const VELOCITY_KEEP = 1 - VELOCITY_DECAY;
const ALPHA_DECAY = 0.025;
// Ticks until a full-heat layout has cooled to about 1%. force-graph's own alpha floor would
// stop the engine before a drag can warm it up again, so the run is counted in ticks instead.
const SETTLE_TICKS = Math.ceil(Math.log(0.012) / Math.log(1 - ALPHA_DECAY));
const SETTLE_MS = 20000;
const LARGE_CORE = 1500;
const LARGE_SETTLE_TICKS = 10;
const PACK_SLICE_MS = 5;
const CHARGE_REACH = 300;
// Discs may pass through each other while the layout is hot, then harden as it cools.
const COLLIDE_FLOOR = 0.08;
const COLLIDE_RAMP = 0.6;
const COLLIDE_PASSES = 4;
// Clear space between the rims of two bubbles, and how far apart linked ones come to rest.
const BUBBLE_GAP = 30;
const BUBBLE_REST = 42;
const POLISH_BELOW = 0.035;
const POLISH_PASSES = 8;
const HOMING = 0.12;
const bubbleGap = (spacing: number) =>
  Math.max(4, BUBBLE_GAP + (spacing - PHYSICS.spacing.default) * 2);
// A rider within this distance of its slot locks to it; further out it glides in.
const RIDER_SNAP = 48;
const RIDER_EASE = 0.3;
/** How hard an already settled layout is shaken when only its contents change. */
export const REFINE_HEAT = 0.3;

type Radius = (node: RenderNode) => number;

export type PendingPlan = { out: PlanOutput; settings: number };

/**
 * The simulation's forces. Only the anchor of each bubble is simulated; every rider is carried
 * along at its slot in the disc, which keeps a library of tens of thousands of tracks cheap.
 */
export class ClusterForces {
  private nodes: RenderNode[] = [];
  private links: RenderLink[] = [];
  private plan: ClusterPlan = { core: [], riders: [], springs: [] };
  private params: PhysicsParams = PHYSICS_DEFAULTS;
  private radiusOf: Radius = (node) => node.radius;
  /** Counts `configure` calls, so a plan made before one is known to be out of date. */
  private settings = 0;
  private heat = 1;
  private homed = false;
  private readonly solver = new CoreSolver();
  private packFrame: number | null = null;

  /** Registered as force-graph's link force, so `id` and `links` only have to exist. */
  private readonly coreForce = Object.assign((alpha: number) => this.tickCore(alpha), {
    id: () => this.coreForce,
    links: () => this.coreForce,
  });

  private readonly tints = new Map<string, string>();

  /** `idle` is asked every tick: a frozen graph has nothing to solve. */
  constructor(private readonly idle: () => boolean = () => false) {}

  attach(fg: ForceGraph<RenderNode, RenderLink>): void {
    fg.d3Force('link', this.coreForce)
      .d3Force('charge', null)
      // force-graph's centring shifts every node to keep the centroid still, so dragging one
      // heavy bubble would slide all the others the opposite way. Gravity centres well enough.
      .d3Force('center', null)
      // Last, so riders land where their hub ends up this tick.
      .d3Force('riders', () => this.tickRiders())
      .d3VelocityDecay(VELOCITY_DECAY)
      .d3AlphaDecay(ALPHA_DECAY)
      .cooldownTicks(SETTLE_TICKS)
      .cooldownTime(SETTLE_MS);
  }

  /** Call before handing the same arrays to force-graph: unplaced nodes get their start here. */
  setGraph(nodes: RenderNode[], links: RenderLink[]): void {
    this.nodes = nodes;
    this.links = links;
    this.replan();
  }

  configure(params: PhysicsParams, radiusOf: Radius): void {
    this.params = params;
    this.radiusOf = radiusOf;
    this.settings += 1;
    this.replan();
  }

  /**
   * Plans a graph off the main thread; the current layout keeps running until `adoptGraph`.
   * The plan is only good for the settings it was made with, so it notes which they were.
   */
  async planGraph(
    nodes: RenderNode[],
    links: RenderLink[],
    known?: ReadonlyMap<string, RenderNode>,
  ): Promise<PendingPlan> {
    const { settings } = this;
    const input = preparePlan(nodes, links, this.radiusOf, this.params.spacing / 2, known);
    return { out: await computePlanAsync(input), settings };
  }

  /** Takes over a graph planned by `planGraph`, or plans it here if the settings moved since. */
  adoptGraph(nodes: RenderNode[], links: RenderLink[], pending: PendingPlan): void {
    this.nodes = nodes;
    this.links = links;
    if (pending.settings !== this.settings) this.replan();
    else this.adopt(applyPlan(nodes, pending.out));
  }

  setHeat(heat: number): void {
    this.heat = heat;
  }

  /**
   * From the moment a node is picked up, every other one is held near where it is now. What the
   * dragged node runs into steps aside and comes back once it has passed.
   */
  hold(node: RenderNode | null): void {
    this.cancelFinish();
    this.solver.held = node;
    if (!node) return;
    // What is left of the last run's motion would otherwise still play out during the drag.
    for (const core of this.plan.core) core.vx = core.vy = 0;
    this.solver.rememberPlaces();
    this.homed = true;
  }

  get coreCount(): number {
    return this.plan.core.length;
  }

  /** What the simulation moves; force-graph is given only these, the riders follow by hand. */
  get core(): RenderNode[] {
    return this.plan.core;
  }

  /** Everything riding in a bubble, bubble by bubble and largest first within each. */
  get riders(): RenderNode[] {
    return this.plan.riders;
  }

  /**
   * Simulation steps after a change. A large library that only gained or lost a little goes
   * straight to the final packing: its steps would cost more frames than they move anything.
   */
  settleTicks(refine = false): number {
    if (this.coreCount < LARGE_CORE) return SETTLE_TICKS;
    return refine ? 0 : LARGE_SETTLE_TICKS;
  }

  cancelFinish(): void {
    if (this.packFrame !== null) cancelAnimationFrame(this.packFrame);
    this.packFrame = null;
  }

  /** The anchors that hold a bubble, in a stable order. */
  get bubbles(): RenderNode[] {
    return this.plan.core.filter((anchor) => Boolean(anchor.discRadius));
  }

  finish(onDone?: () => void): void {
    this.cancelFinish();
    if (this.idle() || this.solver.held) return onDone?.();
    if (this.heat > 0 || this.coreCount >= LARGE_CORE) {
      const padding = this.params.spacing / 2;
      const halo = Math.max(BUBBLE_BACKDROP_PAD, padding + bubbleGap(this.params.spacing) / 2);
      const packing = packBubbles(
        this.plan.core,
        (node) => footprint(node, this.radiusOf) + (node.discRadius ? halo : padding / 2),
      );
      if (onDone && this.coreCount >= LARGE_CORE) {
        const advance = () => {
          this.packFrame = null;
          if (this.idle()) return onDone();
          const until = performance.now() + PACK_SLICE_MS;
          do {
            if (packing.next().done) {
              this.snapRiders();
              onDone();
              return;
            }
          } while (performance.now() < until);
          this.packFrame = requestAnimationFrame(advance);
        };
        advance();
        return;
      }
      while (!packing.next().done) {
        /* Small layouts finish within one frame. */
      }
    }
    this.snapRiders();
    onDone?.();
  }

  private snapRiders(): void {
    for (const rider of this.plan.riders) {
      if (rider.fx != null) continue;
      rider.x = rider.hub!.x! + rider.slotX!;
      rider.y = rider.hub!.y! + rider.slotY!;
      rider.vx = rider.vy = 0;
    }
  }

  private replan(): void {
    // The knob is the room a node keeps free; half of it lies on either side of a gap.
    this.adopt(planClusters(this.nodes, this.links, this.radiusOf, this.params.spacing / 2));
  }

  private adopt(plan: ClusterPlan): void {
    this.cancelFinish();
    const { repulsion, linkLength } = this.params;
    const spacing = this.params.spacing / 2;
    const between = bubbleGap(this.params.spacing);
    for (const node of this.nodes) node.tint = undefined;
    this.plan = plan;
    // A bubble keeps the colour it was first given, whatever the filters do to the rest.
    for (const anchor of this.bubbles) {
      if (!this.tints.has(anchor.uri)) this.tints.set(anchor.uri, clusterColor(this.tints.size));
      anchor.tint = this.tints.get(anchor.uri);
    }
    seedPositions(this.plan, this.radiusOf);

    this.homed = false;
    this.solver.bind(this.plan.core, this.plan.springs, {
      reachOf: (node) =>
        node.discRadius ? node.discRadius + spacing : this.radiusOf(node) + spacing / 2,
      haloOf: (node) => (node.discRadius ? between / 2 : 0),
      chargeOf: (node) => repulsion * (1 + Math.sqrt(node.riderCount ?? 0)),
      restOf: ({ source, target }) =>
        footprint(source, this.radiusOf) +
        footprint(target, this.radiusOf) +
        BUBBLE_REST * linkLength,
    });
  }

  private tickCore(alpha: number): void {
    if (this.idle()) return;
    const heat = alpha * this.heat;
    // The last stretch of a run only parts what still overlaps: with nothing pulling the
    // bubbles together any more, every one of them ends up clear of its neighbours.
    const polishing = heat > 0 && heat < POLISH_BELOW;
    // On large graphs the final packing pass enforces spacing; the animation just relaxes links.
    const coarse = this.coreCount >= LARGE_CORE && heat > 0;
    this.solver.step({
      alpha: polishing ? 0 : heat,
      // After a drop on a settled layout nothing pulls but collisions. Holding every bubble
      // near its place then keeps the shove local instead of sliding the whole pack along.
      homing: heat === 0 && this.homed ? HOMING : 0,
      gravity: this.params.gravity,
      chargeReach: CHARGE_REACH,
      collideStrength: Math.min(1, Math.max(COLLIDE_FLOOR, (1 - heat) / COLLIDE_RAMP)),
      collidePasses: coarse ? 0 : polishing ? POLISH_PASSES : COLLIDE_PASSES,
    });
  }

  // Riders are not part of the simulation, so they are moved here, to where their hub will be
  // once this tick's velocities are applied.
  private tickRiders(): void {
    if (this.idle()) return;
    for (const rider of this.plan.riders) {
      if (rider.fx != null && rider.fy != null) {
        rider.x = rider.fx;
        rider.y = rider.fy;
        continue;
      }
      const hub = rider.hub!;
      const dx = (hub.fx ?? hub.x! + hub.vx! * VELOCITY_KEEP) + rider.slotX! - rider.x!;
      const dy = (hub.fy ?? hub.y! + hub.vy! * VELOCITY_KEEP) + rider.slotY! - rider.y!;
      const far = dx * dx + dy * dy;
      const step =
        far <= RIDER_SNAP * RIDER_SNAP ? 1 : Math.max(RIDER_EASE, RIDER_SNAP / Math.sqrt(far));
      rider.x! += dx * step;
      rider.y! += dy * step;
      rider.vx = rider.vy = 0;
    }
  }
}
