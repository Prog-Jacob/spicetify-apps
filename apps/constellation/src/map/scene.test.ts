import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderNode } from './test-nodes';
import { Scene, FLAG_DIM, FLAG_ACTIVE, FLAG_MARKED, type SceneSource } from './scene';

test('a bubble keeps its color when the filters change, and a lone node has none', () => {
  const bubble = (uri: string) => renderNode(uri, { type: 'user', discRadius: 20 });
  const [me, friend, lone] = [bubble('me'), bubble('friend'), renderNode('lone')];
  const byUri = new Map([me, friend, lone].map((node) => [node.uri, node]));
  const scene = new Scene({} as SceneSource, byUri);
  scene.arrange([me, friend, lone], [], []);
  const { tint } = friend;
  assert.ok(tint && tint !== me.tint && !lone.tint);
  scene.arrange([friend, lone], [], []);
  assert.deepEqual(
    [friend.tint, scene.nodeOf('friend'), scene.nodeOf('me')],
    [tint, friend, undefined],
  );
  friend.discRadius = 0;
  scene.arrange([friend], [], []);
  assert.equal(friend.tint, undefined);
});

test('a marked node stays bright while the focus dims the rest', () => {
  const nodes = ['hot', 'marked', 'other'].map((uri) => renderNode(uri));
  const live = { marked: new Set(['marked']), highlight: { lit: new Set() }, images: new Map() };
  const source = { live, focus: { uri: 'hot', hot: 'hot', hover: null, near: new Set() } };
  const byUri = new Map(nodes.map((node) => [node.uri, node]));
  const scene = new Scene(source as unknown as SceneSource, byUri);
  scene.arrange(nodes, [], []);
  scene.restyleFlags();
  assert.deepEqual([...scene.flags], [FLAG_ACTIVE, FLAG_MARKED, FLAG_DIM]);
});
