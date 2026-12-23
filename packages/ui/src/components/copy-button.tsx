import { t } from '../i18n';
import { cn, notifyError } from '@shared/lib';
import { SpicetifyIcon } from './spicetify-icon';
import React, { useRef, useState, useEffect } from 'react';
import { ButtonSecondary, type ButtonProps } from './button';

const COPY_FEEDBACK_MS = 2000;

type CopyButtonProps = Omit<ButtonProps, 'onClick' | 'iconLeading'> & { getText: () => string };

/** Copies `getText()` and says so for a moment. Its label is "Copy" unless it has children. */
export const CopyButton = ({
  getText,
  buttonSize,
  children = t('copy'),
  ...rest
}: CopyButtonProps) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timerRef.current), []);

  const copy = async () => {
    try {
      await Spicetify.Platform.ClipboardAPI.copy(getText());
    } catch (e) {
      return notifyError(e, t('copyFailed'));
    }
    setCopied(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
  };

  return (
    <ButtonSecondary
      {...rest}
      buttonSize={buttonSize}
      onClick={copy}
      iconLeading={() => (
        <SpicetifyIcon icon={copied ? 'check' : 'copy'} size={buttonSize === 'sm' ? 14 : 16} />
      )}
    >
      {/* Both labels share one cell, so the button keeps its width. */}
      <span aria-live="polite" className="tw:grid tw:justify-items-center tw:*:[grid-area:1/1]">
        <span className={cn(copied && 'tw:invisible')}>{children}</span>
        <span className={cn(!copied && 'tw:invisible')}>{t('copied')}</span>
      </span>
    </ButtonSecondary>
  );
};
