import { EDGE_TYPE, NODE_TYPE } from '../constants';
import type { MusicGraph } from '../graph/music-graph';
import { SPOTIFY_URI, firstImageUrl, parseUserId, spotifyImageUrl } from '@shared/lib';
import {
  gql,
  getProfile,
  paginate,
  getPlaylist,
  isRateLimited,
  resolveUriMetadata,
} from '@shared/api';
import type { LibraryTrackItem, PlaylistItemDetail, SpotifyImage } from '@shared/types';
import { collectAlbumArtwork, collectArtistArtwork } from './graphql-enrichment';

const READS_AT_ONCE = 6;
const RETRY_MS = 60_000;
const MISSING_IMAGE_TTL_MS = 15 * 60_000;
export type ArtworkRequest = boolean | 'busy';
type Found = (uri: string, url: string) => void;

/** Only start work for currently visible nodes. The next repaint fills a freed request slot. */
export class ArtworkFinder {
  private readonly active = new Set<string>();
  private readonly retryAfter = new Map<string, number>();
  private closed = false;
  private resumeTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly graph: MusicGraph,
    private readonly images: Map<string, string>,
    private readonly onFound: Found,
    private readonly onSettled: () => void,
  ) {}

  private found: Found = (uri, url) => {
    if (!this.closed) this.onFound(uri, url);
  };

  want(uri: string): ArtworkRequest {
    if (this.active.size >= READS_AT_ONCE || this.resumeTimer !== undefined) return 'busy';
    if (this.closed || this.images.has(uri) || this.active.has(uri) || !this.ready(uri))
      return false;
    const node = this.graph.node(uri);
    if (!node) return false;
    if (node.type === NODE_TYPE.TRACK) {
      let album = node.credits?.album;
      const lists: string[] = [];
      for (const edge of this.graph.edgesOf(uri)) {
        if (edge.type === EDGE_TYPE.ON_ALBUM && edge.source === uri) album = edge.target;
        if (edge.type === EDGE_TYPE.CONTAINS && edge.target === uri) lists.push(edge.source);
      }
      if (album) {
        const cover = this.images.get(album);
        if (cover) {
          this.found(uri, cover);
          return true;
        }
        if (this.active.has(album)) return false;
        if (this.ready(album)) return this.readAlbum(album, uri);
      }
      if (lists.some((list) => this.active.has(list))) return false;
      const list = lists.find((key) => this.ready(key));
      if (list) return this.readPlaylist(list);
    }
    if (node.type === NODE_TYPE.ALBUM) return this.readAlbum(uri);
    if (node.type === NODE_TYPE.PLAYLIST) return this.readPlaylist(uri);
    if (node.type === NODE_TYPE.ARTIST)
      return this.start(uri, async () => {
        const portrait = 'fetchExtractedColorAndImageForArtistEntity';
        const raw =
          this.graph.degree(uri) <= 1 && Spicetify.GraphQL.Definitions[portrait]
            ? await gql(portrait, { uri })
            : await gql('queryArtistOverview', { uri, locale: '' });
        if (isRateLimited(raw)) throw new Error('Spotify rate limit', { cause: 429 });
        collectArtistArtwork(raw, uri, (key, url) => {
          if (this.graph.node(key)) this.found(key, url);
        });
      });
    if (node.type === NODE_TYPE.USER)
      return this.start(uri, async () => {
        const profile = await getProfile(parseUserId(uri));
        const url = spotifyImageUrl(profile?.image_url);
        if (url) this.found(uri, url);
      });
    return this.start(uri, async () => {
      const query = 'fetchExtractedColorAndImageForTrackEntity';
      if (Spicetify.GraphQL.Definitions[query]) {
        const raw = await gql<{
          data?: { trackUnion?: { albumOfTrack?: { coverArt?: { sources?: SpotifyImage[] } } } };
        }>(query, { uri });
        if (isRateLimited(raw)) throw new Error('Spotify rate limit', { cause: 429 });
        const url = firstImageUrl(raw?.data?.trackUnion?.albumOfTrack?.coverArt?.sources);
        if (url) return this.found(uri, url);
      }
      const meta = (await resolveUriMetadata([uri])).get(uri);
      if (meta?.imageUrl) this.found(uri, meta.imageUrl);
    });
  }

  private ready(uri: string): boolean {
    return !this.retryAfter.has(uri) || this.retryAfter.get(uri)! <= Date.now();
  }

  private readAlbum(album: string, track?: string): boolean {
    return this.start(album, async () => {
      const query = 'fetchExtractedColorAndImageForAlbumEntity';
      const raw = Spicetify.GraphQL.Definitions[query]
        ? await gql(query, { uri: album })
        : await gql('getAlbum', { uri: album, locale: '', offset: 0, limit: 1 });
      if (isRateLimited(raw)) throw new Error('Spotify rate limit', { cause: 429 });
      const url = collectAlbumArtwork(raw, album, this.found);
      if (!url) return;
      if (track) this.found(track, url);
      for (const edge of this.graph.edgesOf(album)) {
        if (edge.type === EDGE_TYPE.ON_ALBUM && edge.target === album) this.found(edge.source, url);
      }
    });
  }

  private readPlaylist(uri: string): boolean {
    return this.start(uri, async () => {
      const items: (LibraryTrackItem | PlaylistItemDetail)[] =
        uri === SPOTIFY_URI.LIKED_SONGS
          ? await paginate<LibraryTrackItem>((p) => Spicetify.Platform.LibraryAPI.getTracks(p), {
              context: 'LibraryAPI.getTracks',
            })
          : ((await getPlaylist(uri, { reportRateLimit: true }))?.contents?.items ?? []);
      let first: string | undefined;
      for (const item of items) {
        const cover = firstImageUrl(item.album?.images);
        if (!cover) continue;
        first ??= cover;
        this.found(item.uri, cover);
        if (item.album?.uri) this.found(item.album.uri, cover);
      }
      if (first) this.found(uri, first);
    });
  }

  private start(uri: string, load: () => Promise<void>): boolean {
    this.active.add(uri);
    // Avoid re-reading an entire playlist for each track it did not cover.
    this.retryAfter.set(uri, Infinity);
    void load()
      .then(
        () => {
          if (!this.images.has(uri)) this.retryAfter.set(uri, Date.now() + MISSING_IMAGE_TTL_MS);
        },
        (error: unknown) => {
          this.retryAfter.set(uri, Date.now() + RETRY_MS);
          if (!this.closed && this.resumeTimer === undefined && isRateLimited(error)) {
            this.resumeTimer = setTimeout(() => {
              this.resumeTimer = undefined;
              this.onSettled();
            }, RETRY_MS);
          }
        },
      )
      .finally(() => {
        this.active.delete(uri);
        if (!this.closed) this.onSettled();
      });
    return true;
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.resumeTimer);
  }
}
