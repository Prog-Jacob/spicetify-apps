import React from 'react';
import { cn } from '@shared/lib';
import { FOCUS_RING } from '../styles/surfaces';

type ToggleChipProps = Omit<React.ComponentProps<'button'>, 'onClick'> & {
  active: boolean;
  onToggle: () => void;
  /** `accent` fills when on (primary options); `outline` stays quiet (filters). */
  variant?: 'accent' | 'outline';
};

const STYLE = {
  accent: {
    on: 'tw:border-spice-button tw:bg-spice-button tw:text-spice-main',
    off: 'tw:border-spice-subtext/40 tw:bg-transparent tw:text-spice-text tw:hover:border-spice-text/60 tw:hover:bg-spice-text/[0.08]',
  },
  outline: {
    on: 'tw:border-spice-text/55 tw:bg-transparent tw:text-spice-text tw:hover:bg-spice-text/[0.08]',
    off: 'tw:border-spice-subtext/25 tw:bg-transparent tw:text-spice-subtext tw:hover:text-spice-text tw:hover:border-spice-subtext/40',
  },
} as const;

export const ToggleChip = React.forwardRef<HTMLButtonElement, ToggleChipProps>(
  ({ active, onToggle, variant = 'accent', className, ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      className={cn(
        'tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:border tw:px-3 tw:py-1 tw:text-xs tw:font-semibold tw:transition-colors tw:disabled:pointer-events-none tw:disabled:opacity-60',
        FOCUS_RING,
        STYLE[variant][active ? 'on' : 'off'],
        className,
      )}
      {...rest}
    />
  ),
);
ToggleChip.displayName = 'ToggleChip';
