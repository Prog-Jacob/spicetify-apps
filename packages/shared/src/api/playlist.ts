import type { PlaylistDetail } from '../types/platform';
import { isRateLimited } from './cosmos';

/** A playlist's details, or null when the client answers with an error body instead of throwing. */
export const getPlaylist = async (
  uri: string,
  { reportRateLimit = false } = {},
): Promise<PlaylistDetail | null> => {
  const detail = await Spicetify.Platform.PlaylistAPI.getPlaylist(uri);
  if (reportRateLimit && isRateLimited(detail))
    throw new Error('Spotify rate limit', { cause: 429 });
  return detail && !detail.error && detail.contents ? detail : null;
};
