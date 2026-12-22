import Graph from 'graphology';
import type { MusicGraph } from './music-graph';
import louvain from 'graphology-communities-louvain';

export const detectCommunities = (graph: MusicGraph): Map<string, number> => {
  const g = new Graph({ type: 'undirected' });
  for (const node of graph.nodes()) g.addNode(node.uri);
  for (const edge of graph.links()) g.mergeEdge(edge.source, edge.target);
  // A fixed order gives the same graph the same colors every time.
  return new Map(Object.entries(louvain(g, { randomWalk: false })));
};
