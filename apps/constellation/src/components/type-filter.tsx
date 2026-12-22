import React from 'react';
import { t } from '../i18n';
import NodeTypeDot from './node-type-dot';
import { ToggleChip } from '@ui/components';
import type { NodeType } from '../types/graph';
import { NODE_LEGEND_ORDER } from '../map/node-style';

type Props = {
  types?: readonly NodeType[];
  isActive: (type: NodeType) => boolean;
  onToggle: (type: NodeType) => void;
  count?: (type: NodeType) => number;
};

const TypeFilter = ({ types = NODE_LEGEND_ORDER, isActive, onToggle, count }: Props) => (
  <>
    {types.map((type) => (
      <ToggleChip
        key={type}
        variant="outline"
        active={isActive(type)}
        onToggle={() => onToggle(type)}
      >
        <NodeTypeDot type={type} dim={!isActive(type)} />
        {t(`type.${type}`)}
        {count && (
          <span className="tw:tabular-nums tw:text-spice-subtext/70">{t.number(count(type))}</span>
        )}
      </ToggleChip>
    ))}
  </>
);

export default TypeFilter;
