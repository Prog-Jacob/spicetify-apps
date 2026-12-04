import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NodeType } from '../types/graph';
import { MusicGraph } from './music-graph';
import { ingestPlaylistTracks } from '../services/ingest';
import { fromSnapshot, toSnapshot } from './graph-snapshot';
import { relatedTrackPaths, sharedMusicPaths } from './shared-music-paths';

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

test('two different songs connect through saved credits without adding nodes to the layout', () => {
  const g = new MusicGraph();
  for (const [type, uris] of Object.entries({
    user: ['me', 'friend'],
    playlist: ['mine', 'theirs'],
  }))
    for (const uri of uris) g.addNode({ type: type as NodeType, uri, label: uri });
  g.addEdge('me', 'mine', 'owns');
  g.addEdge('friend', 'theirs', 'owns');
  const album = { uri: 'spotify:album:a', name: 'Shared record' },
    artist = { uri: 'spotify:artist:x', name: 'Shared performer' };
  const songs = ['spotify:track:one', 'spotify:track:two'];
  for (const [i, p] of ['mine', 'theirs'].entries())
    ingestPlaylistTracks(g, p, [{ uri: songs[i], name: songs[i], album, artists: [artist] }]);
  const restored = fromSnapshot(toSnapshot(g));
  const shown = new Set(restored.nodes().map((n) => n.uri));
  const paths = sharedMusicPaths(restored, 'me', 'friend', [artist.uri, album.uri], shown);
  assert.deepEqual(
    paths.map((p) => [p.type, ...p.nodes.map((n) => n.label)]),
    [
      ['artist', 'me', 'mine', songs[0], artist.name, songs[1], 'theirs', 'friend'],
      ['album', 'me', 'mine', songs[0], album.name, songs[1], 'theirs', 'friend'],
    ],
  );
  assert.equal(restored.size, 6);
  assert.deepEqual(
    relatedTrackPaths(
      restored,
      restored.node(songs[0])!,
      shown,
      new Set(['artist', 'album', 'track']),
    ).map((p) => p.nodes.map((n) => n.label)),
    [
      [songs[0], artist.name, songs[1]],
      [songs[0], album.name, songs[1]],
    ],
  );
  assert.deepEqual(
    sharedMusicPaths(restored, 'me', 'friend', [album.uri], shown, new Set(['track', 'playlist'])),
    [],
  );
  restored.addNode({ uri: album.uri, type: 'album', label: album.name });
  assert.deepEqual(sharedMusicPaths(restored, 'me', 'friend', [album.uri], shown), []);
  shown.add(album.uri);
  assert.equal(
    sharedMusicPaths(restored, 'me', 'friend', [album.uri], shown)[0].nodes[3].uri,
    album.uri,
  );
  shown.delete(songs[1]);
  assert.deepEqual(sharedMusicPaths(restored, 'me', 'friend', [artist.uri], shown), []);
});

test('a shared track does not mask a different track by the same performer', () => {
  const g = new MusicGraph();
  for (const [type, uris] of Object.entries({
    user: ['me', 'them'],
    track: ['common', 'different'],
    artist: ['artist'],
  }))
    for (const uri of uris) g.addNode({ type: type as NodeType, uri, label: uri });
  g.addEdge('me', 'common', 'saved');
  g.addEdge('them', 'common', 'saved');
  g.addEdge('them', 'different', 'saved');
  g.addEdge('common', 'artist', 'performed_by');
  g.addEdge('different', 'artist', 'performed_by');
  assert.deepEqual(
    sharedMusicPaths(
      g,
      'me',
      'them',
      ['artist'],
      new Set(g.nodes().map((n) => n.uri)),
    )[0].nodes.map((n) => n.uri),
    ['me', 'common', 'artist', 'different', 'them'],
  );
});
