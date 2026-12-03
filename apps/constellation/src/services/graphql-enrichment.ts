import type { EntityRef, TrackRef } from '../types/graph';
import { firstImageUrl } from '@shared/lib';
import type { SpotifyImage } from '@shared/types';

export type AlbumEnrichment = { tracks: TrackRef[] };
export type ArtistEnrichment = { related: EntityRef[]; albums: EntityRef[] };

type ImageSources = { sources?: SpotifyImage[] };
type GqlEntity = {
  uri?: string;
  name?: string;
  profile?: { name?: string };
  coverArt?: ImageSources;
  visuals?: { avatarImage?: ImageSources | null };
};
type GqlList<T> = { items?: T[] };
type AlbumTrack = GqlEntity & { artists?: GqlList<GqlEntity> };

type ArtistOverviewResponse = {
  data?: {
    artistUnion?: GqlEntity & {
      relatedContent?: { relatedArtists?: GqlList<GqlEntity> };
      discography?: { albums?: GqlList<{ releases?: GqlList<GqlEntity> }> };
    };
  };
};

type AlbumResponse = {
  data?: {
    albumUnion?: GqlEntity & {
      tracks?: GqlList<{ track?: AlbumTrack }>;
      tracksV2?: GqlList<{ track?: AlbumTrack }>;
    };
  };
};

const items = <T>(list: GqlList<T> | undefined): T[] => list?.items ?? [];
const present = <T>(values: (T | null)[]): T[] => values.filter((v): v is T => v !== null);

type Found = (uri: string, url: string) => void;

export function collectArtistArtwork(raw: unknown, uri: string, found: Found): void {
  const artist = (raw as ArtistOverviewResponse)?.data?.artistUnion;
  const avatar = firstImageUrl(artist?.visuals?.avatarImage?.sources);
  if (avatar) found(uri, avatar);
  for (const related of items(artist?.relatedContent?.relatedArtists)) {
    const url = firstImageUrl(related?.visuals?.avatarImage?.sources);
    if (related?.uri && url) found(related.uri, url);
  }
  for (const group of items(artist?.discography?.albums)) {
    for (const release of items(group?.releases)) {
      const url = firstImageUrl(release?.coverArt?.sources);
      if (release?.uri && url) found(release.uri, url);
    }
  }
}

export function collectAlbumArtwork(raw: unknown, uri: string, found: Found): string | undefined {
  const album = (raw as AlbumResponse)?.data?.albumUnion;
  const url = firstImageUrl(album?.coverArt?.sources);
  if (!url) return;
  found(uri, url);
  for (const { track } of items(album?.tracks ?? album?.tracksV2))
    if (track?.uri) found(track.uri, url);
  return url;
}

const toRef = (entity: GqlEntity | undefined): EntityRef | null => {
  const name = entity?.name ?? entity?.profile?.name;
  return entity?.uri && name ? { uri: entity.uri, name } : null;
};

export const parseArtistOverview = (raw: unknown): ArtistEnrichment => {
  const artist = (raw as ArtistOverviewResponse)?.data?.artistUnion;
  return {
    related: present(items(artist?.relatedContent?.relatedArtists).map(toRef)),
    albums: present(
      items(artist?.discography?.albums).flatMap((entry) => items(entry.releases).map(toRef)),
    ),
  };
};

export const parseAlbumTracks = (raw: unknown): AlbumEnrichment => {
  const album = (raw as AlbumResponse)?.data?.albumUnion;
  return {
    tracks: present(
      items(album?.tracks ?? album?.tracksV2).map(({ track }) => {
        const ref = toRef(track);
        return ref ? { ...ref, artists: present(items(track?.artists).map(toRef)) } : null;
      }),
    ),
  };
};
