import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pairReach } from './music-reach';
import { ALL_NODE_TYPES } from '../constants';
import type { MusicGraph } from './music-graph';
import { everyUri, testGraph } from './test-graph';
import { ingestPlaylistTracks } from '../services/ingest';
import { bridgeRoute, songBridges } from './song-bridges';
import { sharedMusicPaths, relatedTrackPaths } from './shared-music-paths';

const ANY = new Set(ALL_NODE_TYPES);
const routes = (graph: MusicGraph, shown = everyUri(graph), types = ANY) =>
  sharedMusicPaths(pairReach(graph, 'me', 'friend', shown, types)).map(({ type, nodes }) =>
    [type, ...nodes.map(({ label }) => label)].join(' '),
  );

test('routes pass each visible item once; a playlist both have ends no song bridge', () => {
  const graph = testGraph(
    {
      user: ['me', 'friend'],
      playlist: ['mine', 'theirs', 'both'],
      track: ['song', 'other', 'tune'],
      album: ['album'],
    },
    [
      'me follows friend',
      'me owns mine',
      'me owns both',
      'friend owns theirs',
      'friend owns both',
      'friend saved album',
      'theirs contains tune',
      'mine contains song',
      'mine contains other',
      'theirs contains song',
      'both contains song',
      'song performed_by artist',
      'tune performed_by artist',
      'other on_album album',
    ],
  );
  const shown = everyUri(graph);
  assert.deepEqual(routes(graph, shown), [
    'playlist both',
    'track mine song theirs',
    'album mine other album',
    'artist mine song artist tune theirs',
  ]);
  const bridges = songBridges(pairReach(graph, 'me', 'friend', shown));
  assert.deepEqual(bridges.map(bridgeRoute), [['mine', 'song', 'theirs']]);
  shown.delete('mine');
  assert.deepEqual(routes(graph, shown), ['playlist both']);
});

test('routes do not depend on the order links were loaded in', () => {
  const nodes = { user: ['me', 'friend'], playlist: ['m1', 'm2', 't1', 't2'], track: ['a', 'b'] };
  const owned = ['me owns m1', 'me owns m2', 'friend owns t1', 'friend owns t2'];
  const songs = [
    'm1 contains a',
    'm2 contains a',
    'm2 contains b',
    't1 contains a',
    't1 contains b',
    't2 contains a',
  ];
  const links = [...owned, ...songs];
  assert.deepEqual(routes(testGraph(nodes, links)), ['track m1 a t1']);
  assert.deepEqual(routes(testGraph(nodes, links.reverse())), ['track m1 a t1']);
});

test('songs connect through named credits that have no node on the map', () => {
  const graph = testGraph({ user: ['me', 'friend'], playlist: ['mine', 'theirs'] }, [
    'me owns mine',
    'friend owns theirs',
  ]);
  const library = { graph, images: new Map() };
  const album = { uri: 'spotify:album:a', name: 'Record' };
  const artists = [
    { uri: 'spotify:artist:x', name: 'Performer' },
    { uri: 'spotify:artist:a', name: '' },
  ];
  ingestPlaylistTracks(library, 'mine', [{ uri: 'spotify:track:1', name: 'One', album, artists }]);
  ingestPlaylistTracks(library, 'theirs', [
    { uri: 'spotify:track:2', name: 'Two', album, artists },
  ]);
  assert.equal(graph.size, 6, 'credits add no nodes to the map');
  assert.deepEqual(routes(graph), [
    'album mine One Record Two theirs',
    'artist mine One Performer Two theirs',
  ]);
  const related = relatedTrackPaths(graph, graph.node('spotify:track:1')!, everyUri(graph), ANY);
  assert.deepEqual(
    related.map(({ nodes }) => nodes.map(({ label }) => label).join(' ')),
    ['One Record Two', 'One Performer Two'],
  );
  assert.deepEqual(routes(graph, undefined, new Set(['user', 'playlist', 'track'])), []);
});
