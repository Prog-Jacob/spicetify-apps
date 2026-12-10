import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nodeRadius } from './node-style';
import { MusicGraph } from './music-graph';
import { ClusterForces } from './force-config';
import type { NodeType, EdgeType } from '../types/graph';
import {
  applyPlan,
  preparePlan,
  planClusters,
  seedPositions,
  computePlanAsync,
} from './cluster-layout';
import { projectNodes, type RenderNode, type RenderLink } from './render-data';

const node = (id: string, type: NodeType = 'track'): RenderNode => ({
  id,
  uri: id,
  type,
  label: id,
  radius: nodeRadius(type),
  degree: 0,
  monogram: id[0],
  shortLabel: id,
});

const link = (source: string, target: string, type: EdgeType = 'contains'): RenderLink => ({
  source,
  target,
  type,
});

const radiusOf = (n: RenderNode) => n.radius;
const hubOf = (nodes: RenderNode[], id: string) => nodes.find((n) => n.id === id)?.hub?.id;

const libraryProjection = (nodes: RenderNode[], links: RenderLink[]): RenderNode[] => {
  const graph = new MusicGraph();
  for (const item of nodes) graph.addNode(item);
  for (const { source, target, type } of links) graph.addEdge(String(source), String(target), type);
  return projectNodes(graph, new Map());
};

test('every track rides in one bubble: a shared one goes to its smaller playlist', () => {
  const nodes = [
    node('big', 'playlist'),
    node('small', 'playlist'),
    node('a'),
    node('b'),
    node('shared'),
  ];
  const links = [
    link('big', 'a'),
    link('big', 'b'),
    link('big', 'shared'),
    link('small', 'shared'),
  ];
  const plan = planClusters(nodes, links, radiusOf, 2);

  assert.deepEqual(plan.core.map((n) => n.id).sort(), ['big', 'small']);
  assert.equal(hubOf(nodes, 'a'), 'big');
  assert.equal(hubOf(nodes, 'shared'), 'small');
  assert.equal(typeof links[0].source, 'object', 'link ends are resolved to nodes');
  assert.deepEqual(
    plan.springs.map((s) => [s.source.id, s.target.id, s.weight]),
    [['big', 'small', 1]],
    'the link out of the bubble pulls the two anchors together',
  );
});

test('playlists and people always anchor, even with nothing riding along', () => {
  const nodes = [node('me', 'user'), node('list', 'playlist'), node('friend', 'user')];
  const plan = planClusters(
    nodes,
    [link('me', 'list', 'owns'), link('me', 'friend', 'follows')],
    radiusOf,
    2,
  );
  assert.equal(plan.riders.length, 0);
  assert.equal(plan.core.length, 3);
  assert.equal(plan.springs.length, 2);
});

test('profiles receive a visible bubble and a larger footprint without any attached music', () => {
  const me = node('me', 'user');
  const friend = node('friend', 'user');
  const playlist = node('empty', 'playlist');
  const forces = new ClusterForces();
  forces.setGraph([me, friend, playlist], [link('me', 'friend', 'follows')]);

  assert.deepEqual(
    forces.bubbles.map(({ id }) => id),
    ['me', 'friend'],
  );
  for (const profile of [me, friend]) {
    assert.ok(profile.discRadius! > profile.radius);
    assert.ok(profile.tint);
  }
  assert.notEqual(me.tint, friend.tint);
});

test('ending a crowded run separates the bubbles and finishes placing their music', () => {
  const links = [link('me', 'album', 'saved'), link('me', 'friend', 'follows')];
  const nodes = libraryProjection(
    [node('me', 'user'), node('friend', 'user'), node('album', 'album')],
    links,
  );
  const [me, friend, album] = nodes;
  const forces = new ClusterForces();
  forces.setGraph(nodes, links);

  me.x = me.fx = 0;
  me.y = me.fy = 0;
  friend.x = friend.y = 0;
  album.x = album.y = 100;
  forces.finish();

  assert.deepEqual([me.x, me.y], [0, 0]);
  assert.ok(Math.hypot(friend.x!, friend.y!) > me.discRadius! + friend.discRadius! + 10);
  assert.deepEqual([album.x, album.y], [me.x! + album.slotX!, me.y! + album.slotY!]);
});

