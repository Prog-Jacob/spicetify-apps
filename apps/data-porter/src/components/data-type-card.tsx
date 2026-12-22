import React from 'react';
import { t } from '../i18n';
import { cn } from '@shared/lib';
import { FOCUS_RING } from '@ui/styles';
import { Pill, TextComponent, SpicetifyIcon } from '@ui/components';

type DataTypeCardProps = {
  icon: Spicetify.Icon;
  label: string;
  description: string;
  selected: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onPreview?: () => void;
  count?: number;
  badge?: string;
};

// The toggle is a childless button stretched under the content, so the
// preview pill can be a real sibling <button> (no interactive nesting
// inside role="switch"). Content is pointer-events-none to let clicks
// fall through to the toggle.
const DataTypeCard = ({
  icon,
  label,
  description,
  selected,
  disabled,
  onToggle,
  onPreview,
  count,
  badge,
}: DataTypeCardProps) => (
  <div
    className={cn(
      'tw:group tw:relative tw:flex tw:items-center tw:gap-4 tw:rounded-xl tw:border tw:p-4 tw:transition-[background-color,border-color,box-shadow] tw:duration-150',
      selected
        ? 'tw:border-spice-button/40 tw:bg-spice-highlight-elevated tw:hover:shadow-lg tw:hover:shadow-spice-shadow/30'
        : 'tw:border-transparent tw:bg-spice-card tw:hover:bg-spice-highlight tw:hover:shadow-md tw:hover:shadow-spice-shadow/20',
    )}
  >
    <button
      role="switch"
      aria-checked={selected}
      aria-label={t('dataType.include', { label })}
      disabled={disabled}
      onClick={onToggle}
      className={cn(
        'tw:absolute tw:inset-0 tw:rounded-xl tw:border-0 tw:bg-transparent',
        FOCUS_RING,
        disabled ? 'tw:cursor-default' : 'tw:cursor-pointer',
      )}
    />

    <div
      className={cn(
        'tw:pointer-events-none tw:flex tw:size-10 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:transition-colors tw:duration-150',
        selected
          ? 'tw:bg-spice-button/20 tw:text-spice-button'
          : 'tw:bg-spice-sidebar tw:text-spice-subtext',
      )}
    >
      <SpicetifyIcon icon={icon} size={20} />
    </div>

    {/* The text column is narrower than the badge, so the badge sits on the top border. */}
    {badge && (
      <Pill className="tw:pointer-events-none tw:absolute tw:end-4 tw:top-0 tw:-translate-y-1/2 tw:whitespace-nowrap tw:bg-spice-main">
        {badge}
      </Pill>
    )}

    <div className="tw:pointer-events-none tw:flex tw:min-w-0 tw:flex-1 tw:flex-col tw:gap-0.5">
      <TextComponent variant="viola" weight="bold">
        {label}
      </TextComponent>
      <TextComponent variant="minuet" semanticColor="textSubdued">
        {description}
      </TextComponent>
      {count !== undefined &&
        (onPreview ? (
          <button
            type="button"
            onClick={onPreview}
            aria-label={t('preview.open', { label })}
            className={cn(
              'tw:pointer-events-auto tw:z-10 tw:flex tw:h-6 tw:cursor-pointer tw:items-center tw:gap-1 tw:self-start tw:whitespace-nowrap tw:rounded-full tw:border-0 tw:bg-spice-subtext/10 tw:px-2 tw:text-xs tw:text-spice-subtext tw:transition-colors tw:hover:bg-spice-button/20 tw:hover:text-spice-button',
              FOCUS_RING,
            )}
          >
            {t('dataType.itemCount', { count })}
            <SpicetifyIcon icon="chevron-right" size={10} className="tw:rtl:rotate-180" />
          </button>
        ) : (
          <TextComponent variant="minuet" semanticColor="textSubdued">
            {t('dataType.itemCount', { count })}
          </TextComponent>
        ))}
    </div>

    <div
      className={cn(
        'tw:pointer-events-none tw:flex tw:size-6 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:border-2 tw:transition-colors tw:duration-150',
        selected
          ? 'tw:animate-scale-in tw:border-spice-button tw:bg-spice-button tw:text-spice-main'
          : 'tw:border-spice-subtext/30 tw:bg-transparent tw:group-hover:border-spice-subtext/60',
      )}
    >
      {selected && <SpicetifyIcon icon="check-alt-fill" size={14} />}
    </div>
  </div>
);

export default DataTypeCard;
