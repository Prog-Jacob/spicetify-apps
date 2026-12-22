import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testGraph } from './test-graph';
import type { GraphNode } from '../types/graph';
import {
  searchNodes,
  reachableFrom,
  addedAtBounds,
  neighborTypes,
  hasVisibleLinks,
  firstLevelOfTypes,
} from './node-query';

const node = (uri: string) => ({ uri, type: 'artist', label: uri }) as const;

test('hasVisibleLinks counts each visible neighbour once, graph and overlay alike', () => {
  const g = testGraph({ artist: ['lonely'] }, ['hub saved leaf', 'hub saved other']);
  const has = (uri: string, extra: string[], least: number, hidden?: string) =>
    hasVisibleLinks(g, uri, extra, (node) => node.uri !== hidden, least);
  assert.equal(has('lonely', [], 1), false);
  assert.equal(has('hub', [], 2), true);
  assert.equal(has('hub', [], 2, 'leaf'), false);
  assert.equal(has('hub', ['leaf'], 3), false, 'a second link to the same node');
  assert.equal(has('leaf', ['lonely'], 2), true);
});

test('reachableFrom is what survives a prune: a hidden node is a wall, not a way through', () => {
  const g = testGraph({ artist: ['pasted'] }, [
    'me follows friend',
    'friend owns their-playlist',
    'friend owns shared',
    'me owns shared',
  ]);
  const reached = (hidden: string[]) =>
    [...reachableFrom(g, ['me', 'pasted'], new Set(hidden))].sort();
  assert.deepEqual(reached([]), ['friend', 'me', 'pasted', 'shared', 'their-playlist']);
  assert.deepEqual(reached(['friend']), ['me', 'pasted', 'shared'], 'shared is still yours');
  assert.deepEqual(reached(['me']), ['pasted'], 'a hidden root reaches nothing');
});

test('the removal gate reads first-level neighbour types and keeps the chosen ones', () => {
  const g = testGraph({ user: ['me', 'friend'], playlist: ['mine'], track: ['deep'] }, [
    'me follows friend',
    'me owns mine',
    'mine contains deep', // second hop, not a gate option
  ]);
  assert.deepEqual([...neighborTypes(g, ['me'])].sort(), ['playlist', 'user']);
  assert.deepEqual(firstLevelOfTypes(g, ['me'], new Set(['user'])), ['friend']);
});

test('addedAtBounds spans the saved dates, and is null without a range to show', () => {
  assert.deepEqual(
    addedAtBounds([
      { ...node('a'), addedAt: 100 },
      { ...node('b'), addedAt: 300 },
      node('undated'),
    ]),
    { min: 100, max: 300 },
  );
  assert.equal(addedAtBounds([{ ...node('a'), addedAt: 100 }]), null, 'one date is not a range');
});

test('searchNodes ranks prefix hits first, is case-insensitive, and caps results', () => {
  const nodes: GraphNode[] = [
    { uri: 'a', type: 'artist', label: 'The Beatles' },
    { uri: 'b', type: 'artist', label: 'Beatlejuice' },
    { uri: 'c', type: 'artist', label: 'Radiohead' },
  ];
  assert.deepEqual(
    searchNodes(nodes, 'beat').map((n) => n.uri),
    ['b', 'a'], // "Beatlejuice" (prefix) outranks "The Beatles" (mid-label)
  );
  assert.deepEqual(searchNodes(nodes, ''), []);
  assert.equal(searchNodes(nodes, 'a', 1).length, 1);
});
