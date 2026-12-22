import React from 'react';
import { t } from '../i18n';
import { cn } from '@shared/lib';
import { PANEL_SURFACE } from '@ui/styles';
import { Divider, IconButton } from '@ui/components';

type Props = {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
};

const GraphNavControls = ({ onZoomIn, onZoomOut, onFit }: Props) => (
  <div className={cn('tw:flex tw:h-9 tw:items-center tw:gap-0.5 tw:px-1', PANEL_SURFACE)}>
    <IconButton icon="plus2px" label={t('nav.zoomIn')} onClick={onZoomIn} className="tw:size-7" />
    <IconButton icon="minus" label={t('nav.zoomOut')} onClick={onZoomOut} className="tw:size-7" />
    <Divider className="tw:mx-0.5 tw:my-2 tw:h-auto tw:self-stretch tw:bg-spice-subtext/12" />
    <IconButton icon="fullscreen" label={t('nav.fit')} onClick={onFit} className="tw:size-7" />
  </div>
);

export default GraphNavControls;
