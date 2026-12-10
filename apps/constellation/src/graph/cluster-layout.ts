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

let planStamp = 0;

// Either end may be a node from an earlier pass or a lookup that knows more nodes than this one:
// the stamp says which of them take part.
const resolve = (
  end: RenderLink['source'],
  byId: ReadonlyMap<string, RenderNode> | null,
  stamp: number,
): RenderNode | undefined => {
  const node = typeof end === 'object' ? end : byId?.get(String(end));
  return node?.plan === stamp ? node : undefined;
};

const KIND_USER = 1;
const KIND_PLAYLIST = 2;

/** The graph as plain numbers: what the plan is computed from, here or in a worker. */
export type PlanInput = {
  count: number;
  wired: number;
  gap: number;
  rank: Uint8Array;
  kind: Uint8Array;
  radius: Float64Array;
  owner: Int32Array;
  from: Int32Array;
  to: Int32Array;
  constants: {
    goldenAngle: number;
    slotSlack: number;
    anchorRank: number;
    profilePadding: number;
    user: number;
    playlist: number;
  };
};

export type PlanOutput = {
  home: Int32Array;
  disc: Float64Array;
  slotX: Float64Array;
  slotY: Float64Array;
  riderCount: Int32Array;
  /** Riders bubble by bubble, largest first within each. */
  riders: Int32Array;
  springFrom: Int32Array;
  springTo: Int32Array;
  springWeight: Int32Array;
};

/**
 * Sorts every node into one bubble. Profile media stays with its owner, while tracks that belong
 * to a playlist generally keep their playlist bubble. Only anchors are simulated.
 *
 * Self-contained on purpose: it is sent to a worker as source text, so it may not refer to
 * anything outside its own body.
 */
