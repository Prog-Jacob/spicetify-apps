import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testGraph } from '../graph/test-graph';
import { RenderProjector } from './render-data';

test('render objects live as long as their node, follow a new name, and hide with the filter', () => {
  const graph = testGraph({ artist: ['a', 'b', 'c'] }, ['a related_to b']);
  const projector = new RenderProjector();
  const all = new Set(['a', 'b', 'c']);
  const [first] = projector.project({ graph }, [], all).nodes;

  graph.relabel('a', 'A Very Long Replacement Name Indeed');
  const view = { graph };
  const extra = { source: 'b', target: 'c', type: 'collaborated' } as const;
  const next = projector.project(view, [...graph.links(), extra], all);
  assert.equal(next.nodes[0], first, 'same object, so the layout survives');
  assert.deepEqual([first.monogram, first.shortLabel.at(-1)], ['A', '…']);
  assert.equal(next.links.length, 2);

  const filtered = projector.project(view, [], new Set(['a', 'c']));
  assert.deepEqual([filtered.nodes.length, filtered.links.length], [2, 0]);

  projector.project({ graph: testGraph({ artist: ['b'] }, []) }, [], all);
  assert.deepEqual([...projector.byUri.keys()], ['b'], 'no entry outlives its node');
});
