import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPlaylist } from './playlist';

const read = (answer: () => Promise<unknown>) => {
  const Platform = { PlaylistAPI: { getPlaylist: answer } };
  Object.assign(globalThis, { Spicetify: { Platform } });
  return getPlaylist('spotify:playlist:1');
};

test('a playlist Spotify cannot read fails, in every way it says so', async (t) => {
  await assert.rejects(read(async () => ({ error: 'refused' })));
  await assert.rejects(read(async () => ({ metadata: {}, contents: {} })));

  t.mock.timers.enable({ apis: ['setTimeout'] });
  const silent = read(() => new Promise(() => {}));
  t.mock.timers.tick(60_000);
  await assert.rejects(silent, /no answer/);
});
