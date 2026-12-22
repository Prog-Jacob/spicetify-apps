import { t } from '../i18n';
import { rovingIndex } from '@ui/lib';
import { NodeRowContent } from './node-row';
import { SearchField } from '@ui/components';
import type { GraphNode } from '../types/graph';
import { searchNodes } from '../graph/node-query';
import React, { memo, useId, useMemo, useState } from 'react';

type Props = {
  nodes: GraphNode[];
  onPick: (node: GraphNode) => void;
};

const NodeSearchBox = ({ nodes, onPick }: Props) => {
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);

  const results = useMemo(() => (query ? searchNodes(nodes, query) : []), [nodes, query]);
  const activeIndex = results.length ? Math.min(active, results.length - 1) : 0;
  const showList = open && query.length > 0;

  const retype = (value: string) => {
    setQuery(value);
    setActive(0);
    setOpen(true);
  };

  const close = () => {
    setQuery('');
    setActive(0);
    setOpen(false);
  };

  const pick = (node: GraphNode) => {
    onPick(node);
    close();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (showList) {
        e.preventDefault();
        setOpen(false);
      }
      return;
    }
    if (!results.length) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      pick(results[activeIndex]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setActive(rovingIndex(e, activeIndex, results.length));
    }
  };

  return (
    <div
      className="tw:relative"
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <SearchField
        value={query}
        onChange={retype}
        onClear={close}
        placeholder={t('controls.search')}
        className="tw:h-9"
        role="combobox"
        aria-expanded={showList}
        aria-controls={showList ? listId : undefined}
        aria-activedescendant={showList && results.length ? `${listId}-${activeIndex}` : undefined}
        aria-autocomplete="list"
        onKeyDown={onKeyDown}
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          // Keep focus in the field so a click selects instead of blurring the popup shut first.
          onMouseDown={(e) => e.preventDefault()}
          // The card-colored haze below fades out the dock rows the list cuts, so it ends in a gap.
          className="tw:absolute tw:inset-x-0 tw:top-full tw:z-20 tw:mt-1 tw:overflow-hidden tw:rounded-xl tw:border tw:border-spice-subtext/20 tw:bg-spice-card/95 tw:shadow-[0_20px_25px_-5px_rgb(0_0_0/0.1),0_16px_16px_var(--spice-card)] tw:backdrop-blur"
        >
          {results.length === 0 ? (
            <li className="tw:px-3 tw:py-2.5 tw:text-xs tw:text-spice-subtext/70">
              {t('controls.noMatches')}
            </li>
          ) : (
            <>
              <li
                aria-hidden
                className="tw:px-3 tw:pb-1 tw:pt-2 tw:text-[11px] tw:font-semibold tw:text-spice-subtext/70"
              >
                {t('controls.topResults', { count: results.length })}
              </li>
              {results.map((node, i) => (
                <li
                  key={node.uri}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(node)}
                  className={`tw:group tw:flex tw:cursor-pointer tw:items-center tw:gap-2.5 tw:px-3 tw:py-1.5 tw:text-start ${
                    i === activeIndex ? 'tw:bg-spice-text/[0.08]' : ''
                  }`}
                >
                  <NodeRowContent node={node} />
                </li>
              ))}
            </>
          )}
        </ul>
      )}
    </div>
  );
};

export default memo(NodeSearchBox);
