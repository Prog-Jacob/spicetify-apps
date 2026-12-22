import { t } from '../i18n';
import { cn } from '@shared/lib';
import { FOCUS_RING } from '@ui/styles';
import { Artwork } from '@ui/components';
import type { GraphCanvas } from '../map/graph-canvas';
import { useGraphPalette } from '../hooks/use-graph-palette';
import { CHIP_PX, ARROW_PX, type EdgeChip } from '../map/edge-chips';
import React, { useRef, useLayoutEffect, useSyncExternalStore } from 'react';

const Chip = ({ chip, canvas }: { chip: EdgeChip; canvas: GraphCanvas }) => {
  const { node, group, image } = chip;
  const { uri } = node;
  const color = useGraphPalette().group[group];
  const ref = useRef<HTMLButtonElement>(null);
  const title =
    group === 'self'
      ? t('graph.goToSelf')
      : t('graph.goToGroup', { label: node.label, group: t(`groups.${group}`) });
  const enter = () => canvas.hoverChip(uri);
  const leave = () => canvas.leaveChip(uri);

  useLayoutEffect(() => {
    const { style } = ref.current!;
    const place = () => {
      style.translate = `${chip.x - CHIP_PX / 2}px ${chip.y - CHIP_PX / 2}px`;
      style.setProperty('--turn', `${chip.turn}rad`);
    };
    place();
    return canvas.watchChips(place);
  }, [canvas, chip]);

  useLayoutEffect(() => {
    const button = ref.current;
    return () => {
      canvas.leaveChip(uri);
      // Focus stays on the chip strip instead of falling back to the page.
      if (button === document.activeElement) button?.parentElement?.focus({ preventScroll: true });
    };
  }, [canvas, uri]);

  return (
    <button
      ref={ref}
      type="button"
      title={title}
      aria-label={title}
      onPointerEnter={enter}
      onPointerLeave={leave}
      onFocus={enter}
      onBlur={leave}
      onClick={({ shiftKey }) =>
        shiftKey ? canvas.live.onToggleMark(node) : canvas.live.onGoTo(node)
      }
      style={{
        width: CHIP_PX,
        height: CHIP_PX,
        borderColor: color,
      }}
      className={cn(
        'tw:pointer-events-auto tw:absolute tw:left-0 tw:top-0 tw:rounded-full tw:border-2 tw:bg-spice-card tw:p-0 tw:shadow-xl',
        'tw:hover:ring-2 tw:hover:ring-spice-button',
        FOCUS_RING,
        // A gap keeps the focus ring apart from the chip's own rim, which can share its color.
        'tw:focus-visible:ring-offset-2 tw:focus-visible:ring-offset-spice-main',
      )}
    >
      <Artwork
        src={image}
        size={CHIP_PX - 4}
        shape="circle"
        fallback={node.monogram}
        className="tw:bg-transparent tw:text-[13px] tw:font-bold tw:text-spice-text"
      />
      <span className="tw:absolute tw:inset-0" style={{ rotate: 'var(--turn)' }}>
        {/* The margin keeps the arrow beyond the focus ring. */}
        <span
          className="tw:absolute tw:bottom-full tw:left-1/2 tw:mb-[9.5px] tw:-translate-x-1/2"
          style={{
            borderInline: `${ARROW_PX}px solid transparent`,
            borderBottom: `${ARROW_PX * 1.5}px solid ${color}`,
          }}
        />
      </span>
    </button>
  );
};

const EdgeChips = ({ canvas }: { canvas: GraphCanvas }) => {
  // Renders only when other chips show: a render per frame would keep restarting deferred ones.
  const chips = useSyncExternalStore(canvas.watchChips, canvas.readChips);
  return (
    <>
      {chips.map((chip) => (
        <Chip key={chip.node.uri} chip={chip} canvas={canvas} />
      ))}
    </>
  );
};

export default EdgeChips;
