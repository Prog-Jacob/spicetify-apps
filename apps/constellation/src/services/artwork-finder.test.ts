import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testGraph } from '../graph/test-graph';
import { ArtworkFinder } from './artwork-finder';
import { setImmediate as nextTurn } from 'node:timers/promises';

test('tracks borrow their album cover, once it is found too; other nodes ask oEmbed once', async () => {
  const graph = testGraph(
    {
      album: ['spotify:album:a', 'spotify:album:b'],
      track: ['spotify:track:t', 'spotify:track:u'],
      artist: ['spotify:artist:x'],
      user: ['spotify:user:u'],
    },
    ['spotify:track:t on_album spotify:album:a', 'spotify:track:u on_album spotify:album:b'],
  );
  const get = async () => ({ thumbnail_url: 'https://i.scdn.co/image/x' });
  Object.assign(globalThis, { Spicetify: { Platform: {}, CosmosAsync: { get } } });
  const images = new Map([['spotify:album:a', 'https://i.scdn.co/image/a']]);
  const found: string[][] = [];
  const finder = new ArtworkFinder(graph, images, (uris) => found.push(uris));

  for (const uri of [
    'spotify:track:t',
    'spotify:track:u',
    'spotify:user:u',
    'spotify:artist:x',
    'spotify:artist:x',
    'spotify:album:b',
  ])
    finder.want(uri);
  await nextTurn();
  assert.equal(images.get('spotify:track:t'), 'https://i.scdn.co/image/a');
  assert.equal(images.get('spotify:track:u'), 'https://i.scdn.co/image/x');
  assert.deepEqual(found, [
    ['spotify:track:t'],
    ['spotify:artist:x'],
    ['spotify:album:b', 'spotify:track:u'],
  ]);
});
