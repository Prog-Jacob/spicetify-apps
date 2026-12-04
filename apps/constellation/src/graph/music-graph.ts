import type { GraphNode, GraphEdge, EdgeType, TrackCredits } from '../types/graph';

const edgeKey = (source: string, target: string, type: EdgeType) =>
  source < target ? `${type}:${source}|${target}` : `${type}:${target}|${source}`;

const EMPTY: ReadonlySet<string> = new Set();

const addTo = <T>(index: Map<string, Set<T>>, key: string, value: T): void => {
  const set = index.get(key);
  if (set) set.add(value);
  else index.set(key, new Set([value]));
};

/** Typed multigraph of entities, deduped by URI, with an adjacency index. Holds no view state, so it's safe to persist. */
export class MusicGraph {
  private readonly nodeByUri = new Map<string, GraphNode>();
  private readonly edgeByKey = new Map<string, GraphEdge>();
  private readonly adjacency = new Map<string, Set<string>>();
  private readonly edgeKeysByNode = new Map<string, Set<string>>();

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

  rememberTrackCredits(uri: string, credits: TrackCredits): void {
    const node = this.nodeByUri.get(uri);
    if (node?.type !== 'track' || (!credits.artists.length && !credits.album)) return;
    const known = node.credits;
    const artists = [...new Set([...(known?.artists ?? []), ...credits.artists])];
    const album = known?.album ?? credits.album;
    const newLabels = Object.entries(credits.labels ?? {}).filter(
      ([id, label]) => label && !known?.labels?.[id],
    );
    if (
      !newLabels.length &&
      known &&
      known.artists.length === artists.length &&
      known.album === album
    )
      return;
    this.nodeByUri.set(uri, {
      ...node,
      credits: {
        artists,
        album,
        labels: newLabels.length
          ? { ...known?.labels, ...Object.fromEntries(newLabels) }
          : known?.labels,
      },
    });
  }

  addEdge(source: string, target: string, type: EdgeType, reciprocal?: true): boolean {
    if (source === target) return false;
    if (!this.nodeByUri.has(source) || !this.nodeByUri.has(target)) return false;
    const key = edgeKey(source, target, type);
    const existing = this.edgeByKey.get(key);
    if (existing) {
      if (type !== 'follows' || existing.reciprocal || (!reciprocal && existing.source === source))
        return false;
      existing.reciprocal = true;
      return true;
    }
    const edge: GraphEdge = { source, target, type };
    if (type === 'follows' && reciprocal) edge.reciprocal = true;
    this.edgeByKey.set(key, edge);
    addTo(this.adjacency, source, target);
    addTo(this.adjacency, target, source);
    addTo(this.edgeKeysByNode, source, key);
    addTo(this.edgeKeysByNode, target, key);
    return true;
  }

  removeNode(uri: string): void {
    if (!this.nodeByUri.delete(uri)) return;
    for (const key of this.edgeKeysByNode.get(uri) ?? []) {
      const edge = this.edgeByKey.get(key);
      if (!edge) continue;
      this.edgeByKey.delete(key);
      this.edgeKeysByNode.get(edge.source === uri ? edge.target : edge.source)?.delete(key);
    }
    this.edgeKeysByNode.delete(uri);
    for (const other of this.adjacency.get(uri) ?? []) this.adjacency.get(other)?.delete(uri);
    this.adjacency.delete(uri);
  }

  node(uri: string): Readonly<GraphNode> | undefined {
    return this.nodeByUri.get(uri);
  }

  neighborUris(uri: string): Iterable<string> {
    return this.adjacency.get(uri) ?? EMPTY;
  }

  *edgesOf(uri: string): IterableIterator<Readonly<GraphEdge>> {
    for (const key of this.edgeKeysByNode.get(uri) ?? EMPTY) {
      const edge = this.edgeByKey.get(key);
      if (edge) yield edge;
    }
  }

  neighbors(uri: string): Readonly<GraphNode>[] {
    const out: GraphNode[] = [];
    for (const other of this.adjacency.get(uri) ?? []) {
      const node = this.nodeByUri.get(other);
      if (node) out.push(node);
    }
    return out;
  }

  degree(uri: string): number {
    return this.adjacency.get(uri)?.size ?? 0;
  }

  nodes(): Readonly<GraphNode>[] {
    return [...this.nodeByUri.values()];
  }

  links(): GraphEdge[] {
    return [...this.edgeByKey.values()];
  }

  get size(): number {
    return this.nodeByUri.size;
  }

  get linkCount(): number {
    return this.edgeByKey.size;
  }
}

// The live view analyses run on, so hidden nodes never reach community or block-cut detection.
export const subgraph = (graph: MusicGraph, keep: ReadonlySet<string>): MusicGraph => {
  const sub = new MusicGraph();
  for (const node of graph.nodes()) if (keep.has(node.uri)) sub.addNode(node);
  for (const edge of graph.links())
    if (keep.has(edge.source) && keep.has(edge.target))
      sub.addEdge(edge.source, edge.target, edge.type, edge.reciprocal);
  return sub;
};
