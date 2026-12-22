import * as React from 'react';
import { cn } from '@shared/lib';
import { FOCUS_RING } from '../styles/surfaces';
import { SpicetifyIcon } from './spicetify-icon';

type IconButtonProps = Omit<React.ComponentProps<'button'>, 'children'> & {
  icon: Spicetify.Icon;
  /** Accessible name and tooltip; an icon-only button has no other. */
  label: string;
  size?: number;
  active?: boolean;
  shape?: 'square' | 'round';
};

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ icon, label, size = 16, active, shape = 'square', className, ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        'tw:flex tw:size-8 tw:shrink-0 tw:items-center tw:justify-center tw:border tw:border-transparent tw:bg-transparent tw:text-spice-subtext tw:transition-colors',
        shape === 'round' ? 'tw:rounded-full' : 'tw:rounded-lg',
        'tw:hover:bg-spice-text/[0.1] tw:hover:text-spice-text tw:disabled:pointer-events-none tw:disabled:opacity-40',
        FOCUS_RING,
        active && 'tw:bg-spice-button/20 tw:text-spice-text',
        className,
      )}
      {...rest}
    >
      <SpicetifyIcon icon={icon} size={size} />
    </button>
  ),
);
IconButton.displayName = 'IconButton';
