import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NodeType } from '../types/graph';
import { MusicGraph } from './music-graph';
import { sharedMusicPaths } from './shared-music-paths';

test('shows actual music routes through visible items and excludes social shortcuts and loops', () => {
  const graph = new MusicGraph();
  const items = {
    user: ['me', 'friend'],
    playlist: ['mine', 'theirs', 'shared-list'],
    track: ['song', 'other'],
    artist: ['artist'],
    album: ['album'],
  };
  for (const [type, uris] of Object.entries(items)) {
    for (const uri of uris) graph.addNode({ uri, label: uri, type: type as NodeType });
  }
  graph.addEdge('me', 'friend', 'follows');
  graph.addEdge('me', 'mine', 'owns');
  graph.addEdge('friend', 'theirs', 'owns');
  graph.addEdge('me', 'shared-list', 'owns');
  graph.addEdge('friend', 'shared-list', 'owns');
  graph.addEdge('mine', 'song', 'contains');
  graph.addEdge('theirs', 'song', 'contains');
  graph.addEdge('mine', 'other', 'contains');
  graph.addEdge('song', 'artist', 'performed_by');
  graph.addEdge('other', 'album', 'on_album');
  graph.addEdge('friend', 'album', 'saved');

  const shown = new Set(graph.nodes().map(({ uri }) => uri));
  const check = () =>
    sharedMusicPaths(graph, 'me', 'friend', ['song', 'artist', 'shared-list', 'album'], shown).map(
      ({ type, nodes }) => [type, ...nodes.map(({ uri }) => uri)],
    );
  assert.deepEqual(check(), [
    ['track', 'me', 'mine', 'song', 'theirs', 'friend'],
    ['album', 'me', 'mine', 'other', 'album', 'friend'],
    ['playlist', 'me', 'shared-list', 'friend'],
  ]);
  shown.delete('mine');
  assert.deepEqual(check(), [['playlist', 'me', 'shared-list', 'friend']]);
});
