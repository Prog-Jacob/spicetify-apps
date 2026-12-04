import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RenderNode } from './render-data';
import { CoreSolver, type CoreShape, type StepOptions } from './core-solver';

const KEEP = 0.58;

const node = (id: string, x: number, y: number): RenderNode => ({
  id,
  uri: id,
  type: 'track',
  label: id,
  radius: 5,
  degree: 0,
  monogram: id,
  shortLabel: id,
  x,
  y,
  vx: 0,
  vy: 0,
});

const shape = (over: Partial<CoreShape> = {}): CoreShape => ({
  reachOf: () => 5,
  haloOf: () => 0,
  chargeOf: () => 0,
  restOf: () => 30,
  ...over,
});

const quiet: StepOptions = {
  alpha: 0,
  homing: 0,
  gravity: 0,
  chargeReach: 300,
  collideStrength: 1,
  collidePasses: 2,
};

// What the simulation does with the velocities the solver leaves behind.
const run = (solver: CoreSolver, nodes: RenderNode[], options: StepOptions, ticks: number) => {
  for (let t = 0; t < ticks; t += 1) {
    solver.step(options);
    for (const n of nodes) {
      n.x! += n.vx! *= KEEP;
      n.y! += n.vy! *= KEEP;
    }
  }
};

const gap = (a: RenderNode, b: RenderNode) => Math.hypot(a.x! - b.x!, a.y! - b.y!);

test('overlapping nodes are pushed apart until they clear each other', () => {
  const nodes = [node('a', 0, 0), node('b', 2, 1), node('c', -1, 3)];
  const solver = new CoreSolver();
  solver.bind(nodes, [], shape());
  run(solver, nodes, quiet, 60);
  for (let i = 0; i < nodes.length; i += 1)
    for (let j = i + 1; j < nodes.length; j += 1)
      assert.ok(gap(nodes[i], nodes[j]) > 9.5, `${nodes[i].id} and ${nodes[j].id} still overlap`);
});

test('a large node clears the small ones it covers, and moves less than they do', () => {
  const disc = node('disc', 0, 0);
  const track = node('track', 30, 0);
  const solver = new CoreSolver();
  solver.bind([disc, track], [], shape({ reachOf: (n) => (n === disc ? 100 : 5) }));
  run(solver, [disc, track], quiet, 80);
  assert.ok(gap(disc, track) > 104);
  assert.ok(Math.abs(disc.x!) < Math.abs(track.x! - 30), 'the disc gave way less');
});

test('a spring settles at its rest length', () => {
  const nodes = [node('a', 0, 0), node('b', 200, 0)];
  const springs = [{ source: nodes[0], target: nodes[1], weight: 1 }];
  const solver = new CoreSolver();
  solver.bind(nodes, springs, shape());
  run(solver, nodes, { ...quiet, alpha: 0.5, collideStrength: 0 }, 200);
  assert.ok(Math.abs(gap(nodes[0], nodes[1]) - 30) < 0.5);
});

test('charges repel, and not beyond their reach', () => {
  const near = [node('a', 0, 0), node('b', 20, 0)];
  const solver = new CoreSolver();
  solver.bind(near, [], shape({ chargeOf: () => 100 }));
  run(solver, near, { ...quiet, alpha: 0.5, collideStrength: 0 }, 5);
  assert.ok(gap(near[0], near[1]) > 20);

  const far = [node('a', 0, 0), node('b', 500, 0)];
  solver.bind(far, [], shape({ chargeOf: () => 100 }));
  run(solver, far, { ...quiet, alpha: 0.5, collideStrength: 0 }, 5);
  assert.equal(gap(far[0], far[1]), 500);
});

test('gravity pulls towards the centre', () => {
  const nodes = [node('a', 100, -40)];
  const solver = new CoreSolver();
  solver.bind(nodes, [], shape());
  run(solver, nodes, { ...quiet, alpha: 1, gravity: 0.1 }, 10);
  assert.ok(Math.hypot(nodes[0].x!, nodes[0].y!) < 80);
});

test('a pinned node stands still and what it covers yields the whole way', () => {
  const pinned = { ...node('pinned', 0, 0), fx: 0, fy: 0 };
  const loose = node('loose', 4, 0);
  const solver = new CoreSolver();
  solver.bind([pinned, loose], [], shape());
  run(solver, [loose], quiet, 60);
  assert.deepEqual([pinned.x, pinned.y], [0, 0]);
  assert.ok(gap(pinned, loose) > 9.5);
});

test('homing holds a shoved node as near its place as the collision allows', () => {
  const pinned = { ...node('pinned', 0, 0), fx: 0, fy: 0 };
  const neighbour = node('neighbour', 12, 0);
  const far = node('far', 200, 0);
  const solver = new CoreSolver();
  solver.bind([pinned, neighbour, far], [], shape());
  solver.rememberPlaces();
  pinned.x = pinned.fx = 8;
  run(solver, [neighbour, far], { ...quiet, homing: 0.12 }, 120);
  assert.ok(gap(pinned, neighbour) > 9, 'the neighbour made room');
  assert.ok(neighbour.x! < 20, 'and went no further than it had to');
  assert.equal(far.x, 200, 'what was not in the way did not move');
});
