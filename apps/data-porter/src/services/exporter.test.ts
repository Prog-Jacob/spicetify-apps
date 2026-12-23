import { test } from 'node:test';
import { sleep } from '@shared/lib';
import assert from 'node:assert/strict';
import { exportData } from './exporter';
import { DATA_TYPE } from '../constants';
import type { DataType } from '../types/export';
import { parseImportText } from './file-parser';
import { exportPublicProfile } from './profile-export';

const artists = [{ name: 'A' }, { name: 'C' }];
const song = { uri: 'spotify:track:1', name: 'T', artists, album: { name: 'B' } };
const addedAt = '2024-02-03T04:05:06Z';
const page = (items: object[]) => async () => ({ items, totalLength: items.length });

const PLATFORM = {
  LibraryAPI: {
    getTracks: page([song]),
    getContents: page([
      { type: 'album', uri: 'spotify:album:1', name: 'B', artists },
      { type: 'artist', uri: 'spotify:artist:1', name: 'A' },
      { type: 'show', uri: 'spotify:show:1', name: 'S', publisher: 'P' },
    ]),
  },
  RootlistAPI: {
    getContents: async () => ({
      items: [
        { type: 'folder', items: [{ type: 'playlist', name: 'mix', uri: 'spotify:playlist:1' }] },
        { type: 'playlist', name: 'refused', uri: 'spotify:playlist:2' },
      ],
    }),
  },
  PlaylistAPI: {
    getPlaylist: async (uri: string) =>
      uri.endsWith(':2')
        ? { error: 'refused' }
        : {
            metadata: { description: 'D', totalLikes: 7 },
            contents: {
              items: [
                { ...song, addedAt },
                { uri: 'spotify:episode:1', name: 'E', show: { name: 'S' } },
                { uri: 'spotify:local:1', name: 'L' },
              ],
            },
          },
  },
  CollectionPlatformAPI: { get: async (set: string) => [{ uri: `spotify:x:${set}` }] },
};

const run = (types: DataType[], Platform: object, more: object = {}) => {
  Object.assign(globalThis, { Spicetify: { Platform, showNotification: () => {}, ...more } });
  return exportData(new Set(types), () => {}, new AbortController().signal);
};

const { PLAYLISTS, LIKED_SONGS, ALBUMS, ARTISTS, SHOWS, BANNED_CONTENT } = DATA_TYPE;

test('the export saves every field, the import reads it back, and a refused playlist is named', async (t) => {
  t.mock.method(console, 'error', () => {});
  const types = [PLAYLISTS, LIKED_SONGS, ALBUMS, ARTISTS, SHOWS, BANNED_CONTENT];
  const { data, warnings } = await run(types, PLATFORM);
  const blank = { track: null, episode: null, localTrack: null, addedDate: '' };
  const track = { trackName: 'T', artistName: 'A, C', albumName: 'B', trackUri: 'spotify:track:1' };
  const localTrack = { trackName: 'L', artistName: '', albumName: '', trackUri: 'spotify:local:1' };
  const episode = { episodeName: 'E', showName: 'S', episodeUri: 'spotify:episode:1' };
  assert.deepEqual(data, {
    playlists: [
      {
        name: 'mix',
        uri: 'spotify:playlist:1',
        lastModifiedDate: '',
        description: 'D',
        numberOfFollowers: 7,
        items: [
          { ...blank, track, addedDate: '2024-02-03' },
          { ...blank, episode },
          { ...blank, localTrack },
        ],
      },
    ],
    library: {
      tracks: [{ name: 'T', artist: 'A, C', album: 'B', uri: 'spotify:track:1' }],
      albums: [{ artist: 'A, C', album: 'B', uri: 'spotify:album:1' }],
      artists: [{ name: 'A', uri: 'spotify:artist:1' }],
      shows: [{ name: 'S', publisher: 'P', uri: 'spotify:show:1' }],
      episodes: [],
      bannedArtists: [{ uri: 'spotify:x:artistban' }],
      bannedTracks: [{ uri: 'spotify:x:notinterested' }],
      excludedFromTaste: [{ uri: 'spotify:x:ignoreinrecs' }],
    },
  });
  assert.deepEqual(parseImportText(JSON.stringify(data), 'f.json').data, data);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /refused/);
});

test('every type Spotify refuses is a warning, never a silent gap', async (t) => {
  t.mock.method(console, 'error', () => {});
  const refuse = async () => ({ error: 'refused' });
  const api = new Proxy({}, { get: () => refuse });
  const Platform = new Proxy({}, { get: () => api });
  const more = { GraphQL: { Request: refuse, Definitions: {} } };
  for (const type of Object.values(DATA_TYPE)) {
    const { data, warnings } = await run([type], Platform, more);
    assert.deepEqual([data, warnings.length], [{}, 1], type);
  }
});

test('a short library read keeps what came and says so', async () => {
  const getTracks = async ({ offset }: { offset: number }) => ({
    items: offset ? [] : [song],
    totalLength: 5,
  });
  const { data, warnings } = await run([LIKED_SONGS], { LibraryAPI: { getTracks } });
  assert.deepEqual([data.library?.tracks.length, warnings.length], [1, 1]);
});

test("another user's export reads past hidden playlists and survives a refused artist list", async (t) => {
  t.mock.method(console, 'error', () => {});
  const get = async (url: string) => {
    if (url.includes('/following')) return { code: 429 };
    if (!url.includes('/playlists')) return {};
    // Spotify counts hidden playlists but leaves them out: only 0, 100 and 200 are visible here.
    const offset = Number(new URL(url).searchParams.get('offset'));
    const public_playlists = [0, 100, 200]
      .filter((n) => n >= offset && n < offset + 200)
      .map((n) => ({ name: `p${n}`, uri: `spotify:playlist:p${n}` }));
    return { public_playlists, total_public_playlists_count: 201 };
  };
  // The first playlist answers last, and still comes first.
  const getPlaylist = async (uri: string) => {
    if (uri.endsWith('p0')) await sleep(5);
    return PLATFORM.PlaylistAPI.getPlaylist(uri);
  };
  await run([], { PlaylistAPI: { getPlaylist } }, { CosmosAsync: { get } });
  const signal = new AbortController().signal;
  const { data, warnings } = await exportPublicProfile('bob', () => {}, signal);
  assert.deepEqual(
    [data.playlists?.map(({ name }) => name), warnings.length],
    [['p0', 'p100', 'p200'], 1],
  );
});
