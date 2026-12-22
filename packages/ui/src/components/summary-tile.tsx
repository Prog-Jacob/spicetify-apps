import React from 'react';
import { cn } from '@shared/lib';
import { stagger } from '../lib/stagger';
import { FOCUS_RING } from '../styles/surfaces';
import { SpicetifyIcon } from './spicetify-icon';
import { TextComponent } from './text-component';

type SummaryTileProps = {
  icon: Spicetify.Icon;
  iconClassName?: string;
  value: string;
  label: string;
  active?: boolean;
  trailing?: React.ReactNode;
  index?: number;
  onClick?: () => void;
};

export const SummaryTile = ({
  icon,
  iconClassName,
  value,
  label,
  active,
  trailing,
  index = 0,
  onClick,
}: SummaryTileProps) => {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick && { type: 'button' as const, onClick, 'aria-pressed': active })}
      className={cn(
        'tw:flex tw:animate-fade-in-up tw:items-center tw:gap-3 tw:rounded-lg tw:border-0 tw:p-3 tw:text-start tw:transition-colors',
        onClick && cn('tw:cursor-pointer', FOCUS_RING),
        active
          ? 'tw:bg-spice-highlight-elevated tw:ring-1 tw:ring-spice-button/40'
          : 'tw:bg-spice-highlight/50',
        onClick && !active && 'tw:hover:bg-spice-highlight/80',
      )}
      style={stagger(index, 80)}
    >
      <SpicetifyIcon
        icon={icon}
        className={cn('tw:shrink-0', iconClassName ?? 'tw:text-spice-subtext')}
      />
      <div className="tw:flex tw:min-w-0 tw:flex-col">
        <TextComponent variant="alto" weight="bold">
          {value}
        </TextComponent>
        <TextComponent variant="minuet" semanticColor="textSubdued">
          {label}
        </TextComponent>
      </div>
      {trailing}
    </Tag>
  );
};
