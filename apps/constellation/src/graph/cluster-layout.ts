import type { NodeType } from '../types/graph';
import type { RenderNode, RenderLink } from './render-data';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
// A sunflower's nearest neighbours sit up to ~7% closer than its mean pitch.
const SLOT_SLACK = 1.05;
const SEED_REACH = 30;
const SEED_SPREAD = 1.3;
// Every profile has enough room for a visible disc around its avatar, even with no loaded music.
const PROFILE_BUBBLE_PADDING = 10;
export const BUBBLE_BACKDROP_PAD = 5;

// What can hold a bubble of its own. A node joins the highest-ranked neighbour above itself.
const RANK: Record<NodeType, number> = { user: 3, playlist: 3, album: 2, artist: 2, track: 1 };
const ANCHOR_RANK = 3;

/** Every link between two bubbles, folded into one pull between their anchors. */
export type Spring = { source: RenderNode; target: RenderNode; weight: number };

export type ClusterPlan = {
  /** Nodes the simulation moves: the anchor of each bubble, and whatever belongs to none. */
  core: RenderNode[];
  riders: RenderNode[];
  springs: Spring[];
};

const resolve = (
  end: RenderLink['source'],
  byId: Map<string, RenderNode>,
): RenderNode | undefined => byId.get(typeof end === 'object' ? end.id : String(end));

/**
 * Sorts every node into one bubble. Profile media stays with its owner, while tracks that belong
 * to a playlist generally keep their playlist bubble. Only anchors are simulated.
 */
export const planClusters = (
  nodes: RenderNode[],
  links: RenderLink[],
  radiusOf: (node: RenderNode) => number,
  gap: number,
): ClusterPlan => {
  const count = nodes.length;
  const byId = new Map<string, RenderNode>();
  const rank = new Uint8Array(count);
  const near: number[][] = new Array<number[]>(count);
  nodes.forEach((node, index) => {
    node.index = index;
    node.hub = undefined;
    node.discRadius = node.type === 'user' ? radiusOf(node) + PROFILE_BUBBLE_PADDING : 0;
    rank[index] = RANK[node.type];
    near[index] = [];
    byId.set(node.id, node);
  });

  const wired: RenderLink[] = [];
  for (const link of links) {
    const source = resolve(link.source, byId);
    const target = resolve(link.target, byId);
    if (!source || !target || source === target) continue;
    link.source = source;
    link.target = target;
    near[source.index!].push(target.index!);
    near[target.index!].push(source.index!);
    wired.push(link);
  }

  const home = new Int32Array(count).fill(-1);
  const members = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    let best = -1;
    for (const j of near[i]) {
      if (rank[j] <= rank[i]) continue;
      const better =
        best < 0 ||
        rank[j] > rank[best] ||
        (rank[j] === rank[best] &&
          (near[j].length < near[best].length ||
            (near[j].length === near[best].length && j < best)));
      if (better) best = j;
    }
    home[i] = best;
  }
  const owners = nodes.map((node) =>
    node.profileUri ? (byId.get(node.profileUri)?.index ?? -1) : -1,
  );
  for (let i = 0; i < count; i += 1) {
    if (owners[i] >= 0) home[i] = owners[i];
    const anchor = home[i];
    if (anchor < 0) continue;
    // An album's tracks move with it unless a playlist already gives that track its own home.
    if (nodes[anchor].type !== 'playlist' && owners[anchor] >= 0) home[i] = owners[anchor];
    members[home[i]] += 1;
  }
  // Whoever others ride with keeps a bubble of its own instead of riding along itself.
  for (let i = 0; i < count; i += 1) {
    if (!members[i] || home[i] < 0) continue;
    members[home[i]] -= 1;
    home[i] = -1;
  }
  const bubbleOf = (i: number): number =>
    home[i] >= 0 ? home[i] : members[i] || rank[i] === ANCHOR_RANK ? i : -1;
  for (let i = 0; i < count; i += 1) {
    if (home[i] >= 0 || members[i] || rank[i] === ANCHOR_RANK) continue;
    const votes = new Map<number, number>();
    let best = -1;
    for (const j of near[i]) {
      const bubble = bubbleOf(j);
      if (bubble < 0 || bubble === i) continue;
      const tally = (votes.get(bubble) ?? 0) + 1;
      votes.set(bubble, tally);
      const lead = best < 0 ? 0 : votes.get(best)!;
      if (tally > lead || (tally === lead && bubble < best)) best = bubble;
    }
    home[i] = best;
    if (best >= 0) members[best] += 1;
  }

  const groups = new Map<RenderNode, RenderNode[]>();
  const core: RenderNode[] = [];
  const riders: RenderNode[] = [];
  nodes.forEach((node, index) => {
    if (home[index] < 0) return void core.push(node);
    const hub = nodes[home[index]];
    node.hub = hub;
    riders.push(node);
    const group = groups.get(hub);
    if (group) group.push(node);
    else groups.set(hub, [node]);
  });

  for (const [hub, group] of groups) {
    // Largest first, so the few albums and artists of a bubble sit around its anchor.
    group.sort((a, b) => radiusOf(b) - radiusOf(a) || a.index! - b.index!);
    // Vogel's spiral by area: each rider takes the room of its own pitch, out to an even rim.
    const first = radiusOf(hub) + radiusOf(group[0]) + gap;
    let before = radiusOf(group[0]);
    let area = Math.PI * first * first;
    let rim = 0;
    group.forEach((rider, k) => {
      const radius = radiusOf(rider);
      const pitch = (2 * radius + gap) * SLOT_SLACK;
      // Where the riders get smaller, the ring before them still needs its full width.
      if (radius < before) area += 2 * Math.sqrt(Math.PI * area) * (before - radius);
      before = radius;
      const at = Math.sqrt(area / Math.PI);
      rider.slotX = at * Math.cos(k * GOLDEN_ANGLE);
      rider.slotY = at * Math.sin(k * GOLDEN_ANGLE);
      area += pitch * pitch;
      rim = Math.max(rim, at + radius);
    });
    hub.discRadius = Math.max(hub.discRadius ?? 0, rim);
  }

  const pulls = new Map<number, Spring>();
  for (const link of wired) {
    const source = link.source as RenderNode;
    const target = link.target as RenderNode;
    const a = bubbleOf(source.index!);
    const b = bubbleOf(target.index!);
    const from = a < 0 ? source.index! : a;
    const to = b < 0 ? target.index! : b;
    if (from === to) continue;
    const key = Math.min(from, to) * count + Math.max(from, to);
    const spring = pulls.get(key);
    if (spring) spring.weight += 1;
    else pulls.set(key, { source: nodes[from], target: nodes[to], weight: 1 });
  }
  return { core, riders, springs: [...pulls.values()] };
};

