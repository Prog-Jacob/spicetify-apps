import { t, type MessageKey } from '../i18n';
import { BAN_SET, DATA_TYPE } from '../constants';
import type { ProgressInfo, PlaylistItemDetail } from '@shared/types';
import {
  mapLimit,
  toEpochMs,
  SPOTIFY_URI,
  notifyError,
  toDateString,
  formatArtists,
  firstImageUrl,
  toDateTimeString,
} from '@shared/lib';
import {
  gql,
  paginate,
  getProfile,
  getPlaylist,
  requireList,
  fetchRootlistPlaylists,
} from '@shared/api';
import type {
  DataType,
  ExportData,
  ExportResult,
  ExportedLibrary,
  ExportedPlaylist,
  SearchHistoryItem,
  ExportedRecentTrack,
  ExportedUserProfile,
  ExportedPlaylistItem,
  ExportedRecentPodcast,
} from '../types/export';

export const emptyLibrary = (): ExportedLibrary => ({
  tracks: [],
  albums: [],
  shows: [],
  episodes: [],
  bannedTracks: [],
  artists: [],
  bannedArtists: [],
  excludedFromTaste: [],
});

function toExportedPlaylistItem(item: PlaylistItemDetail): ExportedPlaylistItem {
  const addedDate = toDateString(toEpochMs(item.addedAt));
  const base = { track: null, episode: null, localTrack: null, addedDate };

  if (item.uri.startsWith(SPOTIFY_URI.EPISODE))
    return {
      ...base,
      episode: { episodeName: item.name, showName: item.show?.name ?? '', episodeUri: item.uri },
    };

  const trackInfo = {
    trackName: item.name,
    artistName: formatArtists(item.artists),
    albumName: item.album?.name ?? '',
    trackUri: item.uri,
  };

  if (item.uri.startsWith(SPOTIFY_URI.LOCAL)) return { ...base, localTrack: trackInfo };

  return { ...base, track: trackInfo };
}

async function fetchBannedItems(set: string) {
  const result = await Spicetify.Platform.CollectionPlatformAPI.get(set);
  return requireList(result, set).map((item) => ({
    uri: item.uri,
    ...(item.name && { name: item.name }),
  }));
}

async function fetchRecentlyPlayed() {
  const result = await Spicetify.Platform.RecentsAPI.getContents();
  const raw = result?.items;
  const music: ExportedRecentTrack[] = [];
  const podcasts: ExportedRecentPodcast[] = [];
  const items = requireList(Array.isArray(raw) ? raw : raw?.items, 'RecentsAPI.getContents');

  for (const item of items) {
    const uri = item.uri ?? '';
    const type = item.type ?? '';
    if (type !== 'track' && type !== 'episode') continue;

    const contributors = (item.contributors ?? []).filter(
      (c): c is { name: string; uri?: string } => Boolean(c.name),
    );
    const endTime = toDateTimeString(item.addedAt?.timestamp ?? item.playedAt);

    if (type === 'episode') {
      podcasts.push({
        endTime,
        podcastName: item.parent?.name ?? '',
        episodeName: item.name ?? '',
        uri,
      });
    } else {
      music.push({
        endTime,
        artistName: formatArtists(contributors),
        trackName: item.name ?? '',
        uri,
        albumName: item.parent?.name ?? '',
      });
    }
  }

  return { music, podcasts };
}

async function fetchUserProfile(): Promise<ExportedUserProfile> {
  const user = await Spicetify.Platform.UserAPI.getUser();
  const imageUrl = firstImageUrl(user.images);
  if (!user.username) throw new Error('UserAPI.getUser: no username in the response');
  const ps = Spicetify.Platform.initialProductState;
  return {
    displayName: user.displayName ?? user.name ?? '',
    username: user.username,
    uri: user.uri ?? '',
    ...(imageUrl && { imageUrl }),
    ...(ps.country && { country: ps.country }),
    ...(ps.product && { product: ps.product }),
  };
}

type RecentSearchItem = {
  data?: null | {
    __typename?: string;
    uri?: string;
    name?: string;
    // artists and users carry their display name in nested objects
    profile?: { name?: string };
    displayName?: string;
  };
};

async function fetchSearchHistory(): Promise<SearchHistoryItem[]> {
  const res = await gql<{
    data?: { recentSearches?: { recentSearchesItems?: { items?: RecentSearchItem[] } } };
  }>('recentSearches', { limit: 50, includeAuthors: false });
  const items = requireList(res.data?.recentSearches?.recentSearchesItems?.items, 'recentSearches');

  return items.flatMap(({ data: d }) =>
    d?.uri
      ? [
          {
            type: (d.__typename ?? '').toLowerCase(),
            name: d.name ?? d.profile?.name ?? d.displayName ?? '',
            uri: d.uri,
          },
        ]
      : [],
  );
}

type OnProgress = (progress: ProgressInfo) => void;

/** One export, read in parts. A part Spotify refuses becomes a warning, and the rest goes on. */
export const createExport = (onProgress: OnProgress, signal: AbortSignal) => {
  const warnings = new Set<string>();
  const part = async (progress: MessageKey, label: string, read: () => Promise<void>) => {
    signal.throwIfAborted();
    onProgress({ current: 0, total: 0, label: t(progress) });
    try {
      await read();
    } catch (e) {
      signal.throwIfAborted();
      const msg = t('warn.fetchFailed', { label });
      if (!warnings.has(msg)) notifyError(e, msg);
      warnings.add(msg);
    }
  };
  return { part, warnings };
};

