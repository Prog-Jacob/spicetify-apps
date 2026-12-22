import type { MusicGraph } from '../graph/music-graph';
import type { GraphCanvas } from '../map/graph-canvas';
import { useRef, useEffect, useCallback } from 'react';
import { ArtworkFinder } from '../services/artwork-finder';

const REPAINT_THROTTLE_MS = 120;

export const useNodeArtwork = (
  graph: MusicGraph,
  images: Map<string, string>,
  canvas: GraphCanvas | null,
  onFound: () => void,
): ((uri: string) => void) => {
  const finder = useRef<ArtworkFinder | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let found: string[] = [];
    const flush = () => {
      timer = undefined;
      if (found.length) onFound();
      canvas?.artworkChanged(found);
      found = [];
    };
    const lookup = new ArtworkFinder(graph, images, (uris) => {
      found.push(...uris);
      timer ??= setTimeout(flush, REPAINT_THROTTLE_MS);
    });
    finder.current = lookup;
    return () => {
      lookup.close();
      clearTimeout(timer);
      finder.current = null;
    };
  }, [graph, images, canvas, onFound]);

  return useCallback((uri: string) => finder.current?.want(uri), []);
};
