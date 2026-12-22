import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandSweep } from './expand-sweep';
import { testLibrary } from './test-library';
import { EXPAND_ALL_LIMIT } from '../constants';

const ids = Array.from({ length: 10 }, (_, i) => i);

const sweep = async (nodes: Parameters<typeof testLibrary>[0]) => {
  const requested: string[] = [];
  const getPlaylist = async (uri: string) => {
    requested.push(uri);
    if (uri.includes('dead')) throw new Error('Not found');
    const items = [1, 2].map((n) => ({ uri: `spotify:track:${uri}${n}`, name: '' }));
    return { contents: { items } };
  };
  const Request = async (_: unknown, { uri }: { uri: string }) => {
    requested.push(uri);
    return { errors: [{ extensions: { status: 429 } }] };
  };
  Object.assign(globalThis, {
    Spicetify: {
      Platform: { PlaylistAPI: { getPlaylist } },
      GraphQL: { Definitions: {}, Request },
    },
  });
  const library = testLibrary(nodes, []);
  const { signal } = new AbortController();
  const options = { signal, onProgress: () => {} };
  const result = await expandSweep(library, library.graph.nodes(), options);
  return { requested, expanded: library.expanded, result };
};

test('expand all stops once the map is full, or after a run of refused reads, which stay unexpanded', async () => {
  const playlist = ids.map((id) => `spotify:playlist:${id}`);
  const track = Array.from(
    { length: EXPAND_ALL_LIMIT - ids.length - 3 },
    (_, i) => `spotify:track:old${i}`,
  );
  const full = await sweep({ playlist, track });
  assert.ok(full.requested.length < ids.length, `${full.requested.length} read`);
  assert.deepEqual([...full.expanded], full.requested);
  assert.deepEqual(full.result, { failed: 0, stopped: false });
  const refused = await sweep({ artist: ids.map((id) => `spotify:artist:${id}`) });
  assert.ok(refused.requested.length < ids.length, `${refused.requested.length} read`);
  assert.equal(refused.expanded.size, 0);
  assert.equal(refused.result.stopped, true);
});

test('playlists that cannot be read do not stop the run, in any number', async () => {
  const dead = [1, 2, 3].map((id) => `spotify:playlist:dead${id}`);
  const live = Array.from({ length: 37 }, (_, id) => `spotify:playlist:${id}`);
  const { expanded, result } = await sweep({ playlist: [...dead, ...live] });
  assert.deepEqual([...expanded].sort(), live.sort());
  assert.deepEqual(result, { failed: 3, stopped: false });
});