export async function readPlaylists(
  rows: { name: string; uri: string }[],
  warnings: Set<string>,
  onProgress: OnProgress,
  signal: AbortSignal,
): Promise<ExportedPlaylist[]> {
  const skipped: string[] = [];
  const playlists: ExportedPlaylist[] = [];

  // Three at a time, so one playlist that never answers does not hold up the rest.
  const read = async ([i, { name, uri }]: [number, { name: string; uri: string }]) => {
    onProgress({ current: i + 1, total: rows.length, label: t('progress.playlist', { name }) });
    try {
      const { metadata, items } = await getPlaylist(uri);
      playlists[i] = {
        name,
        uri,
        lastModifiedDate: '', // part of Spotify's format, but the client has no such date
        items: items.map(toExportedPlaylistItem),
        description: metadata?.description ?? null,
        numberOfFollowers: metadata?.totalLikes ?? 0,
      };
    } catch (e) {
      console.error(`[${__APP_NAME__}] ${name}:`, e);
      skipped.push(name);
    }
  };
  await mapLimit([...rows.entries()], 3, read, { signal });
  signal.throwIfAborted();

  if (skipped.length)
    warnings.add(t('warn.playlistsFailed', { count: skipped.length, names: skipped.join(', ') }));
  return playlists.flat(); // drops the gaps of skipped playlists
}

export async function exportData(
  selected: Set<DataType>,
  onProgress: OnProgress,
  signal: AbortSignal,
): Promise<ExportResult> {
  const data: ExportData = {};
  const library = emptyLibrary();
  const nameOf = (type: DataType) => t(`dataType.${type}`);
  const { part, warnings } = createExport(onProgress, signal);
  const warnIncomplete = (label: string) => warnings.add(t('warn.incomplete', { label }));
  const pageOptions = (context: string, label: string) => ({
    label,
    signal,
    context,
    onProgress,
    onShort: () => warnIncomplete(label),
  });

  const read = async (type: DataType, progress: MessageKey, fn: () => Promise<void>) => {
    if (selected.has(type)) await part(progress, nameOf(type), fn);
  };

  await read(DATA_TYPE.PLAYLISTS, 'progress.fetchingPlaylistList', async () => {
    const rows = await fetchRootlistPlaylists(signal);
    data.playlists = await readPlaylists(rows, warnings, onProgress, signal);
  });

  await read(DATA_TYPE.LIKED_SONGS, 'progress.fetchingLikedSongs', async () => {
    const tracks = await paginate(
      (page) => Spicetify.Platform.LibraryAPI.getTracks(page),
      pageOptions('LibraryAPI.getTracks', nameOf(DATA_TYPE.LIKED_SONGS)),
    );
    library.tracks = tracks.map(({ name, uri, album, artists }) => ({
      name,
      artist: formatArtists(artists),
      album: album?.name ?? '',
      uri,
    }));
  });

  // Albums, artists and shows share one read.
  const saved = [DATA_TYPE.ALBUMS, DATA_TYPE.ARTISTS, DATA_TYPE.SHOWS].filter((type) =>
    selected.has(type),
  );
  if (saved.length) {
    const label = saved.map(nameOf).join(', ');
    await part('progress.scanningLibrary', label, async () => {
      const items = await paginate(
        (page) => Spicetify.Platform.LibraryAPI.getContents(page),
        pageOptions('LibraryAPI.getContents', label),
      );
      for (const { type, name, uri, artists, publisher } of items) {
        if (type === 'album' && selected.has(DATA_TYPE.ALBUMS))
          library.albums.push({ artist: formatArtists(artists), album: name, uri });
        else if (type === 'artist' && selected.has(DATA_TYPE.ARTISTS))
          library.artists.push({ name, uri });
        else if (type === 'show' && selected.has(DATA_TYPE.SHOWS))
          library.shows.push({ name, publisher: publisher ?? '', uri });
      }
    });
  }

  await read(DATA_TYPE.EPISODES, 'progress.fetchingEpisodes', async () => {
    const { items } = await getPlaylist(SPOTIFY_URI.YOUR_EPISODES);
    library.episodes = items.map(({ name, uri }) => ({ name, uri }));
  });

  for (const [list, set] of [
    ['bannedArtists', BAN_SET.ARTISTS],
    ['bannedTracks', BAN_SET.TRACKS],
    ['excludedFromTaste', BAN_SET.TASTE],
  ] as const)
    await read(DATA_TYPE.BANNED_CONTENT, 'progress.fetchingBannedContent', async () => {
      library[list] = await fetchBannedItems(set);
    });

  if (Object.values(library).some((items) => items.length > 0)) data.library = library;

  await read(DATA_TYPE.RECENTLY_PLAYED, 'progress.fetchingRecentlyPlayed', async () => {
    data.recentlyPlayed = await fetchRecentlyPlayed();
  });

  await read(DATA_TYPE.PROFILE, 'progress.fetchingUserProfile', async () => {
    const profile = (data.profile = await fetchUserProfile());
    const more = await getProfile(profile.username).catch(() => null);
    if (more) profile.followingCount = more.following_count;
    else warnIncomplete(nameOf(DATA_TYPE.PROFILE));
  });

  await read(DATA_TYPE.SEARCH_HISTORY, 'progress.fetchingSearchHistory', async () => {
    const history = await fetchSearchHistory();
    if (history.length) data.searchHistory = history;
  });

  return { data, warnings: [...warnings], userName: data.profile?.username };
}
