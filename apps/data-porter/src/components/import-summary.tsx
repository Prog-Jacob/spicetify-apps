import { cn } from '@shared/lib';
import { TILE_GRID } from '@ui/styles';
import { LOG_STATUS } from '../constants';
import { t, type MessageKey } from '../i18n';
import React, { useMemo, useState } from 'react';
import type { ImportResult, LogStatus } from '../types/import';
import {
  FilterBar,
  ResultCard,
  SummaryTile,
  TextComponent,
  ButtonPrimary,
  SpicetifyIcon,
  WarningBanner,
  ButtonTertiary,
} from '@ui/components';

const FILTER_BAR_THRESHOLD = 10;

// key order is the tile order
const STATUS_CONFIG: Record<
  LogStatus,
  { icon: Spicetify.Icon; colorClass: string; labelKey: MessageKey }
> = {
  [LOG_STATUS.OK]: {
    icon: 'check-alt-fill',
    colorClass: 'tw:text-spice-button',
    labelKey: 'summary.succeeded',
  },
  [LOG_STATUS.SKIPPED]: {
    icon: 'minus',
    colorClass: 'tw:text-spice-subtext',
    labelKey: 'summary.skipped',
  },
  [LOG_STATUS.ERROR]: {
    icon: 'x',
    colorClass: 'tw:text-spice-notification-error',
    labelKey: 'summary.failed',
  },
};

type ImportSummaryProps = {
  result: ImportResult;
  onImportAgain: () => void;
  onGoToExport: () => void;
};

const ImportSummary = ({ result, onImportAgain, onGoToExport }: ImportSummaryProps) => {
  const isPartial = result.warnings.length > 0;
  const [activeFilter, setActiveFilter] = useState<LogStatus | null>(null);
  const [filterText, setFilterText] = useState('');

  const counts = useMemo(
    () =>
      result.log.reduce(
        (acc, e) => {
          acc[e.status] = (acc[e.status] || 0) + 1;
          return acc;
        },
        {} as Partial<Record<LogStatus, number>>,
      ),
    [result.log],
  );

  const tiles = useMemo(
    () =>
      (Object.keys(STATUS_CONFIG) as LogStatus[])
        .map((status) => ({
          status,
          ...STATUS_CONFIG[status],
          count: counts[status] ?? 0,
        }))
        .filter((tile) => tile.count > 0),
    [counts],
  );

  const filteredLog = useMemo(() => {
    let entries = result.log;
    if (activeFilter) entries = entries.filter((e) => e.status === activeFilter);
    if (filterText) {
      const needle = filterText.toLowerCase();
      entries = entries.filter(
        (e) => e.label.toLowerCase().includes(needle) || e.detail?.toLowerCase().includes(needle),
      );
    }
    return entries;
  }, [result.log, activeFilter, filterText]);

  const baseCount = activeFilter ? (counts[activeFilter] ?? 0) : result.log.length;

  const showFilterBar = baseCount > FILTER_BAR_THRESHOLD;

  return (
    <ResultCard
      variant={isPartial ? 'warning' : 'success'}
      title={t(
        result.cancelled ? 'summary.cancelled' : isPartial ? 'summary.partial' : 'summary.complete',
      )}
      actions={
        <>
          <ButtonPrimary onClick={onImportAgain} buttonSize="md">
            {t('summary.importAgain')}
          </ButtonPrimary>
          <ButtonTertiary onClick={onGoToExport} buttonSize="md">
            {t('summary.goToExport')}
          </ButtonTertiary>
        </>
      }
    >
      {tiles.length > 0 && (
        <div className={TILE_GRID}>
          {tiles.map(({ status, labelKey, icon, colorClass, count }, i) => (
            <SummaryTile
              key={status}
              icon={icon}
              iconClassName={colorClass}
              value={t.number(count)}
              label={t(labelKey)}
              active={activeFilter === status}
              index={i}
              onClick={() => {
                setActiveFilter((prev) => (prev === status ? null : status));
                setFilterText('');
              }}
            />
          ))}
        </div>
      )}

      {result.log.length > 0 && (
        <div className="tw:flex tw:flex-col tw:gap-2">
          {showFilterBar && (
            <FilterBar
              value={filterText}
              total={baseCount}
              filtered={filteredLog.length}
              onChange={setFilterText}
            />
          )}
          <div
            className="tw:overflow-y-auto tw:rounded-lg tw:bg-spice-highlight/20"
            style={{ maxHeight: 'min(20rem, 40vh)' }}
            role="list"
          >
            {filteredLog.map((entry, i) => (
              <LogEntry key={i} entry={entry} />
            ))}
          </div>
        </div>
      )}

      <WarningBanner warnings={result.warnings} />
    </ResultCard>
  );
};

const LogEntry = React.memo(({ entry }: { entry: ImportResult['log'][number] }) => {
  const { icon, colorClass, labelKey } = STATUS_CONFIG[entry.status];
  return (
    <div role="listitem" className="tw:flex tw:items-start tw:gap-2.5 tw:px-4 tw:py-2">
      <SpicetifyIcon icon={icon} size={14} className={cn('tw:mt-0.5 tw:shrink-0', colorClass)} />
      <div className="tw:flex tw:min-w-0 tw:flex-col">
        <TextComponent variant="mesto">
          <span className="tw:sr-only">{t(labelKey)}: </span>
          {entry.label}
        </TextComponent>
        {entry.detail && (
          <TextComponent variant="minuet" semanticColor="textSubdued">
            {entry.detail}
          </TextComponent>
        )}
      </div>
    </div>
  );
});

export default ImportSummary;
