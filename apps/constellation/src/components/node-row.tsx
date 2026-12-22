import React from 'react';
import { t } from '../i18n';
import { cn } from '@shared/lib';
import NodeTypeDot from './node-type-dot';
import type { GraphNode } from '../types/graph';
import { FOCUS_RING_INSET, REVEAL_ON_HOVER } from '@ui/styles';

type ContentProps = {
  node: GraphNode;
  meta?: readonly string[];
  revealTag?: boolean;
};

export const NodeRowContent = ({ node, meta, revealTag }: ContentProps) => (
  <>
    <NodeTypeDot type={node.type} className="tw:h-2.5 tw:w-2.5" />
    <span className="tw:flex tw:min-w-0 tw:flex-col">
      <bdi className="tw:max-w-full tw:self-start tw:truncate tw:text-sm tw:text-spice-text">
        {node.label}
      </bdi>
      {meta?.map((line, index) => (
        <span key={index} className="tw:text-[11px] tw:text-spice-subtext">
          {line}
        </span>
      ))}
    </span>
    <span
      className={cn(
        'tw:ms-auto tw:shrink-0 tw:text-[11px] tw:font-medium tw:text-spice-subtext/70',
        revealTag && cn('tw:transition-opacity', REVEAL_ON_HOVER),
      )}
    >
      {t(`type.${node.type}`)}
    </span>
  </>
);

const NodeRow = ({
  onSelect,
  trailing,
  ...content
}: ContentProps & { onSelect?: () => void; trailing?: React.ReactNode }) => {
  // The padding is inside the button, so its focus ring keeps off the text.
  const row = cn(
    'tw:flex tw:min-w-0 tw:flex-1 tw:items-center tw:gap-2.5 tw:py-2 tw:ps-2.5',
    trailing ? 'tw:pe-1.5' : 'tw:pe-2.5',
  );
  return (
    <li
      className={cn(
        'tw:group tw:flex tw:items-center tw:gap-1 tw:rounded-lg tw:[contain-intrinsic-size:auto_40px] tw:[content-visibility:auto] tw:hover:bg-spice-text/[0.08]',
        // A trailing icon button carries its own inset.
        trailing && 'tw:pe-1',
      )}
    >
      {onSelect ? (
        <button
          type="button"
          onClick={onSelect}
          className={cn(
            row,
            'tw:rounded-lg tw:border-0 tw:bg-transparent tw:text-start',
            FOCUS_RING_INSET,
          )}
        >
          <NodeRowContent {...content} />
        </button>
      ) : (
        <div className={row}>
          <NodeRowContent {...content} />
        </div>
      )}
      {trailing}
    </li>
  );
};

export default NodeRow;
