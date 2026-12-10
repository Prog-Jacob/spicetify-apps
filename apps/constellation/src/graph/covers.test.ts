import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import assert from 'node:assert/strict';
import type { GlLayer } from './gl-layer';
import { CoverAtlas } from './covers';
import { coverUrl, loadCoverImage, watchArtwork } from '../services/artwork-image';

test('a missing thumbnail falls back to the original address once', async () => {
  let instance!: { src: string; onload: () => void; onerror: () => void };
  Object.assign(globalThis, {
    Image: class {
      src = '';
      onload = () => {};
      onerror = () => {};
      constructor() {
        instance = this;
      }
    },
  });
  const original = 'https://i.scdn.co/image/ab67616d0000b273abc';
  const small = coverUrl(original, 'small');
  let successes = 0;
  loadCoverImage(small, original, (image) => {
    if (image) successes++;
  });
  await nextTurn();
  assert.equal(instance.src, 'https://i.scdn.co/image/ab67616d00004851abc');
  instance.onerror();
  await nextTurn();
  assert.equal(instance.src, original);
  instance.onload();
  await nextTurn();
  assert.equal(successes, 1);
});

test('holds decoded pictures until their upload and drains them across frames', async () => {
  const pending: Array<() => void> = [];
  Object.assign(globalThis, {
    Image: class {
      naturalWidth = 64;
      naturalHeight = 64;
      onload = () => {};
      set src(_url: string) {
        pending.push(() => this.onload());
      }
    },
    document: {
      createElement: () => ({ getContext: () => ({ canvas: {}, drawImage: () => {} }) }),
    },
  });
  let writes = 0;
  const atlas = new CoverAtlas(
    {
      atlasSide: 32,
      writeCover: () => {
        writes++;
      },
    } as unknown as GlLayer,
    () => {},
  );
  const urls = Array.from({ length: 400 }, (_, i) => `cover-${i}`);
  for (const url of urls) {
    atlas.request(url);
    await nextTurn();
    pending.shift()?.();
  }
  while (pending.length) pending.shift()!();
  await nextTurn();
  while (atlas.flush().length) {
    await nextTurn();
    while (pending.length) pending.shift()!();
    await nextTurn();
  }
  assert.equal(writes, urls.length);
  assert.ok(urls.every((url) => atlas.cellOf(url) >= 0));
  atlas.close();
});

test('pins and the map share a pending cover and a removed pin ignores its result', async () => {
  let loads = 0;
  let finish!: () => void;
  Object.assign(globalThis, {
    Image: class {
      onload = () => {};
      set src(_url: string) {
        loads++;
        finish = () => this.onload();
      }
    },
  });
  const url = 'shared-cover';
  const picture = new Promise((resolve) => loadCoverImage(url, url, resolve));
  let shown = false;
  const cancel = watchArtwork(url, 'small', () => {
    shown = true;
  });
  cancel();
  await nextTurn();
  assert.equal(loads, 1);
  finish();
  assert.ok(await picture);
  assert.equal(shown, false);
});
