import { t } from '../i18n';
import NodeRow from './node-row';
import NodeTypeDot from './node-type-dot';
import React, { memo, useMemo } from 'react';
import { TextComponent } from '@ui/components';
import { cn, openUriInClient } from '@shared/lib';
import { FOCUS_RING_INSET } from '@ui/styles';
import type { GraphNode } from '../types/graph';
import type { GraphView } from '../hooks/use-graph-view';
import type { SongBridge } from '../graph/song-bridges';
import { MATCH_TYPES, type FriendMatch } from '../graph/friend-matches';

const BRIDGES_SHOWN = 8;
const SONGS_PER_BRIDGE = 4;
const ITEMS_SHOWN = 60;

export type CommonMusic = {
  withLabel: string;
  counts?: FriendMatch['counts'];
  items: GraphNode[];
  bridges: SongBridge[];
};

type Props = CommonMusic & { view: GraphView; onSelect: (node: GraphNode) => void };

const PlaylistLink = ({ node, onSelect }: { node: GraphNode; onSelect: () => void }) => (
  <button
    type="button"
    onClick={onSelect}
    className={cn(
      'min-w-0 truncate rounded border-0 bg-transparent p-0 text-start text-xs font-semibold text-spice-text hover:underline',
      FOCUS_RING_INSET,
    )}
  >
    {node.label}
  </button>
);

/** What a profile has in common with you: songs linked through playlists, then everything else. */
const CommonMusicSection = ({ withLabel, counts, items, bridges, view, onSelect }: Props) => {
  // An album or artist known only from credits has no place on the map; Spotify can open it.
  const pick = (node: GraphNode) =>
    view.graph.node(node.uri) ? onSelect(node) : openUriInClient(node.uri);
  const linked = useMemo(
    () => new Set(bridges.flatMap(({ tracks }) => tracks.map(({ uri }) => uri))),
    [bridges],
  );
  const others = useMemo(
    () => items.filter((item) => item.type !== 'track' || !linked.has(item.uri)),
    [items, linked],
  );
  const shownBridges = bridges.slice(0, BRIDGES_SHOWN);
  const shownOthers = others.slice(0, ITEMS_SHOWN);

  return (
    <div className="flex flex-col gap-2 border-t border-spice-subtext/10 pt-3">
      <span className="text-xs font-semibold text-spice-text">{withLabel}</span>
      {counts && items.length > 0 ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {MATCH_TYPES.filter((type) => counts[type] > 0).map((type) => (
            <span key={type} className="flex items-center gap-1.5 text-xs text-spice-subtext">
              <NodeTypeDot type={type} className="h-2 w-2" />
              {t(`count.${type}`, { count: counts[type] })}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-spice-subtext">{t('common.none')}</p>
      )}

      {shownBridges.length > 0 && (
        <div className="flex flex-col gap-1.5 pt-1">
          <span className="text-xs font-semibold text-spice-text">{t('common.bridges')}</span>
          <ul aria-label={t('common.bridges')} className="flex flex-col gap-2">
            {shownBridges.map(({ mine, theirs, tracks }) => (
              <li key={`${mine.uri}|${theirs.uri}`} className="flex flex-col gap-0.5">
                <div className="flex min-w-0 items-center gap-1.5 px-2.5">
                  <NodeTypeDot type="playlist" className="h-2 w-2 shrink-0" />
                  <PlaylistLink node={mine} onSelect={() => onSelect(mine)} />
                  <span aria-hidden className="shrink-0 text-xs text-spice-subtext">
                    →
                  </span>
                  <PlaylistLink node={theirs} onSelect={() => onSelect(theirs)} />
                  <span className="ms-auto shrink-0 text-[11px] tabular-nums text-spice-subtext">
                    {t('count.track', { count: tracks.length })}
                  </span>
                </div>
                <ul className="flex flex-col">
                  {tracks.slice(0, SONGS_PER_BRIDGE).map((track) => (
                    <NodeRow
                      key={track.uri}
                      type={track.type}
                      label={track.label}
                      revealTag
                      onSelect={() => onSelect(track)}
                    />
                  ))}
                </ul>
                {tracks.length > SONGS_PER_BRIDGE && (
                  <span className="px-2.5 text-[11px] text-spice-subtext">
                    {t('common.moreSongs', { count: tracks.length - SONGS_PER_BRIDGE })}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {bridges.length > BRIDGES_SHOWN && (
            <TextComponent variant="minuet" semanticColor="textSubdued">
              {t('common.moreBridges', { count: bridges.length - BRIDGES_SHOWN })}
            </TextComponent>
          )}
        </div>
      )}

      {shownOthers.length > 0 && (
        <div className="flex flex-col gap-1 pt-1">
          {shownBridges.length > 0 && (
            <span className="text-xs font-semibold text-spice-text">{t('common.other')}</span>
          )}
          <ul className="flex flex-col gap-0.5">
            {shownOthers.map((item) => (
              <NodeRow
                key={item.uri}
                type={item.type}
                label={item.label || t(`type.${item.type}`)}
                revealTag
                onSelect={() => pick(item)}
              />
            ))}
          </ul>
          {others.length > ITEMS_SHOWN && (
            <TextComponent variant="minuet" semanticColor="textSubdued">
              {t('inspector.moreConnections', { count: others.length - ITEMS_SHOWN })}
            </TextComponent>
          )}
        </div>
      )}
    </div>
  );
};

export default memo(CommonMusicSection);
