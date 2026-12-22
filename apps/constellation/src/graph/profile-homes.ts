import { EDGE_TYPE } from '../constants';
import { SPOTIFY_URI } from '@shared/lib';
import type { MusicGraph } from './music-graph';
import type { EdgeType, GraphEdge } from '../types/graph';

type Owners = Map<string, string>;

const claim = (owners: Owners, item: string, person?: string): void => {
  const known = owners.get(item);
  if (person && (!known || person < known)) owners.set(item, person);
};

/** Use the full library so hiding tracks or playlists cannot detach their albums. */
export const profileHomes = (
  graph: MusicGraph,
  links: readonly GraphEdge[],
): ReadonlyMap<string, string> => {
  const [saved, owned, liked, listed, credited]: Owners[] = Array.from(
    { length: 5 },
    () => new Map(),
  );
  const ofType = (wanted: EdgeType) => links.filter(({ type }) => type === wanted);
  for (const { source, target } of ofType(EDGE_TYPE.SAVED)) claim(saved, target, source);
  for (const { source, target } of ofType(EDGE_TYPE.OWNS)) claim(owned, target, source);

  // A track belongs to Liked Songs first, then to its smallest playlist.
  const lengthOf = (uri: string) => (uri === SPOTIFY_URI.LIKED_SONGS ? 0 : graph.degree(uri));
  const shorter = (a: string, b: string) =>
    lengthOf(a) < lengthOf(b) || (lengthOf(a) === lengthOf(b) && a < b);
  const playlistOf = new Map<string, string>();
  for (const { source, target } of ofType(EDGE_TYPE.CONTAINS)) {
    const known = playlistOf.get(target);
    if (owned.has(source) && (!known || shorter(source, known))) playlistOf.set(target, source);
  }
  for (const { source, target } of ofType(EDGE_TYPE.ON_ALBUM)) {
    const playlist = playlistOf.get(source) ?? '';
    if (playlist === SPOTIFY_URI.LIKED_SONGS) claim(liked, target, owned.get(playlist));
    else claim(listed, target, saved.get(source) ?? owned.get(playlist));
  }
  const homes = new Map([...listed, ...liked, ...saved]);

  // An album and its credited artists can share a profile even when only one was saved.
  for (const { source, target } of ofType(EDGE_TYPE.MADE_BY)) {
    claim(credited, target, homes.get(source));
    claim(credited, source, saved.get(target));
  }
  return new Map([...credited, ...homes]);
};
