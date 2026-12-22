import { t } from '../i18n';
import { NODE_TYPE } from '../constants';
import PanelButton from './panel-button';
import NodeTypeDot from './node-type-dot';
import { monogram } from '../map/node-style';
import CommonMusicSection from './common-music';
import { RemoveMenu } from './remove-type-menu';
import { countByType } from '../graph/node-query';
import type { GraphView } from '../graph/music-graph';
import { FOCUS_RING, PANEL_SURFACE } from '@ui/styles';
import { cn, pushTo, openUriInClient } from '@shared/lib';
import type { NodeType, GraphNode } from '../types/graph';
import React, { useRef, useMemo, useEffect } from 'react';
import { useGraphPalette } from '../hooks/use-graph-palette';
import type { GraphExplorer } from '../hooks/use-graph-explorer';
import type { GraphSelection } from '../hooks/use-graph-selection';
import { Artwork, IconButton, SpicetifyIcon, TextComponent } from '@ui/components';
import type { MatchRow, SelectionAnalysis } from '../hooks/use-selection-analysis';
import InspectorSection, { NodeList, EmptyNote, TypeCounts } from './inspector-section';

const NEIGHBOR_CAP = 120;

const PLAYABLE = new Set<NodeType>([
  NODE_TYPE.TRACK,
  NODE_TYPE.ARTIST,
  NODE_TYPE.ALBUM,
  NODE_TYPE.PLAYLIST,
]);

const ROUND = new Set<NodeType>([NODE_TYPE.USER, NODE_TYPE.ARTIST]);

type Props = {
  node: GraphNode;
  view: GraphView;
  analysis: SelectionAnalysis;
  explorer: GraphExplorer;
  selection: GraphSelection;
  expandable: boolean;
  canLoadMatches: boolean;
  /** False for your own node, which roots the graph. */
  removable: boolean;
  onFocus: (node: GraphNode) => void;
  onSelect: (node: GraphNode) => void;
  onSelectMatch: (node: GraphNode) => void;
  onToggleMark: (node: GraphNode) => void;
  onRemove: (node: GraphNode, keep: ReadonlySet<NodeType>) => void;
};

const NodeAvatar = ({ node, image }: { node: GraphNode; image?: string }) => {
  const palette = useGraphPalette();
  return (
    <Artwork
      src={image}
      size={48}
      shape={ROUND.has(node.type) ? 'circle' : 'square'}
      className="tw:shadow-md"
      fallback={
        <span
          className="tw:flex tw:size-full tw:items-center tw:justify-center tw:text-lg tw:font-semibold"
          style={{ backgroundColor: palette.color[node.type], color: palette.onAccent }}
        >
          {monogram(node.label, node.uri)}
        </span>
      }
    />
  );
};

const matchLines = ({ counts, via }: MatchRow) => [
  [...counts]
    // A line that wraps breaks between counts, never inside one.
    .map(([type, count]) => t(`count.${type}`, { count }).replaceAll(' ', '\u00a0'))
    .join(' · '),
  ...(via ? [t('matches.via', { name: via.label })] : []),
];

