import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MusicGraph } from './music-graph';
import { everyUri, testGraph } from './test-graph';
import { subgraph, toSnapshot, fromSnapshot } from './graph-snapshot';

const node = (uri: string) => ({ uri, type: 'artist', label: uri }) as const;

const uris = (nodes: { uri: string }[]) => nodes.map((n) => n.uri).sort();

test('nodes dedupe by URI, first write wins', () => {
  const g = new MusicGraph();
  g.addNode(node('a'));
  g.addNode({ ...node('a'), label: 'second' });
  assert.equal(g.size, 1);
  assert.equal(g.nodes()[0].label, 'a');
});

test('a node without a string label is labelled by its URI, including from a snapshot', () => {
  const g = new MusicGraph();
  g.addNode({ uri: 'p', type: 'playlist', label: undefined as unknown as string });
  assert.equal(g.node('p')?.label, 'p');

  const restored = fromSnapshot({
    nodes: [{ ...node('q'), label: null as never }],
    links: [],
  });
  assert.equal(restored.node('q')?.label, 'q');
});

test('edges dedupe in either direction; self or dangling edges are refused', () => {
  const g = testGraph({}, ['a made_by b', 'b made_by a', 'a made_by a']);
  g.addEdge('a', 'ghost', 'made_by');
  assert.equal(g.links().length, 1);
});

test('adjacency is undirected and deduped; unknown URIs read as empty', () => {
  const g = testGraph({}, ['u saved x', 'y saved u', 'u made_by x']);
  assert.deepEqual(uris(g.neighbors('u')), ['x', 'y']);
  assert.equal(g.degree('u'), 2);
  assert.equal(g.degree('nobody'), 0);
});

test('a snapshot round-trips through the same guarded writes', () => {
  const g = testGraph({ user: ['a', 'b'] }, ['a follows b', 'b follows a']);
  assert.deepEqual(fromSnapshot(toSnapshot(g, everyUri(g))), g);
});

test('a subgraph sheds the edges of the nodes it leaves out', () => {
  const sub = subgraph(testGraph({}, ['a saved b', 'b saved c']), new Set(['a', 'b']));
  assert.deepEqual(uris(sub.nodes()), ['a', 'b']);
  assert.equal(sub.links().length, 1);
});

test('a follow back makes one mutual edge, and removing it keeps other links between the pair', () => {
  const g = testGraph({ user: ['a', 'b'] }, ['a follows b', 'b follows a', 'a saved b']);
  assert.equal(g.edge('b', 'a', 'follows')?.reciprocal, true);
  g.removeEdge('b', 'a', 'follows');
  assert.equal(g.links().length, 1);
  assert.deepEqual(uris(g.neighbors('a')), ['b']);
  g.removeEdge('a', 'b', 'saved');
  assert.deepEqual(g.neighbors('a'), []);
});
