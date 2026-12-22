import React from 'react';
import { cn } from '@shared/lib';
import { Card, CardContent } from './card';
import { StatusHeader, type StatusVariant } from './status-header';

type ResultCardProps = Omit<React.ComponentProps<'div'>, 'title'> & {
  variant: StatusVariant;
  title: string;
  actions: React.ReactNode;
};

export const ResultCard = ({
  variant,
  title,
  className,
  children,
  actions,
  ...rest
}: ResultCardProps) => (
  <Card className={cn('tw:animate-fade-in-up tw:border-0 tw:py-5', className)} {...rest}>
    <CardContent className="tw:flex tw:flex-col tw:gap-5">
      <StatusHeader variant={variant} title={title} />
      {children}
      <div className="tw:flex tw:flex-wrap tw:gap-3">{actions}</div>
    </CardContent>
  </Card>
);
