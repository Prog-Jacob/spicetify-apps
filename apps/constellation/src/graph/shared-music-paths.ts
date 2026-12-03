import type { GraphEdge, GraphNode } from '../types/graph';
import { MATCH_TYPES } from './friend-matches';
import type { MusicGraph } from './music-graph';

export type SharedMusicPath = { type: (typeof MATCH_TYPES)[number]; nodes: GraphNode[] };

const leadsToMusic = ({ type }: Readonly<GraphEdge>, from: GraphNode['type']) => {
  switch (from) {
    case 'user':
      return type === 'owns' || type === 'saved';
    case 'playlist':
      return type === 'contains';
    case 'track':
      return type === 'performed_by' || type === 'on_album';
    case 'album':
      return type === 'made_by';
    default:
      return false;
  }
};

function routesFrom(graph: MusicGraph, profile: string, shown: ReadonlySet<string>) {
  const parents = new Map<string, string | null>();
  if (!shown.has(profile)) return parents;
  parents.set(profile, null);
  const queue = [profile];
  for (const uri of queue) {
    const node = graph.node(uri)!;
    for (const edge of graph.edgesOf(uri)) {
      const { source, target } = edge;
      if (source !== uri || !shown.has(target) || parents.has(target)) continue;
      if (graph.node(target)?.type === 'user' || !leadsToMusic(edge, node.type)) continue;
      parents.set(target, uri);
      queue.push(target);
    }
  }
  return parents;
}

const towardProfile = (parents: ReadonlyMap<string, string | null>, uri: string): string[] => {
  const path = [uri];
  for (let parent = parents.get(uri); parent != null; parent = parents.get(parent))
    path.push(parent);
  return path;
};

/** Show a shortest visible example per category, using ownership and music edges only. */
export function sharedMusicPaths(
  graph: MusicGraph,
  rootUri: string,
  friendUri: string,
  shared: readonly string[],
  shown: ReadonlySet<string>,
): SharedMusicPath[] {
  if (!shown.has(rootUri) || !shown.has(friendUri) || !shared.length) return [];
  const own = routesFrom(graph, rootUri, shown);
  const friend = routesFrom(graph, friendUri, shown);
  const best = new Map<GraphNode['type'], string[]>();
  for (const item of shared) {
    if (!own.has(item) || !friend.has(item)) continue;
    const type = graph.node(item)!.type;
    const path = towardProfile(own, item).reverse().concat(towardProfile(friend, item).slice(1));
    // Both sides may reach a credited artist via the same song. That is already a song path.
    if (new Set(path).size !== path.length) continue;
    const known = best.get(type);
    if (!known || path.length < known.length) best.set(type, path);
  }

  return MATCH_TYPES.flatMap((type) => {
    const path = best.get(type);
    return path ? [{ type, nodes: path.map((uri) => graph.node(uri)!) }] : [];
  });
}
