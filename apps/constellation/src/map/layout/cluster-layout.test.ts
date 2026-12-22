import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { NodeType } from '../../types/graph';
import { renderNode, projectGraph } from '../test-nodes';
import type { RenderNode, RenderLink } from '../render-data';
import { chooseHubs, planClusters, seedPositions } from './cluster-layout';

const plan = (nodes: RenderNode[], links: RenderLink[]) =>
  planClusters(nodes, links, chooseHubs(nodes, links), 2);
const link = (source: RenderNode, target: RenderNode): RenderLink => ({
  source,
  target,
  type: 'contains',
});

const cases: {
  name: string;
  nodes: Partial<Record<NodeType, string[]>>;
  links: string[];
  hubs: Record<string, string | undefined>;
  springs?: string[];
}[] = [
  {
    name: 'a track in two playlists rides with the smaller one',
    nodes: { playlist: ['big', 'small'], track: ['a', 'b', 'shared'] },
    links: ['small contains shared', 'big contains a', 'big contains b', 'big contains shared'],
    hubs: { a: 'big', shared: 'small', big: undefined, small: undefined },
    springs: ['big-small'],
  },
  {
    name: 'an artist nobody rides with joins the bubble most of its tracks are in',
    nodes: { playlist: ['one', 'two'], track: ['t1', 't2', 't3'], artist: ['artist'] },
    links: ['one contains t1', 'one contains t2', 'two contains t3'].concat(
      ['t1', 't2', 't3'].map((t) => `${t} performed_by artist`),
    ),
    hubs: { artist: 'one', one: undefined, two: undefined },
  },
  {
    name: 'a saved album, its tracks and its artist stay inside the profile bubble',
    nodes: { user: ['me'], album: ['album'], artist: ['artist'], track: ['t1', 't2'] },
    links: ['me saved album', 'album made_by artist', 't1 on_album album', 't2 on_album album'],
    hubs: { album: 'me', artist: 'me', t1: 'me', t2: 'me', me: undefined },
    springs: [],
  },
  {
    name: 'albums of an owned playlist stay with its owner, unrelated albums keep their own bubble',
    nodes: { user: ['friend'], playlist: ['list'], album: ['album', 'solo'], track: ['t', 'u'] },
    links: ['friend owns list', 'list contains t', 't on_album album', 'u on_album solo'],
    hubs: { album: 'friend', t: 'list', u: 'solo', friend: undefined, list: undefined },
  },
];

for (const { name, nodes, links, hubs, springs } of cases)
  test(name, () => {
    const { projected, edges, hubOf } = projectGraph(nodes, links);
    const { springs: made } = plan(projected, edges);
    for (const [id, hub] of Object.entries(hubs)) assert.equal(hubOf(id), hub, id);
    if (springs)
      assert.deepEqual(
        made.map((s) => `${s.source.uri}-${s.target.uri}`),
        springs,
      );
  });

test('an album of a liked track stays with its profile, even with its tracks hidden', () => {
  const liked = 'spotify:collection:tracks';
  const { projected, hubOf } = projectGraph(
    { user: ['me', 'friend'], playlist: [liked, 'short'], album: ['album'], track: ['s'] },
    ['friend owns short', 'short contains s', `me owns ${liked}`, `${liked} contains s`].concat(
      's on_album album',
    ),
  );
  plan(
    projected.filter((n) => n.type === 'user' || n.type === 'album'),
    [],
  );
  assert.equal(hubOf('album'), 'me');
});

test('riders of mixed sizes are packed into a disc without touching', () => {
  const hub = renderNode('hub', { type: 'playlist' });
  const tracks = Array.from({ length: 300 }, (_, i) => renderNode(`t${i}`));
  const artists = Array.from({ length: 12 }, (_, i) => renderNode(`a${i}`, { type: 'artist' }));
  const riders = [...artists, ...tracks];
  const links = tracks.map((t) => link(hub, t));
  artists.forEach((a, i) => links.push(link(tracks[i], a), link(tracks[i + 20], a)));
  plan([hub, ...riders], links);
  riders.forEach((a, i) => {
    const reach = Math.hypot(a.slotX!, a.slotY!);
    assert.ok(a.hub === hub && reach >= hub.radius + a.radius, a.uri);
    assert.ok(reach + a.radius <= hub.discRadius! + 1e-9, a.uri);
    for (const b of riders.slice(i + 1))
      assert.ok(Math.hypot(a.slotX! - b.slotX!, a.slotY! - b.slotY!) >= a.radius + b.radius);
  });
});

test('seeding places every node and leaves placed ones where they are', () => {
  const [p1, p2, own, other] = [
    renderNode('p1', { type: 'playlist', x: 100, y: -50 }),
    renderNode('p2', { type: 'playlist' }),
    renderNode('own'),
    renderNode('other'),
  ];
  seedPositions(plan([p1, p2, own, other], [link(p1, own), link(p2, other), link(p1, other)]));
  assert.deepEqual([p1.x, p1.y], [100, -50]);
  assert.ok([p2, own, other].every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
  assert.equal(own.x, 100 + own.slotX!);
});
