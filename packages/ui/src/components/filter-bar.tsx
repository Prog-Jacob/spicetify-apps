import React from 'react';
import { t } from '../i18n';
import { cn } from '@shared/lib';
import { SearchField } from './search-field';
import { TextComponent } from './text-component';

type FilterBarProps = {
  value: string;
  total: number;
  filtered: number;
  onChange: (value: string) => void;
  className?: string;
};

export const FilterBar = ({ value, total, filtered, onChange, className }: FilterBarProps) => (
  <div className={cn('tw:flex tw:items-center tw:gap-3', className)}>
    <SearchField
      value={value}
      onChange={onChange}
      placeholder={t('filter.placeholder')}
      className="tw:flex-1"
    />
    <TextComponent
      variant="minuet"
      semanticColor="textSubdued"
      className="tw:shrink-0 tw:tabular-nums"
      aria-live="polite"
    >
      {t('filter.showing', { filtered, total })}
    </TextComponent>
  </div>
);
