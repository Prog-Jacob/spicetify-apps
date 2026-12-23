import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGraph } from '../test-nodes';
import type { RenderNode } from '../render-data';
import { ClusterForces } from './cluster-forces';
import { PHYSICS, PHYSICS_DEFAULTS, type PhysicsParams } from './force-config';

let frame: (() => void) | undefined;
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => (frame = run),
  cancelAnimationFrame: () => (frame = undefined),
});

const gap = (a: RenderNode, b: RenderNode) => Math.hypot(a.x! - b.x!, a.y! - b.y!);

const profiles = (settings: Partial<PhysicsParams> = {}, frozen = false) => {
  const { projected, edges, byUri } = projectGraph(
    { user: ['me', 'friend', 'far'], album: ['album'], playlist: ['empty'] },
    ['me saved album', 'me follows friend', 'me follows far'],
  );
  const forces = new ClusterForces(() => frozen);
  const apply = (changed: Partial<PhysicsParams>) => {
    if (forces.configure({ ...PHYSICS_DEFAULTS, ...changed })) forces.setGraph(projected, edges);
    else forces.warm(1);
  };
  // The map grows from one profile, so forces must follow a new graph.
  forces.setGraph([byUri.get('me')!], []);
  forces.tick();
  forces.setGraph(projected, edges);
  apply(settings);
  const run = () => {
    while (forces.tick(false));
    forces.finish(() => {}, Infinity);
  };
  return {
    forces,
    run,
    apply,
    nodes: ['me', 'friend', 'far', 'album'].map((uri) => byUri.get(uri)!),
  };
};

test('profiles get a bubble, and a layout parts bubbles, places music, spares pins', () => {
  const { run, nodes } = profiles();
  const [me, friend, far, album] = nodes;
  assert.ok([me, friend, far].every(({ discRadius, radius }) => discRadius! > radius));
  Object.assign(me, { fx: 500, fy: 0 });
  run();
  assert.deepEqual([me.x, me.y], [500, 0]);
  assert.ok(gap(me, friend) > me.discRadius! + friend.discRadius! + 30);
  assert.ok(gap(me, far) < 1000);
  assert.deepEqual([album.x, album.y], [500 + album.slotX!, album.slotY]);
});

test('a held bubble shoves the others and pins alike; the rest go home when it leaves', () => {
  const { forces, run, nodes } = profiles();
  const [me, friend, far] = nodes;
  run();
  const home = { x: far.x, y: far.y };
  Object.assign(me, { fx: me.x, fy: me.y });
  const apart = (other: RenderNode) => gap(friend, other) - friend.discRadius! - other.discRadius!;
  const shoveOnto = (target: RenderNode) => {
    forces.dragTo(target.x! + 5, target.y!);
    while (forces.tick());
  };
  forces.hold(friend);
  shoveOnto(far);
  assert.ok(apart(far) > 0 && far.x !== home.x);
  shoveOnto(me);
  assert.ok(apart(me) > 0 && me.fx === me.x);
  const dropped = [friend.x, friend.y];
  forces.hold(null);
  // The canvas puts saved pins back on their places while the drop settles.
  Object.assign(me, { fx: friend.x! + 5, fy: friend.y });
  run();
  assert.deepEqual([friend.x, friend.y], dropped);
  assert.ok(apart(me) > 0 && me.fx === me.x);
  assert.deepEqual({ x: far.x, y: far.y }, home);
});

test('only spacing needs a new plan', () => {
  const forces = new ClusterForces(() => false);
  const needsPlan = [{ repulsion: 300, gravity: 0.2 }, { spacing: 10 }, { spacing: 10 }].map(
    (settings) => forces.configure({ ...PHYSICS_DEFAULTS, ...settings }),
  );
  assert.deepEqual(needsPlan, [false, true, false]);
});

test('a slider moved while bubbles are still being packed starts the layout again', () => {
  const { forces, apply } = profiles();
  while (forces.tick());
  forces.finish(() => {}, -1);
  assert.ok(frame);
  apply({ repulsion: 400 });
  while (frame) {
    const run = frame;
    frame = undefined;
    run();
  }
  assert.ok(forces.tick());
});

test('every slider changes the spread of the map, and a frozen map stays as it is', () => {
  const spread = (settings: Partial<PhysicsParams>, frozen = false) => {
    const { run, apply, nodes } = profiles({}, frozen);
    const seeded = nodes.map(({ x, y }) => [x, y]);
    run();
    apply(settings);
    run();
    const [me, friend, far] = nodes;
    if (frozen)
      assert.deepEqual(
        nodes.map(({ x, y }) => [x, y]),
        seeded,
      );
    return gap(me, friend) + gap(friend, far) + gap(far, me);
  };
  for (const key of ['repulsion', 'linkLength', 'spacing'] as const)
    assert.ok(spread({ [key]: PHYSICS[key].max }) > spread({ [key]: PHYSICS[key].min }) + 5, key);
  assert.ok(spread({ gravity: PHYSICS.gravity.max }) < spread({ gravity: 0 }) - 5);
  spread({}, true);
});
