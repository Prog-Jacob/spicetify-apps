import { t } from '../i18n';
import { useHeld } from '@shared/hooks';
import { useMemo, useState } from 'react';
import { pairReach } from '../graph/music-reach';
import { countByType } from '../graph/node-query';
import type { GraphView } from '../graph/music-graph';
import { isExpandable } from '../services/expand-node';
import { NODE_TYPE, ALL_NODE_TYPES } from '../constants';
import { socialPath, socialTree } from '../graph/follows';
import type { NodeType, GraphNode, Highlight } from '../types/graph';
import { bridgeRoute, songBridges, type SongBridge } from '../graph/song-bridges';
import { sharedMusicPaths, relatedTrackPaths } from '../graph/shared-music-paths';
import { rankMatches, sharedMusic, type FriendMatch } from '../graph/friend-matches';

const MAX_MATCHES = 10;
// Shared empties keep the map's inputs unchanged while nothing is selected.
const NONE: never[] = [];

export type MatchRow = FriendMatch & { via?: GraphNode };

type Options = {
  view: GraphView;
  rootUri: string;
  selected: GraphNode | null;
  marked: readonly string[];
  live: ReadonlySet<string>;
  visible: ReadonlySet<string>;
  visibleTypes: ReadonlySet<NodeType>;
  expanded: ReadonlySet<string>;
  bulk: boolean;
};

export const useSelectionAnalysis = ({
  view,
  rootUri,
  selected,
  marked,
  live,
  visible,
  visibleTypes,
  expanded,
  bulk,
}: Options) => {
  const [hoveredBridge, setHoveredBridge] = useState<SongBridge | null>(null);
  // Ranking and pair walks cover the whole library, so a bulk load keeps their inputs until it ends.
  const walked = useHeld(
    useMemo(() => ({ view, live, visible }), [view, live, visible]),
    bulk,
  );
  const own = selected?.uri === rootUri;
  const profile = selected?.type === NODE_TYPE.USER && !own ? selected : null;
  const markedPair =
    marked.length === 2 &&
    (!selected || marked.includes(selected.uri)) &&
    marked.every((uri) => view.graph.node(uri)?.type === NODE_TYPE.USER && visible.has(uri));
  // The selected profile is always `to`, so the map routes and In common show the same pair.
  const flip = selected?.uri === marked[0] ? 1 : 0;
  const from = markedPair ? marked[flip] : rootUri;
  const to = markedPair ? marked[1 - flip] : profile?.uri;

  const ranking = useMemo(
    () => (own ? rankMatches(walked.view.graph, rootUri, walked.live) : undefined),
    [own, walked.view, walked.live, rootUri],
  );
  const inspecting = selected?.type === NODE_TYPE.USER;
  const tree = useMemo(
    () => (inspecting ? socialTree(view.graph, rootUri, visible) : undefined),
    [inspecting, view, rootUri, visible],
  );
  const chain = useMemo(
    () => (tree && profile ? socialPath(tree, profile.uri) : NONE),
    [tree, profile],
  );
  const matches = useMemo(() => {
    if (!ranking || !tree) return undefined;
    const shown = ranking.filter(({ profile }) => visible.has(profile.uri));
    return shown.slice(0, MAX_MATCHES).map((match): MatchRow => {
      const path = socialPath(tree, match.profile.uri);
      return { ...match, via: path.length > 2 ? view.graph.node(path[1]) : undefined };
    });
  }, [ranking, tree, view, visible]);

  const pair = useMemo(
    () => (to ? pairReach(walked.view.graph, from, to, walked.live) : undefined),
    [walked.view, walked.live, from, to],
  );
  const shared = useMemo(() => (pair ? sharedMusic(pair) : NONE), [pair]);
  const bridges = useMemo(() => (pair ? songBridges(pair) : NONE), [pair]);
  const relatedTracks = useMemo(
    () =>
      selected?.type === NODE_TYPE.TRACK
        ? relatedTrackPaths(view.graph, selected, visible, visibleTypes)
        : NONE,
    [selected, view, visible, visibleTypes],
  );
  const paths = useMemo(() => {
    const { visible: shown, live: all } = walked;
    if (!to || !pair || !shown.has(from) || !shown.has(to)) return relatedTracks;
    const unfiltered = shown.size === all.size && visibleTypes.size === ALL_NODE_TYPES.length;
    return sharedMusicPaths(
      unfiltered ? pair : pairReach(walked.view.graph, from, to, shown, visibleTypes),
    );
  }, [walked, from, to, visibleTypes, pair, relatedTracks]);
  const musicPaths = useMemo(() => {
    const ends = (uris: string[]) => (to ? [from, ...uris, to] : uris);
    const bridge = hoveredBridge && bridges.includes(hoveredBridge) ? hoveredBridge : bridges[0];
    const routes = paths
      // The song bridge stands in for the single route through one shared song.
      .filter(({ type }) => !bridge || type !== NODE_TYPE.TRACK)
      .map(({ type, nodes }) => ({ type, uris: ends(nodes.map(({ uri }) => uri)) }));
    if (bridge) routes.push({ type: NODE_TYPE.TRACK, uris: ends(bridgeRoute(bridge)) });
    if (!routes.length) return NONE;
    // A credit without a map node bridges its two visible tracks.
    return routes.map(({ type, uris }) => ({ type, uris: uris.filter((uri) => visible.has(uri)) }));
  }, [paths, from, to, visible, bridges, hoveredBridge]);

  const common = useMemo(() => {
    if (!to || selected?.uri !== to) return undefined;
    const fromName = from === rootUri ? t('graph.you') : (view.graph.node(from)?.label ?? '');
    // Tracks a bridge already lists are not repeated under other shared music.
    const linked = new Set(bridges.flatMap(({ tracks }) => tracks.map(({ uri }) => uri)));
    const items = shared.filter(({ uri }) => !linked.has(uri));
    return {
      title: from === rootUri ? t('common.titleYou') : t('common.title', { name: fromName }),
      fromName,
      toName: selected.label,
      counts: countByType(shared),
      playlists: items.filter(({ type }) => type === NODE_TYPE.PLAYLIST),
      others: items.filter(({ type }) => type !== NODE_TYPE.PLAYLIST),
      bridges,
      canLoadMore: [from, to].some((uri) =>
        view.graph
          .neighbors(uri)
          .some((node) => node.type === NODE_TYPE.PLAYLIST && isExpandable(node, expanded)),
      ),
    };
  }, [to, from, rootUri, selected, shared, bridges, view, expanded]);
  const highlight = useMemo((): Highlight => {
    const ranked = (matches ?? []).map(({ profile }) => [rootUri, profile.uri]);
    return {
      routes: [
        { type: NODE_TYPE.USER, uris: chain, glow: false },
        ...ranked.map((uris) => ({ type: NODE_TYPE.USER, uris, glow: true })),
        ...musicPaths.map((path) => ({ ...path, glow: true })),
      ],
      // The ranked profiles are drawn, not lit.
      lit: new Set([
        ...chain,
        ...musicPaths.flatMap(({ uris }) => uris),
        ...shared.map(({ uri }) => uri),
      ]),
    };
  }, [chain, matches, musicPaths, shared, rootUri]);

  const analysis = { chain, relatedTracks, common, matches, hoverBridge: setHoveredBridge };
  return { analysis, musicPaths, highlight };
};

export type SelectionAnalysis = ReturnType<typeof useSelectionAnalysis>['analysis'];
export type CommonMusic = NonNullable<SelectionAnalysis['common']>;