test('an artist nobody rides with joins the bubble most of its tracks are in', () => {
  const nodes = [
    node('one', 'playlist'),
    node('two', 'playlist'),
    node('t1'),
    node('t2'),
    node('t3'),
    node('artist', 'artist'),
  ];
  const links = [
    link('one', 't1'),
    link('one', 't2'),
    link('two', 't3'),
    link('t1', 'artist', 'performed_by'),
    link('t2', 'artist', 'performed_by'),
    link('t3', 'artist', 'performed_by'),
  ];
  const plan = planClusters(nodes, links, radiusOf, 2);
  assert.equal(hubOf(nodes, 'artist'), 'one');
  assert.deepEqual(plan.core.map((n) => n.id).sort(), ['one', 'two']);
});

test('a saved album, its tracks and its artist stay inside the profile bubble', () => {
  const nodes = [
    node('me', 'user'),
    node('album', 'album'),
    node('artist', 'artist'),
    node('t1'),
    node('t2'),
  ];
  const links = [
    link('me', 'album', 'saved'),
    link('album', 'artist', 'made_by'),
    link('t1', 'album', 'on_album'),
    link('t2', 'album', 'on_album'),
  ];
  const projected = libraryProjection(nodes, links);
  const plan = planClusters(projected, links, radiusOf, 2);
  assert.deepEqual(
    plan.core.map((n) => n.id),
    ['me'],
  );
  for (const id of ['album', 'artist', 't1', 't2']) assert.equal(hubOf(projected, id), 'me');
  assert.equal(plan.springs.length, 0);
});

test('an album represented by a liked track belongs to its profile even when the track rides elsewhere', () => {
  const liked = 'spotify:collection:tracks';
  const nodes = [
    node('me', 'user'),
    node('friend', 'user'),
    node(liked, 'playlist'),
    node('short-list', 'playlist'),
    node('album', 'album'),
    node('shared'),
    node('other'),
  ];
  const links = [
    link('me', liked, 'owns'),
    link('friend', 'short-list', 'owns'),
    link(liked, 'shared'),
    link(liked, 'other'),
    link('short-list', 'shared'),
    link('shared', 'album', 'on_album'),
  ];
  const projected = libraryProjection(nodes, links);
  planClusters(projected, links, radiusOf, 2);
  assert.equal(hubOf(projected, 'album'), 'me');
  assert.equal(hubOf(projected, 'shared'), 'short-list');
  assert.equal(hubOf(projected, 'friend'), undefined);
  const filtered = projected.filter((n) => n.type === 'user' || n.type === 'album');
  planClusters(filtered, [], radiusOf, 2);
  assert.equal(hubOf(filtered, 'album'), 'me', 'hiding its playlist and tracks keeps it in place');
});

test('albums from an owned playlist stay with its owner and unrelated albums keep their own bubble', () => {
  const nodes = [
    node('friend', 'user'),
    node('list', 'playlist'),
    node('album', 'album'),
    node('track'),
    node('standalone', 'album'),
    node('standalone-track'),
  ];
  const links = [
    link('friend', 'list', 'owns'),
    link('list', 'track'),
    link('track', 'album', 'on_album'),
    link('standalone-track', 'standalone', 'on_album'),
  ];
  const projected = libraryProjection(nodes, links);
  const plan = planClusters(projected, links, radiusOf, 2);
  assert.deepEqual(
    plan.core.map((n) => n.id),
    ['friend', 'list', 'standalone'],
  );
  assert.equal(hubOf(projected, 'album'), 'friend');
  assert.equal(hubOf(projected, 'track'), 'list');
  assert.equal(hubOf(projected, 'standalone-track'), 'standalone');
});

