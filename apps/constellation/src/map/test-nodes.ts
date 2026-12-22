import { nodeRadius } from './node-style';
import type { NodeType } from '../types/graph';
import { everyUri, testGraph } from '../graph/test-graph';
import { RenderProjector, type RenderNode } from './render-data';

export const renderNode = (uri: string, overrides: Partial<RenderNode> = {}): RenderNode => {
  const type = overrides.type ?? 'track';
  return {
    uri,
    type,
    label: uri,
    shortLabel: uri,
    monogram: uri[0],
    degree: 0,
    seed: 0,
    radius: nodeRadius(type),
    ...overrides,
  };
};

export const projectGraph = (nodes: Partial<Record<NodeType, string[]>>, links: string[]) => {
  const graph = testGraph(nodes, links);
  const projector = new RenderProjector();
  const all = everyUri(graph);
  const { nodes: projected, links: edges } = projector.project({ graph }, graph.links(), all);
  const { byUri } = projector;
  const hubOf = (uri: string) => byUri.get(uri)?.hub?.uri;
  return { projected, edges, hubOf, byUri };
};
