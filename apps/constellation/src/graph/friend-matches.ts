import { NODE_TYPE } from '../constants';
import { countByType } from './node-query';
import type { MusicGraph } from './music-graph';
import type { NodeType, GraphNode } from '../types/graph';
import { type Reach, MATCH_TYPES, musicWalker, sharedPlaylists } from './music-reach';

export type FriendMatch = { profile: GraphNode; counts: ReadonlyMap<NodeType, number> };

const KIND_ORDER = Object.fromEntries(MATCH_TYPES.map((type, i) => [type, i]));
const byKind = (a: GraphNode, b: GraphNode) => KIND_ORDER[a.type] - KIND_ORDER[b.type];

const sharedItems = ([mine, theirs]: readonly [Reach, Reach]): GraphNode[] =>
  Array.from(theirs.values(), ({ node }) => node)
    .filter(({ uri }) => mine.has(uri))
    .sort(byKind);

export const sharedMusic = (pair: readonly [Reach, Reach]): GraphNode[] =>
  sharedItems(pair).sort((a, b) => byKind(a, b) || a.label.localeCompare(b.label));

// Each kind outranks the next: a shared song already implies its album and artists.
const byStrength = (a: FriendMatch, b: FriendMatch) => {
  for (const type of MATCH_TYPES) {
    const lead = (b.counts.get(type) ?? 0) - (a.counts.get(type) ?? 0);
    if (lead) return lead;
  }
  return a.profile.label.localeCompare(b.profile.label);
};

export function rankMatches(
  graph: MusicGraph,
  rootUri: string,
  shown: ReadonlySet<string>,
): FriendMatch[] {
  const reachOf = musicWalker(graph, shown);
  const own = new Map<string, Reach>();
  const matches: FriendMatch[] = [];
  for (const profile of graph.nodes()) {
    if (profile.type !== NODE_TYPE.USER || profile.uri === rootUri || !shown.has(profile.uri))
      continue;
    const stops = sharedPlaylists(graph, rootUri, profile.uri, shown);
    // Most profiles share no playlist with you, so your own walk is reused for them.
    const key = [...stops].sort().join('\n');
    let mine = own.get(key);
    if (!mine) own.set(key, (mine = reachOf(rootUri, stops)));
    const counts = countByType(sharedItems([mine, reachOf(profile.uri, stops)]));
    if (counts.size) matches.push({ profile, counts });
  }
  return matches.sort(byStrength);
}
