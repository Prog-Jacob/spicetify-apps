import React from 'react';
import { t } from '../i18n';
import { IconButton, SliderTrack } from '@ui/components';

type Props = { min: number; max: number; since: number; onChange: (value: number) => void };

const DAY_MS = 86_400_000;

const AddedSinceFilter = ({ min, max, since, onChange }: Props) => {
  const summary = since <= min ? t('time.all') : t('time.since', { date: t.date(since) });
  return (
    <div className="tw:flex tw:flex-col tw:gap-1.5 tw:text-xs tw:text-spice-subtext">
      <span className="tw:flex tw:items-center tw:justify-between tw:gap-2">
        <span className="tw:font-medium tw:text-spice-text">{summary}</span>
        {since > min && (
          <IconButton
            icon="x"
            label={t('time.reset')}
            onClick={() => onChange(min)}
            size={11}
            className="tw:size-6"
          />
        )}
      </span>
      <SliderTrack
        min={min}
        max={max}
        step={DAY_MS}
        value={since}
        onChange={onChange}
        aria-label={t('time.label')}
        aria-valuetext={summary}
      />
      <div className="tw:flex tw:justify-between tw:text-[11px] tw:tabular-nums tw:text-spice-subtext/70">
        <span>{t.date(min)}</span>
        <span>{t.date(max)}</span>
      </div>
    </div>
  );
};

export default AddedSinceFilter;
