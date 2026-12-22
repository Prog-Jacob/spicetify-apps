import { t } from '../i18n';
import type { LibraryGraph } from './library';
import { addLikedSongs } from './liked-songs';
import { MusicGraph } from '../graph/music-graph';
import { NODE_TYPE, EDGE_TYPE } from '../constants';
import { ingestArtists, rememberImage } from './ingest';
import type { LibraryContentItem } from '@shared/types';
import { notifyError, toEpochMs, firstImageUrl, mapLimit } from '@shared/lib';
import { paginate, fetchRootlistPlaylists, listSocialGraph } from '@shared/api';
import { urisOf, type ProfileReads, attachUserPlaylists } from './profile-reads';

const FRIEND_PLAYLIST_CONCURRENCY = 5;

/** `total` is 0 while the count is not known yet. */
export type CrawlPhase = { stage: 'library' | 'profiles' | 'replay'; done: number; total: number };
type CrawlOptions = { signal?: AbortSignal; onProgress?: (phase: CrawlPhase) => void };

/** Tier A only: proven, rate-limit-free Platform APIs, plus the edges saved objects carry. */
export async function buildLibraryGraph({ signal, onProgress }: CrawlOptions = {}): Promise<{
  library: LibraryGraph;
  reads: ProfileReads;
}> {
  const graph = new MusicGraph();
  const images = new Map<string, string>();
  const library = { graph, images };
  onProgress?.({ stage: 'library', done: 0, total: 0 });

  const [user, [contents, playlists], social] = await Promise.all([
    Spicetify.Platform.UserAPI.getUser(),
    Promise.all([
      paginate<LibraryContentItem>((p) => Spicetify.Platform.LibraryAPI.getContents(p), {
        context: 'LibraryAPI.getContents',
        signal,
        onProgress: ({ current, total }) =>
          onProgress?.({ stage: 'library', done: current, total }),
      }),
      fetchRootlistPlaylists(signal).catch((e: unknown) => {
        notifyError(e, t('app.playlistsFailed'));
        return null;
      }),
    ]),
    listSocialGraph().catch((e: unknown) => {
      notifyError(e, t('app.friendsFailed'));
      return null;
    }),
  ]);

  const userUri = user.uri ?? 'spotify:user:me';
  graph.addNode({
    uri: userUri,
    type: NODE_TYPE.USER,
    label: user.displayName ?? user.name ?? t('graph.you'),
  });
  rememberImage(images, userUri, user.imageUrl);

  const people = (social?.friends ?? []).filter((person) => person.uri !== userUri);
  for (const person of people) {
    graph.addNode({ uri: person.uri, type: NODE_TYPE.USER, label: person.name });
    rememberImage(images, person.uri, person.imageUrl);
  }
  for (const person of social?.following ?? [])
    graph.addEdge(userUri, person.uri, EDGE_TYPE.FOLLOWS);
  for (const person of social?.followers ?? [])
    graph.addEdge(person.uri, userUri, EDGE_TYPE.FOLLOWS);
  const reads: ProfileReads = new Map();
  reads.set(userUri, {
    playlists: playlists !== null,
    following: urisOf(social?.following),
    followers: urisOf(social?.followers),
  });

  for (const playlist of playlists ?? []) {
    graph.addNode({ uri: playlist.uri, type: NODE_TYPE.PLAYLIST, label: playlist.name });
    graph.addEdge(userUri, playlist.uri, EDGE_TYPE.OWNS);
    rememberImage(images, playlist.uri, firstImageUrl(playlist.images));
  }

  for (const { uri, type: kind, name, addedAt, artists, images: covers } of contents) {
    const type = [NODE_TYPE.ARTIST, NODE_TYPE.ALBUM].find((known) => known === kind);
    if (!type) continue;
    graph.addNode({ uri, type, label: name, addedAt: toEpochMs(addedAt) });
    graph.addEdge(userUri, uri, EDGE_TYPE.SAVED);
    if (type === NODE_TYPE.ALBUM) ingestArtists(library, uri, EDGE_TYPE.MADE_BY, artists);
    rememberImage(images, uri, firstImageUrl(covers));
  }

  addLikedSongs(graph, userUri);

  const total = people.length;
  onProgress?.({ stage: 'profiles', done: 0, total });
  await mapLimit(
    people,
    FRIEND_PLAYLIST_CONCURRENCY,
    async ({ uri }) =>
      void reads.set(uri, { playlists: await attachUserPlaylists(library, uri, signal) }),
    { signal, onDone: (done) => onProgress?.({ stage: 'profiles', done, total }) },
  );
  signal?.throwIfAborted();

  const expanded = new Set<string>();
  return { library: { ...library, rootUri: userUri, expanded, crawledAt: Date.now() }, reads };
}
