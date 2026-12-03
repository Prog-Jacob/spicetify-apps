import { EDGE_TYPE, NODE_TYPE } from '../constants';
import type { MusicGraph } from './music-graph';
import { adjacencyOf } from './node-query';

/** Direct following and follower profiles, excluding friends discovered a hop further away. */
export function directFriends(graph: MusicGraph, rootUri: string): string[] {
  const friends: string[] = [];
  for (const { source, target, type } of graph.edgesOf(rootUri)) {
    if (type !== EDGE_TYPE.FOLLOWS) continue;
    const uri = source === rootUri ? target : source;
    if (graph.node(uri)?.type === NODE_TYPE.USER) friends.push(uri);
  }
  return friends;
}

// Older snapshots have no separate following list. Their root crawl wrote outgoing follows first.
export function outgoingProfiles(graph: MusicGraph, rootUri: string): Set<string> {
  const following = new Set<string>();
  for (const { source, target, type, reciprocal } of graph.edgesOf(rootUri)) {
    if (type !== EDGE_TYPE.FOLLOWS || (source !== rootUri && !reciprocal)) continue;
    const uri = source === rootUri ? target : source;
    if (graph.node(uri)?.type === NODE_TYPE.USER) following.add(uri);
  }
  return following;
}

/** Use only profile-to-profile follows, traversed in either direction. */
export function socialTree(
  graph: MusicGraph,
  rootUri: string,
  visible: ReadonlySet<string>,
): ReadonlyMap<string, string | null> {
  const parents = new Map<string, string | null>();
  if (!visible.has(rootUri)) return parents;

  const isProfile = (uri: string) => visible.has(uri) && graph.node(uri)?.type === NODE_TYPE.USER;
  const neighbors = adjacencyOf(
    graph
      .links()
      .filter(
        ({ type, source, target }) =>
          type === EDGE_TYPE.FOLLOWS && isProfile(source) && isProfile(target),
      ),
  );
  const queue = [rootUri];
  parents.set(rootUri, null);
  for (const uri of queue) {
    for (const neighbor of neighbors.get(uri) ?? []) {
      if (parents.has(neighbor)) continue;
      parents.set(neighbor, uri);
      queue.push(neighbor);
    }
  }
  return parents;
}

export function socialPath(parents: ReadonlyMap<string, string | null>, uri: string): string[] {
  if (!parents.has(uri)) return [];
  const path = [uri];
  for (let parent = parents.get(uri); parent != null; parent = parents.get(parent)) {
    path.push(parent);
  }
  return path.reverse();
}
