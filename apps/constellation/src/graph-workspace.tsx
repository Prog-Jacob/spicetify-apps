import { t } from './i18n';
import { cn } from '@shared/lib';
import { NODE_TYPE } from './constants';
import { EmptyState } from '@ui/components';
import ViewTab from './components/view-tab';
import NodesTab from './components/nodes-tab';
import Inspector from './components/inspector';
import type { GraphNode } from './types/graph';
import { profileGroups } from './graph/follows';
import { usePhysics } from './hooks/use-physics';
import PhysicsTab from './components/physics-tab';
import { neighborTypes } from './graph/node-query';
import ControlDock from './components/control-dock';
import { isExpandable } from './services/expand-node';
import SelectionBar from './components/selection-bar';
import type { LibraryGraph } from './services/library';
import NodeSearchBox from './components/node-search-box';
import { useGraphLenses } from './hooks/use-graph-lenses';
import { useGraphActions } from './hooks/use-graph-actions';
import { useDockCollapse } from './hooks/use-dock-collapse';
import { useGraphControls } from './hooks/use-graph-controls';
import GraphNavControls from './components/graph-nav-controls';
import { useLatestRef, useReducedMotion } from '@shared/hooks';
import { useGraphSelection } from './hooks/use-graph-selection';
import type { GraphExplorer } from './hooks/use-graph-explorer';
import GraphExportToolbar from './components/graph-export-toolbar';
import { useSelectionAnalysis } from './hooks/use-selection-analysis';
import GraphView, { type GraphViewHandle } from './components/graph-view';
import { useGuide, GuideCard, GuideToggle } from './components/graph-guide';
import React, { useId, useRef, useMemo, useState, useEffect, useCallback } from 'react';

type Props = { explorer: GraphExplorer; library: LibraryGraph };

