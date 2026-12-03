import { useLatestRef } from '@shared/hooks';
import type { GraphEdge } from '../types/graph';
import type { MusicGraph } from '../graph/music-graph';
import { profileHomes } from '../graph/profile-homes';
import { useNodeArtwork } from '../hooks/use-node-artwork';
import { useGraphPalette } from '../hooks/use-graph-palette';
import type { PinnedPositions } from '../services/session-store';
import { GraphCanvas, type LiveProps } from '../graph/graph-canvas';
import { projectNodes, type RenderNode, type RenderLink } from '../graph/render-data';
import React, {
  useRef,
  useState,
  useEffect,
  forwardRef,
  useCallback,
  useImperativeHandle,
} from 'react';

type LinkEnd = string | number | RenderNode | undefined;

const endUri = (end: LinkEnd): string | undefined =>
  typeof end === 'string' ? end : typeof end === 'object' && end !== null ? end.uri : undefined;

export type GraphViewHandle = {
  focusNode: (uri: string) => void;
  zoomBy: (factor: number) => void;
  fitView: () => void;
  fitNodes: (uris: ReadonlySet<string>) => void;
  capturePng: () => Promise<Blob | null>;
};

type Props = Omit<LiveProps, 'palette' | 'onWantArtwork'> & {
  images: Map<string, string>;
  /** Called when a picture was found for a node that came without one. */
  onArtworkFound?: () => void;
  revision: number;
  extraLinks: GraphEdge[];
  visibleUris: Set<string>;
  pins: PinnedPositions;
  'aria-label': string;
  'aria-describedby'?: string;
};

const GraphView = forwardRef<GraphViewHandle, Props>((props, ref) => {
  const { graph, images, revision, visibleUris, extraLinks, physics, sizeByDegree, frozen } = props;
  const { pins, nodeColor, marked, selectedUri, socialPath, musicPaths, friendHighlight } = props;
  const palette = useGraphPalette();
  const containerRef = useRef<HTMLDivElement>(null);
  const renderNodes = useRef(new Map<string, RenderNode>()).current;
  const imageByUri = useRef(new Map<string, string>()).current;
  const [canvas, setCanvas] = useState<GraphCanvas | null>(null);
  const onWantArtwork = useNodeArtwork(
    graph,
    images,
    revision,
    canvas,
    imageByUri,
    props.onArtworkFound,
  );
  // The canvas outlives every render, so it reads props through this ref rather than capturing them.
  const latest = useLatestRef<LiveProps>({ ...props, palette, onWantArtwork });

  const lastGraphRef = useRef<MusicGraph | null>(null);
  const lastExtraLinksRef = useRef<GraphEdge[] | null>(null);
  const lastRevisionRef = useRef(-1);
  const homesRef = useRef<ReadonlyMap<string, string>>(new Map());
  const baseLinksRef = useRef<RenderLink[]>([]);
  const pendingFocusRef = useRef<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const instance = new GraphCanvas(el, latest, renderNodes, imageByUri);
    setCanvas(instance);
    return () => {
      instance.destroy();
      setCanvas(null);
    };
  }, [latest, renderNodes, imageByUri]);

  useImperativeHandle(
    ref,
    () => ({
      focusNode: (uri) => {
        // A node added this tick has no projected position yet; flush on the next projection.
        if (!canvas?.centerOn(uri)) pendingFocusRef.current = uri;
      },
      zoomBy: (factor) => canvas?.zoomBy(factor),
      fitView: () => canvas?.fitView(),
      fitNodes: (uris) => canvas?.fitNodes(uris),
      capturePng: async () => canvas?.capturePng() ?? null,
    }),
    [canvas],
  );

  const applyFixedPositions = useCallback(() => {
    const { pins, frozen } = latest.current;
    for (const node of renderNodes.values()) {
      // Older layouts could pin an album on its own. Its saved position stays available if
      // the profile is filtered out, but inside the profile it follows the bubble's anchor.
      const pinned = node.hub?.type === 'user' ? undefined : pins[node.uri];
      if (pinned) {
        node.fx = pinned.x;
        node.fy = pinned.y;
        node.x ??= pinned.x;
        node.y ??= pinned.y;
      } else if (frozen) {
        node.fx = node.x;
        node.fy = node.y;
      } else if (node.fx != null || node.fy != null) {
        node.fx = undefined;
        node.fy = undefined;
      }
    }
  }, [latest, renderNodes]);

  useEffect(() => {
    if (!canvas) return;
    const graphChanged = lastGraphRef.current !== graph;
    const extraChanged = lastExtraLinksRef.current !== extraLinks;
    const revisionChanged = graphChanged || lastRevisionRef.current !== revision;
    if (revisionChanged) homesRef.current = profileHomes(graph);
    if (revisionChanged || extraChanged)
      baseLinksRef.current = [...graph.links(), ...extraLinks].map((link) => ({ ...link }));

    const nodes = projectNodes(graph, renderNodes, homesRef.current).filter((node) =>
      visibleUris.has(node.uri),
    );
    canvas.dropHiddenFocus(visibleUris);

    const links = baseLinksRef.current.filter(
      (link) =>
        visibleUris.has(endUri(link.source) ?? '') && visibleUris.has(endUri(link.target) ?? ''),
    );
    if (graphChanged) canvas.resetFit();
    canvas.setData(nodes, links, graphChanged);
    applyFixedPositions();
    lastGraphRef.current = graph;
    lastExtraLinksRef.current = extraLinks;
    lastRevisionRef.current = revision;

    const pending = pendingFocusRef.current;
    if (pending && visibleUris.has(pending)) {
      pendingFocusRef.current = null;
      requestAnimationFrame(() => canvas.centerOn(pending));
    }
  }, [canvas, graph, revision, extraLinks, visibleUris, renderNodes, applyFixedPositions]);

  useEffect(() => canvas?.applyBackground(), [canvas, palette]);
  useEffect(() => canvas?.nudge(), [canvas, props.guides]);

  useEffect(() => {
    applyFixedPositions();
    canvas?.resume();
  }, [canvas, pins, frozen, applyFixedPositions]);

  useEffect(() => {
    // sizeByDegree is read through `latest`, so it must invalidate here to reach the force config.
    canvas?.applyPhysics(!frozen);
  }, [canvas, physics, sizeByDegree, frozen]);

  useEffect(
    () => canvas?.redraw(),
    [canvas, nodeColor, marked, socialPath, musicPaths, friendHighlight],
  );

  useEffect(() => canvas?.select(selectedUri ?? null), [canvas, selectedUri]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={props['aria-label']}
      aria-describedby={props['aria-describedby']}
      className="h-full w-full overflow-hidden"
    />
  );
});

GraphView.displayName = 'GraphView';

export default GraphView;
