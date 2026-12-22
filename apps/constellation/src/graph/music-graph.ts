import { EDGE_TYPE } from '../constants';
import type { EdgeType, GraphNode, GraphEdge } from '../types/graph';

/** The graph mutates in place, so its identity can't key a memo; this handle is new per revision. */
export type GraphView = { readonly graph: MusicGraph };

/** Typed multigraph of entities, deduped by URI, with an adjacency index. Holds no view state, so it's safe to persist. */
export class MusicGraph {
  private readonly nodeByUri = new Map<string, GraphNode>();
  private readonly allEdges = new Set<GraphEdge>();
  // Both ends of a pair file the same list: every edge between them, one per type.
  private readonly between = new Map<string, Map<string, GraphEdge[]>>();

  // Spotify data can omit a name, and every label consumer needs a string.
  addNode(node: GraphNode): void {
    if (this.nodeByUri.has(node.uri)) return;
    this.nodeByUri.set(
      node.uri,
      typeof node.label === 'string' ? node : { ...node, label: node.uri },
    );
  }

  relabel(uri: string, label: string): void {
    const node = this.nodeByUri.get(uri);
    if (node) this.nodeByUri.set(uri, { ...node, label });
  }

  addEdge(source: string, target: string, type: EdgeType, reciprocal?: true): void {
    if (source === target) return;
    if (!this.nodeByUri.has(source) || !this.nodeByUri.has(target)) return;
    const edges = this.between.get(source)?.get(target) ?? [];
    const existing = edges.find((edge) => edge.type === type);
    if (existing) {
      if (type === EDGE_TYPE.FOLLOWS && (reciprocal || existing.source !== source))
        existing.reciprocal = true;
      return;
    }
    const edge: GraphEdge = { source, target, type };
    if (reciprocal) edge.reciprocal = true;
    this.allEdges.add(edge);
    if (edges.push(edge) > 1) return;
    this.file(source, target, edges);
    this.file(target, source, edges);
  }

  edge(source: string, target: string, type: EdgeType): Readonly<GraphEdge> | undefined {
    return this.between
      .get(source)
      ?.get(target)
      ?.find((edge) => edge.type === type);
  }

  removeEdge(source: string, target: string, type: EdgeType): void {
    const edges = this.between.get(source)?.get(target) ?? [];
    const at = edges.findIndex((edge) => edge.type === type);
    if (at < 0) return;
    this.allEdges.delete(edges[at]);
    edges.splice(at, 1);
    if (edges.length) return;
    this.between.get(source)?.delete(target);
    this.between.get(target)?.delete(source);
  }

  node(uri: string): Readonly<GraphNode> | undefined {
    return this.nodeByUri.get(uri);
  }

  neighborUris(uri: string): Iterable<string> {
    return this.between.get(uri)?.keys() ?? [];
  }

  *edgesOf(uri: string): IterableIterator<Readonly<GraphEdge>> {
    for (const edges of this.between.get(uri)?.values() ?? []) yield* edges;
  }

  neighbors(uri: string): Readonly<GraphNode>[] {
    return Array.from(this.neighborUris(uri), (other) => this.nodeByUri.get(other)!);
  }

  degree(uri: string): number {
    return this.between.get(uri)?.size ?? 0;
  }

  nodes(): Readonly<GraphNode>[] {
    return [...this.nodeByUri.values()];
  }

  links(): GraphEdge[] {
    return [...this.allEdges];
  }

  get size(): number {
    return this.nodeByUri.size;
  }

  private file(from: string, to: string, edges: GraphEdge[]): void {
    const others = this.between.get(from);
    if (others) others.set(to, edges);
    else this.between.set(from, new Map([[to, edges]]));
  }
}
