import { cosmos } from './cosmos';
import { PAGE_SIZE } from './batch';
import type { ProgressInfo } from '../types/platform';

/**
 * Client for Spotify's internal `user-profile-view` endpoint: a user's public profile, playlists,
 * and social graph.
 */
const BASE = 'https://spclient.wg.spotify.com/user-profile-view/v3/profile';
const MARKET = 'market=from_token';

export type ProfileEntry = { uri?: string; name?: string; image_url?: string };
export type ProfilePlaylist = { uri: string; name: string; image_url?: string };
export type UserProfile = {
  name?: string;
  image_url?: string;
  following_count?: number;
};

const userProfileUrl = (userId: string): string => `${BASE}/${encodeURIComponent(userId)}`;

export const getProfile = (userId: string): Promise<UserProfile> =>
  cosmos.get<UserProfile>(`${userProfileUrl(userId)}?${MARKET}`);

export const getFollowing = async (userId: string): Promise<ProfileEntry[]> =>
  (await cosmos.get<{ profiles?: ProfileEntry[] }>(`${userProfileUrl(userId)}/following?${MARKET}`))
    .profiles ?? [];

export const getFollowers = async (userId: string): Promise<ProfileEntry[]> =>
  (await cosmos.get<{ profiles?: ProfileEntry[] }>(`${userProfileUrl(userId)}/followers?${MARKET}`))
    .profiles ?? [];

type PlaylistPage = { public_playlists?: ProfilePlaylist[]; total_public_playlists_count?: number };

const getPlaylistPage = (userId: string, offset: number, limit: number): Promise<PlaylistPage> =>
  cosmos.get(`${userProfileUrl(userId)}/playlists?offset=${offset}&limit=${limit}&${MARKET}`);

/** The first public playlists of a user, in one request. */
export const getPublicPlaylists = async (
  userId: string,
  { limit }: { limit: number },
): Promise<ProfilePlaylist[]> => (await getPlaylistPage(userId, 0, limit)).public_playlists ?? [];

type ListOptions = {
  label: string;
  signal?: AbortSignal;
  onProgress?: (p: ProgressInfo) => void;
};

/** Every public playlist of a user, page by page. */
export const listPublicPlaylists = async (
  userId: string,
  { label, signal, onProgress }: ListOptions,
): Promise<ProfilePlaylist[]> => {
  const byUri = new Map<string, ProfilePlaylist>();
  for (let offset = 0, total = 1; offset < total; offset += PAGE_SIZE) {
    signal?.throwIfAborted();
    const page = await getPlaylistPage(userId, offset, PAGE_SIZE);
    for (const playlist of page.public_playlists ?? []) byUri.set(playlist.uri, playlist);
    // Spotify counts hidden playlists but leaves them out, so a short page is not the end.
    total = page.total_public_playlists_count ?? 0;
    onProgress?.({ current: byUri.size, total, label });
  }
  return [...byUri.values()];
};
