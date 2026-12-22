import * as React from 'react';
import { TextComponent } from './text-component';

type PageShellProps = {
  title: string;
  subtitle?: string;
  version?: string;
  banner?: React.ReactNode;
  navButton?: React.ReactNode;
  children: React.ReactNode;
};

export const PageShell = ({
  title,
  subtitle,
  version,
  banner,
  navButton,
  children,
}: PageShellProps) => (
  <div className="tw:mx-auto tw:flex tw:max-w-5xl tw:flex-col tw:gap-8 tw:px-6 tw:pb-6 tw:pt-16">
    {banner}
    <header className="tw:flex tw:items-start tw:justify-between tw:gap-4">
      <div className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col tw:gap-2">
        <div className="tw:flex tw:items-baseline tw:gap-3">
          <TextComponent as="h1" variant="canon" weight="bold">
            {title}
          </TextComponent>
          {version && (
            <span
              dir="ltr"
              className="tw:rounded tw:bg-spice-card tw:px-1.5 tw:py-0.5 tw:text-[11px] tw:text-spice-subtext"
            >
              v{version}
            </span>
          )}
        </div>
        {subtitle && (
          <TextComponent variant="viola" semanticColor="textSubdued">
            {subtitle}
          </TextComponent>
        )}
      </div>
      {navButton && <div className="tw:shrink-0 tw:pt-1">{navButton}</div>}
    </header>
    {children}
  </div>
);
