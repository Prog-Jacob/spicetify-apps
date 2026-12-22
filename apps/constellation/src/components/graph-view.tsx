import EdgeChips from './edge-chips';
import { useLatestRef } from '@shared/hooks';
import type { GraphEdge } from '../types/graph';
import { GraphCanvas } from '../map/graph-canvas';
import type { LiveProps } from '../map/live-props';
import { useNodeArtwork } from '../hooks/use-node-artwork';
import { useGraphPalette } from '../hooks/use-graph-palette';
import type { GraphView as SettledView } from '../graph/music-graph';
import React, { useRef, useState, useEffect, forwardRef, useImperativeHandle } from 'react';

export type GraphViewHandle = Pick<
  GraphCanvas,
  'centerOn' | 'zoomBy' | 'fitView' | 'fitNodes' | 'capturePng'
>;

type Props = Omit<LiveProps, 'graph' | 'palette' | 'onWantArtwork'> & {
  view: SettledView;
  images: Map<string, string>;
  onArtworkFound: () => void;
  links: GraphEdge[];
  visibleUris: Set<string>;
  'aria-label': string;
  'aria-describedby'?: string;
};

const GraphView = forwardRef<GraphViewHandle, Props>((props, ref) => {
  const { view, images, visibleUris, links, physics, sizeByDegree, frozen } = props;
  const { pins, nodeColor, marked, selectedUri, highlight, groups } = props;
  const { canExpand, expandingUri, colorByCluster } = props;
  const palette = useGraphPalette();
  const containerRef = useRef<HTMLDivElement>(null);
  const safeAreaRef = useRef<HTMLDivElement>(null);
  const [canvas, setCanvas] = useState<GraphCanvas | null>(null);
  const onWantArtwork = useNodeArtwork(view.graph, images, canvas, props.onArtworkFound);
  // The canvas outlives every render, so it reads props through this ref rather than capturing them.
  const latest = useLatestRef<LiveProps>({ ...props, graph: view.graph, palette, onWantArtwork });

  useEffect(() => {
    const el = containerRef.current;
    const safeArea = safeAreaRef.current;
    if (!el || !safeArea) return;
    const instance = new GraphCanvas(el, safeArea, latest);
    setCanvas(instance);
    return () => {
      instance.destroy();
      setCanvas(null);
    };
  }, [latest]);

  useImperativeHandle<GraphViewHandle | null, GraphViewHandle | null>(ref, () => canvas, [canvas]);

  useEffect(() => canvas?.setData(view, links, visibleUris), [canvas, view, links, visibleUris]);

  useEffect(() => canvas?.resume(), [canvas, pins, frozen]);

  useEffect(() => {
    // sizeByDegree is read through `latest`, so it must invalidate here to reach the force config.
    canvas?.applyPhysics(!frozen);
  }, [canvas, physics, sizeByDegree, frozen]);

  useEffect(() => canvas?.redraw(), [canvas, palette, nodeColor, colorByCluster]);
  useEffect(() => canvas?.restyleFlags(), [canvas, marked, highlight, expandingUri]);
  useEffect(() => canvas?.requestFrame(), [canvas, canExpand, groups]);
  useEffect(() => canvas?.select(), [canvas, selectedUri]);

  return (
    <div className="tw:relative tw:size-full tw:overflow-hidden">
      <div
        ref={containerRef}
        role="img"
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
        className="tw:relative tw:size-full"
      />
      {/* The safe area: the free space the workspace panels leave, set as --safe-* insets. */}
      <div
        ref={safeAreaRef}
        tabIndex={-1}
        className="tw:pointer-events-none tw:absolute tw:start-[var(--safe-start,12px)] tw:end-[var(--safe-end,12px)] tw:top-[var(--safe-top,12px)] tw:bottom-[var(--safe-bottom,12px)] tw:z-[5] tw:overflow-hidden tw:outline-none"
      >
        {canvas && <EdgeChips canvas={canvas} />}
      </div>
    </div>
  );
});

GraphView.displayName = 'GraphView';

export default GraphView;
