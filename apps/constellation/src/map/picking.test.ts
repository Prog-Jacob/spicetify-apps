import { test } from 'node:test';
import { nodeAt } from './picking';
import { FLAG_DIM } from './scene';
import assert from 'node:assert/strict';
import { renderNode } from './test-nodes';

test('a visible dot wins over a neighbour’s hit margin, and bubble contents over their hub', () => {
  const nodes = [
    renderNode('a', { x: 0, y: 0 }),
    renderNode('b', { x: 4, y: 0 }),
    renderNode('hub', { x: 50, y: 0, discRadius: 9 }),
    renderNode('rider', { x: 50, y: 0 }),
  ];
  const dots = {
    nodes,
    radii: new Float32Array([2, 1.5, 3, 1]),
    flags: new Uint8Array([0, 0, 0, FLAG_DIM]),
    coreCount: 3,
    riderStart: [3, 3, 3, 4],
  };
  const at = (x: number, y = 0, riders: 'all' | 'lit' | 'none' = 'all') =>
    nodeAt(dots, x, y, 1, riders)?.uri;
  assert.deepEqual([at(1.9), at(2.4, 2.4), at(2.4)], ['a', undefined, 'b']);
  assert.deepEqual([at(50), at(50, 0, 'lit'), at(50, 0, 'none')], ['rider', 'hub', 'hub']);
  nodes[1].x = 0;
  assert.equal(at(0), 'b');
});
