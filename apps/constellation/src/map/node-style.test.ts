import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPOTIFY_URI } from '@shared/lib';
import { monogram, labelRtl, shortLabel } from './node-style';

test('monogram falls back to "?" when a label has no letter or digit to take', () => {
  assert.equal(monogram('▶ Late Night', 'p'), 'L');
  assert.equal(monogram('  ', 'p'), '?');
  assert.equal(monogram('4 Non Blondes', 'p'), '4');
  assert.equal(monogram('الأغاني المحببة', SPOTIFY_URI.LIKED_SONGS), '\u2665\uFE0E');
});

test('labelRtl reads the direction from the first letter', () => {
  assert.equal(labelRtl('2 أغنية'), true);
  assert.equal(labelRtl('Everything In Its Right Place'), false);
});

test('shortLabel truncates to fit, counting by code point so emoji never split', () => {
  assert.equal(shortLabel('Radiohead'), 'Radiohead');
  const long = shortLabel('An Extremely Long Playlist Name That Runs On');
  assert.ok(long.length <= 22 && long.endsWith('…'));
  const emoji = shortLabel('🎧'.repeat(30));
  assert.ok(
    [...emoji].slice(0, -1).every((c) => c === '🎧'),
    'no half-emoji at the cut',
  );
});
