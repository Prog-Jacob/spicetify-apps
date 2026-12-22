import { test } from 'node:test';
import { zoomIdentity } from 'd3-zoom';
import type { Bounds } from './camera';
import assert from 'node:assert/strict';
import { renderNode } from './test-nodes';
import type { RenderNode } from './render-data';
import { CHIP_PX, edgeChips, moveChips } from './edge-chips';
import type { ProfileGroup } from '../graph/follows';

test('edge chips never overlap each other or their node, and slide off bubbles and drawn nodes', () => {
  const friends = ['a', 'b', 'c', 'd', 'e'];
  const groups = new Map<string, ProfileGroup>([...friends, 'far'].map((uri) => [uri, 'mutual']));
  groups.set('me', 'self');
  const camera = { t: zoomIdentity, safe: { left: 0, top: 0, right: 800, bottom: 600 } };
  const place = (profiles: RenderNode[], bubbles: RenderNode[], covers = (_box: Bounds) => false) =>
    edgeChips(
      { live: { groups, images: new Map() }, detail: { covers } },
      camera,
      profiles,
      bubbles,
    );
  const user = (uri: string, x: number, y: number, radius = 14) =>
    renderNode(uri, { type: 'user', radius, x, y });

  // Everyone sits past the top right corner; the root reaches into the view, so its chip moves off it.
  const crowd = [
    user('me', 810, -20, 80),
    user('far', 990, -190),
    ...friends.map((uri, i) => user(uri, 900 + i, -100 - i)),
  ];
  const chips = place([...crowd, user('a', 400, 300)], []);
  assert.deepEqual(
    chips.map(({ node }) => node.uri),
    ['a', 'b', 'c', 'd', 'e', 'me'],
  );
  for (const [i, { x, y }] of chips.entries())
    for (const other of chips.slice(i + 1))
      assert.ok(Math.hypot(x - other.x, y - other.y) >= CHIP_PX);
  assert.ok(Math.hypot(chips[5].x - 810, chips[5].y + 20) >= 80 + CHIP_PX / 2);

  const below = user('a', 400, 700);
  const [offBubble] = place([below], [renderNode('hub', { x: 400, y: 600, discRadius: 60 })]);
  assert.ok(Math.hypot(offBubble.x - 400, offBubble.y - 600) >= 60 + CHIP_PX / 2);
  // Drawn nodes fill the edge up to x = 450.
  const [offNode] = place([below], [], ({ left }) => left < 450);
  assert.ok(offNode.x >= 450 + CHIP_PX / 2);
});

test('chips that only move keep their identity, and any other change gives new ones', () => {
  const node = renderNode('a', { type: 'user' });
  const shown = [{ node, group: 'mutual' as const, x: 1, y: 2, turn: 0 }];
  const [chip] = shown;
  assert.equal(moveChips(shown, [{ ...chip, x: 5 }]), shown);
  assert.equal(chip.x, 5);
  for (const next of [[], [{ ...chip, image: 'cover' }]])
    assert.equal(moveChips(shown, next), next);
});
