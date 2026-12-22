import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testGraph } from './test-graph';
import { pathsBetween } from './paths-between';
import { blockCutTree } from './block-cut-tree';

test('detour widens the corridor, but never onto a branch that leads nowhere', () => {
  // a-b directly, a-m-n-b the scenic way, and `dangle` reachable from a but leading nowhere.
  const links = ['a saved b', 'a saved m', 'm saved n', 'n saved b', 'a saved dangle'];
  const graph = testGraph({}, links);
  const between = (anchors: string[], detour: number) =>
    [...pathsBetween(graph, blockCutTree(graph), anchors, detour)].sort();
  assert.deepEqual(between(['a', 'b'], 0), ['a', 'b'], 'the shortcut only');
  assert.deepEqual(between(['a', 'b'], 2), ['a', 'b', 'm', 'n'], 'the scenic route costs two hops');
  assert.deepEqual(between(['a', 'b'], 3), ['a', 'b', 'm', 'n'], 'dangle stays out');
  assert.deepEqual(between(['a'], 3), ['a'], 'a lone anchor has nothing to path to');
});
