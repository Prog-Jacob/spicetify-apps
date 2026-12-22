import { GOLDEN_ANGLE } from './bubble-packing';
import type { NodeType } from '../../types/graph';
import { adjacencyOf } from '../../graph/node-query';
import type { RenderNode, RenderLink } from '../render-data';

const SEED_REACH = 30;
const SEED_SPREAD = 1.3;
const PROFILE_PADDING = 10;
// A sunflower's nearest neighbours sit up to 7% closer than its mean pitch.
const SLOT_SLACK = 1.05;

// A node rides with its highest-ranked neighbour above itself; the top rank always has a bubble.
const RANK: Record<NodeType, number> = { user: 3, playlist: 3, album: 2, artist: 2, track: 1 };
const TOP_RANK = 3;

export type Spring = { source: RenderNode; target: RenderNode };

type ClusterPlan = {
  core: RenderNode[];
  riders: RenderNode[];
  springs: Spring[];
};

export const footprint = (node: RenderNode): number => node.discRadius || node.radius;

/** The index of the node each node rides with, or -1 for one with a place of its own. */
export const chooseHubs = (nodes: RenderNode[], links: RenderLink[]): Int32Array => {
  const rank = Uint8Array.from(nodes, ({ type }) => RANK[type]);
  const home = new Int32Array(nodes.length).fill(-1);
  const profiles = new Map<string, number>();
  nodes.forEach((node, i) => {
    node.index = i;
    if (node.type === 'user') profiles.set(node.uri, i);
  });

  // The smallest of the highest-ranked neighbours above itself.
  const offer = (i: number, j: number) => {
    const best = home[i];
    const lead = rank[j] - rank[best < 0 ? i : best];
    if (lead > 0 || (lead === 0 && best >= 0 && nodes[j].degree < nodes[best].degree)) home[i] = j;
  };
  for (const { source, target } of links) {
    offer(source.index!, target.index!);
    offer(target.index!, source.index!);
  }

  const owner = nodes.map(({ profileUri = '' }) => profiles.get(profileUri) ?? -1);
  const hasRiders = new Uint8Array(nodes.length);
  home.forEach((hub, i) => {
    // An album's tracks move with it. A playlist never has an owner here, so its tracks stay.
    if (hub >= 0 && owner[hub] >= 0) home[i] = owner[hub];
    if (owner[i] >= 0) home[i] = owner[i];
    if (home[i] >= 0) hasRiders[home[i]] = 1;
  });
  // Whoever others ride with keeps a bubble of its own instead of riding along itself.
  const bubbleOf = (i: number) => (hasRiders[i] || rank[i] === TOP_RANK ? i : home[i]);

  // Any other node joins the bubble that most of its neighbours are in.
  const joins = (node: RenderNode) => bubbleOf(node.index!) < 0;
  const near = adjacencyOf(links.filter(({ source, target }) => joins(source) || joins(target)));
  const votes = new Int32Array(nodes.length);
  nodes.filter(joins).forEach((node) => {
    const i = node.index!;
    const around = (near.get(node) ?? [])
      .map((other) => bubbleOf(other.index!))
      .filter((hub) => hub >= 0);
    let most = 0;
    for (const hub of around) if (++votes[hub] > most) [home[i], most] = [hub, votes[hub]];
    for (const hub of around) votes[hub] = 0;
  });
  return home.map((_, i) => (bubbleOf(i) === i ? -1 : home[i]));
};

/** Vogel's spiral by area: each rider takes the room of its own pitch, out to an even rim. */
const fillBubble = (hub: RenderNode, riders: RenderNode[], gap: number): void => {
  riders.sort((a, b) => b.radius - a.radius);
  let before = riders[0].radius;
  let area = Math.PI * (hub.radius + before + gap) ** 2;
  let rim = 0;
  riders.forEach((rider, turn) => {
    const own = rider.radius;
    area += 2 * Math.sqrt(Math.PI * area) * (before - own);
    before = own;
    const reach = Math.sqrt(area / Math.PI);
    rider.slotX = reach * Math.cos(turn * GOLDEN_ANGLE);
    rider.slotY = reach * Math.sin(turn * GOLDEN_ANGLE);
    area += ((2 * own + gap) * SLOT_SLACK) ** 2;
    rim = Math.max(rim, reach + own);
  });
  hub.riderCount = riders.length;
  hub.discRadius = Math.max(hub.discRadius!, rim);
};

/** Puts every rider on its slot. `gap` is the room between two nodes of one bubble. */
export const planClusters = (
  nodes: RenderNode[],
  links: RenderLink[],
  hubs: Int32Array,
  gap: number,
): ClusterPlan => {
  const core: RenderNode[] = [];
  const bubbles: RenderNode[][] = [];
  nodes.forEach((node, i) => {
    node.hub = nodes[hubs[i]];
    node.riderCount = 0;
    node.discRadius = node.type === 'user' ? node.radius + PROFILE_PADDING : 0;
    if (node.hub) (bubbles[hubs[i]] ??= []).push(node);
    else core.push(node);
  });
  bubbles.forEach((riders, hub) => fillBubble(nodes[hub], riders, gap));

  const springs: Spring[] = [];
  for (const link of links) {
    const source = link.source.hub ?? link.source;
    const target = link.target.hub ?? link.target;
    if (source !== target) springs.push({ source, target });
  }
  return { core, riders: bubbles.flat(), springs };
};

const isPlaced = (node: RenderNode) => node.x !== undefined && node.y !== undefined;

/** Places new nodes around the ones they link to, and unconnected groups outside the rest. */
export const seedPositions = ({ core, riders, springs }: ClusterPlan): void => {
  const near = adjacencyOf(springs.filter((s) => !isPlaced(s.source) || !isPlaced(s.target)));
  const room = (node: RenderNode) => (footprint(node) * SEED_SPREAD) ** 2;
  const queue = core.filter(isPlaced);
  let taken = 0;
  for (const node of queue)
    taken = Math.max(taken, (Math.hypot(node.x!, node.y!) + footprint(node)) ** 2);

  const place = (node: RenderNode, x: number, y: number, reach: number, turn: number) => {
    node.x = x + reach * Math.cos(turn * GOLDEN_ANGLE);
    node.y = y + reach * Math.sin(turn * GOLDEN_ANGLE);
    taken += room(node);
    queue.push(node);
  };
  const fanOut = (parent: RenderNode) => {
    let area = (footprint(parent) + SEED_REACH) ** 2;
    let turn = 0;
    for (const node of near.get(parent) ?? []) {
      if (isPlaced(node)) continue;
      const anchors = near.get(node)!.filter(isPlaced);
      if (anchors.some((anchor) => anchor !== parent)) {
        const x = anchors.reduce((sum, anchor) => sum + anchor.x!, 0) / anchors.length;
        const y = anchors.reduce((sum, anchor) => sum + anchor.y!, 0) / anchors.length;
        place(node, x, y, footprint(node) * (1 + (turn % 7)), turn);
      } else {
        area += room(node);
        place(node, parent.x!, parent.y!, Math.sqrt(area), turn);
      }
      turn += 1;
    }
  };

  let next = 0;
  const spread = () => {
    while (next < queue.length) fanOut(queue[next++]);
  };
  spread();
  for (const node of core) {
    if (isPlaced(node)) continue;
    const reach = taken && Math.sqrt(taken) + footprint(node) + SEED_REACH;
    place(node, 0, 0, reach, queue.length);
    spread();
  }

  for (const rider of riders) {
    rider.x ??= rider.hub!.x! + rider.slotX!;
    rider.y ??= rider.hub!.y! + rider.slotY!;
  }
};
