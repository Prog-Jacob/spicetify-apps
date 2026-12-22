import React from 'react';
import { t } from '../i18n';
import TypeFilter from './type-filter';
import NodeTypeDot from './node-type-dot';
import { SECTION_LABEL } from '@ui/styles';
import type { GraphNode } from '../types/graph';
import { EXPAND_ALL_LIMIT } from '../constants';
import { FOLLOW_GROUPS } from '../graph/follows';
import AddedSinceFilter from './added-since-filter';
import type { TimeBounds } from '../graph/node-query';
import { ToggleChip, ActionButton } from '@ui/components';
import { useGraphPalette } from '../hooks/use-graph-palette';
import type { GraphExplorer } from '../hooks/use-graph-explorer';
import type { LensKey, GraphControls } from '../hooks/use-graph-controls';

type Props = {
  controls: GraphControls;
  explorer: GraphExplorer;
  timeBounds: TimeBounds | null;
  since: number;
  expandable: GraphNode[];
  filtersActive: boolean;
  onResetFilters: () => void;
};

const LENS_LABELS = {
  sizeByDegree: 'lens.byDegree',
  colorByCluster: 'lens.byCluster',
  showCollaborations: 'edges.collaborations',
  connectedOnly: 'lens.connected',
} as const satisfies Record<LensKey, string>;

const LENS_KEYS = Object.keys(LENS_LABELS) as LensKey[];

const Section = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="tw:flex tw:flex-col tw:gap-2">
    <span className={SECTION_LABEL}>{label}</span>
    {children}
  </div>
);

const ViewTab = ({
  controls,
  explorer,
  timeBounds,
  since,
  expandable,
  filtersActive,
  onResetFilters,
}: Props) => {
  const palette = useGraphPalette();
  const { busy, expandFull } = explorer;
  const sweeping = explorer.sweepProgress?.stage;
  const pinnedCount = Object.keys(explorer.pins).length;

  return (
    <div className="tw:flex tw:flex-col tw:gap-3.5">
      {/* Full rows, so a label that changes while a job runs never reflows the buttons. */}
      <div className="tw:flex tw:flex-col tw:gap-1.5 tw:[&>button]:w-full">
        <ActionButton
          icon="plus-alt"
          onClick={() => explorer.expandAll(expandable)}
          disabled={busy !== null || expandFull || expandable.length === 0}
        >
          {sweeping === 'expand'
            ? t('inspector.expanding')
            : expandable.length
              ? t('actions.expandVisible', { count: expandable.length })
              : t('actions.nothingToExpand')}
        </ActionButton>
        <ActionButton
          icon="follow"
          onClick={explorer.loadFollowConnections}
          disabled={busy !== null}
          title={t('following.hint')}
        >
          {sweeping === 'following' ? t('following.running') : t('following.action')}
        </ActionButton>
        <ActionButton icon="repeat" onClick={explorer.reload} disabled={busy !== null}>
          {busy === 'crawl' ? t('actions.refreshing') : t('actions.refresh')}
        </ActionButton>
        {pinnedCount > 0 && (
          <ActionButton icon="locked" onClick={explorer.releaseAllPins}>
            {t('controls.releasePins', { count: pinnedCount })}
          </ActionButton>
        )}
        {filtersActive && (
          <ActionButton icon="x" onClick={onResetFilters}>
            {t('filters.reset')}
          </ActionButton>
        )}
        {expandFull && (
          <p className="tw:text-xs tw:text-spice-subtext">
            {t('actions.expandFull', { limit: EXPAND_ALL_LIMIT })}
          </p>
        )}
        {busy !== null && <p className="tw:text-xs tw:text-spice-subtext">{t('actions.busy')}</p>}
      </div>

      <Section label={t('filters.show')}>
        <div className="tw:flex tw:flex-wrap tw:gap-1.5">
          <TypeFilter
            isActive={(type) => controls.visibleTypes.has(type)}
            onToggle={controls.toggleType}
          />
        </div>
      </Section>

      <Section label={t('groups.title')}>
        <div className="tw:flex tw:flex-wrap tw:gap-1.5">
          {FOLLOW_GROUPS.map((group) => (
            <ToggleChip
              key={group}
              variant="outline"
              active={!controls.hiddenGroups.has(group)}
              onToggle={() => controls.toggleGroup(group)}
              title={t(`groups.${group}Hint`)}
            >
              <NodeTypeDot color={palette.group[group]} dim={controls.hiddenGroups.has(group)} />
              {t(`groups.${group}`)}
            </ToggleChip>
          ))}
        </div>
      </Section>

      <Section label={t('lens.label')}>
        <div className="tw:flex tw:flex-wrap tw:gap-1.5">
          {LENS_KEYS.map((key) => (
            <ToggleChip
              key={key}
              active={controls.lenses[key]}
              onToggle={() => controls.toggleLens(key)}
            >
              {t(LENS_LABELS[key])}
            </ToggleChip>
          ))}
        </div>
      </Section>

      {timeBounds && (
        <Section label={t('time.section')}>
          <AddedSinceFilter
            min={timeBounds.min}
            max={timeBounds.max}
            since={since}
            onChange={controls.setSince}
          />
        </Section>
      )}
    </div>
  );
};

export default ViewTab;
