import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testLibrary } from './test-library';
import type { LibraryGraph } from './library';
import { libraryCache, type CacheStore } from './graph-cache';

const HOUR = 60 * 60 * 1000;

const memoryStore = () => {
  let content: [string, unknown][] = [];
  const store: CacheStore = {
    entries: async () => structuredClone(content),
    replace: async (records) => void (content = structuredClone(records)),
  };
  return store;
};

const library = (tracks: number, crawledAt = Date.now()): LibraryGraph => ({
  ...testLibrary({ user: ['me'], track: Array.from({ length: tracks }, (_, i) => `t${i}`) }, [
    'me saved t1',
  ]),
  images: new Map([['t0', 'https://i.scdn.co/image/a']]),
  expanded: new Set(['t0']),
  crawledAt,
  followingChecked: new Map([['me', 1]]),
});

test('a load writes the last queued save first and joins its parts in order', async () => {
  const store = memoryStore();
  const cache = libraryCache(store);
  cache.save(library(3));
  const last = library(4_001);
  cache.save(last);
  assert.deepEqual(await cache.load(), { library: last, fresh: true });
  const keys = (await store.entries()).map(([key]) => key);
  assert.deepEqual(keys, ['library', 'nodes:0', 'nodes:1', 'nodes:2', 'links:0', 'images:0']);
  cache.save(library(3, Date.now() - 7 * HOUR));
  assert.equal((await cache.load())?.fresh, false, 'freshness follows the last crawl');
});

test('a change that is not soon starts no write and goes out with the next save', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = memoryStore();
  const cache = libraryCache(store);
  cache.save(library(3), false);
  t.mock.timers.tick(60_000);
  assert.deepEqual(await store.entries(), []);
  cache.save(library(3));
  t.mock.timers.tick(60_000);
  assert.notDeepEqual(await store.entries(), []);
});

test('an urgent flush repeats a slow write that is under way, never an urgent one', async () => {
  const writes: boolean[] = [];
  const replace: CacheStore['replace'] = async (_records, urgent) => void writes.push(urgent!);
  const cache = libraryCache({ ...memoryStore(), replace });
  cache.save(library(3));
  await Promise.all([cache.flush(), cache.flush(true), cache.flush(true)]);
  assert.deepEqual(writes, [false, true]);
});

test('the single record of an earlier version loads as stale; a cut one is no cache', async () => {
  const store = memoryStore();
  const { graph, images, expanded, rootUri } = library(3);
  const record = { savedAt: Date.now(), crawledAt: Date.now(), rootUri, expanded: [...expanded] };
  const snapshot = { version: 2, nodes: graph.nodes(), links: graph.links() };
  await store.replace([['library', { ...record, snapshot, images: [...images] }]]);
  const read = await libraryCache(store).load();
  assert.equal(read?.fresh, false);
  assert.deepEqual([read?.library.graph, read?.library.images], [graph, images]);
  await store.replace([['library', record]]);
  assert.equal(await libraryCache(store).load(), null);
});
