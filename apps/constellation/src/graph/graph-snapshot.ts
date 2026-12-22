import { MusicGraph } from './music-graph';
import type { GraphNode, GraphEdge } from '../types/graph';

export const SNAPSHOT_VERSION = 3;

export type GraphSnapshot = {
  version: number;
  nodes: GraphNode[];
  links: GraphEdge[];
};

export const toSnapshot = (graph: MusicGraph, keep: ReadonlySet<string>): GraphSnapshot => ({
  version: SNAPSHOT_VERSION,
  nodes: graph.nodes().filter((node) => keep.has(node.uri)),
  links: graph.links().filter((link) => keep.has(link.source) && keep.has(link.target)),
});

export const fromSnapshot = (snapshot: Omit<GraphSnapshot, 'version'>): MusicGraph => {
  const graph = new MusicGraph();
  for (const node of snapshot.nodes ?? []) graph.addNode(node);
  for (const link of snapshot.links ?? [])
    graph.addEdge(link.source, link.target, link.type, link.reciprocal);
  return graph;
};

// The live view analyses run on, so hidden nodes never reach community or block-cut detection.
export const subgraph = (graph: MusicGraph, keep: ReadonlySet<string>): MusicGraph =>
  fromSnapshot(toSnapshot(graph, keep));
