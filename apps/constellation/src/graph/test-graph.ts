import { MusicGraph } from './music-graph';
import type { EdgeType, NodeType } from '../types/graph';

/** A graph for tests: links read "source type target", and ends not in `nodes` are artists. */
export function testGraph(nodes: Partial<Record<NodeType, string[]>>, links: string[]): MusicGraph {
  const graph = new MusicGraph();
  const add = (uri: string, type: NodeType) => graph.addNode({ uri, type, label: uri });
  for (const [type, uris] of Object.entries(nodes))
    for (const uri of uris) add(uri, type as NodeType);
  for (const link of links) {
    const [source, type, target] = link.split(' ');
    for (const uri of [source, target]) add(uri, 'artist');
    graph.addEdge(source, target, type as EdgeType);
  }
  return graph;
}

export const everyUri = (graph: MusicGraph): Set<string> =>
  new Set(graph.nodes().map(({ uri }) => uri));
