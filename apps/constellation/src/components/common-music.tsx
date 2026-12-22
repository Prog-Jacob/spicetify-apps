import { t } from '../i18n';
import React, { memo } from 'react';
import { FOCUS_RING_INSET } from '@ui/styles';
import type { GraphNode } from '../types/graph';
import { cn, openUriInClient } from '@shared/lib';
import type { GraphView } from '../graph/music-graph';
import type { SongBridge } from '../graph/song-bridges';
import type { CommonMusic } from '../hooks/use-selection-analysis';
import InspectorSection, { MoreNote, NodeList, EmptyNote, TypeCounts } from './inspector-section';

const BRIDGES_SHOWN = 8;
const TRACKS_PER_BRIDGE = 4;
const ITEMS_SHOWN = 60;

type Props = CommonMusic & {
  view: GraphView;
  onSelect: (node: GraphNode) => void;
  onHoverBridge: (bridge: SongBridge | null) => void;
};

const CommonMusicSection = ({
  title,
  fromName,
  toName,
  counts,
  playlists,
  others,
  bridges,
  canLoadMore,
  view,
  onSelect,
  onHoverBridge,
}: Props) => {
  // An album or artist known only from credits has no place on the map; Spotify can open it.
  const pick = (node: GraphNode) =>
    view.graph.node(node.uri) ? onSelect(node) : openUriInClient(node.uri);

  return (
    <>
      <InspectorSection title={title}>
        {counts.size > 0 ? (
          <TypeCounts counts={[...counts]} />
        ) : (
          <EmptyNote canExpand={canLoadMore} />
        )}
        {playlists.length > 0 && <NodeList nodes={playlists} limit={ITEMS_SHOWN} onSelect={pick} />}
      </InspectorSection>

      {bridges.length > 0 && (
        <InspectorSection title={t('common.bridges')}>
          <ul
            aria-label={t('common.bridges')}
            className="tw:flex tw:flex-col tw:divide-y tw:divide-spice-subtext/10"
          >
            {bridges.slice(0, BRIDGES_SHOWN).map((bridge) => (
              <li
                key={`${bridge.mine.uri}|${bridge.theirs.uri}`}
                className="tw:flex tw:flex-col tw:gap-0.5 tw:py-2.5 tw:first:pt-0 tw:last:pb-0"
                onPointerEnter={() => onHoverBridge(bridge)}
                onPointerLeave={() => onHoverBridge(null)}
                onFocus={() => onHoverBridge(bridge)}
                onBlur={() => onHoverBridge(null)}
              >
                {/* One line per playlist, so both names get the full width. */}
                <div className="tw:flex tw:min-w-0 tw:items-baseline tw:gap-0.5 tw:ps-1 tw:pe-2.5">
                  <div className="tw:flex tw:min-w-0 tw:flex-1 tw:flex-col">
                    {[
                      { playlist: bridge.mine, owner: fromName },
                      { playlist: bridge.theirs, owner: toName },
                    ].map(({ playlist, owner }) => (
                      <button
                        key={playlist.uri}
                        type="button"
                        onClick={() => onSelect(playlist)}
                        className={cn(
                          'tw:flex tw:min-w-0 tw:max-w-full tw:items-baseline tw:gap-1.5 tw:self-start tw:rounded tw:border-0 tw:bg-transparent tw:px-1.5 tw:py-1 tw:text-start tw:hover:underline',
                          FOCUS_RING_INSET,
                        )}
                      >
                        <bdi
                          title={playlist.label}
                          className="tw:truncate tw:text-xs tw:font-semibold tw:text-spice-text"
                        >
                          {playlist.label}
                        </bdi>
                        <bdi
                          title={owner}
                          className="tw:max-w-24 tw:shrink-0 tw:truncate tw:text-[11px] tw:text-spice-subtext"
                        >
                          {owner}
                        </bdi>
                      </button>
                    ))}
                  </div>
                  <span className="tw:shrink-0 tw:text-[11px] tw:tabular-nums tw:text-spice-subtext">
                    {t('count.track', { count: bridge.tracks.length })}
                  </span>
                </div>
                <NodeList nodes={bridge.tracks} limit={TRACKS_PER_BRIDGE} onSelect={onSelect} />
              </li>
            ))}
          </ul>
          {bridges.length > BRIDGES_SHOWN && <MoreNote count={bridges.length - BRIDGES_SHOWN} />}
        </InspectorSection>
      )}

      {others.length > 0 && (
        <InspectorSection title={t('common.other')}>
          <NodeList nodes={others} limit={ITEMS_SHOWN} onSelect={pick} />
        </InspectorSection>
      )}
    </>
  );
};

export default memo(CommonMusicSection);
