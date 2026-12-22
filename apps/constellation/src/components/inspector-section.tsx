import { t } from '../i18n';
import NodeRow from './node-row';
import { cn } from '@shared/lib';
import React, { memo } from 'react';
import { FOCUS_RING } from '@ui/styles';
import NodeTypeDot from './node-type-dot';
import type { NodeType, GraphNode } from '../types/graph';
import { SpicetifyIcon, TextComponent } from '@ui/components';

// Indented to the rows it follows, which start at their type dot.
export const MoreNote = ({ count }: { count: number }) => (
  <TextComponent variant="minuet" semanticColor="textSubdued" className="tw:ps-2.5">
    {t('inspector.moreConnections', { count })}
  </TextComponent>
);

export const EmptyNote = ({ canExpand }: { canExpand: boolean }) => (
  <TextComponent variant="minuet" semanticColor="textSubdued">
    {canExpand ? `${t('common.none')} ${t('common.expandHint')}` : t('common.none')}
  </TextComponent>
);

export const TypeCounts = ({ counts }: { counts: readonly [NodeType, number][] }) => (
  <div className="tw:flex tw:flex-wrap tw:gap-x-3 tw:gap-y-1">
    {counts.map(([type, count]) => (
      <span
        key={type}
        className="tw:flex tw:items-center tw:gap-1.5 tw:text-xs tw:text-spice-subtext"
      >
        <NodeTypeDot type={type} />
        {t(`count.${type}`, { count })}
      </span>
    ))}
  </div>
);

type NodeListProps = {
  nodes: readonly GraphNode[];
  limit?: number;
  label?: string;
  ordered?: boolean;
  meta?: (node: GraphNode, index: number) => readonly string[];
  onSelect: (node: GraphNode) => void;
};

export const NodeList = memo(
  ({ nodes, limit = Infinity, label, ordered, meta, onSelect }: NodeListProps) => {
    const List = ordered ? 'ol' : 'ul';
    return (
      <>
        <List aria-label={label} className="tw:flex tw:flex-col tw:gap-0.5">
          {nodes.slice(0, limit).map((node, index) => (
            <NodeRow
              key={node.uri}
              node={node}
              meta={meta?.(node, index)}
              revealTag
              onSelect={() => onSelect(node)}
            />
          ))}
        </List>
        {nodes.length > limit && <MoreNote count={nodes.length - limit} />}
      </>
    );
  },
);
NodeList.displayName = 'NodeList';

type SectionProps = { title: string; collapsible?: boolean; children: React.ReactNode };

const InspectorSection = ({ title, collapsible, children }: SectionProps) => {
  const Section = collapsible ? 'details' : 'section';
  const Title = collapsible ? 'summary' : 'span';
  return (
    // The group is named, so hovering the section does not reveal the tag of every row in it.
    <Section className="tw:group/section tw:border-t tw:border-spice-subtext/10 tw:pt-3">
      <Title
        className={cn(
          'tw:flex tw:items-center tw:justify-between tw:text-xs tw:font-semibold tw:text-spice-text',
          collapsible &&
            cn(
              'tw:-mx-1.5 tw:min-h-6 tw:px-1.5 tw:cursor-pointer tw:list-none tw:rounded',
              FOCUS_RING,
            ),
        )}
      >
        {title}
        {collapsible && (
          <SpicetifyIcon
            icon="chevron-right"
            size={11}
            className="tw:rotate-90 tw:group-open/section:-rotate-90"
          />
        )}
      </Title>
      <div className="tw:flex tw:flex-col tw:gap-2 tw:pt-2">{children}</div>
    </Section>
  );
};

export default InspectorSection;
