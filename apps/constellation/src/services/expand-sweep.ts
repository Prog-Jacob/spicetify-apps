import { isRateLimited } from '@shared/api';
import { mapLimit } from '@shared/lib';
import type { GraphNode } from '../types/graph';
import type { LibraryGraph } from './library-crawler';
import { expandNode } from './expand-node';

const EXPANSION_CONCURRENCY = 8;

type Options = {
  signal: AbortSignal;
  onProgress: (done: number, changed: boolean) => void;
};

export async function expandSweep(
  library: LibraryGraph,
  targets: GraphNode[],
  { signal, onProgress }: Options,
): Promise<{ rateLimited: boolean }> {
  const queue = new AbortController();
  const schedule = AbortSignal.any([signal, queue.signal]);
  let done = 0;
  await mapLimit(
    targets,
    EXPANSION_CONCURRENCY,
    async (node) => {
      let changed = false;
      try {
        if (!library.expanded.has(node.uri)) {
          await expandNode(library.graph, node, signal, library.images);
          library.expanded.add(node.uri);
          changed = true;
        }
      } catch (error) {
        // Stop scheduling on a real HTTP limit but keep successful replies already in flight.
        if (isRateLimited(error)) queue.abort();
      }
      if (!signal.aborted) onProgress(++done, changed);
    },
    { signal: schedule },
  );
  return { rateLimited: queue.signal.aborted };
}
