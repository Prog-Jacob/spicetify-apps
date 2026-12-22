import type { LibraryContents } from './library';
import { NODE_TYPE, EDGE_TYPE } from '../constants';
import type { LibraryTrackItem, PlaylistItemDetail } from '@shared/types';
import type { EdgeType, TrackRef, EntityRef, GraphNode } from '../types/graph';
import { toEpochMs, SPOTIFY_URI, firstImageUrl, spotifyImageUrl } from '@shared/lib';

export const rememberImage = (images: Map<string, string>, uri: string, url?: string): void => {
  const href = spotifyImageUrl(url);
  if (href && !images.has(uri)) images.set(uri, href);
};

// Shared by the initial crawl and every expander, so entity→node/edge mapping never forks.
export const ingestArtists = (
  { graph, images }: LibraryContents,
  from: string,
  edge: EdgeType,
  artists: EntityRef[] = [],
): void => {
  for (const { uri, name, image } of artists) {
    graph.addNode({ uri, type: NODE_TYPE.ARTIST, label: name });
    graph.addEdge(from, uri, edge);
    rememberImage(images, uri, image);
  }
};

export const ingestAlbum = (
  { graph, images }: LibraryContents,
  artistUri: string,
  { uri, name, image }: EntityRef,
): void => {
  graph.addNode({ uri, type: NODE_TYPE.ALBUM, label: name });
  graph.addEdge(uri, artistUri, EDGE_TYPE.MADE_BY);
  rememberImage(images, uri, image);
};

export const ingestAlbumTrack = (
  library: LibraryContents,
  albumUri: string,
  track: TrackRef,
): void => {
  library.graph.addNode({ uri: track.uri, type: NODE_TYPE.TRACK, label: track.name });
  library.graph.addEdge(track.uri, albumUri, EDGE_TYPE.ON_ALBUM);
  ingestArtists(library, track.uri, EDGE_TYPE.PERFORMED_BY, track.artists);
};

export const ingestTrack = (library: LibraryContents, track: LibraryTrackItem): void => {
  const { graph, images } = library;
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
  ingestArtists(library, track.uri, EDGE_TYPE.PERFORMED_BY, track.artists);
};

const toCredits = (
  type: typeof NODE_TYPE.ALBUM | typeof NODE_TYPE.ARTIST,
  refs: readonly Partial<EntityRef>[],
): GraphNode[] =>
  refs.flatMap(({ uri, name }) =>
    uri?.startsWith(`spotify:${type}:`) && name ? { uri, type, label: name } : [],
  );

export const ingestPlaylistTracks = (
  { graph, images }: LibraryContents,
  playlistUri: string,
  items: PlaylistItemDetail[],
): void => {
  for (const { uri, name, album, artists = [] } of items) {
    if (!uri.startsWith(SPOTIFY_URI.TRACK)) continue;
    const credits = [
      ...toCredits(NODE_TYPE.ALBUM, album ? [album] : []),
      ...toCredits(NODE_TYPE.ARTIST, artists),
    ];
    graph.addNode({ uri, type: NODE_TYPE.TRACK, label: name, credits });
    graph.addEdge(playlistUri, uri, EDGE_TYPE.CONTAINS);
    rememberImage(images, uri, firstImageUrl(album?.images));
  }
};
