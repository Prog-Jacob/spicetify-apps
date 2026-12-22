import React from 'react';
import { t } from '../i18n';
import { Input } from './input';
import { cn } from '@shared/lib';
import { FOCUS_RING } from '../styles/surfaces';
import { SpicetifyIcon } from './spicetify-icon';

type SearchFieldProps = Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
};

export const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(
  ({ value, onChange, onClear, placeholder, className, ...rest }, ref) => (
    <div className={cn('tw:relative tw:flex tw:min-w-0', className)}>
      <span className="tw:pointer-events-none tw:absolute tw:inset-y-0 tw:start-2.5 tw:flex tw:items-center tw:text-spice-subtext">
        <SpicetifyIcon icon="search" size={14} />
      </span>
      <Input
        ref={ref}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="tw:px-8"
        {...rest}
      />
      {value && (
        <button
          type="button"
          onClick={onClear ?? (() => onChange(''))}
          aria-label={t('filter.clear')}
          className={cn(
            'tw:absolute tw:inset-y-0 tw:end-1.5 tw:flex tw:w-6 tw:items-center tw:justify-center tw:rounded-md tw:text-spice-subtext tw:transition-colors tw:hover:text-spice-text',
            FOCUS_RING,
          )}
        >
          <SpicetifyIcon icon="x" size={14} />
        </button>
      )}
    </div>
  ),
);
SearchField.displayName = 'SearchField';