const Inspector = ({
  node,
  view,
  analysis: { chain, relatedTracks, common, matches, hoverBridge },
  explorer,
  selection,
  expandable,
  canLoadMatches,
  removable,
  onFocus,
  onSelect,
  onSelectMatch,
  onToggleMark,
  onRemove,
}: Props) => {
  const image = explorer.library?.images.get(node.uri);
  const expanding = explorer.expandingUri === node.uri;
  const waiting = explorer.job !== null;
  const marked = selection.marked.has(node.uri);
  const neighbors = useMemo(() => view.graph.neighbors(node.uri), [view, node]);
  const breakdown = useMemo(
    () => [...countByType(neighbors)].sort((a, b) => b[1] - a[1]),
    [neighbors],
  );
  const playable = PLAYABLE.has(node.type);
  // Two routes can end on one song, which then lists once with each route's link.
  const related = useMemo(() => {
    const vias = new Map<GraphNode, string[]>();
    for (const { nodes } of relatedTracks) {
      const [, item, other] = nodes;
      pushTo(vias, other, t('matches.via', { name: item.label }));
    }
    return vias;
  }, [relatedTracks]);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => opener?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!panelRef.current?.contains(document.activeElement))
      panelRef.current?.focus({ preventScroll: true });
  }, [node.uri]);

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-label={node.label}
      className={cn(
        'tw:animate-fade-in-up tw:absolute tw:end-3 tw:top-14 tw:z-20 tw:flex tw:max-h-[calc(100%-7rem)] tw:w-[var(--inspector-fit)] tw:flex-col tw:overflow-hidden',
        PANEL_SURFACE,
      )}
    >
      <header className="tw:flex tw:shrink-0 tw:items-center tw:justify-between tw:gap-2 tw:border-b tw:border-spice-subtext/10 tw:px-4 tw:py-2.5">
        <span className="tw:flex tw:items-center tw:gap-1.5 tw:text-xs tw:font-semibold tw:text-spice-subtext">
          <NodeTypeDot type={node.type} />
          {t(`type.${node.type}`)}
        </span>
        <div className="tw:flex tw:items-center tw:gap-1">
          {selection.focusUri === node.uri && (
            <button
              type="button"
              onClick={selection.clearFocus}
              className={cn(
                'tw:flex tw:items-center tw:gap-1 tw:rounded-md tw:px-1.5 tw:py-0.5 tw:text-[11px] tw:font-medium tw:text-spice-subtext tw:transition-colors tw:hover:text-spice-text',
                FOCUS_RING,
              )}
            >
              <SpicetifyIcon icon="x" size={11} />
              {t('inspector.clearFocus')}
            </button>
          )}
          <IconButton
            icon="x"
            label={t('inspector.close')}
            onClick={() => selection.select(null)}
            size={14}
            className="tw:size-7"
          />
        </div>
      </header>

      <div className="tw:scroll-fade tw:flex tw:min-h-0 tw:flex-col tw:gap-4 tw:overflow-y-auto tw:p-4">
        <div className="tw:flex tw:items-start tw:gap-3">
          <NodeAvatar node={node} image={image} />
          <div className="tw:flex tw:min-w-0 tw:flex-col tw:gap-0.5 tw:pt-0.5">
            <TextComponent as="h2" variant="alto" weight="bold" semanticColor="textBase">
              {node.label}
            </TextComponent>
            {node.addedAt && (
              <TextComponent variant="minuet" semanticColor="textSubdued">
                {t('inspector.saved', { date: t.date(node.addedAt) })}
              </TextComponent>
            )}
          </div>
        </div>

        <div className="tw:flex tw:flex-wrap tw:gap-1.5">
          {playable && (
            <PanelButton
              primary
              icon="play"
              label={t('inspector.play')}
              onClick={() => void Spicetify.Player.playUri(node.uri)}
            />
          )}
          {node.type === NODE_TYPE.TRACK && (
            <PanelButton
              icon="queue"
              label={t('inspector.queue')}
              onClick={() =>
                void Spicetify.addToQueue([{ uri: node.uri }] as Spicetify.ContextTrack[])
              }
            />
          )}
          {playable && (
            <PanelButton
              icon="external-link"
              label={t('inspector.open')}
              onClick={() => openUriInClient(node.uri)}
            />
          )}
          {expandable && (
            <PanelButton
              icon="plus-alt"
              label={expanding ? t('inspector.expanding') : t('inspector.expand')}
              onClick={() => void explorer.expand(node)}
              disabled={waiting}
            />
          )}
          {neighbors.length > 0 && (
            <PanelButton
              icon="location"
              label={t('inspector.focus')}
              onClick={() => onFocus(node)}
            />
          )}
          <PanelButton
            icon={marked ? 'check' : 'plus2px'}
            label={marked ? t('inspector.unmark') : t('inspector.mark')}
            onClick={() => onToggleMark(node)}
          />
          {node.uri in explorer.pins && (
            <PanelButton
              icon="locked"
              label={t('inspector.unpin')}
              onClick={() => explorer.unpinNode(node.uri)}
            />
          )}
          {removable && (
            <RemoveMenu
              types={breakdown.map(([type]) => type)}
              onRemove={(keep) => onRemove(node, keep)}
            />
          )}
          {expandable && waiting && !expanding && (
            <p className="tw:basis-full tw:text-xs tw:text-spice-subtext">{t('actions.busy')}</p>
          )}
        </div>

        {matches && (
          <InspectorSection title={t('matches.title')}>
            {matches.length ? (
              <NodeList
                nodes={matches.map(({ profile }) => profile)}
                label={t('matches.title')}
                ordered
                meta={(_, index) => matchLines(matches[index])}
                onSelect={onSelectMatch}
              />
            ) : (
              <EmptyNote canExpand={canLoadMatches} />
            )}
          </InspectorSection>
        )}

        {related.size > 0 && (
          <InspectorSection title={t('inspector.relatedTracks')}>
            <NodeList
              nodes={[...related.keys()]}
              meta={(node) => related.get(node)!}
              onSelect={onSelect}
            />
          </InspectorSection>
        )}

        {/* Two profiles in a row are you and someone you follow, which the map already shows. */}
        {chain.length > 2 && (
          <InspectorSection title={t('inspector.socialPath')}>
            <NodeList
              nodes={chain.flatMap((uri) => view.graph.node(uri) ?? [])}
              label={t('inspector.socialPath')}
              ordered
              onSelect={onSelect}
            />
          </InspectorSection>
        )}

        {common && (
          <CommonMusicSection
            {...common}
            view={view}
            onSelect={onSelect}
            onHoverBridge={hoverBridge}
          />
        )}

        {(!common || neighbors.length > 0) && (
          <InspectorSection
            key={node.uri}
            collapsible={!!common}
            title={t('inspector.connections', { count: neighbors.length })}
          >
            {breakdown.length > 0 && <TypeCounts counts={breakdown} />}
            <NodeList nodes={neighbors} limit={NEIGHBOR_CAP} onSelect={onSelect} />
          </InspectorSection>
        )}
      </div>
    </aside>
  );
};

export default Inspector;
