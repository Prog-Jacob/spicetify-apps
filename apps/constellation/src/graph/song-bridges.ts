import { EDGE_TYPE, NODE_TYPE } from '../constants';
import type { GraphNode } from '../types/graph';
import type { MusicGraph } from './music-graph';

/** One playlist on each side and the songs both of them contain. */
export type SongBridge = { mine: GraphNode; theirs: GraphNode; tracks: GraphNode[] };

function playlistsOf(graph: MusicGraph, profile: string, live: ReadonlySet<string>): Set<string> {
  const lists = new Set<string>();
  for (const { source, target, type } of graph.edgesOf(profile)) {
    if (source !== profile || !live.has(target)) continue;
    if (type !== EDGE_TYPE.OWNS && type !== EDGE_TYPE.SAVED) continue;
    if (graph.node(target)?.type === NODE_TYPE.PLAYLIST) lists.add(target);
  }
  return lists;
}

/**
 * Pairs every playlist of one profile with every playlist of the other that holds the same
 * song. A playlist both profiles have is left out: it is a shared playlist, not a bridge.
 */
export function songBridges(
  graph: MusicGraph,
  fromUri: string,
  toUri: string,
  shared: readonly string[],
  live: ReadonlySet<string>,
): SongBridge[] {
  const ownLists = playlistsOf(graph, fromUri, live);
  const theirLists = playlistsOf(graph, toUri, live);
  if (!ownLists.size || !theirLists.size) return [];

  const bridges = new Map<string, SongBridge>();
  for (const uri of shared) {
    const track = graph.node(uri);
    if (track?.type !== NODE_TYPE.TRACK || !live.has(uri)) continue;
    const mine: string[] = [];
    const theirs: string[] = [];
    for (const { source, target, type } of graph.edgesOf(uri)) {
      if (type !== EDGE_TYPE.CONTAINS || target !== uri) continue;
      if (ownLists.has(source)) mine.push(source);
      if (theirLists.has(source)) theirs.push(source);
    }
    for (const a of mine) {
      for (const b of theirs) {
        if (a === b) continue;
        const key = `${a}\n${b}`;
        let bridge = bridges.get(key);
        if (!bridge) {
          bridge = { mine: graph.node(a)!, theirs: graph.node(b)!, tracks: [] };
          bridges.set(key, bridge);
        }
        bridge.tracks.push(track);
      }
    }
  }
  const byLabel = (a: GraphNode, b: GraphNode) => a.label.localeCompare(b.label);
  for (const bridge of bridges.values()) bridge.tracks.sort(byLabel);
  return [...bridges.values()].sort(
    (a, b) =>
      b.tracks.length - a.tracks.length || byLabel(a.mine, b.mine) || byLabel(a.theirs, b.theirs),
  );
}

/** A route over the map for one bridge: profile, playlist, first song, playlist, profile. */
export const bridgeRoute = (fromUri: string, toUri: string, bridge: SongBridge): string[] => [
  fromUri,
  bridge.mine.uri,
  bridge.tracks[0].uri,
  bridge.theirs.uri,
  toUri,
];
