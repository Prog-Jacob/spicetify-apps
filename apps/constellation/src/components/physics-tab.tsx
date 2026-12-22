import React from 'react';
import { t } from '../i18n';
import type { usePhysics } from '../hooks/use-physics';
import { PHYSICS, type PhysicsParams } from '../map/layout/force-config';
import { ToggleChip, SpicetifyIcon, Slider, ActionButton } from '@ui/components';

const FORMAT: Record<keyof PhysicsParams, (value: number) => string> = {
  repulsion: (v) => t.number(Math.round(v)),
  linkLength: (v) => t('physics.linkLengthValue', { value: v }),
  gravity: (v) => t.number(v),
  spacing: (v) => t('physics.spacingValue', { value: Math.round(v) }),
};

const KNOBS = Object.keys(FORMAT) as (keyof PhysicsParams)[];

type Props = { physics: ReturnType<typeof usePhysics> };

const PhysicsTab = ({
  physics: { params, frozen, isDefault, setParam, toggleFrozen, reset },
}: Props) => (
  <div className="tw:flex tw:flex-col tw:gap-3.5">
    {KNOBS.map((key) => (
      <Slider
        key={key}
        label={t(`physics.${key}`)}
        value={params[key]}
        min={PHYSICS[key].min}
        max={PHYSICS[key].max}
        step={PHYSICS[key].step}
        valueLabel={FORMAT[key](params[key])}
        onChange={(value) => setParam(key, value)}
      />
    ))}

    <div className="tw:flex tw:items-center tw:justify-between tw:gap-2 tw:pt-0.5">
      <ToggleChip active={frozen} onToggle={toggleFrozen} variant="outline">
        <SpicetifyIcon icon="pause" size={11} />
        {t('physics.freeze')}
      </ToggleChip>
      <ActionButton icon="repeat" onClick={reset} disabled={isDefault} className="tw:h-6.5">
        {t('physics.reset')}
      </ActionButton>
    </div>
  </div>
);

export default PhysicsTab;
