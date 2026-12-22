import { bfs } from './traverse';
import { pushTo } from '@shared/lib';
import type { MusicGraph } from './music-graph';
import type { NodeType, GraphNode } from '../types/graph';

const DEFAULT_LIMIT = 8;

export type TimeBounds = { min: number; max: number };

export const neighborhoodUris = (graph: MusicGraph, uri: string): Set<string> =>
  new Set(graph.neighborUris(uri)).add(uri);

export const countByType = (nodes: Iterable<Readonly<GraphNode>>): Map<NodeType, number> => {
  const counts = new Map<NodeType, number>();
  for (const { type } of nodes) counts.set(type, (counts.get(type) ?? 0) + 1);
  return counts;
};

/** Whether `uri` links to at least `least` different visible nodes, `extraUris` included. */
export const hasVisibleLinks = (
  graph: MusicGraph,
  uri: string,
  extraUris: readonly string[],
  isVisible: (node: GraphNode) => boolean,
  least: number,
): boolean => {
  const seen = new Set<string>();
  for (const uris of [graph.neighborUris(uri), extraUris])
    for (const other of uris) {
      if (isVisible(graph.node(other)!)) seen.add(other);
      if (seen.size >= least) return true;
    }
  return false;
};

export const adjacencyOf = <T>(links: readonly { source: T; target: T }[]): Map<T, T[]> => {
  const byUri = new Map<T, T[]>();
  for (const edge of links) {
    pushTo(byUri, edge.source, edge.target);
    pushTo(byUri, edge.target, edge.source);
  }
  return byUri;
};

/** `blocked` nodes are walls: excluded from the result and never traversed through. */
export const reachableFrom = (
  graph: MusicGraph,
  roots: string[],
  blocked: ReadonlySet<string>,
): Set<string> => {
  const anchors = roots.filter((uri) => graph.node(uri) && !blocked.has(uri));
  const neighborsOf = blocked.size
    ? (at: string) => [...graph.neighborUris(at)].filter((uri) => !blocked.has(uri))
    : (at: string) => graph.neighborUris(at);
  const reached = new Set<string>();
  for (const { uri } of bfs(anchors, neighborsOf)) reached.add(uri);
  return reached;
};

/** Neighbours one hop out from `uris`, excluding `uris` themselves. */
function* outerNeighbors(graph: MusicGraph, uris: string[]): Generator<Readonly<GraphNode>> {
  const chosen = new Set(uris);
  for (const uri of uris)
    for (const node of graph.neighbors(uri)) if (!chosen.has(node.uri)) yield node;
}

/** The node types present one hop out from `uris`, what a removal can gate on. */
export const neighborTypes = (graph: MusicGraph, uris: string[]): Set<NodeType> => {
  const types = new Set<NodeType>();
  for (const node of outerNeighbors(graph, uris)) types.add(node.type);
  return types;
};

export const firstLevelOfTypes = (
  graph: MusicGraph,
  uris: string[],
  types: ReadonlySet<NodeType>,
): string[] => {
  const kept = new Set<string>();
  for (const node of outerNeighbors(graph, uris)) if (types.has(node.type)) kept.add(node.uri);
  return [...kept];
};

export const addedAtBounds = (nodes: Iterable<Readonly<GraphNode>>): TimeBounds | null => {
  let min = Infinity;
  let max = -Infinity;
  for (const node of nodes) {
    if (!node.addedAt) continue;
    if (node.addedAt < min) min = node.addedAt;
    if (node.addedAt > max) max = node.addedAt;
  }
  return min < max ? { min, max } : null;
};

export const searchNodes = (
  nodes: GraphNode[],
  query: string,
  limit = DEFAULT_LIMIT,
): GraphNode[] => {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const hits: { node: GraphNode; rank: number }[] = [];
  for (const node of nodes) {
    const at = node.label.toLowerCase().indexOf(needle);
    if (at !== -1) hits.push({ node, rank: at === 0 ? 0 : 1 });
  }

  hits.sort((a, b) => a.rank - b.rank || a.node.label.length - b.node.label.length);
  return hits.slice(0, limit).map((hit) => hit.node);
};