/** How far a node's own footprint reaches: its disc of riders, or just itself. */
export const footprint = (node: RenderNode, radiusOf: (node: RenderNode) => number): number =>
  node.discRadius || radiusOf(node);

/**
 * Gives unplaced nodes a position next to what they link to, walking outward from whatever is
 * already placed. The simulation then only has to relax the layout, not untangle it.
 */
export const seedPositions = (plan: ClusterPlan, radiusOf: (node: RenderNode) => number): void => {
  const { core, riders, springs } = plan;
  const neighbors = new Map<RenderNode, RenderNode[]>();
  const link = (from: RenderNode, to: RenderNode) => {
    const list = neighbors.get(from);
    if (list) list.push(to);
    else neighbors.set(from, [to]);
  };
  for (const spring of springs) {
    link(spring.source, spring.target);
    link(spring.target, spring.source);
  }

  const isPlaced = (node: RenderNode) => node.x !== undefined && node.y !== undefined;
  const queue = core.filter(isPlaced);
  let extent = 0;
  for (const node of queue)
    extent = Math.max(extent, Math.hypot(node.x!, node.y!) + footprint(node, radiusOf));

  const place = (node: RenderNode, x: number, y: number) => {
    node.x = x;
    node.y = y;
    node.vx = 0;
    node.vy = 0;
    extent = Math.max(extent, Math.hypot(x, y) + footprint(node, radiusOf));
    queue.push(node);
  };

  const fanOut = (parent: RenderNode) => {
    // Rings of children around the parent, each taking the area its own footprint needs.
    let area = (footprint(parent, radiusOf) + SEED_REACH) ** 2;
    let turn = 0;
    for (const node of neighbors.get(parent) ?? []) {
      if (isPlaced(node)) continue;
      let x = 0;
      let y = 0;
      let anchors = 0;
      for (const other of neighbors.get(node) ?? []) {
        if (!isPlaced(other)) continue;
        x += other.x!;
        y += other.y!;
        anchors += 1;
      }
      const size = footprint(node, radiusOf);
      const angle = turn++ * GOLDEN_ANGLE;
      if (anchors > 1) {
        // Between everything it links to; the offset keeps siblings from stacking on one point.
        const jitter = size * (1 + (turn % 7));
        place(node, x / anchors + jitter * Math.cos(angle), y / anchors + jitter * Math.sin(angle));
        continue;
      }
      area += (size * SEED_SPREAD) ** 2;
      const reach = Math.sqrt(area);
      place(node, parent.x! + reach * Math.cos(angle), parent.y! + reach * Math.sin(angle));
    }
  };

  let head = 0;
  const drain = () => {
    while (head < queue.length) fanOut(queue[head++]);
  };
  drain();
  // Whatever is left is a component with nothing placed: start it just outside the rest.
  for (const node of core) {
    if (isPlaced(node)) continue;
    const reach = queue.length ? extent + footprint(node, radiusOf) + SEED_REACH : 0;
    const angle = queue.length * GOLDEN_ANGLE;
    place(node, reach * Math.cos(angle), reach * Math.sin(angle));
    drain();
  }

  for (const rider of riders) {
    if (isPlaced(rider)) continue;
    rider.x = rider.hub!.x! + rider.slotX!;
    rider.y = rider.hub!.y! + rider.slotY!;
    rider.vx = 0;
    rider.vy = 0;
  }
};
