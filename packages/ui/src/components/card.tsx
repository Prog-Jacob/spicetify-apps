import * as React from 'react';
import { cn } from '@shared/lib';

export const Card = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div
    data-slot="card"
    className={cn(
      'tw:bg-spice-card tw:text-spice-text tw:flex tw:flex-col tw:gap-6 tw:rounded-xl tw:border tw:border-spice-shadow/10 tw:py-6 tw:shadow-sm',
      className,
    )}
    {...props}
  />
);

export const CardContent = ({ className, ...props }: React.ComponentProps<'div'>) => (
  <div data-slot="card-content" className={cn('tw:px-6', className)} {...props} />
);
