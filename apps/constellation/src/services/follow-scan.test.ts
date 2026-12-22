import { test } from 'node:test';
import assert from 'node:assert/strict';
import { follows } from '../graph/follows';
import { scanFollows } from './follow-scan';
import type { LibraryGraph } from './library';
import { testLibrary, serveProfiles } from './test-library';

const [me, a, b, c] = ['me', 'a', 'b', 'c'].map((id) => `spotify:user:${id}`);

const scan = (library: LibraryGraph) => {
  const { signal } = new AbortController();
  return scanFollows(library, { signal, hidden: new Set(), onProgress: () => {}, paceMs: 0 });
};

test('a scan links profiles by every list it read and adds no one', async () => {
  const library = testLibrary({ user: [me, a, b, c] }, [
    `${me} follows ${a}`,
    `${me} follows ${b}`,
    `${me} follows ${c}`,
    `${a} follows ${c}`,
  ]);
  serveProfiles({
    a: { following: [b, 'spotify:user:stranger'], followers: ['spotify:user:other'] },
    b: { following: [a], followers: [] },
    c: { following: [], followers: [] },
  });
  assert.deepEqual(await scan(library), { failed: 0, stopped: false });
  assert.equal(library.graph.size, 4);
  assert.equal(library.graph.edge(a, b, 'follows')?.reciprocal, true);
  assert.equal(library.graph.edge(a, c, 'follows'), undefined);
});

test('a rate limit stops the scan; the next run reads only what is left and keeps proven follows', async () => {
  const library = testLibrary({ user: [me, a, b] }, [`${me} follows ${a}`, `${me} follows ${b}`]);
  serveProfiles({ a: { following: [], followers: [b] } });
  assert.deepEqual(await scan(library), { failed: 0, stopped: true });
  const reads = serveProfiles({ b: { following: [], followers: [] } });
  await scan(library);
  assert.deepEqual(reads, ['b/following', 'b/followers']);
  assert.ok(follows(library.graph, b, a));
});
