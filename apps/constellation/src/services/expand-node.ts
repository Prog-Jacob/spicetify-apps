import { SPOTIFY_URI } from '@shared/lib';
import type { LibraryContents } from './library';
import { NODE_TYPE, EDGE_TYPE } from '../constants';
import type { LibraryTrackItem } from '@shared/types';
import { gql, paginate, getPlaylist } from '@shared/api';
import type { NodeType, EdgeType, GraphNode } from '../types/graph';
import { parseAlbumTracks, parseArtistOverview } from './graphql-enrichment';
import {
  ingestTrack,
  ingestAlbum,
  ingestArtists,
  rememberImage,
  ingestAlbumTrack,
  ingestPlaylistTracks,
} from './ingest';

type Expander = (library: LibraryContents, node: GraphNode, signal?: AbortSignal) => Promise<void>;

const expandPlaylist: Expander = async (library, node, signal) => {
  const detail = await getPlaylist(node.uri);
  signal?.throwIfAborted();
  // an unreadable playlist must fail, or it would be marked expanded with nothing in it
  if (!detail) throw new Error(`Could not read ${node.uri}`);
  ingestPlaylistTracks(library, node.uri, detail.contents?.items ?? []);
};

const expandArtist: Expander = async (library, node, signal) => {
  const raw = await gql('queryArtistOverview', { uri: node.uri, locale: '' });
  signal?.throwIfAborted();
  const { related, albums, avatar } = parseArtistOverview(raw);
  ingestArtists(library, node.uri, EDGE_TYPE.RELATED_TO, related);
  for (const album of albums) ingestAlbum(library, node.uri, album);
  rememberImage(library.images, node.uri, avatar);
};

const expandAlbum: Expander = async (library, node, signal) => {
  const raw = await gql('getAlbum', { uri: node.uri, locale: '', offset: 0, limit: 50 });
  signal?.throwIfAborted();
  const { tracks, cover } = parseAlbumTracks(raw);
  for (const track of tracks) ingestAlbumTrack(library, node.uri, track);
  rememberImage(library.images, node.uri, cover);
};

// Liked Songs is a playlist the PlaylistAPI cannot read; its contents come from the library.
const expandLikedSongs: Expander = async (library, node, signal) => {
  const tracks = await paginate<LibraryTrackItem>(
    (p) => Spicetify.Platform.LibraryAPI.getTracks(p),
    { context: 'LibraryAPI.getTracks', signal },
  );
  signal?.throwIfAborted();
  for (const track of tracks) {
    ingestTrack(library, track);
    library.graph.addEdge(node.uri, track.uri, EDGE_TYPE.CONTAINS);
  }
};

/** The links a read writes, by the end the read item sits on. A failed read keeps only those. */
export type Writes = { out?: readonly EdgeType[]; in?: readonly EdgeType[] };
type Reader = { read: Expander; writes: Writes };
const { CONTAINS, ON_ALBUM, PERFORMED_BY, RELATED_TO, MADE_BY } = EDGE_TYPE;

const BY_TYPE: Partial<Record<NodeType, Reader>> = {
  [NODE_TYPE.PLAYLIST]: { read: expandPlaylist, writes: { out: [CONTAINS] } },
  [NODE_TYPE.ARTIST]: { read: expandArtist, writes: { out: [RELATED_TO], in: [MADE_BY] } },
  // A track's own credits count as the album read's: it writes the track's artists too.
  [NODE_TYPE.ALBUM]: { read: expandAlbum, writes: { out: [PERFORMED_BY], in: [ON_ALBUM] } },
};

const BY_URI: Record<string, Reader> = {
  [SPOTIFY_URI.LIKED_SONGS]: {
    read: expandLikedSongs,
    writes: { out: [CONTAINS, ON_ALBUM, PERFORMED_BY] },
  },
};

const readerFor = (node: GraphNode): Reader | undefined => BY_URI[node.uri] ?? BY_TYPE[node.type];

export const writesOf = (node: GraphNode): Writes => readerFor(node)?.writes ?? {};

export const isExpandable = (node: GraphNode, expanded: ReadonlySet<string>): boolean =>
  readerFor(node) !== undefined && !expanded.has(node.uri);

export const expandNode: Expander = async (library, node, signal) =>
  readerFor(node)?.read(library, node, signal);

export const EXPAND_CONCURRENCY = 3;
// Spotify's rate-limit answers differ per endpoint, so a run of failed reads stands in for one.
const MAX_FAILURES_IN_A_ROW = 3;

/** Expands nodes, and tells when Spotify limits us. */
export const nodeReader = (library: LibraryContents, signal: AbortSignal) => {
  let failures = 0;
  const limited = () => failures >= MAX_FAILURES_IN_A_ROW;
  const read = async (node: GraphNode): Promise<boolean> => {
    const ok = await expandNode(library, node, signal).then(
      () => true,
      () => false,
    );
    // Playlists have no rate limit: one that fails is deleted or private.
    if (node.type !== NODE_TYPE.PLAYLIST && !limited()) failures = ok ? 0 : failures + 1;
    return ok;
  };
  return { read, limited };
};