const GraphWorkspace = ({ explorer, library }: Props) => {
  const { view, expand, expandingUri, pins, pinNodes, hidden } = explorer;
  const { graph, rootUri, images, expanded } = library;

  const controls = useGraphControls();
  const { lenses: lensFlags, resetFilters } = controls;
  const physics = usePhysics();
  const reducedMotion = useReducedMotion();
  const selection = useGraphSelection(view);
  const { select, focusUri, focus, clearFocus, toggleMark, pathMode, togglePathMode } = selection;
  const bulk = explorer.job === 'crawl' || explorer.job === 'sweep';
  const lenses = useGraphLenses({
    view,
    rootUri,
    hidden,
    seeds: explorer.seeds,
    keptUris: explorer.anchors,
    visibleTypes: controls.visibleTypes,
    since: controls.since,
    ...lensFlags,
    focusUri,
    markedUris: selection.anchors,
    pathMode,
    pathDetour: selection.pathDetour,
    bulk,
  });
  // a removed node stays selected, so Undo brings its inspector back
  const selected =
    selection.selected && lenses.liveSet.has(selection.selected.uri) ? selection.selected : null;
  const closeInspector = useCallback(() => select(null), [select]);
  const { rootRef, yields, openStart, collapsed, setCollapsed } = useDockCollapse(
    selected !== null,
    closeInspector,
  );
  const { analysis, musicPaths, highlight } = useSelectionAnalysis({
    view: lenses.settled,
    rootUri,
    selected,
    marked: selection.anchors,
    live: lenses.liveSet,
    visible: lenses.visibleUris,
    visibleTypes: controls.visibleTypes,
    expanded,
    bulk,
  });

  const viewRef = useRef<GraphViewHandle>(null);
  const hintId = useId();
  const guide = useGuide(yields, openStart);
  const startOpen = !collapsed || guide.open;
  const progress = explorer.sweepProgress ?? explorer.crawlPhase;
  // A field that uses Escape itself prevents the default first.
  const onEscape = useLatestRef((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !(guide.open || selected)) return;
    const target = event.target as Node;
    if (target !== document.body && !rootRef.current?.contains(target)) return;
    event.preventDefault();
    if (guide.open) guide.close();
    else closeInspector();
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => onEscape.current(event);
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onEscape]);
  const { hiddenGroups } = controls;
  const groups = useMemo(
    () => profileGroups(lenses.settled.graph, rootUri, hiddenGroups),
    [lenses.settled, rootUri, hiddenGroups],
  );

  // A pick is framed once its inspector has opened; a profile match frames its shared music.
  const [framing, setFraming] = useState<{ uri: string; music: boolean } | null>(null);
  const musicPathsRef = useLatestRef(musicPaths);
  const goTo = useCallback(
    (node: GraphNode, music = false) => {
      setFraming({ uri: node.uri, music });
      select(node);
    },
    [select],
  );
  useEffect(() => {
    if (!framing) return;
    const uris = framing.music ? musicPathsRef.current.flatMap((path) => path.uris) : [];
    if (uris.length) viewRef.current?.fitNodes(new Set(uris));
    else viewRef.current?.centerOn(framing.uri);
  }, [framing, musicPathsRef]);

  const focusNeighborhood = (node: GraphNode) => {
    focus(node.uri);
    goTo(node);
  };

  const toggleNodeMark = useCallback(
    (node: GraphNode) => {
      toggleMark(node.uri);
      const [other, ...rest] = selection.anchors;
      const isUser = (uri?: string) => !!uri && graph.node(uri)?.type === NODE_TYPE.USER;
      // Marking a second profile selects it, so the inspector shows what the two share.
      if (!rest.length && other !== node.uri && isUser(node.uri) && isUser(other)) select(node);
    },
    [toggleMark, selection.anchors, graph, select],
  );

  const { undoable, remove, removeOne, restoreOne, undoRemove, exportData, exportImage } =
    useGraphActions({
      graph,
      liveSet: lenses.liveSet,
      viewRef,
      removeEntities: explorer.removeEntities,
      unhide: explorer.unhide,
    });

  const filtersActive = controls.filtersActive || focusUri !== null || pathMode;

  const clearEveryFilter = () => {
    resetFilters();
    clearFocus();
    if (pathMode) togglePathMode();
  };

  const visibleCount = lenses.visibleNodes.length;
  const canExpand = useCallback((node: GraphNode) => isExpandable(node, expanded), [expanded]);
  const expandable = useMemo(
    () => lenses.visibleNodes.filter(canExpand),
    [lenses.visibleNodes, canExpand],
  );
  const removeTypes = useMemo(
    () => [...neighborTypes(view.graph, selection.anchors)],
    [view, selection.anchors],
  );
  const removed = useMemo(
    () => hidden.flatMap((uri) => view.graph.node(uri) ?? []),
    [hidden, view],
  );

  return (
    // Chips keep clear of the panels; the map keeps 8rem beside the inspector, which narrows last.
    <div
      ref={rootRef}
      className={cn(
        'tw:rtl:me-4',
        'tw:@container tw:relative tw:min-w-0 tw:flex-1 tw:[--dock-w:18rem] tw:[--safe-bottom:3.5rem]',
        'tw:[--inspector-fit:min(20rem,100cqw-2.25rem-8rem)]',
        startOpen && 'tw:[--safe-start:calc(var(--dock-w)+1.5rem)]',
        // Below the search field, the collapsed dock, and the status line of a running job.
        startOpen
          ? 'tw:[--safe-top:3.5rem]'
          : progress
            ? 'tw:[--safe-top:9.625rem]'
            : 'tw:[--safe-top:6.25rem]',
        selected && 'tw:[--safe-end:calc(var(--inspector-fit)+1.5rem)]',
      )}
    >
      {/* Before the map, so the top row and the dock come before the edge chips in tab order. */}
      <div className="tw:animate-fade-in-up tw:pointer-events-none tw:absolute tw:inset-x-3 tw:top-3 tw:z-30 tw:flex tw:justify-between tw:gap-3 tw:[&>*]:pointer-events-auto">
        <div className="tw:min-w-0 tw:basis-[var(--dock-w)]">
          <NodeSearchBox nodes={lenses.visibleNodes} onPick={goTo} />
        </div>
        <GraphExportToolbar onExportImage={exportImage} onExportData={exportData} />
      </div>
      <div className="tw:animate-fade-in-up tw:pointer-events-none tw:absolute tw:bottom-14 tw:start-3 tw:top-14 tw:z-20 tw:flex tw:w-[var(--dock-w)] tw:flex-col tw:[&>*]:pointer-events-auto">
        <ControlDock
          hidden={guide.open}
          collapsed={collapsed}
          onCollapse={setCollapsed}
          nodeCount={visibleCount}
          linkCount={lenses.visibleLinks.length}
          progress={progress}
          onCancelJob={explorer.sweepProgress ? explorer.cancelSweep : undefined}
          view={
            <ViewTab
              controls={controls}
              explorer={explorer}
              timeBounds={lenses.timeBounds}
              since={lenses.effectiveSince}
              expandable={expandable}
              filtersActive={filtersActive}
              onResetFilters={clearEveryFilter}
            />
          }
          physics={<PhysicsTab physics={physics} />}
          nodes={
            <NodesTab
              nodes={lenses.liveNodes}
              rootUri={rootUri}
              removed={removed}
              job={explorer.job}
              onAdd={explorer.addEntity}
              onRemove={removeOne}
              onRestore={restoreOne}
              onSelect={goTo}
            />
          }
        />
        {guide.open && <GuideCard guide={guide} />}
      </div>

      <GraphView
        ref={viewRef}
        view={lenses.settled}
        images={images}
        visibleUris={lenses.visibleUris}
        nodeColor={lenses.nodeColor}
        colorByCluster={lensFlags.colorByCluster}
        groups={groups}
        onArtworkFound={explorer.saveImages}
        links={lenses.visibleLinks}
        sizeByDegree={lensFlags.sizeByDegree}
        physics={physics.params}
        frozen={physics.frozen}
        marked={selection.marked}
        selectedUri={selected?.uri}
        highlight={highlight}
        canExpand={canExpand}
        expandingUri={expandingUri}
        pins={pins}
        reducedMotion={reducedMotion}
        aria-label={t('a11y.canvas', { nodes: visibleCount, links: lenses.visibleLinks.length })}
        aria-describedby={hintId}
        onSelect={select}
        onGoTo={goTo}
        onToggleMark={toggleNodeMark}
        onBackgroundClick={selection.clearAll}
        onExpand={expand}
        onPins={pinNodes}
      />
      <p id={hintId} className="tw:sr-only">
        {t('guide.keyboard')}
      </p>

      {/* Selection happens on a canvas, which announces nothing on its own. */}
      <span className="tw:sr-only" aria-live="polite">
        {selected &&
          t('a11y.selected', {
            label: selected.label,
            type: t(`type.${selected.type}`),
            count: graph.degree(selected.uri),
          })}
      </span>

      {visibleCount === 0 && (
        <EmptyState
          title={t('filters.noneVisibleTitle')}
          subtitle={t('filters.noneVisible')}
          className="tw:absolute tw:inset-y-0 tw:start-[var(--safe-start,0px)] tw:end-[var(--safe-end,0px)] tw:z-10 tw:w-auto"
          action={{ label: t('filters.reset'), onClick: clearEveryFilter }}
        />
      )}

      {selected && (
        <Inspector
          node={selected}
          view={view}
          analysis={analysis}
          explorer={explorer}
          selection={selection}
          expandable={canExpand(selected)}
          canLoadMatches={expandable.some(({ type }) => type === NODE_TYPE.PLAYLIST)}
          removable={selected.uri !== rootUri}
          onFocus={focusNeighborhood}
          onSelect={goTo}
          onSelectMatch={(node) => goTo(node, true)}
          onToggleMark={toggleNodeMark}
          onRemove={removeOne}
        />
      )}

      {/* The selection bar fills the width between the corner controls and scrolls past it. */}
      <div className="tw:animate-fade-in-up tw:pointer-events-none tw:absolute tw:inset-x-3 tw:bottom-3 tw:z-20 tw:flex tw:items-center tw:gap-3 tw:[&>*]:pointer-events-auto">
        <GuideToggle guide={guide} />
        <div className="tw:pointer-events-none! tw:flex tw:min-w-0 tw:flex-1 tw:justify-center tw:[&>*]:pointer-events-auto">
          {(selection.marked.size > 0 || undoable.length > 0) && (
            <SelectionBar
              selection={selection}
              undoCount={undoable.length}
              removeTypes={removeTypes}
              onRemove={(keep) => {
                remove(selection.anchors, keep);
                selection.clearMarks();
              }}
              onUndo={undoRemove}
            />
          )}
        </div>
        <GraphNavControls
          onZoomIn={() => viewRef.current?.zoomBy(1.4)}
          onZoomOut={() => viewRef.current?.zoomBy(1 / 1.4)}
          onFit={() => viewRef.current?.fitView()}
        />
      </div>
    </div>
  );
};

export default GraphWorkspace;
