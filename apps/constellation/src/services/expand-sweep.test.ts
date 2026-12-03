import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { MusicGraph } from '../graph/music-graph';
import { expandSweep } from './expand-sweep';
import type { GraphNode } from '../types/graph';

const playlists = Array.from({ length: 12 }, (_, index): GraphNode => ({
  uri: `spotify:playlist:${index}`,
  type: 'playlist',
  label: `Playlist ${index}`,
}));

const libraryGraph = () => {
  const graph = new MusicGraph();
  for (const playlist of playlists) graph.addNode(playlist);
  return { graph, expanded: new Set<string>(), images: new Map<string, string>(), rootUri: 'me' };
};

test('bulk expansion stops filling its eight request slots on a rate limit and keeps started successes', async () => {
  const library = libraryGraph();
  const requested: string[] = [];
  let reportLimit!: () => void;
  let finishOthers!: () => void;
  const limited = new Promise<void>((resolve) => (reportLimit = resolve));
  const others = new Promise<void>((resolve) => (finishOthers = resolve));
  Object.assign(globalThis, {
    Spicetify: {
      Platform: {
        PlaylistAPI: {
          getPlaylist: async (uri: string) => {
            requested.push(uri);
            if (uri === playlists[0].uri) {
              await limited;
              return { error: { status: 429 } };
            }
            await others;
            return { contents: { items: [] } };
          },
        },
      },
    },
  });
  const completions: boolean[] = [];
  const run = expandSweep(library, playlists, {
    signal: new AbortController().signal,
    onProgress: (_done, changed) => completions.push(changed),
  });

  try {
    assert.equal(requested.length, 8);
    reportLimit();
    await nextTurn();
    assert.deepEqual(completions, [false]);
  } finally {
    reportLimit();
    finishOthers();
    await run;
  }
  assert.deepEqual(await run, { rateLimited: true });
  assert.equal(requested.length, 8);
  assert.equal(library.expanded.size, 7);
});
