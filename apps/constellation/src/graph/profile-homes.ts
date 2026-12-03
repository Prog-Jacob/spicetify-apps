import { SPOTIFY_URI } from '@shared/lib';
import type { MusicGraph } from './music-graph';

const claim = (owners: Map<string, string>, item: string, person?: string): void => {
  if (!person) return;
  const known = owners.get(item);
  if (!known || person < known) owners.set(item, person);
};

/** Use the full library so hiding tracks or playlists cannot detach their albums. */
export const profileHomes = (graph: MusicGraph): ReadonlyMap<string, string> => {
  const links = graph.links();
  const direct = new Map<string, string>();
  const playlistOwners = new Map<string, string>();
  const albumTracks = new Set<string>();
  for (const { source, target, type } of links) {
    if (type === 'on_album') albumTracks.add(source);
    if (type !== 'owns' && type !== 'saved') continue;
    if (graph.node(source)?.type !== 'user') continue;
    const item = graph.node(target)?.type;
    if (type === 'owns' && item === 'playlist') claim(playlistOwners, target, source);
    if (type === 'saved' && item && item !== 'playlist' && item !== 'user')
      claim(direct, target, source);
  }

  const trackPlaylists = new Map<string, string>();
  for (const { source, target, type } of links) {
    if (type !== 'contains' || !albumTracks.has(target) || !playlistOwners.has(source)) continue;
    const known = trackPlaylists.get(target);
    if (
      !known ||
      source === SPOTIFY_URI.LIKED_SONGS ||
      (known !== SPOTIFY_URI.LIKED_SONGS &&
        (graph.degree(source) < graph.degree(known) ||
          (graph.degree(source) === graph.degree(known) && source < known)))
    )
      trackPlaylists.set(target, source);
  }

  const liked = new Map<string, string>();
  const playlists = new Map<string, string>();
  for (const { source, target, type } of links) {
    if (type !== 'on_album') continue;
    const playlist = trackPlaylists.get(source);
    if (playlist === SPOTIFY_URI.LIKED_SONGS) claim(liked, target, playlistOwners.get(playlist));
    else claim(playlists, target, direct.get(source) ?? playlistOwners.get(playlist ?? ''));
  }

  const albumOwner = (uri: string) => direct.get(uri) ?? liked.get(uri) ?? playlists.get(uri);
  const homes = new Map(direct);
  for (const album of [...liked.keys(), ...playlists.keys()]) homes.set(album, albumOwner(album)!);

  // An album and its credited artists can share a profile even when only one was saved.
  const credits = new Map<string, string>();
  for (const { source, target, type } of links) {
    if (type !== 'made_by') continue;
    claim(credits, target, albumOwner(source));
    claim(credits, source, direct.get(target));
  }
  for (const [uri, owner] of credits) if (!homes.has(uri)) homes.set(uri, owner);
  return homes;
};
