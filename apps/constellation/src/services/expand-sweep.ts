import { mapLimit } from '@shared/lib';
import type { LibraryGraph } from './library';
import { EXPAND_ALL_LIMIT } from '../constants';
import type { GraphNode } from '../types/graph';
import type { MusicGraph } from '../graph/music-graph';
import { nodeReader, isExpandable, EXPAND_CONCURRENCY } from './expand-node';

export const expandAllFull = (graph: MusicGraph): boolean => graph.size >= EXPAND_ALL_LIMIT;

export type SweepResult = { failed: number; stopped: boolean };

export type SweepOptions = {
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void;
};

export type Sweep = (library: LibraryGraph, options: SweepOptions) => Promise<SweepResult>;

/** Expands only what is expandable now, not what expansion reveals, so it terminates. */
export async function expandSweep(
  library: LibraryGraph,
  nodes: GraphNode[],
  { signal, onProgress }: SweepOptions,
): Promise<SweepResult> {
  const { graph, expanded } = library;
  const result = { failed: 0, stopped: false };
  const targets = nodes.filter((node) => isExpandable(node, expanded));
  onProgress(0, targets.length);
  if (expandAllFull(graph)) return result;
  const reader = nodeReader(library, signal);
  await mapLimit(
    targets,
    EXPAND_CONCURRENCY,
    async (node) => {
      if (await reader.read(node)) expanded.add(node.uri);
      else result.failed += 1;
      result.stopped = reader.limited();
      return !result.stopped && !expandAllFull(graph);
    },
    { signal, onDone: (done) => onProgress(done, targets.length) },
  );
  return result;
}
