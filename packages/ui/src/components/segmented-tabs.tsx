import { cn } from '@shared/lib';
import React, { useRef } from 'react';
import { rovingIndex } from '../lib/roving';
import { SpicetifyIcon } from './spicetify-icon';
import { FOCUS_RING, INSET_SURFACE } from '../styles/surfaces';

export type Segment<T extends string> = { id: T; label: string; icon?: Spicetify.Icon };

type SegmentedTabsProps<T extends string> = {
  segments: Segment<T>[];
  active: T;
  onChange: (id: T) => void;
  /** Id of the panel each tab controls; the tab itself gets `${panelId(id)}-tab`. */
  panelId?: (id: T) => string;
  /** `inset` fills its container (dense panels); `pill` sizes to content (page-level mode switch). */
  variant?: 'inset' | 'pill';
  disabled?: boolean;
  label?: string;
};

const STYLES = {
  inset: {
    list: cn(INSET_SURFACE, 'tw:flex tw:gap-0.5 tw:p-0.5'),
    tab: 'tw:flex-1 tw:rounded-md tw:px-2 tw:py-1 tw:text-xs tw:font-semibold',
    on: 'tw:bg-spice-text/[0.10] tw:text-spice-text tw:shadow-sm tw:shadow-spice-shadow/40',
    off: 'tw:text-spice-subtext tw:hover:text-spice-text',
  },
  pill: {
    list: 'tw:flex tw:w-fit tw:gap-1 tw:rounded-full tw:bg-spice-highlight/60 tw:p-1',
    tab: 'tw:rounded-full tw:px-4 tw:py-1.5 tw:text-sm tw:font-medium',
    on: 'tw:bg-spice-text tw:text-spice-main',
    off: 'tw:text-spice-subtext tw:hover:bg-spice-highlight tw:hover:text-spice-text',
  },
} as const;

/** WAI-ARIA tabs with arrow/Home/End keys that follow the reading direction. */
export const SegmentedTabs = <T extends string>({
  segments,
  active,
  onChange,
  panelId,
  variant = 'inset',
  disabled,
  label,
}: SegmentedTabsProps<T>) => {
  const listRef = useRef<HTMLDivElement>(null);
  const style = STYLES[variant];

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = segments.findIndex((segment) => segment.id === active);
    const target = rovingIndex(event, index, segments.length);
    if (target < 0) return;
    event.preventDefault();
    const next = segments[target];
    onChange(next.id);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-segment="${next.id}"]`)?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={style.list}
    >
      {segments.map((segment) => {
        const selected = segment.id === active;
        return (
          <button
            key={segment.id}
            type="button"
            role="tab"
            id={panelId && `${panelId(segment.id)}-tab`}
            data-segment={segment.id}
            aria-selected={selected}
            aria-controls={panelId?.(segment.id)}
            tabIndex={selected ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(segment.id)}
            className={cn(
              'tw:flex tw:items-center tw:justify-center tw:gap-1.5 tw:border tw:border-transparent tw:bg-transparent tw:transition-colors tw:disabled:pointer-events-none tw:disabled:opacity-60',
              style.tab,
              FOCUS_RING,
              selected ? style.on : style.off,
            )}
          >
            {segment.icon && <SpicetifyIcon icon={segment.icon} size={14} />}
            {segment.label}
          </button>
        );
      })}
    </div>
  );
};
