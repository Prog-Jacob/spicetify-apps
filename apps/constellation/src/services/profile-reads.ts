import { rememberImage } from './ingest';
import { parseUserId } from '@shared/lib';
import { follows } from '../graph/follows';
import { getPublicPlaylists } from '@shared/api';
import { NODE_TYPE, EDGE_TYPE } from '../constants';
import type { LibraryGraph, LibraryContents } from './library';

type Uris = ReadonlySet<string>;
/** The lists read since the last load, by profile. A list that failed is absent. */
export type ProfileReads = Map<string, { playlists?: boolean; following?: Uris; followers?: Uris }>;

export const urisOf = (people?: readonly { uri?: string }[] | null): Uris | undefined =>
  people ? new Set(people.flatMap(({ uri }) => uri ?? [])) : undefined;

/**
 * Whether `from` follows `to`, by the lists read since `known`. Someone else's list can be hidden
 * or partial, so a follow between two others goes only when both lists that could name it are read.
 */
export const followsNow = (
  { graph, rootUri }: LibraryGraph,
  reads: ProfileReads,
  from: string,
  to: string,
): boolean => {
  const following = reads.get(from)?.following;
  const followers = reads.get(to)?.followers;
  if (following?.has(to) || followers?.has(from)) return true;
  const read = (following || to === rootUri) && (followers || from === rootUri);
  return !read && follows(graph, from, to);
};

/** Whether the list could be read. */
export const attachUserPlaylists = async (
  { graph, images }: LibraryContents,
  userUri: string,
  signal?: AbortSignal,
): Promise<boolean> => {
  const playlists = await getPublicPlaylists(parseUserId(userUri), { limit: 50 }).catch(() => null);
  signal?.throwIfAborted();
  for (const playlist of playlists ?? []) {
    graph.addNode({ uri: playlist.uri, type: NODE_TYPE.PLAYLIST, label: playlist.name });
    graph.addEdge(userUri, playlist.uri, EDGE_TYPE.OWNS);
    rememberImage(images, playlist.uri, playlist.image_url);
  }
  return playlists !== null;
};
