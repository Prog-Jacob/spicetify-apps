import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOver } from './carry-over';
import { follows } from '../graph/follows';
import type { LibraryGraph } from './library';
import type { ProfileReads } from './profile-reads';
import { buildLibraryGraph } from './library-crawler';
import { testLibrary, serveProfiles } from './test-library';

const [me, a, b, d, s] = ['me', 'a', 'b', 'd', 's'].map((id) => `spotify:user:${id}`);

const refresh = (
  library: LibraryGraph,
  previous: LibraryGraph,
  seeds: string[] = [],
  reads: ProfileReads = new Map(),
) => carryOver(library, { previous, reads, seeds, signal: new AbortController().signal });

const hasLink = ({ graph }: LibraryGraph, link: string): boolean => {
  const [source, type, target] = link.split(' ');
  return type === 'follows'
    ? follows(graph, source, target)
    : !!graph.edge(source, target, type as 'owns');
};

test('a crawl whose lists cannot be read keeps the last ones, an added profile included', async () => {
  const kept = [
    `${a} follows ${b}`,
    `${b} follows ${a}`,
    `${a} follows ${me}`,
    `${d} follows ${me}`,
    `${s} follows ${a}`,
    `${s} saved spotify:album:x`,
    `${a} owns spotify:playlist:a`,
    `${d} owns spotify:playlist:d`,
    `${me} owns spotify:playlist:me`,
  ];
  const gone = [`${b} owns spotify:playlist:b`, `${me} follows ${d}`];
  const previous = testLibrary(
    {
      user: [me, a, b, d, s],
      album: ['spotify:album:x'],
      playlist: ['a', 'b', 'd', 'me'].map((id) => `spotify:playlist:${id}`),
    },
    [...kept, ...gone],
  );
  previous.expanded.add('spotify:album:x');
  serveProfiles({ me: { following: [a, b] }, b: { playlists: [] } });
  Object.assign(Spicetify.Platform, {
    UserAPI: { getUser: async () => ({ uri: me }) },
    LibraryAPI: { getContents: async () => ({ items: [], totalLength: 0, offset: 0, limit: 50 }) },
    RootlistAPI: { getContents: () => Promise.reject(new Error('offline')) },
  });
  Object.assign(Spicetify, { showNotification: () => {} });
  const { library, reads } = await buildLibraryGraph();
  await refresh(library, previous, [s], reads);
  assert.deepEqual(
    kept.filter((link) => !hasLink(library, link)),
    [],
  );
  assert.deepEqual(
    gone.filter((link) => hasLink(library, link)),
    [],
  );
  assert.ok(library.expanded.has('spotify:album:x'), 'expansions under a kept profile');
});

test('an added profile loses only what the lists read since leave out', async () => {
  const previous = testLibrary({ user: [me, a, b, d], playlist: ['spotify:playlist:p'] }, [
    `${a} follows ${b}`,
    `${b} follows ${a}`,
    `${a} owns spotify:playlist:p`,
    `${a} saved spotify:artist:x`,
    `${d} follows ${me}`,
  ]);
  serveProfiles({
    a: { '': [], following: [], followers: [b] },
    b: { '': [], following: [a], followers: [] },
  });
  const library = testLibrary({ user: [me] }, []);
  await refresh(library, previous, [a, b], new Map([[me, { followers: new Set<string>() }]]));
  assert.ok(hasLink(library, `${b} follows ${a}`));
  assert.ok(!hasLink(library, `${a} follows ${b}`), 'both lists show the unfollow');
  assert.ok(!hasLink(library, `${d} follows ${me}`), 'your own list is enough');
  assert.ok(hasLink(library, `${a} owns spotify:playlist:p`), 'the playlists were not read');
  assert.equal(library.graph.node('spotify:artist:x'), undefined);
});

test('replay reaches what earlier replays bring back; a failed read keeps only what it wrote', async () => {
  const requests: string[] = [];
  const fail = async (query: string) => {
    requests.push(query);
    throw new Error('429');
  };
  Object.assign(globalThis, {
    Spicetify: {
      GraphQL: { Definitions: { queryArtistOverview: 'artist', getAlbum: 'album' }, Request: fail },
      Platform: { PlaylistAPI: { getPlaylist: fail } },
    },
  });
  const expanded = ['artist:x', 'album:y', 'playlist:p'];
  const previous = testLibrary(
    {
      user: ['me', 'friend'],
      album: ['album:y'],
      playlist: ['playlist:p'],
      track: ['t', 'q', 'unliked'],
    },
    [
      'album:y made_by artist:x',
      'artist:w related_to artist:x',
      'unliked performed_by artist:x',
      't on_album album:y',
      't performed_by artist:z',
      'playlist:p contains q',
      'friend owns playlist:p',
    ],
  );
  previous.expanded = new Set([...expanded, 'gone']);
  const library = testLibrary({ user: ['me'], artist: ['artist:x'], playlist: ['playlist:p'] }, []);
  await refresh(library, previous);

  assert.deepEqual([...library.expanded].sort(), expanded.sort());
  assert.deepEqual(requests.sort(), ['artist', 'playlist:p'], 'an album copies its tracks');
  assert.ok(hasLink(library, 't performed_by artist:z'), 'with credits');
  assert.ok(hasLink(library, 'playlist:p contains q'), 'the failed read');
  for (const uri of ['friend', 'unliked', 'artist:w'])
    assert.equal(library.graph.node(uri), undefined, `${uri} came from another read`);
});
