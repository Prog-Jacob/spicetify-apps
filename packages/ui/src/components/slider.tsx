import React from 'react';
import { cn } from '@shared/lib';
import { FOCUS_RING } from '../styles/surfaces';

const THUMB_PX = 14;

// Spotify pads every range input 48px and outranks utilities: hence `p-0!` and an inline track.
const TRACK = cn(
  'tw:m-0 tw:w-full tw:cursor-pointer tw:appearance-none tw:rounded-full tw:p-0!',
  'tw:[&::-webkit-slider-thumb]:size-3.5 tw:[&::-webkit-slider-thumb]:appearance-none tw:[&::-webkit-slider-thumb]:rounded-full',
  'tw:[&::-webkit-slider-thumb]:border-0 tw:[&::-webkit-slider-thumb]:bg-spice-button tw:[&::-webkit-slider-thumb]:shadow-md',
  FOCUS_RING,
  'tw:focus-visible:ring-offset-2 tw:focus-visible:ring-offset-spice-card',
  // Chromium mirrors a range input under rtl, so the physical fill gradient follows the text flow.
  'tw:rtl:[--flow-end:left]',
);

const fillTo = (ratio: number): string =>
  `linear-gradient(to var(--flow-end, right), var(--spice-button) calc(${ratio * 100}% + ${(
    (0.5 - ratio) *
    THUMB_PX
  ).toFixed(2)}px), color-mix(in srgb, var(--spice-text) 40%, transparent) 0)`;

type TrackProps = Omit<React.ComponentProps<'input'>, 'type' | 'value' | 'onChange'> & {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  thin?: boolean;
};

/** A bare themed range input; label it with `aria-label` or wrap it in a `<label>`. */
export const SliderTrack = React.forwardRef<HTMLInputElement, TrackProps>(
  ({ value, min, max, step, onChange, thin, className, style, ...rest }, ref) => {
    const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
    return (
      <input
        ref={ref}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ backgroundImage: fillTo(ratio), ...style }}
        className={cn(TRACK, thin ? 'tw:h-1' : 'tw:h-1.5', className)}
        {...rest}
      />
    );
  },
);
SliderTrack.displayName = 'SliderTrack';

type LabeledProps = Omit<TrackProps, 'thin' | 'aria-valuetext'> & {
  label: string;
  /** Displayed current value, e.g. `1.25×`; spoken via `aria-valuetext`, not the label. */
  valueLabel?: string;
};

export const Slider = ({ label, valueLabel, className, ...track }: LabeledProps) => (
  <label className={cn('tw:flex tw:flex-col tw:gap-1.5', className)}>
    <span className="tw:flex tw:items-center tw:justify-between tw:gap-2 tw:text-xs">
      <span className="tw:font-medium tw:text-spice-text">{label}</span>
      {valueLabel !== undefined && (
        <span aria-hidden className="tw:tabular-nums tw:text-spice-subtext">
          {valueLabel}
        </span>
      )}
    </span>
    <SliderTrack {...track} aria-valuetext={valueLabel} />
  </label>
);

export const InlineSlider = ({ label, valueLabel, className, ...track }: LabeledProps) => (
  <label className={cn('tw:flex tw:items-center tw:gap-2', className)}>
    <span className="tw:whitespace-nowrap tw:text-[11px] tw:font-medium tw:text-spice-subtext">
      {label}
    </span>
    <span className="tw:flex tw:min-w-0 tw:flex-1">
      <SliderTrack thin {...track} aria-valuetext={valueLabel} />
    </span>
    {valueLabel !== undefined && (
      <span
        aria-hidden
        className="tw:tabular-nums tw:text-[11px] tw:font-semibold tw:text-spice-text"
      >
        {valueLabel}
      </span>
    )}
  </label>
);
