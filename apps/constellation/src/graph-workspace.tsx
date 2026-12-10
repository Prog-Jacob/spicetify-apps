import { t } from './i18n';
import { debounced } from '@shared/lib';
import { EmptyState } from '@ui/components';
import ViewTab from './components/view-tab';
import NodesTab from './components/nodes-tab';
import Inspector from './components/inspector';
import { NODE_TYPE } from './constants';
import type { GraphNode } from './types/graph';
import { usePhysics } from './hooks/use-physics';
import { useReducedMotion, usePersistentState } from '@shared/hooks';
import GraphGuide from './components/graph-guide';
import PhysicsTab from './components/physics-tab';
import { neighborTypes } from './graph/node-query';
import { canExpand } from './services/expand-node';
import { bridgeRoute, songBridges } from './graph/song-bridges';
import { relatedTrackPaths, sharedMusicPaths } from './graph/shared-music-paths';
import { friendMatches, musicProfiles, sharedItems } from './graph/friend-matches';
import { profilePinGroups, type PinGroup } from './graph/profile-pins';
import { socialPath, socialTree } from './graph/social-path';
import { FOLLOWING_RETRY_MS } from './services/deep-web';
import { saveCachedLibrary } from './services/graph-cache';
import ControlDock from './components/control-dock';
import { useGraphView } from './hooks/use-graph-view';
import SelectionBar from './components/selection-bar';
import NodeSearchBox from './components/node-search-box';
import { useGraphLenses } from './hooks/use-graph-lenses';
import { useGraphActions } from './hooks/use-graph-actions';
import { useGraphControls } from './hooks/use-graph-controls';
import type { LibraryGraph } from './services/library-crawler';
import GraphNavControls from './components/graph-nav-controls';
import { useGraphSelection } from './hooks/use-graph-selection';
import type { GraphExplorer } from './hooks/use-graph-explorer';
import React, { useId, useRef, useMemo, useEffect, useCallback } from 'react';
import GraphExportToolbar from './components/graph-export-toolbar';
import GraphView, { type GraphViewHandle } from './components/graph-view';

const ARTWORK_SAVE_MS = 5000;
const MAX_FRIEND_MATCHES = 10;
// Routes drawn for the playlists that share the most songs; more would only tangle the map.
const MAX_BRIDGE_ROUTES = 6;
// What sits on top of the canvas: the dock on the left, toolbars along the top and the bottom.
const GUIDE_INSETS = { left: 312, top: 56, right: 12, bottom: 64 };

type Props = { explorer: GraphExplorer; library: LibraryGraph };

