import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LabelGrid } from './label-grid';

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

test('labels never share a cell, and a drawn node blocks every label but its own', () => {
  const view = box(0, 0, 400, 300);
  const grid = new LabelGrid();
  grid.reset(view);
  grid.claim(box(100, 100, 160, 114));
  assert.ok(grid.hasLabel(box(150, 110, 200, 124)));
  assert.ok(!grid.hasLabel(box(160, 100, 200, 114)), 'boxes that only meet at an edge');
  grid.markNode(50, 50, 20, 7);
  assert.ok(grid.hasNode(box(55, 58, 70, 72)));
  assert.ok(!grid.hasNode(box(55, 58, 70, 72), 7));
  assert.ok(!grid.hasNode(box(69, 69, 70, 70)), 'past the curve of the disc');
  grid.reset(view);
  assert.ok(!grid.hasLabel(view) && !grid.hasNode(view), 'a new frame starts empty');
});
