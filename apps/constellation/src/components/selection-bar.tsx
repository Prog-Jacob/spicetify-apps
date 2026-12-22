import React from 'react';
import { t } from '../i18n';
import { cn } from '@shared/lib';
import { PANEL_SURFACE } from '@ui/styles';
import type { NodeType } from '../types/graph';
import { PATH_DETOUR } from '../graph/paths-between';
import { RemoveSplitButton } from './remove-type-menu';
import type { GraphSelection } from '../hooks/use-graph-selection';
import { Divider, ToggleChip, ActionButton, InlineSlider, SpicetifyIcon } from '@ui/components';

/** One height and shape for every control, matching the chips' natural size. */
const BAR_ITEM = 'tw:h-6.5 tw:rounded-full';

type Props = {
  selection: GraphSelection;
  undoCount: number;
  removeTypes: NodeType[];
  onRemove: (keep: ReadonlySet<NodeType>) => void;
  onUndo: () => void;
};

const SelectionBar = ({ selection, undoCount, removeTypes, onRemove, onUndo }: Props) => {
  const { pathMode, pathDetour } = selection;
  const count = selection.marked.size;
  const canPath = count >= 2;
  return (
    <div className={cn('tw:animate-fade-in-up tw:flex tw:h-9 tw:max-w-full', PANEL_SURFACE)}>
      {/* The fade sits inside the panel, so the panel's own edge stays whole. */}
      <div className="tw:scroll-fade tw:scroll-fade-x tw:flex tw:min-w-0 tw:items-center tw:gap-2 tw:overflow-x-auto tw:whitespace-nowrap tw:pe-1 tw:ps-3.5">
        {undoCount > 0 && (
          <ActionButton icon="skip-back" onClick={onUndo} className={BAR_ITEM}>
            {t('selection.undo', { count: undoCount })}
          </ActionButton>
        )}
        {count > 0 && (
          <>
            <span className="tw:shrink-0 tw:text-xs tw:font-semibold tw:tabular-nums tw:text-spice-text">
              {t('selection.count', { count })}
            </span>
            <Divider />
          </>
        )}
        {canPath && (
          <ToggleChip active={pathMode} onToggle={selection.togglePathMode} variant="outline">
            <SpicetifyIcon icon="enhance" size={11} />
            {t('selection.paths')}
          </ToggleChip>
        )}
        {pathMode && (
          <InlineSlider
            className="tw:w-40 tw:shrink-0"
            label={t('selection.detour')}
            title={t('selection.detourHint')}
            aria-label={t('selection.detourHint')}
            value={pathDetour}
            min={PATH_DETOUR.min}
            max={PATH_DETOUR.max}
            step={1}
            valueLabel={t('selection.detourValue', { value: pathDetour })}
            onChange={selection.setPathDetour}
          />
        )}
        {count > 0 && (
          <>
            {canPath && <Divider />}
            <RemoveSplitButton types={removeTypes} onRemove={onRemove} className={BAR_ITEM} />
          </>
        )}
      </div>
      {count > 0 && (
        <ActionButton
          icon="x"
          onClick={selection.clearMarks}
          aria-label={t('selection.clear')}
          className={cn(BAR_ITEM, 'tw:me-1 tw:w-6.5 tw:justify-center tw:self-center tw:px-0')}
        />
      )}
    </div>
  );
};

export default SelectionBar;
