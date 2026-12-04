import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MusicGraph } from '../graph/music-graph';
import { ArtworkFinder } from './artwork-finder';
import { collectArtistArtwork } from './graphql-enrichment';

const sources = (id: string) => ({ sources: [{ url: `spotify:image:${id}` }] });

test('loads one album cover for all connected tracks in an older graph', async () => {
  const graph = new MusicGraph();
  graph.addNode({ uri: 'album', type: 'album', label: 'Album' });
  for (const uri of ['track1', 'track2']) {
    graph.addNode({ uri, type: 'track', label: uri });
    graph.addEdge(uri, 'album', 'on_album');
  }
  let requests = 0;
  Object.assign(globalThis, {
    Spicetify: {
      GraphQL: {
        Definitions: { getAlbum: 'album' },
        Request: async () => {
          requests++;
          return { data: { albumUnion: { coverArt: sources('cover'), tracksV2: { items: [] } } } };
        },
      },
    },
  });
  const images = new Map<string, string>();
  let settle!: () => void;
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const finder = new ArtworkFinder(graph, images, (uri, url) => images.set(uri, url), settle);
  assert.equal(finder.want('track1'), true);
  assert.equal(finder.want('track2'), false);
  await settled;
  assert.equal(requests, 1);
  for (const uri of ['album', 'track1', 'track2'])
    assert.equal(images.get(uri), 'https://i.scdn.co/image/cover');
  finder.close();
});

test('an artist response supplies its portrait, related portraits and release covers', () => {
  const images = new Map<string, string>();
  collectArtistArtwork(
    {
      data: {
        artistUnion: {
          visuals: { avatarImage: sources('self') },
          relatedContent: {
            relatedArtists: {
              items: [{ uri: 'related', visuals: { avatarImage: sources('friend') } }],
            },
          },
          discography: {
            albums: {
              items: [{ releases: { items: [{ uri: 'release', coverArt: sources('art') }] } }],
            },
          },
        },
      },
    },
    'artist',
    (uri, url) => images.set(uri, url),
  );
  assert.deepEqual(
    [...images],
    [
      ['artist', 'https://i.scdn.co/image/self'],
      ['related', 'https://i.scdn.co/image/friend'],
      ['release', 'https://i.scdn.co/image/art'],
    ],
  );
});
