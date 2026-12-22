import { cn } from '@shared/lib';
import React, { forwardRef } from 'react';
import { FOCUS_RING } from '../styles/surfaces';
import { SpicetifyIcon } from './spicetify-icon';

type ActionButtonProps = React.ComponentProps<'button'> & { icon?: Spicetify.Icon };

export const ActionButton = forwardRef<HTMLButtonElement, ActionButtonProps>(
  ({ icon, className, children, ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      className={cn(
        'tw:inline-flex tw:shrink-0 tw:items-center tw:gap-1.5 tw:rounded-lg tw:border tw:border-spice-subtext/25 tw:bg-transparent tw:px-2.5 tw:py-1.5 tw:text-[11px] tw:font-semibold tw:text-spice-subtext tw:transition-colors',
        'tw:hover:border-spice-subtext/45 tw:hover:bg-spice-text/[0.06] tw:hover:text-spice-text tw:disabled:pointer-events-none tw:disabled:opacity-40',
        FOCUS_RING,
        className,
      )}
      {...rest}
    >
      {icon && <SpicetifyIcon icon={icon} size={11} />}
      {children}
    </button>
  ),
);
ActionButton.displayName = 'ActionButton';
