import React from 'react';
import { t } from '../i18n';
import { Pill } from './pill';
import { cn, REPO_RAW } from '@shared/lib';
import { IconButton } from './icon-button';
import { CopyButton } from './copy-button';
import { FOCUS_RING } from '../styles/surfaces';
import { SpicetifyIcon } from './spicetify-icon';
import { TextComponent } from './text-component';
import { usePersistentState, useUpdateCheck } from '@shared/hooks';

const INSTALL_COMMAND = navigator.userAgent.toLowerCase().includes('windows')
  ? `iex "& { $(iwr -useb ${REPO_RAW}/install.ps1) } ${__APP_NAME__}"`
  : `curl -fsSL ${REPO_RAW}/install.sh | bash -s ${__APP_NAME__}`;

/** Fetches GitHub releases itself; renders nothing until a newer version exists. */
export const UpdateBanner = ({ className }: { className?: string }) => {
  const update = useUpdateCheck();
  const [dismissed, setDismissed] = usePersistentState<string | null>('update-dismissed', null);

  if (!update || dismissed === update.url) return null;

  return (
    <div className={className}>
      <div className="tw:relative tw:flex tw:animate-fade-in-up tw:flex-wrap tw:items-center tw:gap-x-3 tw:gap-y-1 tw:overflow-hidden tw:rounded-lg tw:bg-spice-card tw:py-2.5 tw:pe-2.5 tw:ps-4 tw:text-spice-text">
        <div className="tw:absolute tw:inset-y-2.5 tw:start-0 tw:w-1 tw:rounded-e-sm tw:bg-spice-button" />

        <div className="tw:flex tw:size-8 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:bg-spice-button/20 tw:text-spice-button">
          <SpicetifyIcon icon="download" size={16} />
        </div>

        <div className="tw:flex tw:min-w-0 tw:flex-1 tw:basis-52 tw:flex-wrap tw:items-center tw:gap-x-2 tw:gap-y-0.5">
          <TextComponent variant="mesto" className="tw:truncate">
            {t('update.available', { appName: __APP_DISPLAY_NAME__ })}
          </TextComponent>
          <Pill className="tw:shrink-0 tw:text-spice-subtext">
            <span dir="ltr">{`v${__APP_VERSION__} → v${update.version}`}</span>
          </Pill>
        </div>

        <div className="tw:ms-auto tw:flex tw:shrink-0 tw:items-center tw:gap-1">
          <CopyButton
            buttonSize="sm"
            title={t('update.copyCommand')}
            getText={() => INSTALL_COMMAND}
          >
            {t('update.update')}
          </CopyButton>

          <a
            href={update.url}
            target="_blank"
            rel="noopener noreferrer"
            title={t('update.viewRelease')}
            className={cn(
              'tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:px-3 tw:py-1 tw:text-xs tw:font-semibold tw:text-spice-text tw:no-underline tw:transition-colors tw:hover:bg-spice-highlight/20',
              FOCUS_RING,
            )}
          >
            <SpicetifyIcon icon="external-link" size={14} />
            {t('update.release')}
          </a>

          <IconButton
            icon="x"
            size={14}
            shape="round"
            label={t('update.dismiss')}
            onClick={() => setDismissed(update.url)}
          />
        </div>
      </div>
    </div>
  );
};
