import { t } from '../i18n';
import { TILE_GRID } from '@ui/styles';
import React, { useState } from 'react';
import { ALL_DATA_TYPES } from '../data-types';
import ContentPreview from './content-preview';
import { toJson, downloadJson } from '@shared/lib';
import { EXPORT_FILENAME_PREFIX } from '../constants';
import type { DataType, ExportResult } from '../types/export';
import {
  CopyButton,
  ResultCard,
  SummaryTile,
  SpicetifyIcon,
  ButtonPrimary,
  TextComponent,
  WarningBanner,
  ButtonTertiary,
} from '@ui/components';

type ExportSummaryProps = {
  result: ExportResult;
  onNewExport: () => void;
};

// Outside the component, so React runs it once and not on every render.
const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

const ExportSummary = ({ result, onNewExport }: ExportSummaryProps) => {
  const { data, warnings, userName } = result;
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState<DataType | null>(null);

  const items = ALL_DATA_TYPES.map(({ type, labelKey, icon, getCount }) => ({
    type,
    label: t(labelKey),
    icon,
    count: getCount(data),
  })).filter((item) => item.count > 0);

  const isPartial = warnings.length > 0;

  const download = () => {
    const name = [EXPORT_FILENAME_PREFIX, userName].filter(Boolean).join('-');
    setSavedAs(downloadJson(data, name));
  };

  return (
    <ResultCard
      variant={isPartial ? 'warning' : 'success'}
      title={isPartial ? t('summary.partial') : t('summary.complete')}
      actions={
        <>
          <ButtonPrimary
            onClick={download}
            buttonSize="md"
            iconLeading={() => <SpicetifyIcon icon="download" size={16} />}
          >
            {t('download')}
          </ButtonPrimary>
          <CopyButton buttonSize="md" getText={() => toJson(data)} />
          <ButtonTertiary onClick={onNewExport} buttonSize="md">
            {t('summary.newExport')}
          </ButtonTertiary>
        </>
      }
      status={
        savedAs && (
          <div ref={reveal} className="tw:scroll-mb-6 tw:pt-3 tw:break-words">
            <TextComponent variant="mesto" semanticColor="textSubdued">
              {t('saved')} <bdi className="tw:text-spice-text tw:select-all">{savedAs}</bdi>
            </TextComponent>
          </div>
        )
      }
    >
      {items.length > 0 && (
        <div className={TILE_GRID}>
          {items.map(({ type, label, count, icon }, i) => (
            <SummaryTile
              key={type}
              icon={icon}
              value={t.number(count)}
              label={label}
              index={i}
              onClick={() => setPreviewing(type)}
              trailing={
                <SpicetifyIcon
                  icon="chevron-right"
                  size={12}
                  className="tw:ms-auto tw:shrink-0 tw:text-spice-subtext/50 tw:rtl:rotate-180"
                />
              }
            />
          ))}
        </div>
      )}

      <WarningBanner warnings={warnings} />

      {previewing && (
        <ContentPreview type={previewing} data={data} onClose={() => setPreviewing(null)} />
      )}
    </ResultCard>
  );
};

export default ExportSummary;
