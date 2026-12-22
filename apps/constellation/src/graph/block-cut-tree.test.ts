import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testGraph } from './test-graph';
import { blockCutTree, verticesBetween } from './block-cut-tree';

test('a vertex is between two anchors exactly when a simple route runs through it', () => {
  const chain = ['a saved m', 'm saved b'];
  const cycle = ['a saved l', 'l saved b', 'a saved r', 'r saved b'];
  for (const [why, links, expected] of [
    ['a chain is all route', chain, ['a', 'b', 'm']],
    ['a branch off an anchor is not', [...chain, 'a saved off'], ['a', 'b', 'm']],
    ['both arms of a cycle are, a twig is not', [...cycle, 'l saved twig'], ['a', 'b', 'l', 'r']],
    ['separate components share nothing', [], []],
  ] as const) {
    const tree = blockCutTree(testGraph({ artist: ['a', 'b'] }, [...links]));
    assert.deepEqual([...verticesBetween(tree, 'a', 'b')].sort(), expected, why);
  }
});
