import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MusicGraph } from '../graph/music-graph';
import { ingestTrack, rememberImage, ingestPlaylistTracks } from './ingest';

test('playlist ingest keeps tracks and skips what the graph cannot model', () => {
  const g = new MusicGraph();
  g.addNode({ uri: 'spotify:playlist:p', type: 'playlist', label: 'P' });
  const items = [
    { uri: 'spotify:track:t1', name: 'One' },
    { uri: 'spotify:episode:e1', name: 'Ep' },
    { uri: 'spotify:local:x', name: 'Local' },
  ];
  ingestPlaylistTracks({ graph: g, images: new Map() }, 'spotify:playlist:p', items);
  assert.equal(g.size, 2);
  assert.deepEqual(
    g.neighbors('spotify:playlist:p').map((n) => n.uri),
    ['spotify:track:t1'],
  );
});

test('track ingest stamps addedAt and links its album and artists', () => {
  const g = new MusicGraph();
  const track = {
    type: 'track' as const,
    uri: 'spotify:track:t',
    name: 'Song',
    addedAt: '2024-01-02T00:00:00Z',
    album: { uri: 'spotify:album:a', name: 'A' },
    artists: [{ uri: 'spotify:artist:x', name: 'X' }],
  };
  ingestTrack({ graph: g, images: new Map() }, track);
  assert.equal(g.node('spotify:track:t')?.addedAt, Date.parse('2024-01-02T00:00:00Z'));
  assert.equal(g.node('spotify:album:a')?.type, 'album');
  assert.deepEqual(
    g
      .neighbors('spotify:track:t')
      .map((n) => n.uri)
      .sort(),
    ['spotify:album:a', 'spotify:artist:x'],
  );
});

test('a remembered picture is an https address, whatever form Spotify gave it in', () => {
  const images = new Map<string, string>();
  rememberImage(images, 'spotify:user:me', 'spotify:image:ab');
  assert.equal(images.get('spotify:user:me'), 'https://i.scdn.co/image/ab');
});
