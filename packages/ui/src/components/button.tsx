import { cn } from '@shared/lib';
import { FOCUS_RING } from '../styles/surfaces';
import { resolveNativeComponent } from '../lib/resolve-native-component';
import React, { forwardRef, type ComponentProps, type ComponentType } from 'react';

export type ButtonProps = ComponentProps<'button'> & {
  buttonSize?: 'sm' | 'md' | 'lg';
  iconLeading?: () => React.ReactNode;
  iconTrailing?: () => React.ReactNode;
};

type Variant = 'primary' | 'secondary' | 'tertiary';

const SIZES = {
  sm: 'tw:px-3 tw:py-1 tw:text-xs',
  md: 'tw:px-4 tw:py-1.5 tw:text-sm',
  lg: 'tw:px-6 tw:py-2 tw:text-base',
};
const BASE = cn(
  'tw:inline-flex tw:items-center tw:justify-center tw:gap-1.5 tw:rounded-full tw:font-semibold tw:transition-colors tw:disabled:pointer-events-none tw:disabled:opacity-50',
  FOCUS_RING,
);
const VARIANTS: Record<Variant, string> = {
  primary: 'tw:bg-spice-button tw:text-spice-main tw:hover:opacity-90',
  secondary:
    'tw:border tw:border-spice-subtext/40 tw:bg-transparent tw:text-spice-text tw:hover:bg-spice-highlight/20',
  tertiary:
    'tw:border tw:border-transparent tw:bg-transparent tw:text-spice-text tw:hover:bg-spice-highlight/20',
};

const makeFallback = (variant: Variant): ComponentType<ButtonProps> => {
  const Fallback = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ buttonSize = 'md', className, iconLeading, iconTrailing, children, ...rest }, ref) => (
      <button
        ref={ref}
        type="button"
        className={cn(BASE, SIZES[buttonSize], VARIANTS[variant], className)}
        {...rest}
      >
        {iconLeading?.()}
        {children}
        {iconTrailing?.()}
      </button>
    ),
  );
  Fallback.displayName = `Button-${variant}`;
  return Fallback as ComponentType<ButtonProps>;
};

/** Spotify's own buttons when available (they track the theme exactly), with matching fallbacks. */
export const ButtonPrimary = resolveNativeComponent<ButtonProps>(
  'ButtonPrimary',
  makeFallback('primary'),
);
export const ButtonSecondary = resolveNativeComponent<ButtonProps>(
  'ButtonSecondary',
  makeFallback('secondary'),
);
export const ButtonTertiary = resolveNativeComponent<ButtonProps>(
  'ButtonTertiary',
  makeFallback('tertiary'),
);
