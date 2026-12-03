import { PIN_GROUPS, PIN_COLORS, type PinGroup } from '../graph/profile-pins';
import { t } from '../i18n';
import TypeFilter from './type-filter';
import { FOCUS_RING_INSET, SECTION_LABEL } from '@ui/styles';
import { PanelVisible } from './control-dock';
import AddedSinceFilter from './added-since-filter';
import type { FollowScan } from '../services/library-crawler';
import type { TimeBounds } from '../graph/node-query';
import React, { memo, useMemo, useContext } from 'react';
import { expandableNodes } from '../hooks/use-expand-all';
import { ToggleChip, ActionButton } from '@ui/components';
import { MATCH_TYPES, type FriendMatch } from '../graph/friend-matches';
import type { NodeType, GraphNode } from '../types/graph';
import type { Lenses, LensKey } from '../hooks/use-graph-controls';

type Props = {
  visibleTypes: Set<NodeType>;
  onToggleType: (type: NodeType) => void;
  lenses: Lenses;
  onToggleLens: (key: LensKey) => void;
  followingScan?: FollowScan;
  hiddenPinGroups: readonly PinGroup[];
  onTogglePinGroup: (group: PinGroup) => void;
  friendMatches: FriendMatch[];
  onSelectFriend: (node: GraphNode) => void;
  timeBounds: TimeBounds | null;
  since: number;
  onSinceChange: (value: number) => void;
  visibleNodes: GraphNode[];
  expanded: ReadonlySet<string>;
  pinnedCount: number;
  filtersActive: boolean;
  refreshing: boolean;
  sweeping: boolean;
  onResetFilters: () => void;
  onExpandAll: (nodes: GraphNode[]) => void;
  onDeepWeb: () => void;
  onReleasePins: () => void;
  onReload: () => void;
};

const LENS_LABELS = {
  sizeByDegree: 'lens.byDegree',
  colorByCluster: 'lens.byCluster',
  showCollaborations: 'edges.collaborations',
  connectedOnly: 'lens.connected',
  strongFriends: 'lens.strongFriends',
  loadFollowConnections: 'lens.loadFollowConnections',
} as const satisfies Record<LensKey, string>;

const LENS_KEYS = Object.keys(LENS_LABELS) as LensKey[];

const Section = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-2">
    <span className={SECTION_LABEL}>{label}</span>
    {children}
  </div>
);

const ViewTab = ({
  visibleTypes,
  onToggleType,
  lenses,
  onToggleLens,
  friendMatches,
  followingScan,
  hiddenPinGroups,
  onTogglePinGroup,
  onSelectFriend,
  timeBounds,
  since,
  onSinceChange,
  visibleNodes,
  expanded,
  pinnedCount,
  filtersActive,
  refreshing,
  sweeping,
  onResetFilters,
  onExpandAll,
  onDeepWeb,
  onReleasePins,
  onReload,
}: Props) => {
  const visible = useContext(PanelVisible);
  const expandable = useMemo(
    () => (visible ? expandableNodes(expanded, visibleNodes).length : 0),
    [expanded, visibleNodes, visible],
  );

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <ActionButton
          icon="plus-alt"
          onClick={() => onExpandAll(visibleNodes)}
          disabled={sweeping || expandable === 0}
          title={expandable === 0 ? t('actions.nothingToExpand') : undefined}
        >
          {t('actions.expandVisible', { count: expandable })}
        </ActionButton>
        <ActionButton
          icon="plus-alt"
          onClick={onDeepWeb}
          disabled={sweeping || refreshing}
          title={t('deep.description')}
        >
          {t('deep.action')}
        </ActionButton>
        <ActionButton icon="repeat" onClick={onReload} disabled={refreshing}>
          {refreshing ? t('actions.refreshing') : t('actions.refresh')}
        </ActionButton>
        {pinnedCount > 0 && (
          <ActionButton icon="locked" onClick={onReleasePins}>
            {t('controls.releasePins', { count: pinnedCount })}
          </ActionButton>
        )}
        {filtersActive && (
          <ActionButton icon="x" onClick={onResetFilters}>
            {t('filters.reset')}
          </ActionButton>
        )}
      </div>

      <Section label={t('filters.show')}>
        <TypeFilter visibleTypes={visibleTypes} onToggle={onToggleType} />
      </Section>

      <Section label={t('pins.title')}>
        <div className="flex flex-wrap gap-1.5">
          {PIN_GROUPS.map((group) => (
            <ToggleChip
              key={group}
              active={!hiddenPinGroups.includes(group)}
              onToggle={() => onTogglePinGroup(group)}
              title={t(`pins.${group}Hint`)}
            >
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full border border-black/40"
                style={{ backgroundColor: PIN_COLORS[group] }}
              />
              {t(`pins.${group}`)}
            </ToggleChip>
          ))}
        </div>
      </Section>

      <Section label={t('lens.label')}>
        <div className="flex flex-wrap gap-1.5">
          {LENS_KEYS.map((key) => (
            <ToggleChip key={key} active={lenses[key]} onToggle={() => onToggleLens(key)}>
              {t(LENS_LABELS[key])}
            </ToggleChip>
          ))}
        </div>
        {lenses.loadFollowConnections && followingScan && !sweeping && (
          <p className="text-xs text-spice-subtext">
            {t(followingScan.rateLimited ? 'following.paused' : 'following.result', {
              count: followingScan.done - followingScan.failed,
              total: followingScan.total,
            })}
          </p>
        )}
      </Section>

      {lenses.strongFriends && (
        <Section label={t('matches.title')}>
          <p className="text-xs text-spice-subtext">
            {t(friendMatches.length ? 'matches.description' : 'matches.empty')}
          </p>
          {friendMatches.length > 0 && (
            <ol aria-label={t('matches.title')} className="flex flex-col gap-1">
              {friendMatches.map(({ profile, counts }) => (
                <li key={profile.uri}>
                  <button
                    type="button"
                    className={`flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-2.5 py-2 text-start hover:bg-spice-text/[0.06] ${FOCUS_RING_INSET}`}
                    onClick={() => onSelectFriend(profile)}
                  >
                    <span className="text-sm font-semibold text-spice-text">{profile.label}</span>
                    <span className="text-xs text-spice-subtext">
                      {MATCH_TYPES.filter((type) => counts[type] > 0)
                        .map((type) => t(`count.${type}`, { count: counts[type] }))
                        .join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </Section>
      )}

      {timeBounds && (
        <Section label={t('time.section')}>
          <AddedSinceFilter
            min={timeBounds.min}
            max={timeBounds.max}
            since={since}
            onChange={onSinceChange}
          />
        </Section>
      )}
    </div>
  );
};

export default memo(ViewTab);
