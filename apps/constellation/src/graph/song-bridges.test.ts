import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MusicGraph } from './music-graph';
import { bridgeRoute, songBridges } from './song-bridges';
import type { NodeType } from '../types/graph';

const add = (graph: MusicGraph, type: NodeType, ...uris: string[]) => {
  for (const uri of uris) graph.addNode({ uri, type, label: uri });
};

const live = (graph: MusicGraph) => new Set(graph.nodes().map(({ uri }) => uri));

const library = () => {
  const graph = new MusicGraph();
  add(graph, 'user', 'me', 'them');
  add(graph, 'playlist', 'chill', 'party', 'lofi', 'both');
  add(graph, 'track', 'a', 'b', 'c', 'd');
  graph.addEdge('me', 'chill', 'owns');
  graph.addEdge('me', 'party', 'owns');
  graph.addEdge('them', 'lofi', 'owns');
  graph.addEdge('me', 'both', 'owns');
  graph.addEdge('them', 'both', 'owns');
  for (const song of ['a', 'b']) graph.addEdge('chill', song, 'contains');
  graph.addEdge('party', 'c', 'contains');
  for (const song of ['a', 'b', 'c']) graph.addEdge('lofi', song, 'contains');
  graph.addEdge('both', 'd', 'contains');
  return graph;
};

test('pairs each of my playlists with each of theirs through the songs both contain', () => {
  const graph = library();
  const bridges = songBridges(graph, 'me', 'them', ['a', 'b', 'c', 'd', 'both'], live(graph));
  assert.deepEqual(
    bridges.map(({ mine, theirs, tracks }) => [mine.uri, theirs.uri, tracks.map(({ uri }) => uri)]),
    [
      ['chill', 'lofi', ['a', 'b']],
      ['party', 'lofi', ['c']],
    ],
    'most songs first; a playlist both have is a shared playlist, not a bridge',
  );
  assert.deepEqual(bridgeRoute('me', 'them', bridges[0]), ['me', 'chill', 'a', 'lofi', 'them']);
});

test('only counts songs that are shared, and leaves out what was removed from the graph', () => {
  const graph = library();
  const shown = live(graph);
  shown.delete('a');
  const bridges = songBridges(graph, 'me', 'them', ['a', 'b'], shown);
  assert.deepEqual(
    bridges.map(({ tracks }) => tracks.map(({ uri }) => uri)),
    [['b']],
  );
  assert.deepEqual(songBridges(graph, 'me', 'nobody', ['a'], live(graph)), []);
});
