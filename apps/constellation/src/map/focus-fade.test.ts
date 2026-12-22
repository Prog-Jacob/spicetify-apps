import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FocusFade } from './focus-fade';
import type { LiveProps } from './live-props';
import { testGraph } from '../graph/test-graph';

test('the focus follows a visible selection, then the hover, and lights what an expand connects', () => {
  const graph = testGraph({ artist: ['a'], album: ['b', 'c'] }, ['b made_by a']);
  const fade = new FocusFade({ live: { graph, selectedUri: 'a' } as LiveProps }, () => {});
  fade.focus.hover = 'b';
  fade.settle();
  assert.equal(fade.focus.uri, 'a');
  graph.addEdge('c', 'a', 'made_by');
  fade.refresh();
  assert.deepEqual([...fade.focus.near!].sort(), ['a', 'b', 'c']);
  fade.show(new Set(['b', 'c']));
  assert.equal(fade.focus.uri, 'b');
  fade.show(new Set(['c']));
  assert.equal(fade.focus.uri, null);
});

test('a frame in the same instant as a hover does not drop its focus', (t) => {
  t.mock.method(performance, 'now', () => 0);
  const live = { graph: testGraph({ artist: ['a'] }, []) } as LiveProps;
  const fade = new FocusFade({ live }, () => {});
  fade.focus.hover = 'a';
  fade.settle();
  assert.ok(fade.step());
  assert.equal(fade.focus.uri, 'a');
});
