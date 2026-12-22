import { useHeld } from '@shared/hooks';
import { clusterColor } from '../map/node-style';
import { subgraph } from '../graph/graph-snapshot';
import type { RenderNode } from '../map/render-data';
import { useGraphPalette } from './use-graph-palette';
import { pathsBetween } from '../graph/paths-between';
import type { GraphView } from '../graph/music-graph';
import { blockCutTree } from '../graph/block-cut-tree';
import { deriveCollaborations } from '../graph/collaboration';
import { useMemo, useCallback, useDeferredValue } from 'react';
import { detectCommunities } from '../graph/community-detection';
import type { NodeType, GraphNode, GraphEdge } from '../types/graph';
import {
  adjacencyOf,
  reachableFrom,
  addedAtBounds,
  hasVisibleLinks,
  neighborhoodUris,
} from '../graph/node-query';

const NO_LINKS: GraphEdge[] = [];

const lazy = <T extends object>(make: () => T): (() => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};

const MIN_LINKS = 2;

type Options = {
  view: GraphView;
  rootUri: string;
  hidden: string[];
  seeds: string[];
  /** Subtrees kept when their owner was removed. */
  keptUris: string[];
  visibleTypes: ReadonlySet<NodeType>;
  since: number;
  colorByCluster: boolean;
  showCollaborations: boolean;
  connectedOnly: boolean;
  focusUri: string | null;
  markedUris: string[];
  pathMode: boolean;
  pathDetour: number;
  bulk: boolean;
};

/** Derivations key on the deferred `view`, so a burst of expansions recomputes once it settles. */
export const useGraphLenses = ({
  view,
  rootUri,
  hidden,
  seeds,
  keptUris,
  visibleTypes,
  since,
  colorByCluster,
  showCollaborations,
  connectedOnly,
  focusUri,
  markedUris,
  pathMode,
  pathDetour,
  bulk,
}: Options) => {
  const settled = useDeferredValue(view);
  const blocked = useMemo(() => new Set(hidden), [hidden]);
  const liveSet = useMemo(
    () => reachableFrom(settled.graph, [rootUri, ...seeds, ...keptUris], blocked),
    [settled, rootUri, seeds, keptUris, blocked],
  );

  // Built on first use: only paths, collaborations and cluster colors read the live graph.
  const live = useMemo(() => {
    const graph = lazy(() => (hidden.length ? subgraph(settled.graph, liveSet) : settled.graph));
    const clusterColors = lazy(
      () => new Map([...detectCommunities(graph())].map(([uri, id]) => [uri, clusterColor(id)])),
    );
    return { graph, clusterColors };
  }, [settled, liveSet, hidden]);

  const focusSet = useMemo(
    () => (focusUri ? neighborhoodUris(settled.graph, focusUri) : null),
    [focusUri, settled],
  );

  const blocks = useMemo(() => (pathMode ? blockCutTree(live.graph()) : null), [pathMode, live]);

  const pathSet = useMemo(
    () => (blocks ? pathsBetween(live.graph(), blocks, markedUris, pathDetour) : null),
    [blocks, markedUris, pathDetour, live],
  );

  const liveNodes = useMemo(
    () => settled.graph.nodes().filter((node) => liveSet.has(node.uri)),
    [settled, liveSet],
  );

  const timeBounds = useMemo(() => addedAtBounds(liveNodes), [liveNodes]);

  const effectiveSince = timeBounds && since > timeBounds.max ? timeBounds.min : since;
  const filterSince = useDeferredValue(effectiveSince);

  const isShown = useCallback(
    (node: GraphNode) =>
      liveSet.has(node.uri) &&
      visibleTypes.has(node.type) &&
      (!focusSet || focusSet.has(node.uri)) &&
      (!pathSet || pathSet.has(node.uri)) &&
      (!node.addedAt || node.addedAt >= filterSince),
    [liveSet, visibleTypes, focusSet, pathSet, filterSince],
  );

  const collaborations = useMemo(
    () => (showCollaborations ? deriveCollaborations(live.graph()) : NO_LINKS),
    [showCollaborations, live],
  );

  const extraNeighbors = useMemo(() => adjacencyOf(collaborations), [collaborations]);

  const visibleNodes = useMemo(() => {
    const linked = ({ uri }: GraphNode) =>
      hasVisibleLinks(settled.graph, uri, extraNeighbors.get(uri) ?? [], isShown, MIN_LINKS);
    const shown = liveNodes.filter(isShown);
    return pathSet || !connectedOnly ? shown : shown.filter(linked);
  }, [liveNodes, isShown, connectedOnly, settled, pathSet, extraNeighbors]);

  // Detection costs about 170 ms at 40k items, so a bulk job keeps the last colors until it ends.
  const colored = useHeld(live, bulk);
  const clusterColorByUri = colorByCluster ? colored.clusterColors() : null;

  const palette = useGraphPalette();
  const nodeColor = useCallback(
    (node: RenderNode) => clusterColorByUri?.get(node.uri) ?? palette.color[node.type],
    [clusterColorByUri, palette],
  );

  const visibleUris = useMemo(() => new Set(visibleNodes.map((n) => n.uri)), [visibleNodes]);
  const visibleLinks = useMemo(
    () =>
      [...settled.graph.links(), ...collaborations].filter(
        ({ source, target }) => visibleUris.has(source) && visibleUris.has(target),
      ),
    [settled, visibleUris, collaborations],
  );

  return {
    settled,
    liveSet,
    liveNodes,
    visibleNodes,
    visibleUris,
    visibleLinks,
    nodeColor,
    timeBounds,
    effectiveSince,
  };
};
