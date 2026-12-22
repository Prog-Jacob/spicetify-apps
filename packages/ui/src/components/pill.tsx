import React from 'react';
import { cn } from '@shared/lib';

const VARIANT_STYLES = {
  neutral: 'tw:border tw:border-spice-subtext/20 tw:bg-spice-subtext/10',
  error: 'tw:bg-spice-notification-error/15 tw:text-spice-notification-error',
} as const;

type PillProps = {
  variant?: keyof typeof VARIANT_STYLES;
  className?: string;
  children: React.ReactNode;
};

export const Pill = ({ variant = 'neutral', className, children }: PillProps) => (
  <span
    className={cn(
      'tw:rounded-full tw:px-2 tw:py-0.5 tw:text-[11px]',
      VARIANT_STYLES[variant],
      className,
    )}
  >
    {children}
  </span>
);
