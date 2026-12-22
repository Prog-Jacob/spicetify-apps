import { t } from '../i18n';
import TypeFilter from './type-filter';
import PanelButton from './panel-button';
import { cn, toggleInSet } from '@shared/lib';
import type { NodeType } from '../types/graph';
import React, { useId, useState } from 'react';
import { NODE_LEGEND_ORDER } from '../map/node-style';
import { SECTION_LABEL, FOCUS_RING_INSET } from '@ui/styles';
import { Divider, ActionButton, SpicetifyIcon, ButtonSecondary } from '@ui/components';

type Props = {
  types: NodeType[];
  onRemove: (keep: ReadonlySet<NodeType>) => void;
};

const NONE_KEPT: ReadonlySet<NodeType> = new Set();

const useRemoveOptions = (types: NodeType[]) => {
  const chipsId = useId();
  // Null while closed, so each opening starts with every type removed.
  const [kept, setKept] = useState<ReadonlySet<NodeType> | null>(null);
  return {
    chipsId,
    open: kept !== null,
    kept: kept ?? NONE_KEPT,
    gateable: NODE_LEGEND_ORDER.filter((type) => types.includes(type)),
    toggleKept: (type: NodeType) => setKept((prev) => toggleInSet(prev ?? NONE_KEPT, type)),
    toggleProps: {
      'aria-label': t('selection.removeOptions'),
      'aria-expanded': kept !== null,
      'aria-controls': kept ? chipsId : undefined,
      onClick: () => setKept(kept ? null : NONE_KEPT),
    },
  };
};

type Options = ReturnType<typeof useRemoveOptions>;

const KeepChips = ({ chipsId, gateable, kept, toggleKept, wrap }: Options & { wrap?: boolean }) => (
  <div id={chipsId} className={cn('tw:flex tw:items-center tw:gap-1.5', wrap && 'tw:flex-wrap')}>
    <span className={SECTION_LABEL}>{t('selection.alsoRemove')}</span>
    <TypeFilter types={gateable} isActive={(type) => !kept.has(type)} onToggle={toggleKept} />
  </div>
);

const Chevron = ({ open }: { open: boolean }) => (
  <SpicetifyIcon
    icon="chevron-right"
    size={11}
    className={open ? 'tw:-rotate-90' : 'tw:rotate-90'}
  />
);

const SEGMENT = cn(
  'tw:flex tw:items-center tw:gap-1.5 tw:text-[11px] tw:font-semibold tw:text-spice-subtext tw:transition-colors tw:hover:bg-spice-highlight/25 tw:hover:text-spice-text',
  FOCUS_RING_INSET,
);

/** `className` sizes and shapes the control as a whole, split or not. */
export const RemoveSplitButton = ({
  types,
  onRemove,
  className,
}: Props & { className: string }) => {
  const options = useRemoveOptions(types);
  const remove = () => onRemove(options.kept);
  if (!options.gateable.length)
    return (
      <ActionButton icon="minus" onClick={remove} className={className}>
        {t('selection.remove')}
      </ActionButton>
    );

  return (
    <div className="tw:flex tw:items-center tw:gap-2">
      {options.open && <KeepChips {...options} />}
      <div
        className={cn(
          'tw:flex tw:shrink-0 tw:overflow-hidden tw:border tw:border-spice-subtext/25',
          className,
        )}
      >
        <button type="button" onClick={remove} className={cn(SEGMENT, 'tw:ps-2.5 tw:pe-2')}>
          <SpicetifyIcon icon="minus" size={11} />
          {t('selection.remove')}
        </button>
        <Divider className="tw:my-1.5 tw:h-auto tw:self-stretch" />
        <button
          type="button"
          {...options.toggleProps}
          className={cn(SEGMENT, 'tw:w-6 tw:justify-center')}
        >
          <Chevron open={options.open} />
        </button>
      </div>
    </div>
  );
};

export const RemoveMenu = ({ types, onRemove }: Props) => {
  const options = useRemoveOptions(types);
  const remove = (
    <PanelButton
      icon="minus"
      label={t('inspector.remove')}
      onClick={() => onRemove(options.kept)}
    />
  );
  if (!options.gateable.length) return remove;

  return (
    <div className="tw:flex tw:flex-col tw:gap-2">
      <div className="tw:flex tw:items-center tw:gap-1">
        {remove}
        <ButtonSecondary buttonSize="sm" {...options.toggleProps}>
          <Chevron open={options.open} />
        </ButtonSecondary>
      </div>
      {options.open && <KeepChips {...options} wrap />}
    </div>
  );
};
