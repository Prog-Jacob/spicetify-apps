import { t } from '../i18n';
import { cn } from '@shared/lib';
import { usePersistentState } from '@shared/hooks';
import React, { useId, useRef, useState } from 'react';
import { FOCUS_RING, PANEL_SURFACE } from '@ui/styles';
import { useGraphPalette } from '../hooks/use-graph-palette';
import { Divider, ButtonPrimary, TextComponent } from '@ui/components';

const Row = ({ label }: { label: string }) => (
  <li className="tw:flex tw:items-start tw:gap-2">
    {/* Centered in the swatch's 16px column, so rows and legend share one text edge. */}
    <span
      aria-hidden
      className="tw:mx-1.25 tw:mt-1.5 tw:size-1.5 tw:shrink-0 tw:rounded-full tw:bg-spice-button/70"
    />
    <TextComponent variant="mesto" semanticColor="textSubdued">
      {label}
    </TextComponent>
  </li>
);

const Swatch = ({ color, label }: { color: string; label: string }) => (
  <span className="tw:flex tw:items-center tw:gap-2">
    <span
      className="tw:inline-block tw:h-2.5 tw:w-4 tw:shrink-0 tw:rounded-full"
      style={{ backgroundColor: color }}
    />
    <TextComponent variant="minuet" semanticColor="textSubdued">
      {label}
    </TextComponent>
  </span>
);

/** The card stays hidden while it `yields` to the inspector; `onOpen` runs before it opens. */
export const useGuide = (yields: boolean, onOpen: () => void) => {
  const [seen, setSeen] = usePersistentState('guide-seen', false);
  const [wanted, setWanted] = useState(!seen);
  const open = wanted && !yields;
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setWanted(false);
    toggleRef.current?.focus();
  };
  const toggle = () => {
    if (!open) onOpen();
    setWanted(!open);
  };
  const dismiss = () => {
    setSeen(true);
    close();
  };
  return { open, panelId, toggleRef, toggle, close, dismiss };
};

type Guide = ReturnType<typeof useGuide>;

export const GuideCard = ({ guide }: { guide: Guide }) => {
  const palette = useGraphPalette();
  return (
    <div
      id={guide.panelId}
      className={cn(
        'tw:animate-fade-in-up tw:absolute tw:inset-x-0 tw:top-0 tw:flex tw:max-h-full tw:flex-col',
        PANEL_SURFACE,
      )}
    >
      <div className="tw:scroll-fade tw:min-h-0 tw:overflow-y-auto tw:p-4 tw:pb-0">
        <TextComponent variant="viola" weight="bold" semanticColor="textBase">
          {t('guide.title')}
        </TextComponent>
        <ul className="tw:mt-3 tw:flex tw:flex-col tw:gap-1.5">
          <Row label={t('guide.click')} />
          <Row label={t('guide.drag')} />
          <Row label={t('guide.mark')} />
          <Row label={t('guide.compare')} />
          <Row label={t('guide.open')} />
          <Row label={t('guide.controls')} />
          <Row label={t('guide.zoom')} />
          <Row label={t('guide.pan')} />
          <Row label={t('guide.keyboard')} />
        </ul>
        <Divider orientation="horizontal" className="tw:mt-3 tw:bg-spice-subtext/10" />
        <div className="tw:mt-3 tw:flex tw:flex-col tw:gap-1.5">
          <Swatch color={palette.link} label={t('guide.legendLibrary')} />
          <Swatch color={palette.color.artist} label={t('edges.collaborations')} />
          <Swatch color={palette.sharedPath} label={t('guide.legendShared')} />
        </div>
      </div>
      <div className="tw:flex tw:shrink-0 tw:justify-end tw:p-4">
        {/* A filled button, so its visible edge meets the content edge in every theme. */}
        <ButtonPrimary buttonSize="sm" onClick={guide.dismiss}>
          {t('guide.dismiss')}
        </ButtonPrimary>
      </div>
    </div>
  );
};

export const GuideToggle = ({ guide: { open, toggle, panelId, toggleRef } }: { guide: Guide }) => (
  <button
    ref={toggleRef}
    type="button"
    aria-expanded={open}
    aria-controls={open ? panelId : undefined}
    onClick={toggle}
    className={cn(
      'tw:flex tw:h-9 tw:items-center tw:px-3 tw:text-xs tw:font-medium tw:transition-colors tw:hover:text-spice-text',
      PANEL_SURFACE,
      open ? 'tw:text-spice-text' : 'tw:text-spice-subtext',
      FOCUS_RING,
    )}
  >
    {open ? t('guide.hide') : t('guide.help')}
  </button>
);
