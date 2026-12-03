import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packBubbles } from './bubble-packing';
import type { RenderNode } from './render-data';

const circle = (id: string, radius: number, x = 0, y = 0): RenderNode => ({
  id,
  uri: id,
  label: id,
  shortLabel: id,
  monogram: id[0],
  type: 'user',
  degree: 0,
  radius,
  x,
  y,
});

test('crowded bubbles fill the whole rim of their group without overlapping or forming a tail', () => {
  const center = circle('center', 1000);
  center.fx = center.x;
  center.fy = center.y;
  const rim = Array.from({ length: 64 }, (_, i) => {
    const angle = (i * 2 * Math.PI) / 64;
    return circle(`rim${i}`, 48, 1049 * Math.cos(angle), 1049 * Math.sin(angle));
  });
  const small = Array.from({ length: 950 }, (_, i) => circle(`small${i}`, 5));
  const nodes = [center, ...rim, ...small];
  const work = packBubbles(nodes, (node) => node.radius);
  while (!work.next().done) {
    /* Run the complete placement. */
  }
  assert.deepEqual([center.x, center.y], [0, 0]);
  assert.ok(small.every((node) => Math.hypot(node.x!, node.y!) < 1250));
  for (const signX of [-1, 1])
    for (const signY of [-1, 1]) {
      assert.ok(
        small.filter((node) => signX * node.x! > 0 && signY * node.y! > 0).length >
          small.length / 8,
      );
    }
  for (let i = 0; i < nodes.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = nodes[i];
      const b = nodes[j];
      assert.ok(Math.hypot(a.x! - b.x!, a.y! - b.y!) >= a.radius + b.radius);
    }
  }
});

test('a superseded packing pass leaves the currently displayed positions intact', () => {
  const nodes = [circle('a', 30), circle('b', 20), circle('c', 10)];
  const work = packBubbles(nodes, (node) => node.radius);
  work.next();
  work.next();
  work.return(undefined);
  assert.deepEqual(
    nodes.map(({ x, y }) => [x, y]),
    [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  );
});