export function computePlan(input: PlanInput): PlanOutput {
  const { count, wired, gap, rank, kind, radius, owner, from, to, constants } = input;
  const degree = new Int32Array(count);
  for (let k = 0; k < wired; k += 1) {
    degree[from[k]] += 1;
    degree[to[k]] += 1;
  }
  // Neighbours in flat arrays: `adj[start[i]]` to `adj[start[i + 1]]`, in link order.
  const start = new Int32Array(count + 1);
  for (let i = 0; i < count; i += 1) start[i + 1] = start[i] + degree[i];
  const adj = new Int32Array(start[count]);
  const fill = start.slice(0, count);
  for (let k = 0; k < wired; k += 1) {
    adj[fill[from[k]]++] = to[k];
    adj[fill[to[k]]++] = from[k];
  }

  const home = new Int32Array(count).fill(-1);
  const members = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    let best = -1;
    for (let k = start[i]; k < start[i + 1]; k += 1) {
      const j = adj[k];
      if (rank[j] <= rank[i]) continue;
      const better =
        best < 0 ||
        rank[j] > rank[best] ||
        (rank[j] === rank[best] &&
          (degree[j] < degree[best] || (degree[j] === degree[best] && j < best)));
      if (better) best = j;
    }
    home[i] = best;
  }
  for (let i = 0; i < count; i += 1) {
    if (owner[i] >= 0) home[i] = owner[i];
    const anchor = home[i];
    if (anchor < 0) continue;
    // An album's tracks move with it unless a playlist already gives that track its own home.
    if (kind[anchor] !== constants.playlist && owner[anchor] >= 0) home[i] = owner[anchor];
    members[home[i]] += 1;
  }
  // Whoever others ride with keeps a bubble of its own instead of riding along itself.
  for (let i = 0; i < count; i += 1) {
    if (!members[i] || home[i] < 0) continue;
    members[home[i]] -= 1;
    home[i] = -1;
  }
  const bubbleOf = (i: number): number =>
    home[i] >= 0 ? home[i] : members[i] || rank[i] === constants.anchorRank ? i : -1;
  const votes = new Map<number, number>();
  for (let i = 0; i < count; i += 1) {
    if (home[i] >= 0 || members[i] || rank[i] === constants.anchorRank) continue;
    votes.clear();
    let best = -1;
    for (let k = start[i]; k < start[i + 1]; k += 1) {
      const bubble = bubbleOf(adj[k]);
      if (bubble < 0 || bubble === i) continue;
      const tally = (votes.get(bubble) ?? 0) + 1;
      votes.set(bubble, tally);
      const lead = best < 0 ? 0 : votes.get(best)!;
      if (tally > lead || (tally === lead && bubble < best)) best = bubble;
    }
    home[i] = best;
    if (best >= 0) members[best] += 1;
  }

  // Groups in the order their first rider appears, each rider in index order to begin with.
  const groupOf = new Int32Array(count).fill(-1);
  const hubs: number[] = [];
  const groupSize: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const hub = home[i];
    if (hub < 0) continue;
    if (groupOf[hub] < 0) {
      groupOf[hub] = hubs.length;
      hubs.push(hub);
      groupSize.push(0);
    }
    groupSize[groupOf[hub]] += 1;
  }
  const groupStart = new Int32Array(hubs.length + 1);
  for (let g = 0; g < hubs.length; g += 1) groupStart[g + 1] = groupStart[g] + groupSize[g];
  const riders = new Int32Array(groupStart[hubs.length]);
  const cursor = groupStart.slice(0, hubs.length);
  for (let i = 0; i < count; i += 1) if (home[i] >= 0) riders[cursor[groupOf[home[i]]]++] = i;

  const disc = new Float64Array(count);
  for (let i = 0; i < count; i += 1)
    if (kind[i] === constants.user) disc[i] = radius[i] + constants.profilePadding;
  const slotX = new Float64Array(count);
  const slotY = new Float64Array(count);
  const riderCount = new Int32Array(count);
  for (let g = 0; g < hubs.length; g += 1) {
    const hub = hubs[g];
    const group = riders.subarray(groupStart[g], groupStart[g + 1]);
    // Largest first, so the few albums and artists of a bubble sit around its anchor.
    group.sort((a, b) => radius[b] - radius[a] || a - b);
    riderCount[hub] = group.length;
    // Vogel's spiral by area: each rider takes the room of its own pitch, out to an even rim.
    const first = radius[hub] + radius[group[0]] + gap;
    let before = radius[group[0]];
    let area = Math.PI * first * first;
    let rim = 0;
    for (let k = 0; k < group.length; k += 1) {
      const own = radius[group[k]];
      const pitch = (2 * own + gap) * constants.slotSlack;
      // Where the riders get smaller, the ring before them still needs its full width.
      if (own < before) area += 2 * Math.sqrt(Math.PI * area) * (before - own);
      before = own;
      const at = Math.sqrt(area / Math.PI);
      slotX[group[k]] = at * Math.cos(k * constants.goldenAngle);
      slotY[group[k]] = at * Math.sin(k * constants.goldenAngle);
      area += pitch * pitch;
      rim = Math.max(rim, at + own);
    }
    disc[hub] = Math.max(disc[hub], rim);
  }

  // Every link between two bubbles, folded into one pull between their anchors.
  const pulls = new Map<number, number>();
  const pullFrom: number[] = [];
  const pullTo: number[] = [];
  const pullWeight: number[] = [];
  for (let k = 0; k < wired; k += 1) {
    const a = bubbleOf(from[k]);
    const b = bubbleOf(to[k]);
    const source = a < 0 ? from[k] : a;
    const target = b < 0 ? to[k] : b;
    if (source === target) continue;
    const key = Math.min(source, target) * count + Math.max(source, target);
    const known = pulls.get(key);
    if (known !== undefined) {
      pullWeight[known] += 1;
      continue;
    }
    pulls.set(key, pullFrom.length);
    pullFrom.push(source);
    pullTo.push(target);
    pullWeight.push(1);
  }
  return {
    home,
    disc,
    slotX,
    slotY,
    riderCount,
    riders,
    springFrom: Int32Array.from(pullFrom),
    springTo: Int32Array.from(pullTo),
    springWeight: Int32Array.from(pullWeight),
  };
}

/**
 * Numbers the nodes and resolves the links; also what keeps the links pointing at nodes.
 * `known` may hold more nodes than `nodes`, and saves building a lookup of its own.
 */
