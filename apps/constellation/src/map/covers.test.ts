import { CoverCache } from './covers';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';

const ALBUM = 'https://i.scdn.co/image/ab67616d0000b273';

test('a cover falls back to its original, waits after a failure, and makes room only once unused', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const asked: string[] = [];
  const missing = /4851|bad/;
  Object.assign(globalThis, {
    Image: class {
      src = '';
      crossOrigin = '';
      decode = async () => {
        asked.push(`${this.crossOrigin} ${this.src}`);
        if (missing.test(this.src)) throw new Error('not found');
      };
    },
    createImageBitmap: async () => ({ close: () => {} }),
  });
  const cells = new Map<string, number>();
  const changed: string[] = [];
  const cache = new CoverCache(
    { px: 16, room: 3, loadsAtOnce: 1 },
    () => {},
    (url) => changed.push(url),
  );
  const load = async (url: string) => {
    cache.use(url);
    await nextTurn();
    const cell = cache.peek(url)?.cell;
    if (cell !== undefined) cells.set(url, cell);
  };

  await load(`${ALBUM}a`);
  const small = ALBUM.replace('b273', '4851');
  assert.deepEqual(asked, [`anonymous ${small}a`, `anonymous ${ALBUM}a`]);

  await load('https://bad');
  await load('https://bad');
  assert.equal(asked.length, 3, 'a failed cover is not asked for again at once');
  mock.timers.tick(60_000);
  assert.deepEqual(changed, [`${ALBUM}a`, 'https://bad', 'https://bad']);

  await load('https://b');
  await load('https://c');
  await load('https://d');
  assert.equal(cache.peek('https://d'), undefined, 'full of covers in use');
  for (let frame = 0; frame < 100; frame += 1) {
    cache.use(`${ALBUM}a`);
    cache.use('https://b');
    cache.nextFrame();
  }
  assert.equal(cache.peek('https://c'), undefined);
  await load('https://d');
  assert.equal(cells.get('https://d'), cells.get('https://c'), 'a freed cell is used again');
  assert.equal(new Set(cells.values()).size, 3);
});