const GraphWorkspace = ({ explorer, library }: Props) => {
  const { revision, expand, expandingUri, expandAll, deepWeb, pins, pinNode, unpinNode, hidden } =
    explorer;
  const { graph, rootUri, images, expanded } = library;

  const [dockCollapsed, setDockCollapsed] = usePersistentState('dockCollapsed', false);
  const searchId = useId();
  const controls = useGraphControls(explorer);
  const { lenses: lensFlags, resetFilters } = controls;
  const physics = usePhysics();
  const reducedMotion = useReducedMotion();
  const view = useGraphView(graph, revision);
  const selection = useGraphSelection(view);
  const { select, focusUri, focus, clearFocus, toggleMark, pathMode, togglePathMode } = selection;
  const lenses = useGraphLenses({
    view,
    rootUri,
    hidden,
    seeds: explorer.seeds,
    keptUris: explorer.anchors,
    visibleTypes: controls.visibleTypes,
    since: controls.since,
    colorByCluster: lensFlags.colorByCluster,
    showCollaborations: lensFlags.showCollaborations,
    connectedOnly: lensFlags.connectedOnly,
    focusUri,
    markedUris: selection.anchors,
    pathMode,
    pathDetour: selection.pathDetour,
  });
  // a removed node stays selected, so Undo brings its inspector back
  const selected =
    selection.selected && lenses.liveSet.has(selection.selected.uri) ? selection.selected : null;
  const profileSelected = selected?.type === NODE_TYPE.USER && selected.uri !== rootUri;
  const profileTree = useMemo(
    () => (profileSelected ? socialTree(view.graph, rootUri, lenses.visibleUris) : null),
    [profileSelected, view, rootUri, lenses.visibleUris],
  );
  const profilePath = useMemo(
    () => (profileTree && selected ? socialPath(profileTree, selected.uri) : []),
    [profileTree, selected],
  );
  const profileBranch = useMemo(
    () => profilePath.flatMap((uri) => view.graph.node(uri) ?? []),
    [profilePath, view],
  );
  // Everyone in the graph is compared, not only direct contacts: that is where the deeper
  // relationships show, through playlists of people found further out.
  const rankedFriends = useMemo(
    () =>
      lensFlags.strongFriends
        ? friendMatches(
            view.graph,
            rootUri,
            lenses.liveSet,
            musicProfiles(view.graph, rootUri, lenses.liveSet),
          )
        : [],
    [lensFlags.strongFriends, view, rootUri, lenses.liveSet],
  );
  const followTree = useMemo(
    () => (lensFlags.strongFriends ? socialTree(view.graph, rootUri, lenses.visibleUris) : null),
    [lensFlags.strongFriends, view, rootUri, lenses.visibleUris],
  );
  const visibleMatches = useMemo(
    () =>
      rankedFriends
        .filter(({ profile }) => lenses.visibleUris.has(profile.uri))
        .slice(0, MAX_FRIEND_MATCHES)
        .map((match) => {
          const path = followTree ? socialPath(followTree, match.profile.uri) : [];
          // Two steps is a direct contact; further out, the first contact on the way is named.
          const via = path.length > 2 ? view.graph.node(path[1]) : undefined;
          return { ...match, items: sharedItems(view.graph, match), via };
        }),
    [rankedFriends, lenses.visibleUris, followTree, view],
  );
  const markedPair =
    selection.anchors.length === 2 &&
    (!selected || selection.anchors.includes(selected.uri)) &&
    selection.anchors.every(
      (uri) => view.graph.node(uri)?.type === NODE_TYPE.USER && lenses.visibleUris.has(uri),
    );
  const compareFrom = markedPair ? selection.anchors[0] : rootUri;
  const compareTo = markedPair ? selection.anchors[1] : profileSelected ? selected?.uri : undefined;
  const selectedMatch = useMemo(() => {
    if (!compareTo) return undefined;
    const ranked =
      compareFrom === rootUri
        ? rankedFriends.find(({ profile }) => profile.uri === compareTo)
        : undefined;
    return ranked ?? friendMatches(view.graph, compareFrom, lenses.liveSet, [compareTo])[0];
  }, [compareFrom, compareTo, rootUri, rankedFriends, view, lenses.liveSet]);
  const bridges = useMemo(
    () =>
      selectedMatch
        ? songBridges(
            view.graph,
            compareFrom,
            selectedMatch.profile.uri,
            selectedMatch.shared,
            lenses.liveSet,
          )
        : [],
    [selectedMatch, view, compareFrom, lenses.liveSet],
  );
  const typePaths = useMemo(
    () =>
      selectedMatch
        ? sharedMusicPaths(
            view.graph,
            compareFrom,
            selectedMatch.profile.uri,
            selectedMatch.shared,
            lenses.visibleUris,
            controls.visibleTypes,
          )
        : selected?.type === NODE_TYPE.TRACK
          ? relatedTrackPaths(view.graph, selected, lenses.visibleUris, controls.visibleTypes)
          : [],
    [selectedMatch, selected, view, compareFrom, lenses.visibleUris, controls.visibleTypes],
  );
  // The song bridges take the place of the single example route through one song.
  const musicPaths = useMemo(
    () => (bridges.length ? typePaths.filter(({ type }) => type !== NODE_TYPE.TRACK) : typePaths),
    [bridges, typePaths],
  );
  const musicPathUris = useMemo(() => {
    // A credit without a map node bridges its two visible tracks. The inspector retains its name.
    const paths = musicPaths.map(({ type, nodes }) => ({
      type,
      uris: nodes.filter((node) => lenses.visibleUris.has(node.uri)).map((node) => node.uri),
    }));
    if (!selectedMatch) return paths;
    for (const bridge of bridges.slice(0, MAX_BRIDGE_ROUTES)) {
      const route = bridgeRoute(compareFrom, selectedMatch.profile.uri, bridge);
      paths.push({
        type: NODE_TYPE.TRACK,
        uris: route.filter((uri) => lenses.visibleUris.has(uri)),
      });
    }
    return paths;
  }, [musicPaths, bridges, selectedMatch, compareFrom, lenses.visibleUris]);
  const common = useMemo(() => {
    if (!compareTo || selected?.uri !== compareTo) return undefined;
    const other = compareFrom === rootUri ? undefined : view.graph.node(compareFrom);
    return {
      withLabel: other ? t('common.title', { name: other.label }) : t('common.titleYou'),
      counts: selectedMatch?.counts,
      items: selectedMatch ? sharedItems(view.graph, selectedMatch) : [],
      bridges,
    };
  }, [compareTo, compareFrom, rootUri, selected?.uri, selectedMatch, bridges, view]);
  const friendHighlight = useMemo(
    () => ({
      profiles: new Set(visibleMatches.map(({ profile }) => profile.uri)),
      music: new Set(selectedMatch?.shared),
    }),
    [visibleMatches, selectedMatch],
  );
  const startDeepWeb = useCallback(() => void deepWeb(hidden), [deepWeb, hidden]);

  const lastScan = useRef<{ library: LibraryGraph; retryAt: number } | null>(null);
  const { cancelExpandAll, expandProgress, crawlPhase } = explorer;
  const scanKind = expandProgress?.kind;
  const retryAt = library.followingScan?.rateLimited
    ? library.followingScan.checkedAt + FOLLOWING_RETRY_MS
    : 0;
  useEffect(() => {
    if (!lensFlags.loadFollowConnections) {
      lastScan.current = null;
      if (scanKind === 'following') cancelExpandAll();
      return;
    }
    if (
      scanKind ||
      crawlPhase ||
      (lastScan.current?.library === library && lastScan.current.retryAt === retryAt)
    )
      return;
    const run = () => {
      lastScan.current = { library, retryAt };
      void deepWeb(hidden, 'following');
    };
    const delay = retryAt - Date.now();
    if (delay <= 0) run();
    else {
      const timer = setTimeout(run, delay);
      return () => clearTimeout(timer);
    }
  }, [
    lensFlags.loadFollowConnections,
    library,
    hidden,
    deepWeb,
    cancelExpandAll,
    scanKind,
    crawlPhase,
    retryAt,
  ]);

  const viewRef = useRef<GraphViewHandle>(null);
  const pendingMatchFocus = useRef<string | null>(null);
  const hintId = useId();
  const groups = useMemo(
    () => profilePinGroups(view.graph, rootUri, library.followingUris, library.followerUris),
    [view, rootUri, library.followingUris, library.followerUris],
  );
  const guides = useMemo(
    () => ({
      goTo: (label: string, group: PinGroup) =>
        t('graph.goToGroup', { label, group: t(`pins.${group}`) }),
      goToSelf: t('graph.goToSelf'),
      groups,
      hiddenGroups: explorer.hiddenPinGroups,
      insets: dockCollapsed ? { ...GUIDE_INSETS, left: 12 } : GUIDE_INSETS,
    }),
    [groups, explorer.hiddenPinGroups, dockCollapsed],
  );
  // Pictures found while browsing belong in the cache, or every session would fetch them again.
  // They arrive by the hundred, and a save writes the whole library, so it waits for a lull.
  const artworkSaver = useMemo(() => debounced(saveCachedLibrary, ARTWORK_SAVE_MS), []);
  const lastArtworkSave = useRef(0);
  const keepArtwork = useCallback(() => {
    artworkSaver.schedule(library);
    if (Date.now() - lastArtworkSave.current >= 4 * ARTWORK_SAVE_MS) {
      lastArtworkSave.current = Date.now();
      artworkSaver.flush();
    }
  }, [artworkSaver, library]);
  useEffect(() => artworkSaver.flush, [artworkSaver]);

  const center = useCallback((uri: string) => viewRef.current?.focusNode(uri), []);
  const fitMatch = useCallback(
    (uri: string) => {
      if (musicPathUris.length)
        viewRef.current?.fitNodes(new Set(musicPathUris.flatMap((path) => path.uris)));
      else center(uri);
    },
    [center, musicPathUris],
  );

  const focusOnMatch = useCallback(
    (node: GraphNode) => {
      if (selected?.uri === node.uri) fitMatch(node.uri);
      else {
        pendingMatchFocus.current = node.uri;
        select(node);
      }
    },
    [fitMatch, select, selected?.uri],
  );

  useEffect(() => {
    if (!selected || pendingMatchFocus.current !== selected.uri) return;
    pendingMatchFocus.current = null;
    fitMatch(selected.uri);
  }, [fitMatch, selected]);

  const focusOn = useCallback(
    (node: GraphNode) => {
      select(node);
      center(node.uri);
    },
    [select, center],
  );

  const focusNeighborhood = useCallback(
    (node: GraphNode) => {
      focus(node.uri);
      center(node.uri);
    },
    [focus, center],
  );

  const toggleNodeMark = useCallback(
    (node: GraphNode) => {
      toggleMark(node.uri);
      const [first] = selection.anchors;
      if (
        node.type === NODE_TYPE.USER &&
        selection.anchors.length === 1 &&
        first !== node.uri &&
        graph.node(first)?.type === NODE_TYPE.USER
      )
        select(node);
    },
    [toggleMark, selection.anchors, graph, select],
  );
  const unpin = useCallback((node: GraphNode) => unpinNode(node.uri), [unpinNode]);
  const closeInspector = useCallback(() => select(null), [select]);

  const { undoable, remove, removeOne, restoreOne, undoRemove, exportData, exportImage } =
    useGraphActions({
      graph,
      liveSet: lenses.liveSet,
      viewRef,
      removeEntities: explorer.removeEntities,
      restoreEntities: explorer.restoreEntities,
    });

  const filtersActive = controls.filtersActive || focusUri !== null || pathMode;

  const clearEveryFilter = useCallback(() => {
    resetFilters();
    clearFocus();
    if (pathMode) togglePathMode();
  }, [resetFilters, clearFocus, pathMode, togglePathMode]);

  const visibleCount = lenses.visibleNodes.length;
  const removeTypes = useMemo(
    () => [...neighborTypes(graph, selection.anchors)],
    [graph, selection.anchors],
  );
  const removed = useMemo(
    () => hidden.flatMap((uri) => view.graph.node(uri) ?? []),
    [hidden, view],
  );

  return (
    <>
      <div className="relative min-w-0 flex-1 [--dock-w:18rem]">
        <GraphView
          ref={viewRef}
          graph={graph}
          images={images}
          revision={revision}
          visibleUris={lenses.visibleUris}
          nodeColor={lenses.nodeColor}
          tintGroups={!lensFlags.colorByCluster}
          rootUri={rootUri}
          guides={guides}
          onArtworkFound={keepArtwork}
          extraLinks={lenses.extraLinks}
          sizeByDegree={lensFlags.sizeByDegree}
          physics={physics.params}
          frozen={physics.frozen}
          marked={selection.marked}
          selectedUri={selected?.uri}
          socialPath={profilePath}
          musicPaths={musicPathUris}
          friendHighlight={friendHighlight}
          expanded={expanded}
          expandingUri={expandingUri}
          pins={pins}
          reducedMotion={reducedMotion}
          aria-label={t('a11y.canvas', { nodes: visibleCount, links: graph.linkCount })}
          aria-describedby={hintId}
          onSelect={select}
          onToggleMark={toggleNodeMark}
          onBackgroundClick={selection.clearAll}
          onExpand={expand}
          onPin={pinNode}
        />
        <p id={hintId} className="sr-only">
          {t('guide.keyboard')}
        </p>

        {/* Selection happens on a canvas, which announces nothing on its own. */}
        <span className="sr-only" aria-live="polite">
          {selected &&
            t('a11y.selected', {
              label: selected.label,
              type: t(`type.${selected.type}`),
              count: graph.degree(selected.uri),
            })}
        </span>

        {visibleCount === 0 && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <EmptyState
              title={t('filters.noneVisibleTitle')}
              subtitle={t('filters.noneVisible')}
              className="pointer-events-auto"
              action={{ label: t('filters.reset'), onClick: clearEveryFilter }}
            />
          </div>
        )}

        <div className="constellation-controls animate-fade-in-up pointer-events-none absolute inset-x-3 bottom-14 top-3 z-10 grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)] items-start gap-2">
          <div
            id={searchId}
            hidden={dockCollapsed}
            className="pointer-events-auto relative z-10 w-full max-w-[var(--dock-w)]"
          >
            <NodeSearchBox nodes={lenses.visibleNodes} onPick={focusOn} />
          </div>
          <div className="pointer-events-auto justify-self-end">
            <GraphExportToolbar onExportImage={exportImage} onExportData={exportData} />
          </div>
          <div
            className={`flex min-h-0 max-w-[var(--dock-w)] flex-col [&>*]:pointer-events-auto ${dockCollapsed ? 'order-first w-fit self-start' : 'col-span-full w-full self-stretch'}`}
          >
            <ControlDock
              collapsed={dockCollapsed}
              onCollapse={setDockCollapsed}
              searchId={searchId}
              nodeCount={graph.size}
              linkCount={graph.linkCount}
              progress={explorer.expandProgress}
              onCancelExpandAll={explorer.cancelExpandAll}
              view={
                <ViewTab
                  visibleTypes={controls.visibleTypes}
                  onToggleType={controls.toggleType}
                  lenses={lensFlags}
                  onToggleLens={controls.toggleLens}
                  hiddenPinGroups={explorer.hiddenPinGroups}
                  onTogglePinGroup={explorer.togglePinGroup}
                  followingScan={library.followingScan}
                  friendMatches={visibleMatches}
                  onSelectFriend={focusOnMatch}
                  timeBounds={lenses.timeBounds}
                  since={lenses.effectiveSince}
                  onSinceChange={controls.setSince}
                  visibleNodes={lenses.visibleNodes}
                  expanded={expanded}
                  pinnedCount={Object.keys(pins).length}
                  filtersActive={filtersActive}
                  refreshing={explorer.crawlPhase !== null}
                  sweeping={explorer.expandProgress !== null}
                  onResetFilters={clearEveryFilter}
                  onExpandAll={expandAll}
                  onDeepWeb={startDeepWeb}
                  onReleasePins={explorer.releaseAllPins}
                  onReload={explorer.reload}
                />
              }
              physics={
                <PhysicsTab
                  params={physics.params}
                  frozen={physics.frozen}
                  isDefault={physics.isDefault}
                  onChange={physics.setParam}
                  onToggleFrozen={physics.toggleFrozen}
                  onReset={physics.reset}
                />
              }
              nodes={
                <NodesTab
                  nodes={lenses.liveNodes}
                  rootUri={rootUri}
                  removed={removed}
                  adding={explorer.adding}
                  onAdd={explorer.addEntity}
                  onAdded={focusOn}
                  onRemove={removeOne}
                  onRestore={restoreOne}
                  onSelect={focusOn}
                />
              }
            />
          </div>
        </div>

        <div className="animate-fade-in-up absolute bottom-4 start-3 z-30">
          <GraphGuide />
        </div>

        <div className="animate-fade-in-up absolute bottom-4 end-3 z-10">
          <GraphNavControls
            onZoomIn={() => viewRef.current?.zoomBy(1.4)}
            onZoomOut={() => viewRef.current?.zoomBy(1 / 1.4)}
            onFit={() => viewRef.current?.fitView()}
          />
        </div>

        {(selection.marked.size > 0 || undoable.length > 0) && (
          <div
            className={`pointer-events-none absolute inset-x-3 bottom-4 z-10 flex justify-center [&>*]:pointer-events-auto md:end-32 ${dockCollapsed ? '' : 'md:start-[calc(var(--dock-w)+1.5rem)]'}`}
          >
            <SelectionBar
              count={selection.marked.size}
              undoCount={undoable.length}
              pathMode={pathMode}
              onTogglePath={togglePathMode}
              detour={selection.pathDetour}
              onDetourChange={selection.setPathDetour}
              removeTypes={removeTypes}
              onRemove={(keep) => {
                remove(selection.anchors, keep);
                selection.clearMarks();
              }}
              onUndo={undoRemove}
              onClear={selection.clearMarks}
            />
          </div>
        )}
      </div>

      {selected && (
        <Inspector
          node={selected}
          view={view}
          image={images.get(selected.uri)}
          socialPath={profileBranch}
          musicPaths={musicPaths}
          showMusicPaths={musicPaths.length > 0 || (Boolean(selectedMatch) && !bridges.length)}
          common={common}
          expandable={canExpand(selected) && !expanded.has(selected.uri)}
          expanding={expandingUri === selected.uri}
          focused={focusUri === selected.uri}
          pinned={selected.uri in pins}
          marked={selection.marked.has(selected.uri)}
          removable={selected.uri !== rootUri}
          onExpand={expand}
          onFocus={focusNeighborhood}
          onSelect={focusOn}
          onToggleMark={toggleNodeMark}
          onClearFocus={clearFocus}
          onUnpin={unpin}
          onRemove={removeOne}
          onClose={closeInspector}
        />
      )}
    </>
  );
};

export default GraphWorkspace;
