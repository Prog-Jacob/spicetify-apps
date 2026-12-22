import { NODE_TYPE } from '../constants';
import type { MusicGraph } from './music-graph';
import type { NodeType, GraphNode } from '../types/graph';
import { creditsOf, type Reach, MATCH_TYPES, type MusicType } from './music-reach';

// Each try walks their side once; close friends can reach one artist by thousands of routes.
const MAX_TRIES = 64;
const NONE: ReadonlySet<string> = new Set();

type SharedMusicPath = { type: MusicType; nodes: GraphNode[] };

const byKind = (best: ReadonlyMap<NodeType, GraphNode[]>): SharedMusicPath[] =>
  MATCH_TYPES.flatMap((type) => {
    const nodes = best.get(type);
    return nodes ? [{ type, nodes }] : [];
  });

// A shortest way from `uri` back to the profile. `dead` holds items with none that avoids `blocked`.
// Sources go in URI order, so routes do not depend on the order links were loaded in.
function wayBack(
  reach: Reach,
  uri: string,
  blocked: ReadonlySet<string>,
  dead = new Set<string>(),
): GraphNode[] | undefined {
  const item = reach.get(uri);
  if (!item) return [];
  if (blocked.has(uri) || dead.has(uri)) return undefined;
  for (const from of [...item.from].sort()) {
    const rest = wayBack(reach, from, blocked, dead);
    if (rest) return [item.node, ...rest];
  }
  dead.add(uri);
  return undefined;
}

function routeThrough(uri: string, mine: Reach, theirs: Reach): GraphNode[] | undefined {
  for (const from of [...mine.get(uri)!.from].sort().slice(0, MAX_TRIES)) {
    const left = wayBack(mine, from, NONE)!;
    const right = wayBack(theirs, uri, new Set(left.map((node) => node.uri)));
    if (right) return [...left.reverse(), ...right];
  }
  return undefined;
}

/** By kind of shared music, the items on the shortest route that passes each of them once. */
export function sharedMusicPaths([mine, theirs]: readonly [Reach, Reach]): SharedMusicPath[] {
  const length = (uri: string) => mine.get(uri)!.depth + theirs.get(uri)!.depth;
  const shared = [...theirs.keys()]
    .filter((uri) => mine.has(uri))
    .sort((a, b) => length(a) - length(b) || (a < b ? -1 : 1));
  const best = new Map<NodeType, GraphNode[]>();
  for (const uri of shared) {
    const { type } = theirs.get(uri)!.node;
    const route = best.has(type) ? undefined : routeThrough(uri, mine, theirs);
    if (route) best.set(type, route);
  }
  return byKind(best);
}

/** For a selected song, one visible song it shares each kind of item with. */
export function relatedTrackPaths(
  graph: MusicGraph,
  track: GraphNode,
  shown: ReadonlySet<string>,
  types: ReadonlySet<NodeType>,
): SharedMusicPath[] {
  const firstSong = (uris: Iterable<string>, holds?: (song: GraphNode) => boolean) => {
    for (const uri of uris) {
      const song = graph.node(uri);
      if (uri === track.uri || song?.type !== NODE_TYPE.TRACK || !shown.has(uri)) continue;
      if (!holds || holds(song)) return song;
    }
    return undefined;
  };
  const linked = graph.neighbors(track.uri).filter(({ uri }) => shown.has(uri));
  const best = new Map<NodeType, GraphNode[]>();
  for (const item of [...linked, ...creditsOf(graph, track, shown, types)]) {
    if (best.has(item.type)) continue;
    const credited = ({ credits }: GraphNode) => !!credits?.some(({ uri }) => uri === item.uri);
    const song =
      firstSong(graph.neighborUris(item.uri)) ??
      // An item without a node has no links: other songs name it in their own credits.
      (item.type !== NODE_TYPE.PLAYLIST ? firstSong(shown, credited) : undefined);
    if (song) best.set(item.type, [track, item, song]);
  }
  return byKind(best);
}
