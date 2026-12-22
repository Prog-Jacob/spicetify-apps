import * as React from 'react';
import { cn } from '@shared/lib';

type ProgressProps = React.ComponentProps<'div'> & {
  /** 0–100; omit while the total is unknown to render an indeterminate bar. */
  value?: number;
  indicatorClassName?: string;
};

export const Progress = ({ className, indicatorClassName, value, ...props }: ProgressProps) => (
  <div
    role="progressbar"
    aria-valuenow={value}
    aria-valuemin={0}
    aria-valuemax={100}
    data-slot="progress"
    className={cn(
      'tw:bg-spice-sidebar tw:relative tw:h-2 tw:w-full tw:overflow-hidden tw:rounded-full',
      className,
    )}
    {...props}
  >
    <div
      data-slot="progress-indicator"
      className={cn(
        'tw:bg-spice-button tw:absolute tw:inset-y-0 tw:start-0 tw:transition-[width]',
        indicatorClassName,
      )}
      style={{ width: `${value ?? 100}%` }}
    />
  </div>
);
