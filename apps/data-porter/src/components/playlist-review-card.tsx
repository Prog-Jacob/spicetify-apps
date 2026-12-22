import { cn } from '@shared/lib';
import { FOCUS_RING } from '@ui/styles';
import { t, type MessageKey } from '../i18n';
import { stagger, rovingIndex } from '@ui/lib';
import React, { useMemo, useState } from 'react';
import { CONFLICT_RESOLUTION } from '../constants';
import type { PlaylistReviewItem, PlaylistConflictResolution } from '../types/import';
import {
  Pill,
  FilterBar,
  ResultCard,
  SpicetifyIcon,
  TextComponent,
  ButtonPrimary,
  ButtonTertiary,
} from '@ui/components';

const RESOLUTIONS: { value: PlaylistConflictResolution; labelKey: MessageKey }[] = [
  { value: CONFLICT_RESOLUTION.SKIP, labelKey: 'conflict.skip' },
  { value: CONFLICT_RESOLUTION.MERGE, labelKey: 'conflict.merge' },
  { value: CONFLICT_RESOLUTION.CREATE_NEW, labelKey: 'conflict.createNew' },
];

type ResolutionPickerProps = {
  active?: PlaylistConflictResolution;
  onChange: (value: PlaylistConflictResolution) => void;
  canMerge?: boolean;
  ariaLabel?: string;
};

const ResolutionPicker = ({
  active,
  onChange,
  canMerge = true,
  ariaLabel,
}: ResolutionPickerProps) => {
  const options = canMerge
    ? RESOLUTIONS
    : RESOLUTIONS.filter((r) => r.value !== CONFLICT_RESOLUTION.MERGE);
  const activeIndex = options.findIndex((o) => o.value === active);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = rovingIndex(e, activeIndex, options.length);
    if (target < 0) return;
    e.preventDefault();
    const next = options[target];
    onChange(next.value);
    e.currentTarget.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus();
  };

  return (
    <div
      className="tw:flex tw:items-center tw:gap-2"
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {options.map(({ value, labelKey }, i) => (
        <React.Fragment key={value}>
          {i > 0 && (
            <span aria-hidden="true" className="tw:text-spice-subtext/50">
              &middot;
            </span>
          )}
          <button
            type="button"
            role="radio"
            data-value={value}
            aria-checked={active === value}
            tabIndex={i === Math.max(activeIndex, 0) ? 0 : -1}
            onClick={() => onChange(value)}
            className={cn(
              'tw:cursor-pointer tw:rounded-sm tw:border-0 tw:bg-transparent tw:p-0 tw:text-sm',
              FOCUS_RING,
              active === value
                ? 'tw:font-semibold tw:text-spice-button'
                : 'tw:text-spice-subtext tw:hover:text-spice-text',
            )}
          >
            {t(labelKey)}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};

type PlaylistReviewCardProps = {
  items: PlaylistReviewItem[];
  resolutions: Map<number, PlaylistConflictResolution>;
  onResolve: (value: PlaylistConflictResolution, indices: number[]) => void;
  onContinue: () => void;
  onCancel: () => void;
};

const PlaylistReviewCard = ({
  items,
  resolutions,
  onResolve,
  onContinue,
  onCancel,
}: PlaylistReviewCardProps) => {
  const [filter, setFilter] = useState('');
  const filtered = useMemo(
    () => items.filter((item) => item.name.toLowerCase().includes(filter.toLowerCase())),
    [filter, items],
  );
  const allSame = useMemo(() => {
    const first = resolutions.get(filtered[0]?.index);
    return filtered.every((item) => resolutions.get(item.index) === first) ? first : undefined;
  }, [filtered, resolutions]);
  const filteredCanMerge = useMemo(() => filtered.every((item) => !!item.existingUri), [filtered]);

  return (
    <ResultCard
      variant="warning"
      title={t('conflict.title', { count: items.length })}
      actions={
        <>
          <ButtonPrimary onClick={onContinue} buttonSize="md">
            {t('conflict.continue')}
          </ButtonPrimary>
          <ButtonTertiary onClick={onCancel} buttonSize="md">
            {t('cancel')}
          </ButtonTertiary>
        </>
      }
    >
      <div className="tw:flex tw:max-h-96 tw:flex-col tw:overflow-hidden tw:rounded-lg tw:border tw:border-spice-highlight/20">
        <FilterBar
          value={filter}
          total={items.length}
          filtered={filtered.length}
          onChange={setFilter}
          className="tw:px-4 tw:py-3"
        />

        <div className="tw:overflow-y-auto">
          {filtered.length >= 2 && (
            <div className="tw:sticky tw:top-0 tw:z-10 tw:mx-4 tw:flex tw:items-center tw:justify-between tw:border-b tw:border-spice-subtext/40 tw:bg-spice-card tw:pb-3">
              <TextComponent variant="ballad" semanticColor="textSubdued">
                {t('conflict.applyToAll')}
              </TextComponent>
              <ResolutionPicker
                active={allSame}
                onChange={(v) =>
                  onResolve(
                    v,
                    filtered.map((item) => item.index),
                  )
                }
                canMerge={filteredCanMerge}
                ariaLabel={t('conflict.applyToAll')}
              />
            </div>
          )}

          <div role="list">
            {filtered.map(({ index, name, trackCount, existingUri }, i) => (
              <div
                role="listitem"
                key={index}
                className="tw:animate-fade-in-up tw:flex tw:items-center tw:justify-between tw:px-4 tw:py-2.5 tw:hover:bg-spice-highlight/10"
                style={stagger(i)}
              >
                <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-2.5">
                  <SpicetifyIcon icon="playlist" size={16} className="tw:text-spice-subtext" />
                  <TextComponent as="bdi" variant="mesto" weight="bold" className="tw:truncate">
                    {name}
                  </TextComponent>
                  <TextComponent
                    variant="minuet"
                    semanticColor="textSubdued"
                    className="tw:shrink-0"
                  >
                    {t('dataType.itemCount', { count: trackCount })}
                  </TextComponent>
                  {existingUri && (
                    <Pill variant="error" className="tw:shrink-0">
                      {t('conflict.exists')}
                    </Pill>
                  )}
                </div>
                <ResolutionPicker
                  active={resolutions.get(index)}
                  onChange={(v) => onResolve(v, [index])}
                  canMerge={!!existingUri}
                  ariaLabel={t('conflict.resolutionFor', { name })}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </ResultCard>
  );
};

export default PlaylistReviewCard;
