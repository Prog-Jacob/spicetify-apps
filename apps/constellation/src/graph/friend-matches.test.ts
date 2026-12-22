import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pairReach } from './music-reach';
import { everyUri, testGraph } from './test-graph';
import { rankMatches, sharedMusic } from './friend-matches';

test('ranks profiles by kind; songs in a playlist both have do not count again', () => {
  const graph = testGraph(
    {
      user: ['me', 'listener', 'curator', 'silent'],
      playlist: ['mine', 'theirs', 'followed'],
      track: ['song', 'other'],
      artist: ['artist'],
    },
    [
      'me owns mine',
      'me owns followed',
      'listener owns theirs',
      'curator owns followed',
      'listener follows silent',
      'mine contains song',
      'mine contains other',
      'theirs contains song',
      'theirs contains other',
      'followed contains song',
      'song performed_by artist',
    ],
  );
  const all = everyUri(graph);
  const ranked = rankMatches(graph, 'me', all).map(({ profile, counts }) => [
    profile.uri,
    Object.fromEntries(counts),
  ]);
  assert.deepEqual(ranked, [
    ['curator', { playlist: 1 }],
    ['listener', { track: 2, artist: 1 }],
  ]);
  const shared = sharedMusic(pairReach(graph, 'me', 'listener', all)).map(({ uri }) => uri);
  assert.deepEqual(shared, ['other', 'song', 'artist']);
});