export const preparePlan = (
  nodes: RenderNode[],
  links: RenderLink[],
  radiusOf: (node: RenderNode) => number,
  gap: number,
  known?: ReadonlyMap<string, RenderNode>,
): PlanInput => {
  const count = nodes.length;
  const stamp = ++planStamp;
  const rank = new Uint8Array(count);
  const kind = new Uint8Array(count);
  const radius = new Float64Array(count);
  const owner = new Int32Array(count).fill(-1);
  // Links that still name their ends need a lookup; kept link objects point at their nodes.
  let byId: ReadonlyMap<string, RenderNode> | null = known ?? null;
  const lookup = () => (byId ??= new Map(nodes.map((node) => [node.id, node])));
  // A home is always a profile, so only profiles need to be found by address.
  const profiles = new Map<string, number>();
  nodes.forEach((node, index) => {
    node.index = index;
    node.plan = stamp;
    rank[index] = RANK[node.type];
    kind[index] = node.type === 'user' ? KIND_USER : node.type === 'playlist' ? KIND_PLAYLIST : 0;
    radius[index] = radiusOf(node);
    if (node.type === 'user') profiles.set(node.id, index);
  });
  nodes.forEach((node, index) => {
    if (node.profileUri) owner[index] = profiles.get(node.profileUri) ?? -1;
  });

  const from = new Int32Array(links.length);
  const to = new Int32Array(links.length);
  let wired = 0;
  for (const link of links) {
    const source = resolve(link.source, typeof link.source === 'object' ? null : lookup(), stamp);
    const target = resolve(link.target, typeof link.target === 'object' ? null : lookup(), stamp);
    if (!source || !target || source === target) continue;
    link.source = source;
    link.target = target;
    from[wired] = source.index!;
    to[wired] = target.index!;
    wired += 1;
  }
  return {
    count,
    wired,
    gap,
    rank,
    kind,
    radius,
    owner,
    from,
    to,
    constants: {
      goldenAngle: GOLDEN_ANGLE,
      slotSlack: SLOT_SLACK,
      anchorRank: ANCHOR_RANK,
      profilePadding: PROFILE_BUBBLE_PADDING,
      user: KIND_USER,
      playlist: KIND_PLAYLIST,
    },
  };
};

/** Writes a computed plan onto the nodes it was computed for. */
export const applyPlan = (nodes: RenderNode[], out: PlanOutput): ClusterPlan => {
  const core: RenderNode[] = [];
  nodes.forEach((node, i) => {
    const hub = out.home[i];
    node.hub = hub >= 0 ? nodes[hub] : undefined;
    node.discRadius = out.disc[i];
    node.riderCount = out.riderCount[i];
    if (hub < 0) core.push(node);
    else {
      node.slotX = out.slotX[i];
      node.slotY = out.slotY[i];
    }
  });
  const riders = Array.from(out.riders, (i) => nodes[i]);
  const springs: Spring[] = Array.from(out.springFrom, (from, k) => ({
    source: nodes[from],
    target: nodes[out.springTo[k]],
    weight: out.springWeight[k],
  }));
  return { core, riders, springs };
};

/** The whole plan in one go, on this thread. */
export const planClusters = (
  nodes: RenderNode[],
  links: RenderLink[],
  radiusOf: (node: RenderNode) => number,
  gap: number,
): ClusterPlan => applyPlan(nodes, computePlan(preparePlan(nodes, links, radiusOf, gap)));

let worker: Worker | null | undefined;
let jobs = 0;
const waiting = new Map<number, (out: PlanOutput | null) => void>();

// Built from computePlan's own source, so the bundle needs no separate worker file.
const planWorker = (): Worker | null => {
  if (worker !== undefined) return worker;
  try {
    const source = `const computePlan = ${computePlan.toString()};
self.onmessage = ({ data }) => {
  const out = computePlan(data.input);
  const buffers = Object.values(out).filter((part) => ArrayBuffer.isView(part)).map((part) => part.buffer);
  self.postMessage({ id: data.id, out }, buffers);
};`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = ({ data }: MessageEvent<{ id: number; out: PlanOutput }>) => {
      waiting.get(data.id)?.(data.out);
      waiting.delete(data.id);
    };
    worker.onerror = () => {
      // A worker that failed once is not trusted again: from now on everything is computed here.
      worker?.terminate();
      worker = null;
      for (const finish of waiting.values()) finish(null);
      waiting.clear();
    };
  } catch {
    worker = null;
  }
  return worker;
};

/**
 * `computePlan` on a worker, so regrouping a large library does not freeze the view. The input
 * is copied, not moved, so it is still here when the worker fails and the plan is made here.
 */
export const computePlanAsync = async (input: PlanInput): Promise<PlanOutput> => {
  const thread = typeof Worker === 'undefined' ? null : planWorker();
  if (!thread) return computePlan(input);
  const id = ++jobs;
  const out = await new Promise<PlanOutput | null>((resolve) => {
    waiting.set(id, resolve);
    thread.postMessage({ id, input });
  });
  return out ?? computePlan(input);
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
