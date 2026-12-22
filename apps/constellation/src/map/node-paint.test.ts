import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderNode } from './test-nodes';
import type { GraphPalette } from './theme';
import { FLAG_MARKED, FLAG_ACTIVE } from './scene';
import { paintNode, paintLabel, type NodeLook } from './node-paint';

test('a label clears every ring its node can wear, at any zoom', () => {
  for (const scale of [0.5, 3]) {
    let radius = 0;
    let rings = 0;
    let label = 0;
    const state: Record<string | symbol, unknown> = { lineWidth: 1 };
    const width = () => state.lineWidth as number;
    const calls: Record<string, (...args: number[]) => void> = {
      arc: (_x, _y, r) => (radius = r),
      stroke: () => (rings = Math.max(rings, radius + width() / 2)),
      strokeText: (_text, _x, y) => (label = y - width() / 2),
    };
    const ctx = new Proxy(state, {
      get: (target, key) => (key in target ? target[key] : (calls[key as string] ?? (() => {}))),
    }) as unknown as CanvasRenderingContext2D;
    const node = renderNode('t', { x: 0, y: 0 });
    const look = { profileRim: 'red', palette: {}, flags: FLAG_ACTIVE | FLAG_MARKED };
    paintNode(ctx, node, 20, scale, look as NodeLook);
    paintLabel(ctx, node, 20, scale, {} as GraphPalette);
    assert.ok((label - rings) * scale >= 2, `label ${label} against rings ${rings}`);
  }
});
