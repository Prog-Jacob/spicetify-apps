import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectionType, paintConnectionPath } from './connection-lines';
import type { RenderNode } from './render-data';

test('ordinary edges take their color from the relationship or owned entity', () => {
  assert.equal(connectionType('on_album', 'album'), 'album');
  assert.equal(connectionType('performed_by', 'artist'), 'artist');
  assert.equal(connectionType('contains', 'track'), 'track');
  assert.equal(connectionType('owns', 'playlist'), 'playlist');
  assert.equal(connectionType('saved', 'album'), 'album');
  assert.equal(connectionType('follows', 'user'), 'user');
});

test('overlapping album and artist bridges bend apart, stop at the rim and glow only when highlighted', () => {
  const nodes = new Map([
    ['a', { x: 0, y: 0 } as RenderNode],
    ['b', { x: 100, y: 0 } as RenderNode],
  ]);
  const bends: number[] = [];
  const strokes: number[] = [];
  const arrows: number[] = [];
  const ctx = {
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    quadraticCurveTo(_x: number, y: number, endX: number) {
      bends.push(y);
      assert.equal(endX, 92);
    },
    lineTo(x: number) {
      arrows.push(x);
    },
    stroke() {
      strokes.push(this.globalAlpha);
    },
  };
  for (const type of ['album', 'artist'] as const) {
    paintConnectionPath(
      ctx as unknown as CanvasRenderingContext2D,
      1,
      ['a', 'b'],
      nodes,
      () => 8,
      '#fff',
      type,
      type === 'album',
    );
  }
  assert.ok(bends[0] < 0 && bends[1] > 0);
  assert.equal(strokes.length, 4);
  assert.ok(strokes[0] < strokes[1] && strokes[1] < strokes[2]);
  assert.equal(arrows.length, 4);
});
