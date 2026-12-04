import type { GraphEdge, GraphNode, NodeType } from '../types/graph';
import { MATCH_TYPES } from './friend-matches';
import type { MusicGraph } from './music-graph';

export type SharedMusicPath = { type: (typeof MATCH_TYPES)[number]; nodes: GraphNode[] };

const leadsToMusic = ({ type }: Readonly<GraphEdge>, from: NodeType) => {
  switch (from) {
    case 'user':
      return type === 'owns' || type === 'saved';
    case 'playlist':
      return type === 'contains';
    case 'track':
      return type === 'performed_by' || type === 'on_album';
    case 'album':
      return type === 'made_by';
    default:
      return false;
  }
};

function routesFrom(
  graph: MusicGraph,
  profile: string,
  shown: ReadonlySet<string>,
  shared: ReadonlySet<string>,
  types: ReadonlySet<NodeType>,
) {
  const parent = new Map<string, string | null>([[profile, null]]);
  // Keep alternative last hops: the first route on each side may go through the very same song.
  const ends = new Map<string, Set<string>>();
  const credits = new Map<string, GraphNode>();
  const queue = [profile];
  for (const uri of queue) {
    const node = graph.node(uri)!;
    const visit = (target: string, type: NodeType, label?: string) => {
      if (!types.has(type)) return;
      const real = graph.node(target);
      if (real && !shown.has(target)) return;
      if (shared.has(target)) {
        let sources = ends.get(target);
        if (!sources) {
          sources = new Set();
          ends.set(target, sources);
        }
        sources.add(uri);
        if (!real && (!credits.has(target) || label))
          credits.set(target, { uri: target, type, label: label ?? '' });
      }
      if (real && !parent.has(target)) {
        parent.set(target, uri);
        queue.push(target);
      }
    };
    for (const edge of graph.edgesOf(uri)) {
      if (edge.source !== uri || !leadsToMusic(edge, node.type)) continue;
      const target = graph.node(edge.target);
      if (target && target.type !== 'user') visit(target.uri, target.type);
    }
    if (node.type === 'track' && node.credits) {
      const { album, artists, labels } = node.credits;
      if (album) visit(album, 'album', labels?.[album]);
      for (const artist of artists) visit(artist, 'artist', labels?.[artist]);
    }
  }
  return { parent, ends, credits };
}

function prefixes(routes: ReturnType<typeof routesFrom>, item: string): string[][] {
  const paths: string[][] = [];
  for (const source of routes.ends.get(item) ?? []) {
    const path = [source];
    for (let p = routes.parent.get(source); p != null; p = routes.parent.get(p)) path.push(p);
    paths.push(path);
  }
  // Breadth-first traversal already puts the shortest last hops first.
  return paths;
}

export function sharedMusicPaths(
  graph: MusicGraph,
  rootUri: string,
  friendUri: string,
  shared: readonly string[],
  shown: ReadonlySet<string>,
  types: ReadonlySet<NodeType> = new Set(MATCH_TYPES),
): SharedMusicPath[] {
  if (!shown.has(rootUri) || !shown.has(friendUri) || !shared.length) return [];
  const wanted = new Set(shared);
  const own = routesFrom(graph, rootUri, shown, wanted, types);
  const friend = routesFrom(graph, friendUri, shown, wanted, types);
  const best = new Map<NodeType, SharedMusicPath>();
  for (const item of wanted) {
    if (!own.ends.has(item) || !friend.ends.has(item)) continue;
    const ownCredit = own.credits.get(item);
    const credit =
      graph.node(item) ?? (ownCredit?.label ? ownCredit : (friend.credits.get(item) ?? ownCredit))!;
    const type = credit.type;
    if (type === 'user') continue;
    let limit = best.get(type)?.nodes.length ?? Infinity;
    if (limit === 3) continue;
    const left = prefixes(own, item);
    const right = prefixes(friend, item);
    // If all routes from the friend use this playlist, a route through it on both sides is a loop.
    const unavoidable = right[0].filter((id) => right.every((path) => path.includes(id)));
    for (const a of left) {
      if (a.length + right[0].length + 1 >= limit) break;
      if (unavoidable.some((id) => a.includes(id))) continue;
      for (const b of right) {
        const length = a.length + b.length + 1;
        if (length >= limit) break;
        if (a.some((id) => b.includes(id))) continue;
        const nodes = [...a].reverse().map((id) => graph.node(id)!);
        nodes.push(credit, ...b.map((id) => graph.node(id)!));
        best.set(type, { type, nodes });
        limit = length;
        break;
      }
    }
  }
  return MATCH_TYPES.flatMap((type) => best.get(type) ?? []);
}

// For a selected song, show one visible example for each kind of connection. Only this
// selection needs these bridges; linking every pair of songs would change the layout.
export function relatedTrackPaths(
  graph: MusicGraph,
  track: GraphNode,
  shown: ReadonlySet<string>,
  types: ReadonlySet<NodeType>,
): SharedMusicPath[] {
  if (track.type !== 'track' || !shown.has(track.uri)) return [];
  const properties = new Map<string, GraphNode>();
  const add = (uri: string, type: NodeType, label?: string) => {
    const node = graph.node(uri);
    if (types.has(type) && (!node || shown.has(uri)))
      properties.set(uri, node ?? { uri, type, label: label ?? '' });
  };
  if (track.credits?.album)
    add(track.credits.album, 'album', track.credits.labels?.[track.credits.album]);
  for (const uri of track.credits?.artists ?? []) add(uri, 'artist', track.credits?.labels?.[uri]);
  for (const e of graph.edgesOf(track.uri)) {
    if (e.type === 'contains' && e.target === track.uri) add(e.source, 'playlist');
    if (e.type === 'on_album' && e.source === track.uri) add(e.target, 'album');
    if (e.type === 'performed_by' && e.source === track.uri) add(e.target, 'artist');
  }
  const matches = new Map<NodeType, SharedMusicPath>();
  const kinds = new Set([...properties.values()].map((item) => item.type));
  const match = (property: string, uri: string) => {
    const via = properties.get(property),
      other = graph.node(uri);
    if (
      !via ||
      via.type === 'user' ||
      matches.has(via.type) ||
      other?.type !== 'track' ||
      uri === track.uri ||
      !shown.has(uri)
    )
      return;
    matches.set(via.type, { type: via.type, nodes: [track, via, other] });
  };
  for (const property of properties.values()) {
    if (matches.has(property.type)) continue;
    for (const edge of graph.edgesOf(property.uri)) {
      if (edge.type === 'contains') match(property.uri, edge.target);
      else if (edge.type === 'on_album' || edge.type === 'performed_by')
        match(property.uri, edge.source);
      if (matches.has(property.type)) break;
    }
  }
  const missingCredit = () =>
    (kinds.has('album') && !matches.has('album')) ||
    (kinds.has('artist') && !matches.has('artist'));
  if (missingCredit()) {
    for (const uri of shown) {
      const credit = graph.node(uri)?.credits;
      if (!credit) continue;
      if (credit.album && !matches.has('album')) match(credit.album, uri);
      if (!matches.has('artist')) for (const id of credit.artists) match(id, uri);
      if (!missingCredit()) break;
    }
  }
  return MATCH_TYPES.flatMap((type) => matches.get(type) ?? []);
}
