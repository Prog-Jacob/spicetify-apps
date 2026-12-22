import { profileHomes } from '../graph/profile-homes';
import type { GraphView, MusicGraph } from '../graph/music-graph';
import type { EdgeType, GraphEdge, GraphNode } from '../types/graph';
import { monogram, labelRtl, shortLabel, nodeRadius } from './node-style';

export type RenderNode = GraphNode & {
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
  hub?: RenderNode;
  slotX?: number;
  slotY?: number;
  discRadius?: number;
  tint?: string;
  // Seconds on the canvas clock; 0 for nodes of the first picture, which do not grow in.
  born?: number;
  drawIndex?: number;
  riderCount?: number;
  seed: number;
  rtl?: boolean;
};

export type RenderLink = { source: RenderNode; target: RenderNode; type: EdgeType };

export type RenderData = { nodes: RenderNode[]; links: RenderLink[] };

const textOf = ({ label, uri }: GraphNode) => ({
  label,
  monogram: monogram(label, uri),
  shortLabel: shortLabel(label),
  rtl: labelRtl(label),
});

// Numbers from the start, which keeps the layout loops over a large library twice as fast.
const UNPLACED = { vx: NaN, vy: NaN, slotX: NaN, slotY: NaN, discRadius: NaN };

// The same node always lands at the same place in a far-out sample, however the graph is reordered.
const seedOf = (uri: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < uri.length; i += 1) hash = Math.imul(hash ^ uri.charCodeAt(i), 0x01000193);
  return (hash >>> 0) / 0x100000000;
};

// One render object per graph node while it lives, so the layout survives updates.
export class RenderProjector {
  readonly byUri = new Map<string, RenderNode>();
  private view?: GraphView;
  private nodes: RenderNode[] = [];

  project(view: GraphView, links: readonly GraphEdge[], shown: ReadonlySet<string>): RenderData {
    if (view !== this.view) this.projectNodes(view.graph);
    this.view = view;
    return {
      nodes: this.nodes.filter((node) => shown.has(node.uri)),
      links: links.flatMap(({ source, target, type }) => {
        const [from, to] = [this.byUri.get(source), this.byUri.get(target)];
        return from && to ? { source: from, target: to, type } : [];
      }),
    };
  }

  private projectNodes(graph: MusicGraph): void {
    const { byUri } = this;
    const homes = profileHomes(graph, graph.links());
    for (const uri of byUri.keys()) if (!graph.node(uri)) byUri.delete(uri);
    this.nodes = graph.nodes().map((node) => {
      let drawn = byUri.get(node.uri);
      if (drawn?.label !== node.label) {
        const radius = nodeRadius(node.type);
        const blank = { ...node, ...UNPLACED, radius, degree: 0, seed: seedOf(node.uri) };
        drawn = Object.assign(drawn ?? blank, textOf(node));
        byUri.set(node.uri, drawn);
      }
      drawn.addedAt = node.addedAt;
      drawn.degree = graph.degree(node.uri);
      drawn.profileUri = homes.get(node.uri);
      return drawn;
    });
  }
}
