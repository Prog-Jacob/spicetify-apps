import type { MusicGraph } from './music-graph';
import type { NodeType, GraphNode } from '../types/graph';
import { EDGE_TYPE, NODE_TYPE, ALL_NODE_TYPES } from '../constants';

/** Kinds of music two profiles can share, most specific first. */
export const MATCH_TYPES = ['playlist', 'track', 'album', 'artist'] as const;
export type MusicType = (typeof MATCH_TYPES)[number];

/** An item a profile has, with the items one step nearer the profile on its shortest routes. */
type Reached = { node: GraphNode; from: string[]; depth: number };
export type Reach = ReadonlyMap<string, Reached>;

const NO_STOPS: ReadonlySet<string> = new Set();
const ANY_TYPE: ReadonlySet<NodeType> = new Set(ALL_NODE_TYPES);

/** A credit can name an album or artist that has no node on the map. */
export const creditsOf = (
  graph: MusicGraph,
  track: Readonly<GraphNode>,
  shown: ReadonlySet<string>,
  types: ReadonlySet<NodeType>,
): GraphNode[] =>
  (track.credits ?? []).flatMap((credit) => {
    const node = graph.node(credit.uri);
    return (node ? shown.has(node.uri) : types.has(credit.type)) ? (node ?? credit) : [];
  });

// `stops` are reached but not walked into.
export function musicWalker(graph: MusicGraph, shown: ReadonlySet<string>, types = ANY_TYPE) {
  // A popular song sits in hundreds of playlists, so its next steps are found once per walker.
  const steps = new Map<string, GraphNode[]>();
  const stepsOf = (node: Readonly<GraphNode>): GraphNode[] => {
    let found = steps.get(node.uri);
    if (found) return found;
    found = creditsOf(graph, node, shown, types);
    for (const { source, target, type } of graph.edgesOf(node.uri)) {
      if (source !== node.uri || type === EDGE_TYPE.RELATED_TO || !shown.has(target)) continue;
      const item = graph.node(target)!;
      if (item.type !== NODE_TYPE.USER) found.push(item);
    }
    steps.set(node.uri, found);
    return found;
  };

  return (profile: string, stops = NO_STOPS): Reach => {
    const reach = new Map<string, Reached>();
    const start = graph.node(profile);
    let frontier = start ? [start] : [];
    for (let depth = 1; frontier.length; depth++) {
      const next = new Map<string, Reached>();
      for (const node of frontier) {
        if (stops.has(node.uri)) continue;
        for (const item of stepsOf(node)) {
          if (reach.has(item.uri)) continue;
          const known = next.get(item.uri);
          if (known) known.from.push(node.uri);
          else next.set(item.uri, { node: item, from: [node.uri], depth });
        }
      }
      for (const [uri, item] of next) reach.set(uri, item);
      frontier = [...next.values()].map(({ node }) => node);
    }
    return reach;
  };
}

export function sharedPlaylists(
  graph: MusicGraph,
  a: string,
  b: string,
  shown: ReadonlySet<string>,
): Set<string> {
  const mine = new Set(graph.neighborUris(a));
  const shared = graph
    .neighbors(b)
    .filter(({ uri, type }) => type === NODE_TYPE.PLAYLIST && shown.has(uri) && mine.has(uri));
  return new Set(shared.map(({ uri }) => uri));
}

export function pairReach(
  graph: MusicGraph,
  a: string,
  b: string,
  shown: ReadonlySet<string>,
  types = ANY_TYPE,
): [Reach, Reach] {
  const reachOf = musicWalker(graph, shown, types);
  // One side may only follow a playlist both have, so its songs prove nothing.
  const stops = sharedPlaylists(graph, a, b, shown);
  return [reachOf(a, stops), reachOf(b, stops)];
}
