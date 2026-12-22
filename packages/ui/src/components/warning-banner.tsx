import React from 'react';
import { TextComponent } from './text-component';

export const WarningList = ({ warnings }: { warnings: string[] }) => (
  <>
    {warnings.map((w, i) => (
      <TextComponent key={i} variant="mesto" semanticColor="textNegative">
        {w}
      </TextComponent>
    ))}
  </>
);

export const WarningBanner = ({ warnings }: { warnings: string[] }) => {
  if (warnings.length === 0) return null;
  return (
    <div
      role="alert"
      className="tw:flex tw:flex-col tw:gap-1.5 tw:rounded-lg tw:bg-spice-notification-error/10 tw:p-3"
    >
      <WarningList warnings={warnings} />
    </div>
  );
};
