import React from 'react';
import { t } from '../i18n';
import { TILE_GRID } from '@ui/styles';
import DataTypeCard from './data-type-card';
import { cn, toggleInSet } from '@shared/lib';
import type { DataType } from '../types/export';
import { IMPORTABLE_DATA_TYPES, type DataTypeConfig } from '../data-types';

type DataTypeGridProps = {
  selected: Set<DataType>;
  onChange: (next: Set<DataType>) => void;
  disabled?: boolean;
  counts?: Map<DataType, number>;
  dataTypes?: DataTypeConfig[];
  onPreview?: (type: DataType) => void;
};

const DataTypeGrid = ({
  selected,
  onChange,
  disabled,
  counts,
  dataTypes = IMPORTABLE_DATA_TYPES,
  onPreview,
}: DataTypeGridProps) => (
  <div
    className={cn(
      TILE_GRID,
      'tw:max-w-[940px] tw:transition-opacity tw:duration-300',
      disabled && 'tw:pointer-events-none tw:opacity-50',
    )}
  >
    {dataTypes.map(({ type, labelKey, descKey, icon, exportOnly }) => {
      const count = counts?.get(type);
      if (counts && count === undefined) return null;
      return (
        <DataTypeCard
          key={type}
          icon={icon}
          label={t(labelKey)}
          description={t(descKey)}
          selected={selected.has(type)}
          disabled={disabled}
          onToggle={() => onChange(toggleInSet(selected, type))}
          onPreview={onPreview && count ? () => onPreview(type) : undefined}
          count={count}
          badge={exportOnly ? t('dataType.exportOnly') : undefined}
        />
      );
    })}
  </div>
);

export default DataTypeGrid;
