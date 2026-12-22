import React from 'react';
import { cn } from '@shared/lib';
import type { NodeType } from '../types/graph';
import { NODE_STYLE } from '../map/node-style';

type Props = { dim?: boolean; className?: string } & ({ type: NodeType } | { color: string });

// Read from CSS, so a theme change recolors the dots without a render.
const typeColor = (type: NodeType) => {
  const { hue } = NODE_STYLE[type];
  return hue === 'accent' ? 'var(--spice-button, #1ed760)' : hue;
};

const NodeTypeDot = ({ dim, className, ...fill }: Props) => (
  <span
    className={cn('tw:inline-block tw:h-2 tw:w-2 tw:shrink-0 tw:rounded-full', className)}
    style={{
      backgroundColor: 'color' in fill ? fill.color : typeColor(fill.type),
      opacity: dim ? 0.35 : 1,
    }}
  />
);

export default NodeTypeDot;
