import { t } from '../i18n';
import { cn } from '@shared/lib';
import { usePersistentState } from '@shared/hooks';
import { FOCUS_RING, PANEL_SURFACE } from '@ui/styles';
import type { CrawlPhase } from '../services/library-crawler';
import type { SweepProgress } from '../hooks/use-library-sweep';
import React, { useRef, createContext, type ReactNode } from 'react';
import {
  IconButton,
  ActionButton,
  type Segment,
  SpicetifyIcon,
  SegmentedTabs,
} from '@ui/components';

const TAB_IDS = ['view', 'physics', 'nodes'] as const;
type TabId = (typeof TAB_IDS)[number];

const panelId = (id: TabId) => `dock-panel-${id}`;

/** Panels stay mounted to keep their state, so each one gates its own work on being shown. */
export const PanelVisible = createContext(true);

type Props = {
  /** The help card takes the dock's place, so its controls leave the tab order. */
  hidden: boolean;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  nodeCount: number;
  linkCount: number;
  progress: SweepProgress | CrawlPhase | null;
  onCancelJob?: () => void;
  view: ReactNode;
  physics: ReactNode;
  nodes: ReactNode;
};

const JobStatus = ({
  progress,
  onCancel,
}: {
  progress: SweepProgress | CrawlPhase;
  onCancel?: () => void;
}) => {
  const label = t(`job.${progress.stage}`);
  return (
    <>
      <span
        role="status"
        className="tw:flex tw:min-w-0 tw:flex-1 tw:gap-1.5 tw:text-xs tw:font-medium tw:text-spice-subtext"
      >
        <span title={label} className="tw:truncate">
          {label}
        </span>
        {progress.total > 0 && (
          <span className="tw:shrink-0 tw:tabular-nums">
            {t.number(progress.done)}/{t.number(progress.total)}
          </span>
        )}
      </span>
      {onCancel && (
        <ActionButton onClick={onCancel} className="tw:h-7">
          {t('actions.cancel')}
        </ActionButton>
      )}
    </>
  );
};

const ControlDock = ({
  hidden,
  collapsed,
  onCollapse,
  nodeCount,
  linkCount,
  progress,
  onCancelJob,
  ...panels
}: Props) => {
  const [tab, setTab] = usePersistentState<TabId>('dockTab', 'view');
  const segments: Segment<TabId>[] = TAB_IDS.map((id) => ({ id, label: t(`dock.${id}`) }));

  const expandRef = useRef<HTMLButtonElement>(null);
  const collapseRef = useRef<HTMLButtonElement>(null);
  // the clicked toggle hides itself, so focus follows to its counterpart
  const toggle = (next: boolean) => {
    onCollapse(next);
    requestAnimationFrame(() => (next ? expandRef : collapseRef).current?.focus());
  };
  // A running job takes the summary's place, so the dock keeps its height.
  const status = progress && <JobStatus progress={progress} onCancel={onCancelJob} />;

  return (
    <>
      <div
        className={cn(
          'tw:flex tw:flex-col tw:gap-2 tw:self-start',
          progress && 'tw:w-full',
          (hidden || !collapsed) && 'tw:hidden',
        )}
      >
        <button
          ref={expandRef}
          type="button"
          aria-expanded={false}
          onClick={() => toggle(false)}
          className={cn(
            'tw:flex tw:h-9 tw:items-center tw:gap-2 tw:self-start tw:px-3 tw:text-xs tw:font-medium tw:text-spice-subtext tw:transition-colors tw:hover:text-spice-text',
            PANEL_SURFACE,
            FOCUS_RING,
          )}
        >
          <SpicetifyIcon icon="list-view" size={14} />
          {t('dock.title')}
        </button>
        {status && (
          <div className={cn('tw:flex tw:items-center tw:gap-2 tw:px-3 tw:py-2', PANEL_SURFACE)}>
            {status}
          </div>
        )}
      </div>

      <div
        className={cn(
          'tw:flex tw:min-h-0 tw:flex-1 tw:flex-col',
          PANEL_SURFACE,
          (hidden || collapsed) && 'tw:hidden',
        )}
      >
        <div className="tw:flex tw:shrink-0 tw:items-center tw:justify-between tw:gap-2 tw:px-3.5 tw:pb-2.5 tw:pt-3">
          {status ?? (
            <span className="tw:text-xs tw:font-medium tw:tabular-nums tw:text-spice-subtext">
              {t('scale.summary', { nodes: nodeCount, links: linkCount })}
            </span>
          )}
          <IconButton
            ref={collapseRef}
            icon="minimize"
            label={t('panel.hide')}
            aria-expanded
            onClick={() => toggle(true)}
            size={13}
            className="tw:size-7"
          />
        </div>

        <div className="tw:shrink-0 tw:px-3.5 tw:pb-3">
          <SegmentedTabs
            segments={segments}
            active={tab}
            onChange={setTab}
            panelId={panelId}
            label={t('dock.title')}
          />
        </div>

        <div className="tw:flex tw:min-h-0 tw:flex-1 tw:flex-col">
          {TAB_IDS.map((id) => (
            <div
              key={id}
              id={panelId(id)}
              role="tabpanel"
              aria-labelledby={`${panelId(id)}-tab`}
              hidden={tab !== id}
              className="tw:scroll-fade tw:min-h-0 tw:flex-1 tw:overflow-y-auto tw:px-3.5 tw:pb-3.5"
            >
              <PanelVisible.Provider value={!hidden && !collapsed && tab === id}>
                {panels[id]}
              </PanelVisible.Provider>
            </div>
          ))}
        </div>
      </div>
    </>
  );
};

export default ControlDock;
