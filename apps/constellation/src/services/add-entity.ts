import { t } from '../i18n';
import { expandNode } from './expand-node';
import { NODE_TYPE, EDGE_TYPE } from '../constants';
import { ingestArtists, rememberImage } from './ingest';
import type { NodeType, GraphNode } from '../types/graph';
import type { LibraryGraph, LibraryContents } from './library';
import { SPOTIFY_URI, ValidationError, parseSpotifyRef } from '@shared/lib';
import { urisOf, type ProfileReads, attachUserPlaylists } from './profile-reads';
import { resolveUriMetadata, getProfile, getFollowing, getFollowers } from '@shared/api';

// Tracks are deliberately absent. A track has no expander (pulling one in would make every one
// of the thousands of track nodes expandable, and an Expand-all sweep would explode the graph),
// so a pasted track link could only ever land as a disconnected dot.
const ADDABLE: NodeType[] = [NODE_TYPE.USER, NODE_TYPE.ARTIST, NODE_TYPE.ALBUM, NODE_TYPE.PLAYLIST];

type AddOptions = { signal?: AbortSignal; reads?: ProfileReads };

const addUser = async (
  library: LibraryContents,
  id: string,
  { signal, reads }: AddOptions,
): Promise<GraphNode> => {
  const { graph, images } = library;
  const profile = await getProfile(id).catch(() => {
    throw new ValidationError(t('add.userFailed'));
  });
  signal?.throwIfAborted();

  const uri = `${SPOTIFY_URI.USER}${id}`;
  const label = profile?.name || id;
  graph.addNode({ uri, type: NODE_TYPE.USER, label });
  rememberImage(images, uri, profile?.image_url);

  const [playlists, following, followers] = await Promise.all([
    attachUserPlaylists(library, uri, signal),
    getFollowing(id).catch(() => null),
    getFollowers(id).catch(() => null),
  ]);
  signal?.throwIfAborted();
  reads?.set(uri, { playlists, following: urisOf(following), followers: urisOf(followers) });

  // Without this a re-added friend lands as a lone dot, even one you follow each other with.
  for (const person of following ?? [])
    if (person.uri?.startsWith(SPOTIFY_URI.USER)) graph.addEdge(uri, person.uri, EDGE_TYPE.FOLLOWS);
  for (const person of followers ?? [])
    if (person.uri?.startsWith(SPOTIFY_URI.USER)) graph.addEdge(person.uri, uri, EDGE_TYPE.FOLLOWS);

  const followedArtists = (following ?? []).flatMap(({ uri: artist, name, image_url: image }) =>
    artist?.startsWith(SPOTIFY_URI.ARTIST) ? [{ uri: artist, name: name ?? artist, image }] : [],
  );
  ingestArtists(library, uri, EDGE_TYPE.SAVED, followedArtists);

  return { uri, type: NODE_TYPE.USER, label };
};

/** Adds a pasted entity as a root, then expands its immediate subgraph the way double-click does. */
export const addExternalEntity = async (
  library: Pick<LibraryGraph, 'graph' | 'images' | 'expanded'>,
  input: string,
  options: AddOptions = {},
): Promise<GraphNode> => {
  const ref = parseSpotifyRef(input, ADDABLE);
  if (!ref) throw new ValidationError(t('add.invalid'));
  const type = ref.type as NodeType;
  if (type === NODE_TYPE.USER) return addUser(library, ref.id, options);
  const { graph, images, expanded } = library;

  const meta = (await resolveUriMetadata([ref.uri])).get(ref.uri);
  const node: GraphNode = { uri: ref.uri, type, label: meta?.name || ref.id };
  graph.addNode(node);
  rememberImage(images, ref.uri, meta?.imageUrl);
  await expandNode(library, node, options.signal);
  expanded.add(node.uri);
  return node;
};
