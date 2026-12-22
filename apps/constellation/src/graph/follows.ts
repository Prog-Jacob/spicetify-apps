import { bfs } from './traverse';
import type { MusicGraph } from './music-graph';
import { EDGE_TYPE, NODE_TYPE } from '../constants';

export const FOLLOW_GROUPS = ['mutual', 'following', 'followers'] as const;
export type FollowGroup = (typeof FOLLOW_GROUPS)[number];
export type ProfileGroup = FollowGroup | 'self';

export const follows = (graph: MusicGraph, from: string, to: string): boolean => {
  const edge = graph.edge(from, to, EDGE_TYPE.FOLLOWS);
  return !!edge && (edge.reciprocal === true || edge.source === from);
};

export function* followLinks(graph: MusicGraph, uri: string): Generator<string> {
  for (const { source, target, type } of graph.edgesOf(uri)) {
    const other = source === uri ? target : source;
    if (type === EDGE_TYPE.FOLLOWS && graph.node(other)?.type === NODE_TYPE.USER) yield other;
  }
}

/** The group of each profile you follow or are followed by, after your own; `hidden` ones have none. */
export function profileGroups(
  graph: MusicGraph,
  root: string,
  hidden: ReadonlySet<FollowGroup>,
): Map<string, ProfileGroup> {
  const groups = new Map<string, ProfileGroup>([[root, 'self']]);
  for (const uri of followLinks(graph, root)) {
    const back = follows(graph, uri, root);
    const group = !follows(graph, root, uri) ? 'followers' : back ? 'mutual' : 'following';
    if (!hidden.has(group)) groups.set(uri, group);
  }
  return groups;
}

/** Shortest follow chains from you to each visible profile, in either direction. */
export function socialTree(
  graph: MusicGraph,
  rootUri: string,
  visible: ReadonlySet<string>,
): ReadonlyMap<string, string | null> {
  if (!visible.has(rootUri)) return new Map();
  const next = (uri: string) => [...followLinks(graph, uri)].filter((other) => visible.has(other));
  return new Map([...bfs([rootUri], next)].map(({ uri, from }) => [uri, from]));
}

export function socialPath(parents: ReadonlyMap<string, string | null>, uri: string): string[] {
  const path: string[] = [];
  for (let at: string | null | undefined = uri; at != null; at = parents.get(at)) path.push(at);
  return parents.has(uri) ? path.reverse() : [];
}
