import { NODE_TYPE, EDGE_TYPE } from '../constants';
import { SPOTIFY_URI, toEpochMs, firstImageUrl } from '@shared/lib';
import type { MusicGraph } from '../graph/music-graph';
import type { EdgeType, EntityRef, TrackRef } from '../types/graph';
import type { LibraryTrackItem, PlaylistItemDetail } from '@shared/types';

export const rememberImage = (
  images: Map<string, string> | undefined,
  uri: string,
  url?: string,
): void => {
  if (images && url && !images.has(uri)) images.set(uri, url);
};

// Shared by the initial crawl and every expander, so entity→node/edge mapping never forks.
export const ingestArtists = (
  graph: MusicGraph,
  from: string,
  edge: EdgeType,
  artists: EntityRef[] = [],
): void => {
  for (const artist of artists) {
    graph.addNode({ uri: artist.uri, type: NODE_TYPE.ARTIST, label: artist.name });
    graph.addEdge(from, artist.uri, edge);
  }
};

export const ingestAlbum = (graph: MusicGraph, artistUri: string, album: EntityRef): void => {
  graph.addNode({ uri: album.uri, type: NODE_TYPE.ALBUM, label: album.name });
  graph.addEdge(album.uri, artistUri, EDGE_TYPE.MADE_BY);
};

export const ingestAlbumTrack = (graph: MusicGraph, albumUri: string, track: TrackRef): void => {
  graph.addNode({ uri: track.uri, type: NODE_TYPE.TRACK, label: track.name });
  graph.addEdge(track.uri, albumUri, EDGE_TYPE.ON_ALBUM);
  ingestArtists(graph, track.uri, EDGE_TYPE.PERFORMED_BY, track.artists);
};

// A track has no picture of its own: it shows the cover of the album it is on.
export const ingestTrack = (
  graph: MusicGraph,
  track: LibraryTrackItem,
  images?: Map<string, string>,
): void => {
  const cover = firstImageUrl(track.album?.images);
  graph.addNode({
    uri: track.uri,
    type: NODE_TYPE.TRACK,
    label: track.name,
    addedAt: toEpochMs(track.addedAt),
  });
  rememberImage(images, track.uri, cover);
  if (track.album?.uri) {
    graph.addNode({ uri: track.album.uri, type: NODE_TYPE.ALBUM, label: track.album.name });
    graph.addEdge(track.uri, track.album.uri, EDGE_TYPE.ON_ALBUM);
    rememberImage(images, track.album.uri, cover);
  }
  ingestArtists(graph, track.uri, EDGE_TYPE.PERFORMED_BY, track.artists);
};

export const ingestPlaylistTracks = (
  graph: MusicGraph,
  playlistUri: string,
  items: PlaylistItemDetail[],
  images?: Map<string, string>,
): void => {
  for (const item of items) {
    if (!item.uri.startsWith(SPOTIFY_URI.TRACK)) continue;
    graph.addNode({ uri: item.uri, type: NODE_TYPE.TRACK, label: item.name });
    graph.addEdge(playlistUri, item.uri, EDGE_TYPE.CONTAINS);
    const labels: Record<string, string> = {};
    for (const ref of [item.album, ...(item.artists ?? [])]) {
      if (ref?.uri && ref.name) labels[ref.uri] = ref.name;
    }
    graph.rememberTrackCredits(item.uri, {
      labels,
      artists: (item.artists ?? []).flatMap(({ uri }) =>
        typeof uri === 'string' && uri.startsWith(SPOTIFY_URI.ARTIST) ? [uri] : [],
      ),
      album:
        typeof item.album?.uri === 'string' && item.album.uri.startsWith('spotify:album:')
          ? item.album.uri
          : undefined,
    });
    rememberImage(images, item.uri, firstImageUrl(item.album?.images));
  }
};
