import * as React from 'react';
import { cn } from '@shared/lib';

export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'tw:min-w-0 tw:flex-1 tw:rounded-md tw:border tw:border-spice-subtext/30 tw:bg-spice-highlight/20 tw:px-3 tw:py-1.5 tw:text-sm tw:text-spice-text tw:outline-none tw:placeholder:text-spice-subtext/70',
        'tw:focus-visible:border-spice-button tw:focus-visible:ring-1 tw:focus-visible:ring-spice-button tw:disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
