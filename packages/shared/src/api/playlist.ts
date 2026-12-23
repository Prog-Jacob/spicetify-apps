import { withTimeout } from '../lib/async';
import { requireList, validateResponse } from './cosmos';
import type { PlaylistDetail, PlaylistItemDetail } from '../types/platform';

// Spotify never answers for some deleted playlists. A long one takes about two seconds.
const READ_TIMEOUT_MS = 30_000;

type Playlist = Pick<PlaylistDetail, 'metadata'> & { items: PlaylistItemDetail[] };

/** Throws when Spotify cannot read the playlist, so an unread one never looks empty. */
export const getPlaylist = async (uri: string): Promise<Playlist> => {
  const read = Spicetify.Platform.PlaylistAPI.getPlaylist(uri);
  const raw = await withTimeout(read, READ_TIMEOUT_MS, uri);
  const { metadata, contents } = validateResponse<PlaylistDetail>(raw, uri, true);
  return { metadata, items: requireList(contents?.items, uri) };
};
