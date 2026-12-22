import React from 'react';
import { t } from '../i18n';
import { Progress } from './progress';
import { ButtonTertiary } from './button';
import { Card, CardContent } from './card';
import { TextComponent } from './text-component';
import type { ProgressInfo } from '@shared/types';

type ProgressCardProps = {
  progress: ProgressInfo;
  onCancel: () => void;
};

/** A zero `total` means "not yet known": the bar is indeterminate and the counter hidden. */
export const ProgressCard = ({ progress, onCancel }: ProgressCardProps) => {
  const known = progress.total > 0;
  const percent = known ? Math.round((progress.current / progress.total) * 100) : undefined;

  return (
    <Card className="tw:animate-fade-in-up tw:border-0 tw:py-5">
      <CardContent className="tw:flex tw:flex-col tw:gap-3">
        <div role="status" className="tw:flex tw:items-center tw:justify-between tw:gap-3">
          <TextComponent variant="mesto" weight="bold" className="tw:truncate">
            {t('progress.label', { label: progress.label })}
          </TextComponent>
          {known && (
            <TextComponent variant="minuet" semanticColor="textSubdued" className="tw:tabular-nums">
              {t('progress.counter', { current: progress.current, total: progress.total })}
            </TextComponent>
          )}
        </div>

        <Progress
          value={percent}
          aria-label={progress.label}
          indicatorClassName="tw:bg-gradient-to-r tw:from-spice-button tw:via-spice-button-active tw:to-spice-button tw:bg-[length:200%_100%] tw:animate-shimmer tw:rtl:[animation-direction:reverse]"
        />

        <ButtonTertiary onClick={onCancel} buttonSize="sm" className="tw:self-start">
          {t('cancel')}
        </ButtonTertiary>
      </CardContent>
    </Card>
  );
};
