import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MusicGraph } from './music-graph';
import { friendMatches, musicProfiles, sharedItems } from './friend-matches';
import { directFriends } from './social-path';
import { fromSnapshot, toSnapshot } from './graph-snapshot';
import { ingestPlaylistTracks } from '../services/ingest';
import type { NodeType } from '../types/graph';

const add = (graph: MusicGraph, type: NodeType, ...uris: string[]) => {
  for (const uri of uris) graph.addNode({ uri, type, label: uri });
};

const live = (graph: MusicGraph) => new Set(graph.nodes().map(({ uri }) => uri));

test('only direct followers and followed profiles are friend targets', () => {
  const graph = new MusicGraph();
  add(graph, 'user', 'me', 'followed', 'follower', 'second-hop', 'disconnected');
  add(graph, 'artist', 'artist');
  graph.addEdge('me', 'followed', 'follows');
  graph.addEdge('follower', 'me', 'follows');
  graph.addEdge('followed', 'second-hop', 'follows');
  graph.addEdge('me', 'artist', 'follows');
  assert.deepEqual(directFriends(graph, 'me'), ['followed', 'follower']);
});

test('ranks distinct songs, artists, albums and playlists shared with direct friends', () => {
  const graph = new MusicGraph();
  add(graph, 'user', 'me', 'strong', 'weak', 'indirect');
  add(graph, 'playlist', 'shared-list', 'others-list', 'mine-list');
  add(graph, 'track', 'shared-song', 'own-song', 'different-song');
  add(graph, 'artist', 'same-artist');
  add(graph, 'album', 'same-album');
  graph.addEdge('me', 'strong', 'follows');
  graph.addEdge('weak', 'me', 'follows');
  graph.addEdge('strong', 'indirect', 'follows');
  graph.addEdge('me', 'shared-list', 'owns');
  graph.addEdge('me', 'mine-list', 'owns');
  graph.addEdge('strong', 'shared-list', 'owns');
  graph.addEdge('strong', 'others-list', 'owns');
  graph.addEdge('indirect', 'shared-list', 'owns');
  graph.addEdge('weak', 'same-artist', 'saved');
  graph.addEdge('shared-list', 'shared-song', 'contains');
  graph.addEdge('others-list', 'shared-song', 'contains');
  graph.addEdge('mine-list', 'own-song', 'contains');
  graph.addEdge('others-list', 'different-song', 'contains');
  for (const song of ['own-song', 'different-song']) {
    graph.addEdge(song, 'same-artist', 'performed_by');
    graph.addEdge(song, 'same-album', 'on_album');
  }

  const matches = friendMatches(graph, 'me', live(graph));
  assert.deepEqual(
    matches.map(({ profile }) => profile.uri),
    ['strong', 'weak'],
  );
  assert.deepEqual(matches[0].counts, { track: 1, artist: 1, album: 1, playlist: 1 });
  assert.deepEqual(matches[1].counts, { track: 0, artist: 1, album: 0, playlist: 0 });
  assert.deepEqual(
    new Set(matches[0].shared),
    new Set(['shared-song', 'same-artist', 'same-album', 'shared-list']),
  );
  const filtered = live(graph);
  filtered.delete('strong');
  filtered.delete('same-artist');
  assert.deepEqual(friendMatches(graph, 'me', filtered), []);
});

test('uses saved credits for different playlist tracks without creating extra graph nodes', () => {
  const graph = new MusicGraph();
  const artist = { name: 'Artist', uri: 'spotify:artist:one' };
  const album = { name: 'Album', uri: 'spotify:album:one' };
  add(graph, 'user', 'me', 'friend');
  add(graph, 'playlist', 'mine', 'theirs');
  graph.addEdge('me', 'friend', 'follows');
  graph.addEdge('me', 'mine', 'owns');
  graph.addEdge('friend', 'theirs', 'owns');
  ingestPlaylistTracks(graph, 'mine', [
    { uri: 'spotify:track:one', name: 'One', artists: [artist], album },
  ]);
  ingestPlaylistTracks(graph, 'theirs', [
    { uri: 'spotify:track:two', name: 'Two', artists: [artist], album },
  ]);
  const restored = fromSnapshot(toSnapshot(graph));
  assert.equal(restored.size, 6);
  const [match] = friendMatches(restored, 'me', live(restored));
  assert.deepEqual(match.counts, { track: 0, artist: 1, album: 1, playlist: 0 });
});

test('ranks every profile with music, also those found further out than direct contacts', () => {
  const graph = new MusicGraph();
  add(graph, 'user', 'me', 'friend', 'far', 'silent');
  add(graph, 'playlist', 'mine', 'theirs');
  add(graph, 'track', 'song');
  graph.addEdge('me', 'friend', 'follows');
  graph.addEdge('friend', 'far', 'follows');
  graph.addEdge('friend', 'silent', 'follows');
  graph.addEdge('me', 'mine', 'owns');
  graph.addEdge('far', 'theirs', 'owns');
  graph.addEdge('mine', 'song', 'contains');
  graph.addEdge('theirs', 'song', 'contains');

  const profiles = musicProfiles(graph, 'me', live(graph));
  assert.deepEqual(profiles, ['far'], 'only profiles with music of their own, never you');
  const [match] = friendMatches(graph, 'me', live(graph), profiles);
  assert.equal(match.profile.uri, 'far');
  assert.deepEqual(match.shared, ['song']);
  assert.deepEqual(friendMatches(graph, 'me', live(graph)), [], 'direct contacts by default');
});

test('lists shared items strongest kind first, naming credits that have no node', () => {
  const graph = new MusicGraph();
  add(graph, 'user', 'me', 'friend');
  add(graph, 'playlist', 'mine', 'theirs');
  graph.addEdge('me', 'friend', 'follows');
  graph.addEdge('me', 'mine', 'owns');
  graph.addEdge('friend', 'theirs', 'owns');
  const artist = { name: 'Artist', uri: 'spotify:artist:one' };
  const album = { name: 'Album', uri: 'spotify:album:one' };
  ingestPlaylistTracks(graph, 'mine', [
    { uri: 'spotify:track:one', name: 'One', artists: [artist], album },
  ]);
  ingestPlaylistTracks(graph, 'theirs', [
    { uri: 'spotify:track:one', name: 'One', artists: [artist], album },
  ]);
  graph.addEdge('friend', 'mine', 'owns');

  const [match] = friendMatches(graph, 'me', live(graph));
  assert.deepEqual(
    sharedItems(graph, match).map(({ type, label }) => [type, label]),
    [
      ['playlist', 'mine'],
      ['artist', 'Artist'],
      ['album', 'Album'],
      ['track', 'One'],
    ],
  );
});
