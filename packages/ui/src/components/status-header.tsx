import React from 'react';
import { cn } from '@shared/lib';
import { SpicetifyIcon } from './spicetify-icon';
import { TextComponent } from './text-component';

export type StatusVariant = 'success' | 'warning' | 'error';

const VARIANT_STYLES: Record<
  StatusVariant,
  { icon: Spicetify.Icon; className: string; semanticColor?: string }
> = {
  success: { icon: 'check-alt-fill', className: 'tw:bg-spice-button tw:text-spice-main' },
  warning: { icon: 'exclamation-circle', className: 'tw:text-spice-button' },
  error: {
    icon: 'x',
    className: 'tw:bg-spice-notification-error/20 tw:text-spice-notification-error',
    semanticColor: 'textNegative',
  },
};

type StatusHeaderProps = {
  variant: StatusVariant;
  title: string;
};

export const StatusHeader = ({ variant, title }: StatusHeaderProps) => {
  const { icon, className, semanticColor } = VARIANT_STYLES[variant];
  return (
    <div className="tw:flex tw:items-center tw:gap-2.5">
      <div
        className={cn(
          'tw:flex tw:size-8 tw:shrink-0 tw:animate-scale-in tw:items-center tw:justify-center tw:rounded-full',
          className,
        )}
      >
        <SpicetifyIcon icon={icon} size={18} />
      </div>
      <TextComponent as="h2" variant="ballad" weight="bold" semanticColor={semanticColor}>
        {title}
      </TextComponent>
    </div>
  );
};
