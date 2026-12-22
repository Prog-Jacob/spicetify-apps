import React from 'react';
import { t } from '../i18n';
import { SpicetifyIcon, Divider } from '@ui/components';
import { PANEL_SURFACE, FOCUS_RING_INSET } from '@ui/styles';

type Props = {
  onExportImage: () => void;
  onExportData: () => void;
};

const itemClass = `tw:flex tw:self-stretch tw:items-center tw:px-3 tw:text-xs tw:font-medium tw:text-spice-subtext tw:transition-colors tw:hover:bg-spice-highlight/25 tw:hover:text-spice-text ${FOCUS_RING_INSET}`;

const GraphExportToolbar = ({ onExportImage, onExportData }: Props) => (
  <div className={`tw:flex tw:h-9 tw:shrink-0 tw:items-center tw:overflow-hidden ${PANEL_SURFACE}`}>
    <span className="tw:flex tw:items-center tw:gap-1.5 tw:ps-3 tw:pe-2 tw:text-spice-subtext">
      <SpicetifyIcon icon="download" size={13} />
      <span className="tw:text-[11px] tw:font-semibold">{t('actions.export')}</span>
    </span>
    <Divider className="tw:my-1.5 tw:h-auto tw:self-stretch" />
    <button type="button" className={itemClass} onClick={onExportImage}>
      {t('actions.image')}
    </button>
    <Divider className="tw:my-1.5 tw:h-auto tw:self-stretch" />
    <button type="button" className={itemClass} onClick={onExportData}>
      {t('actions.data')}
    </button>
  </div>
);

export default GraphExportToolbar;
