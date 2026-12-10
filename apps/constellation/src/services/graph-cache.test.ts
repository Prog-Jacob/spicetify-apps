import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MusicGraph } from '../graph/music-graph';
import { toSnapshot } from '../graph/graph-snapshot';
import type { LibraryGraph } from './library-crawler';
import { isFresh, libraryCache, type CacheStore } from './graph-cache';

const memoryStore = () => {
  const data = new Map<string, unknown>();
  const store: CacheStore = {
    get: async <T>(key: string) => structuredClone(data.get(key)) as T | undefined,
    set: async (key, value) => void data.set(key, structuredClone(value)),
    del: async (key) => void data.delete(key),
    keys: async () => [...data.keys()],
  };
  return { data, store };
};

const library = (tracks: number): LibraryGraph => {
  const graph = new MusicGraph();
  graph.addNode({ uri: 'me', type: 'user', label: 'Me' });
  graph.addNode({ uri: 'list', type: 'playlist', label: 'List' });
  graph.addEdge('me', 'list', 'owns');
  for (let i = 0; i < tracks; i += 1) {
    graph.addNode({ uri: `t${i}`, type: 'track', label: `Track ${i}` });
    graph.addEdge('list', `t${i}`, 'contains');
  }
  return {
    graph,
    rootUri: 'me',
    images: new Map([['list', 'https://i.scdn.co/image/a']]),
    expanded: new Set(['list']),
    crawledAt: Date.now(),
  };
};

const settle = (ms = 1200) => new Promise((resolve) => setTimeout(resolve, ms));

test('freshness follows the last crawl, and an entry without one is stale', () => {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  assert.equal(isFresh({ crawledAt: now - hour }, now), true);
  assert.equal(isFresh({ crawledAt: now - 7 * hour }, now), false);
  assert.equal(isFresh({}, now), false);
});

test('a large library is saved in parts and read back whole', async () => {
  const { data, store } = memoryStore();
  const cache = libraryCache(store);
  cache.save(library(40_000));
  cache.flush();
  await settle();
  const parts = [...data.keys()].filter((key) => key.startsWith('library:'));
  assert.ok(parts.length > 3, `saved in ${parts.length} parts`);
  const read = await cache.load();
  assert.ok(read);
  assert.equal(read.library.graph.size, 40_002);
  assert.equal(read.library.graph.linkCount, 40_001);
  assert.equal(read.library.images.get('list'), 'https://i.scdn.co/image/a');
  assert.deepEqual([...read.library.expanded], ['list']);
});

test('a newer save replaces the parts of the one before', async () => {
  const { data, store } = memoryStore();
  const cache = libraryCache(store);
  cache.save(library(20_000));
  cache.flush();
  await settle();
  const first = new Set([...data.keys()].filter((key) => key.startsWith('library:')));
  await settle(30);
  cache.save(library(10));
  cache.flush();
  await settle();
  const second = [...data.keys()].filter((key) => key.startsWith('library:'));
  assert.ok(
    second.every((key) => !first.has(key)),
    'no part of the earlier save is left',
  );
  assert.equal((await cache.load())?.library.graph.size, 12);
});

test('a save cut short is no cache, and the old single-record format still loads', async () => {
  const { data, store } = memoryStore();
  const cache = libraryCache(store);
  cache.save(library(5));
  cache.flush();
  await settle();
  const part = [...data.keys()].find((key) => key.startsWith('library:'))!;
  data.delete(part);
  assert.equal(await cache.load(), null);

  const old = library(3);
  data.set('library', {
    savedAt: Date.now(),
    rootUri: 'me',
    snapshot: toSnapshot(old.graph),
    images: [...old.images],
    expanded: ['list'],
  });
  assert.equal((await cache.load())?.library.graph.size, 5);
});
