import type { MusicGraph } from '../graph/music-graph';
import type { GraphCanvas } from '../graph/graph-canvas';
import { ArtworkFinder, type ArtworkRequest } from '../services/artwork-finder';
import { useRef, useEffect, useCallback, useDeferredValue } from 'react';

const REPAINT_THROTTLE_MS = 120;

export const useNodeArtwork = (
  graph: MusicGraph,
  images: Map<string, string>,
  revision: number,
  canvas: GraphCanvas | null,
  imageByUri: Map<string, string>,
  onFound?: () => void,
): ((uri: string) => ArtworkRequest) => {
  const finder = useRef<ArtworkFinder | null>(null);
  const settledRevision = useDeferredValue(revision);

  useEffect(() => {
    imageByUri.clear();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dirty = false;
    // Only the nodes that got a cover are looked at again; a settled request just needs a frame.
    const found: string[] = [];
    const publish = () => {
      if (dirty) onFound?.();
      dirty = false;
    };
    const repaint = () => {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        publish();
        canvas?.artworkChanged(found.splice(0));
      }, REPAINT_THROTTLE_MS);
    };
    const lookup = new ArtworkFinder(
      graph,
      imageByUri,
      (uri, url) => {
        if (imageByUri.has(uri)) return;
        imageByUri.set(uri, url);
        images.set(uri, url);
        found.push(uri);
        dirty = true;
        repaint();
      },
      repaint,
    );
    finder.current = lookup;
    return () => {
      lookup.close();
      clearTimeout(timer);
      publish();
      finder.current = null;
    };
  }, [graph, images, imageByUri, canvas, onFound]);

  useEffect(() => {
    for (const [uri, url] of images) imageByUri.set(uri, url);
    canvas?.artworkChanged();
  }, [graph, images, imageByUri, canvas, onFound, settledRevision]);

  return useCallback((uri: string) => finder.current?.want(uri) ?? false, []);
};