test('riders of mixed sizes are packed into a disc without touching', () => {
  const gap = 2;
  const hub = node('hub', 'playlist');
  const tracks = Array.from({ length: 300 }, (_, i) => node(`t${i}`));
  const artists = Array.from({ length: 12 }, (_, i) => node(`a${i}`, 'artist'));
  const links = [
    ...tracks.map((t) => link('hub', t.id)),
    ...artists.flatMap((a, i) => [
      link(tracks[i].id, a.id, 'performed_by'),
      link(tracks[i + 20].id, a.id, 'performed_by'),
    ]),
  ];
  const riders = [...artists, ...tracks];
  planClusters([hub, ...riders], links, radiusOf, gap);

  for (const rider of riders) {
    const reach = Math.hypot(rider.slotX!, rider.slotY!);
    assert.equal(rider.hub, hub);
    assert.ok(reach >= hub.radius + rider.radius, `${rider.id} sits on the hub`);
    assert.ok(reach + rider.radius <= hub.discRadius! + 1e-9, `${rider.id} leaves the disc`);
  }
  for (let i = 0; i < riders.length; i += 1)
    for (let j = i + 1; j < riders.length; j += 1) {
      const apart = Math.hypot(
        riders[i].slotX! - riders[j].slotX!,
        riders[i].slotY! - riders[j].slotY!,
      );
      assert.ok(
        apart >= riders[i].radius + riders[j].radius,
        `${riders[i].id} and ${riders[j].id} overlap`,
      );
    }
});

test('seeding places every node and leaves placed ones where they are', () => {
  const nodes = [node('p1', 'playlist'), node('p2', 'playlist'), node('own'), node('other')];
  nodes[0].x = 100;
  nodes[0].y = -50;
  const links = [link('p1', 'own'), link('p2', 'other'), link('p1', 'other')];
  const plan = planClusters(nodes, links, radiusOf, 2);
  seedPositions(plan, radiusOf);

  assert.deepEqual([nodes[0].x, nodes[0].y], [100, -50]);
  for (const n of nodes) assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y), `${n.id} placed`);
  assert.equal(nodes[2].x, 100 + nodes[2].slotX!, 'a rider starts in its slot');
});

test('a plan made in two steps, as for a worker, matches the one made in one go', async () => {
  const make = () => {
    const nodes = [
      node('me', 'user'),
      node('mix', 'playlist'),
      node('album', 'album'),
      node('artist', 'artist'),
      ...Array.from({ length: 12 }, (_, i) => node(`t${i}`)),
    ];
    nodes[1].profileUri = 'me';
    const links = [
      link('me', 'mix', 'owns'),
      link('album', 'artist', 'made_by'),
      ...Array.from({ length: 12 }, (_, i) => link(i % 3 ? 'mix' : 'album', `t${i}`)),
      link('t0', 'artist', 'performed_by'),
      link('t1', 'missing'),
    ];
    return { nodes, links };
  };
  const sync = make();
  const one = planClusters(sync.nodes, sync.links, radiusOf, 4);
  const split = make();
  const known = new Map(split.nodes.map((n) => [n.id, n]));
  // A lookup that knows a node outside this pass must not pull it in.
  known.set('missing', node('missing'));
  const out = await computePlanAsync(preparePlan(split.nodes, split.links, radiusOf, 4, known));
  const two = applyPlan(split.nodes, out);
  const shape = (plan: typeof one) => ({
    core: plan.core.map((n) => n.id),
    riders: plan.riders.map((n) => [n.id, n.hub?.id, n.slotX, n.slotY]),
    springs: plan.springs.map((s) => [s.source.id, s.target.id, s.weight]),
    discs: plan.core.map((n) => [n.discRadius, n.riderCount]),
  });
  assert.deepEqual(shape(two), shape(one));
  assert.equal(split.links.at(-1)!.target, 'missing');
});
