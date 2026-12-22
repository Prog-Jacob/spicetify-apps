import React from 'react';
import { cn } from '@shared/lib';

type DividerProps = {
  orientation?: 'vertical' | 'horizontal';
  className?: string;
};

export const Divider = ({ orientation = 'vertical', className }: DividerProps) => (
  <span
    aria-hidden
    className={cn(
      'tw:shrink-0 tw:bg-spice-subtext/20',
      orientation === 'vertical' ? 'tw:h-4 tw:w-px' : 'tw:h-px tw:w-full',
      className,
    )}
  />
);
