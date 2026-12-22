import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArtistOverview, parseAlbumTracks } from './graphql-enrichment';

test('parseArtistOverview reads related artists and flattens nested discography releases', () => {
  const enrichment = parseArtistOverview({
    data: {
      artistUnion: {
        relatedContent: {
          relatedArtists: {
            items: [
              {
                uri: 'spotify:artist:r1',
                profile: { name: 'Related One' },
                visuals: { avatarImage: { sources: [{ url: 'spotify:image:r1' }] } },
              },
              { profile: { name: 'no uri' } }, // dropped
            ],
          },
        },
        discography: {
          albums: {
            items: [
              { releases: { items: [{ uri: 'spotify:album:a1', name: 'Album One' }] } },
              { releases: { items: [{ uri: 'spotify:album:a2', name: 'Album Two' }] } },
            ],
          },
        },
      },
    },
  });
  assert.deepEqual(enrichment.related, [
    { uri: 'spotify:artist:r1', name: 'Related One', image: 'https://i.scdn.co/image/r1' },
  ]);
  assert.deepEqual(
    enrichment.albums.map((a) => a.uri),
    ['spotify:album:a1', 'spotify:album:a2'],
  );
});

test('parseAlbumTracks reads per-track artists from the tracksV2 shape', () => {
  const { tracks } = parseAlbumTracks({
    data: {
      albumUnion: {
        tracksV2: {
          items: [
            {
              track: {
                uri: 'spotify:track:t1',
                name: 'Song',
                artists: { items: [{ uri: 'spotify:artist:a1', profile: { name: 'Artist' } }] },
              },
            },
            { track: { name: 'no uri' } }, // dropped
          ],
        },
      },
    },
  });
  assert.equal(tracks[0].uri, 'spotify:track:t1');
  assert.deepEqual(
    tracks[0].artists.map((a) => a.uri),
    ['spotify:artist:a1'],
  );
});

test('an unexpected payload yields empty lists rather than throwing', () => {
  const empty = { related: [], albums: [], avatar: undefined };
  assert.deepEqual(parseArtistOverview({}), empty);
  assert.deepEqual(parseArtistOverview({ data: { artistUnion: {} } }), empty);
  assert.deepEqual(parseAlbumTracks({}), { tracks: [], cover: undefined });
});
