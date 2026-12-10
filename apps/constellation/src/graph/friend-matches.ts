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

// What a song or album adds to a profile's music, looked up once per ranking: a popular song
// sits in hundreds of playlists, and its links would otherwise be walked for every profile.
type Credits = Map<string, string[]>;

function creditsOf(
  graph: MusicGraph,
  live: ReadonlySet<string>,
  cache: Credits,
  uri: string,
): string[] {
  const known = cache.get(uri);
  if (known) return known;
  const node = graph.node(uri);
  const found: string[] = [];
  // Credits can be known without placing a separate node on the map.
  const allowCredit = (credit: string) => live.has(credit) || !graph.node(credit);
  if (node?.type === NODE_TYPE.TRACK) {
    const credits = node.credits;
    if (credits?.album && allowCredit(credits.album)) found.push(credits.album);
    for (const artist of credits?.artists ?? []) if (allowCredit(artist)) found.push(artist);
    for (const edge of graph.edgesOf(uri)) {
      if (edge.type !== EDGE_TYPE.PERFORMED_BY && edge.type !== EDGE_TYPE.ON_ALBUM) continue;
      const item = otherEnd(edge, uri);
      const type = graph.node(item)?.type;
      if (!live.has(item)) continue;
      if (edge.type === EDGE_TYPE.PERFORMED_BY && type === NODE_TYPE.ARTIST) found.push(item);
      if (edge.type === EDGE_TYPE.ON_ALBUM && type === NODE_TYPE.ALBUM) found.push(item);
    }
  } else if (node?.type === NODE_TYPE.ALBUM) {
    for (const edge of graph.edgesOf(uri)) {
      if (edge.type !== EDGE_TYPE.MADE_BY) continue;
      const artist = otherEnd(edge, uri);
      if (live.has(artist) && graph.node(artist)?.type === NODE_TYPE.ARTIST) found.push(artist);
    }
  }
  cache.set(uri, found);
  return found;
}

const creditType = (uri: string): 'artist' | 'album' | undefined => {
  const type = uri.split(':')[1];
  return type === NODE_TYPE.ARTIST || type === NODE_TYPE.ALBUM ? type : undefined;
};

function profileMusic(
  graph: MusicGraph,
  profile: string,
  live: ReadonlySet<string>,
  cache: Credits = new Map(),
): Music {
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

  for (const track of music.track) {
    for (const credit of creditsOf(graph, live, cache, track)) {
      // A credit without a node is typed by its URI; one with a node by the node.
      const type = graph.node(credit)?.type ?? creditType(credit);
      if (type === NODE_TYPE.ARTIST || type === NODE_TYPE.ALBUM) music[type].add(credit);
    }
  }
  for (const album of music.album)
    for (const artist of creditsOf(graph, live, cache, album)) music.artist.add(artist);
  return music;
}

/** Every profile in the graph that has music of its own, wherever it was found. */
export function musicProfiles(
  graph: MusicGraph,
  rootUri: string,
  live: ReadonlySet<string>,
): string[] {
  const profiles: string[] = [];
  for (const node of graph.nodes()) {
    if (node.type !== NODE_TYPE.USER || node.uri === rootUri || !live.has(node.uri)) continue;
    for (const { source, type } of graph.edgesOf(node.uri)) {
      if (source !== node.uri || (type !== EDGE_TYPE.OWNS && type !== EDGE_TYPE.SAVED)) continue;
      profiles.push(node.uri);
      break;
    }
  }
  return profiles;
}

// A shared playlist is the strongest sign, a shared song the weakest: it is listed that way.
const SHOWN_FIRST: Record<MusicType, number> = { playlist: 0, artist: 1, album: 2, track: 3 };

/**
 * The shared items as nodes, strongest kind first. An album or artist known only from a
 * song's credits has no node of its own, so it is built from the name stored in those credits.
 */
export function sharedItems(graph: MusicGraph, match: FriendMatch): GraphNode[] {
  const creditLabels = new Map<string, string>();
  for (const uri of match.shared) {
    const labels = graph.node(uri)?.credits?.labels;
    for (const [credit, label] of Object.entries(labels ?? {})) creditLabels.set(credit, label);
  }
  const items: GraphNode[] = [];
  for (const uri of match.shared) {
    const node = graph.node(uri);
    if (node) {
      items.push(node);
      continue;
    }
    const type = uri.split(':')[1];
    if (type === NODE_TYPE.ARTIST || type === NODE_TYPE.ALBUM)
      items.push({ uri, type, label: creditLabels.get(uri) ?? '' });
  }
  return items.sort(
    (a, b) =>
      SHOWN_FIRST[a.type as MusicType] - SHOWN_FIRST[b.type as MusicType] ||
      a.label.localeCompare(b.label),
  );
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

  const cache: Credits = new Map();
  const own = profileMusic(graph, rootUri, live, cache);
  const matches: FriendMatch[] = [];
  for (const uri of friends) {
    const profile = graph.node(uri)!;
    const music = profileMusic(graph, uri, live, cache);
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
