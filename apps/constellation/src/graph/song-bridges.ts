import { NODE_TYPE } from '../constants';
import type { Reach } from './music-reach';
import type { GraphNode } from '../types/graph';

export type SongBridge = { mine: GraphNode; theirs: GraphNode; tracks: GraphNode[] };

const playlistsHolding = (reach: Reach, track: string): GraphNode[] =>
  reach.get(track)!.from.flatMap((uri) => {
    const node = reach.get(uri)?.node;
    return node?.type === NODE_TYPE.PLAYLIST ? [node] : [];
  });

const byLabel = (a: GraphNode, b: GraphNode) => a.label.localeCompare(b.label);

// Takes `pairReach`, so a playlist both profiles have is never a bridge end.
export function songBridges([mine, theirs]: readonly [Reach, Reach]): SongBridge[] {
  const bridges = new Map<string, SongBridge>();
  for (const [uri, { node }] of theirs) {
    if (node.type !== NODE_TYPE.TRACK || !mine.has(uri)) continue;
    for (const a of playlistsHolding(mine, uri)) {
      for (const b of playlistsHolding(theirs, uri)) {
        const key = `${a.uri}\n${b.uri}`;
        let bridge = bridges.get(key);
        if (!bridge) bridges.set(key, (bridge = { mine: a, theirs: b, tracks: [] }));
        bridge.tracks.push(node);
      }
    }
  }
  for (const bridge of bridges.values()) bridge.tracks.sort(byLabel);
  return [...bridges.values()].sort(
    (a, b) =>
      b.tracks.length - a.tracks.length || byLabel(a.mine, b.mine) || byLabel(a.theirs, b.theirs),
  );
}

/** The bridge's items, from your side to theirs. */
export const bridgeRoute = ({ mine, tracks, theirs }: SongBridge): string[] => [
  mine.uri,
  tracks[0].uri,
  theirs.uri,
];
