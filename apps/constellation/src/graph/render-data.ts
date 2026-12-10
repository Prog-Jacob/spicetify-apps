import type { LinkObject } from 'force-graph';
import type { MusicGraph } from './music-graph';
import type { GraphNode, EdgeType } from '../types/graph';
import { profileHomes } from './profile-homes';
import { monogram, shortLabel, nodeRadius } from './node-style';

export type RenderNode = GraphNode & {
  id: string;
  radius: number;
  degree: number;
  monogram: string;
  shortLabel: string;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number;
  fy?: number;
  index?: number;
  profileUri?: string;
  /** The neighbour whose disc this node rides in while it has no other link. */
  hub?: RenderNode;
  slotX?: number;
  slotY?: number;
  /** Outer radius of the disc of riders around this node, 0 without any. */
  discRadius?: number;
  /** The colour of the bubble this node anchors. */
  tint?: string;
  /** When it first appeared, in seconds on the canvas clock; 0 for what was there from the start. */
  born?: number;
  /** Stamp of the last cluster plan that included this node. */
  plan?: number;
  /** The picture address the cover below was made from, and the atlas-sized cover itself. */
  artFor?: string;
  art?: string;
  /** Where the canvas last placed this node in its draw order. */
  slot?: number;
  /** How many nodes ride in this node's bubble. */
  riderCount?: number;
  /** Fixed per node between 0 and 1: whether it belongs to the sample a far-out bubble shows. */
  seed?: number;
};

export type RenderLink = LinkObject<RenderNode> & { type: EdgeType };

export const projectNodes = (
  graph: MusicGraph,
  cache: Map<string, RenderNode>,
  homes = profileHomes(graph),
): RenderNode[] => {
  const nodes = graph.nodes();
  if (cache.size) {
    const live = new Set(nodes.map((node) => node.uri));
    for (const uri of cache.keys()) if (!live.has(uri)) cache.delete(uri);
  }
  return nodes.map((node) => {
    const degree = graph.degree(node.uri);
    const profileUri = homes.get(node.uri);
    const existing = cache.get(node.uri);
    if (existing) {
      existing.degree = degree;
      existing.addedAt = node.addedAt;
      existing.profileUri = profileUri;
      if (existing.label !== node.label) {
        existing.label = node.label;
        existing.monogram = monogram(node.label);
        existing.shortLabel = shortLabel(node.label);
      }
      return existing;
    }
    const created: RenderNode = {
      ...node,
      id: node.uri,
      radius: nodeRadius(node.type),
      monogram: monogram(node.label),
      shortLabel: shortLabel(node.label),
      degree,
      profileUri,
    };
    cache.set(node.uri, created);
    return created;
  });
};
