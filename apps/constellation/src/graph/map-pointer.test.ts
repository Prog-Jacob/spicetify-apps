import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RenderNode } from './render-data';
import { pickDot, wheelPan } from './map-pointer';

test('a visible dot wins over the neighbouring hit margin and square corners do not count', () => {
  const nodes = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
  ] as RenderNode[];
  const radii = new Float32Array([2, 1.5]);
  assert.equal(pickDot(nodes, radii, 1.9, 0, 1), nodes[0]);
  assert.equal(pickDot(nodes, radii, 2.4, 2.4, 1), null);
  assert.equal(pickDot(nodes, radii, 2.4, 0, 1), nodes[1]);
  nodes[1].x = 0;
  assert.equal(pickDot(nodes, radii, 0, 0, 1), nodes[1]);
});
test('modifier scrolling follows one viewport axis with pixel, line and page input', () => {
  const event = (opts: Partial<WheelEvent>) =>
    ({ deltaMode: 0, deltaX: 0, deltaY: -5, ...opts }) as WheelEvent;
  assert.deepEqual(wheelPan(event({ shiftKey: true }), 800, 600), { x: -5, y: 0 });
  assert.deepEqual(wheelPan(event({ shiftKey: true, deltaX: 12, deltaY: 0 }), 800, 600), {
    x: 12,
    y: 0,
  });
  assert.deepEqual(wheelPan(event({ metaKey: true, deltaMode: 1 }), 800, 600), { x: 0, y: -80 });
  assert.deepEqual(wheelPan(event({ shiftKey: true, deltaMode: 2, deltaY: 1 }), 800, 600), {
    x: 800,
    y: 0,
  });
  assert.equal(wheelPan(event({}), 800, 600), null);
});
