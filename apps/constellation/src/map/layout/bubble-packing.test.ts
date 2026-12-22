import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packCircles } from './bubble-packing';

test('packing keeps the first circle, moves a grazed one straight out, and parts every overlap', () => {
  const circles = [
    { x: 0, y: 0, radius: 10 },
    { x: 25, y: 0, radius: 20 },
    ...[30, 20, 10].map((radius) => ({ x: 0, y: 0, radius })),
  ];
  Array.from(packCircles(circles));
  assert.deepEqual(circles[0], { x: 0, y: 0, radius: 10 });
  assert.ok(Math.abs(circles[1].x - 30) < 0.1 && circles[1].y === 0);
  for (const [i, a] of circles.entries())
    for (const b of circles.slice(0, i))
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= a.radius + b.radius);
});
