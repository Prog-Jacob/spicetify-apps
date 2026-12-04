import { SPOTIFY_URI } from '@shared/lib';
import { EDGE_TYPE, NODE_TYPE } from '../constants';
import type { GraphEdge, GraphNode } from '../types/graph';
import type { MusicGraph } from './music-graph';
import { directFriends } from './social-path';

export const MATCH_TYPES = ['track', 'artist', 'album', 'playlist'] as const;
type MusicType = (typeof MATCH_TYPES)[number];
type Music = Record<MusicType, Set<string>>;

export type FriendMatch = {
  profile: GraphNode;
  counts: Record<MusicType, number>;
  shared: string[];
};

const otherEnd = (edge: Readonly<GraphEdge>, uri: string) =>
  edge.source === uri ? edge.target : edge.source;

function profileMusic(graph: MusicGraph, profile: string, live: ReadonlySet<string>): Music {
  const music: Music = {
    track: new Set(),
    artist: new Set(),
    album: new Set(),
    playlist: new Set(),
  };
  for (const { source, target, type } of graph.edgesOf(profile)) {
    if (source !== profile || !live.has(target)) continue;
    const item = graph.node(target);
    if (
      item &&
      item.type !== NODE_TYPE.USER &&
      (type === EDGE_TYPE.OWNS || type === EDGE_TYPE.SAVED)
    )
      music[item.type].add(target);
  }
  for (const playlist of music.playlist) {
    for (const { source, target, type } of graph.edgesOf(playlist)) {
      if (
        type === EDGE_TYPE.CONTAINS &&
        source === playlist &&
        live.has(target) &&
        graph.node(target)?.type === NODE_TYPE.TRACK
      )
        music.track.add(target);
    }
  }
  music.playlist.delete(SPOTIFY_URI.LIKED_SONGS);

  // Credits can be known without placing a separate node on the map.
  const allowCredit = (uri: string) => live.has(uri) || !graph.node(uri);
  for (const track of music.track) {
    const credits = graph.node(track)?.credits;
    if (credits?.album && allowCredit(credits.album)) music.album.add(credits.album);
    for (const artist of credits?.artists ?? []) if (allowCredit(artist)) music.artist.add(artist);
    for (const edge of graph.edgesOf(track)) {
      const item = otherEnd(edge, track);
      if (!live.has(item)) continue;
      if (edge.type === EDGE_TYPE.PERFORMED_BY && graph.node(item)?.type === NODE_TYPE.ARTIST)
        music.artist.add(item);
      if (edge.type === EDGE_TYPE.ON_ALBUM && graph.node(item)?.type === NODE_TYPE.ALBUM)
        music.album.add(item);
    }
  }
  for (const album of music.album) {
    for (const edge of graph.edgesOf(album)) {
      const artist = otherEnd(edge, album);
      if (
        edge.type === EDGE_TYPE.MADE_BY &&
        live.has(artist) &&
        graph.node(artist)?.type === NODE_TYPE.ARTIST
      )
        music.artist.add(artist);
    }
  }
  return music;
}

/** Count distinct shared Spotify entities using music already loaded into the graph. */
export function friendMatches(
  graph: MusicGraph,
  rootUri: string,
  live: ReadonlySet<string>,
  profiles: readonly string[] = directFriends(graph, rootUri),
): FriendMatch[] {
  const friends = profiles.filter((uri) => live.has(uri));
  if (!friends.length) return [];

  const own = profileMusic(graph, rootUri, live);
  const matches: FriendMatch[] = [];
  for (const uri of friends) {
    const profile = graph.node(uri)!;
    const music = profileMusic(graph, uri, live);
    const counts = { track: 0, artist: 0, album: 0, playlist: 0 };
    const shared: string[] = [];
    for (const type of MATCH_TYPES) {
      for (const uri of music[type]) {
        if (!own[type].has(uri)) continue;
        counts[type] += 1;
        shared.push(uri);
      }
    }
    if (shared.length) matches.push({ profile, counts, shared });
  }
  return matches.sort(
    (a, b) => b.shared.length - a.shared.length || a.profile.label.localeCompare(b.profile.label),
  );
}
