import { t } from '../i18n';
import NodeRow from './node-row';
import TypeFilter from './type-filter';
import { PanelVisible } from './control-dock';
import AddToGraphBox from './add-to-graph-box';
import { searchNodes } from '../graph/node-query';
import { cn, pushTo, toggleInSet } from '@shared/lib';
import { NODE_LEGEND_ORDER } from '../map/node-style';
import { IconButton, SearchField } from '@ui/components';
import type { NodeType, GraphNode } from '../types/graph';
import { SECTION_LABEL, REVEAL_ON_HOVER } from '@ui/styles';
import type { GraphExplorer } from '../hooks/use-graph-explorer';
import React, { memo, useMemo, useState, useCallback, useContext } from 'react';

const COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const CAP = 120;

const byLabel = (a: GraphNode, b: GraphNode) => COLLATOR.compare(a.label, b.label);

type Props = {
  nodes: GraphNode[];
  rootUri: string;
  removed: GraphNode[];
  job: GraphExplorer['job'];
  onAdd: (input: string) => Promise<GraphNode | null>;
  onRemove: (node: GraphNode) => void;
  onRestore: (uri: string) => void;
  onSelect: (node: GraphNode) => void;
};

const NodesTab = ({
  nodes,
  rootUri,
  removed,
  job,
  onAdd,
  onRemove,
  onRestore,
  onSelect,
}: Props) => {
  const visible = useContext(PanelVisible);
  const [query, setQuery] = useState('');
  const [muted, setMuted] = useState<Set<NodeType>>(() => new Set());
  const toggleType = useCallback((type: NodeType) => setMuted((m) => toggleInSet(m, type)), []);

  const byType = useMemo(() => {
    const groups = new Map<NodeType, GraphNode[]>();
    if (visible) for (const node of nodes) pushTo(groups, node.type, node);
    return groups;
  }, [nodes, visible]);

  const q = query.trim();
  const { shown, total } = useMemo(() => {
    const pools = NODE_LEGEND_ORDER.flatMap((type) =>
      muted.has(type) ? [] : [byType.get(type) ?? []],
    );
    if (q) {
      const matched = searchNodes(pools.flat(), q, Infinity);
      return { shown: matched.slice(0, CAP), total: matched.length };
    }
    // A type is sorted only while rows are left to fill, since tracks can run to 100k.
    let rows: GraphNode[] = [];
    for (const pool of pools) if (rows.length < CAP) rows = rows.concat([...pool].sort(byLabel));
    return { shown: rows.slice(0, CAP), total: pools.reduce((sum, { length }) => sum + length, 0) };
  }, [byType, muted, q]);
  const chipTypes = NODE_LEGEND_ORDER.filter((type) => byType.has(type));
  const allHidden = chipTypes.length > 0 && chipTypes.every((type) => muted.has(type));

  return (
    <div className="tw:flex tw:flex-col tw:gap-2.5">
      <AddToGraphBox job={job} onAdd={onAdd} onAdded={onSelect} />
      <SearchField value={query} onChange={setQuery} placeholder={t('manage.search')} />
      <span className={SECTION_LABEL}>{t('manage.filter')}</span>
      <div className="tw:mb-2.5 tw:flex tw:flex-wrap tw:gap-1.5">
        <TypeFilter
          types={chipTypes}
          isActive={(type) => !muted.has(type)}
          onToggle={toggleType}
          count={(type) => byType.get(type)?.length ?? 0}
        />
      </div>

      <span className="tw:sr-only" aria-live="polite">
        {t('controls.resultCount', { count: total })}
      </span>
      <ul className="tw:-mx-1 tw:flex tw:max-h-[42vh] tw:flex-col tw:overflow-y-auto">
        {shown.length === 0 ? (
          <li className="tw:px-2.5 tw:py-3 tw:text-xs tw:text-spice-subtext/70">
            {q
              ? t('controls.noMatches')
              : allHidden
                ? t('manage.allHidden')
                : t('manage.emptyPool')}
          </li>
        ) : (
          shown.map((node) => (
            <NodeRow
              key={node.uri}
              node={node}
              onSelect={() => onSelect(node)}
              trailing={
                // Your own node cannot be removed; the spacer keeps its type tag in the column.
                node.uri === rootUri ? (
                  <span aria-hidden className="tw:size-6 tw:shrink-0" />
                ) : (
                  <IconButton
                    icon="minus"
                    label={t('inspector.remove')}
                    onClick={() => onRemove(node)}
                    size={13}
                    className={cn('tw:size-6', REVEAL_ON_HOVER)}
                  />
                )
              }
            />
          ))
        )}
      </ul>
      {total > CAP && (
        <span className="tw:px-2.5 tw:pt-1.5 tw:text-[11px] tw:text-spice-subtext/70">
          {t('manage.more', { count: total - CAP })}
        </span>
      )}
      {removed.length > 0 && (
        <div className="tw:mt-1 tw:border-t tw:border-spice-subtext/10 tw:pt-2.5">
          <span className={cn(SECTION_LABEL, 'tw:mb-1 tw:block tw:px-1')}>
            {t('manage.removed', { count: removed.length })}
          </span>
          <ul className="tw:-mx-1 tw:flex tw:max-h-40 tw:flex-col tw:overflow-y-auto">
            {removed.map((node) => (
              <NodeRow
                key={node.uri}
                node={node}
                trailing={
                  <IconButton
                    icon="plus-alt"
                    label={t('manage.restore')}
                    onClick={() => onRestore(node.uri)}
                    size={13}
                    className="tw:size-6"
                  />
                }
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default memo(NodesTab);
