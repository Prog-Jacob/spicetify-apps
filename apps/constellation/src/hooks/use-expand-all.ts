import { t } from '../i18n';
import { notifyDone } from '@shared/lib';
import type { GraphNode } from '../types/graph';
import { useAbortController } from '@shared/hooks';
import type { LibraryGraph } from '../services/library-crawler';
import { useState, useCallback, useRef, type RefObject } from 'react';
import {
  expandDeepWeb,
  FOLLOWING_REFRESH_MS,
  FOLLOWING_RETRY_MS,
  type DeepWebProgress,
} from '../services/deep-web';
import { saveCachedLibrary } from '../services/graph-cache';
import { canExpand } from '../services/expand-node';
import { expandSweep } from '../services/expand-sweep';

const PROGRESS_INTERVAL_MS = 125;
const GRAPH_INTERVAL_MS = 1500;
const GRAPH_INTERVAL_MAX_MS = 4000;
const NODES_PER_MS = 50;

export type SweepProgress =
  | { kind: 'expand'; done: number; total: number }
  | ({ kind: 'deep' | 'following' } & DeepWebProgress);

type Sweep = (
  library: LibraryGraph,
  signal: AbortSignal,
  report: (progress: SweepProgress, changed?: boolean) => void,
) => Promise<void>;

export const expandableNodes = (expanded: ReadonlySet<string>, nodes: GraphNode[]): GraphNode[] =>
  nodes.filter((n) => canExpand(n) && !expanded.has(n.uri));

/**
 * Expands only what's expandable *now*, not what expansion reveals, so it terminates. Cancel keeps
 * what finished; a library swap or unmount discards it, since committing a discarded graph would
 * clobber the fresh cache.
 */
export const useExpandAll = (
  libraryRef: RefObject<LibraryGraph | null>,
  commit: (library: LibraryGraph) => void,
) => {
  const [progress, setProgress] = useState<SweepProgress | null>(null);
  const sweep = useRef<AbortController | null>(null);
  const aborter = useAbortController();

  const run = useCallback(
    async (job: Sweep) => {
      const library = libraryRef.current;
      if (!library || sweep.current) return;
      const cancel = new AbortController();
      sweep.current = cancel;
      const { signal } = aborter.start();
      const current = () => !signal.aborted && libraryRef.current === library;
      const scan = AbortSignal.any([signal, cancel.signal]);
      let dirty = false;
      let lastProgress = -Infinity;
      let lastCommit = performance.now();
      const report = (progress: SweepProgress, changed = false) => {
        if (!current()) return cancel.abort();
        dirty ||= changed;
        const now = performance.now();
        if (now - lastProgress >= PROGRESS_INTERVAL_MS) {
          lastProgress = now;
          setProgress(progress);
        }
        // A graph rebuild also runs the layout and queues a cache snapshot. It costs more the
        // larger the library, so a large one is rebuilt less often while the sweep runs.
        const interval = Math.min(
          GRAPH_INTERVAL_MAX_MS,
          Math.max(GRAPH_INTERVAL_MS, library.graph.size / NODES_PER_MS),
        );
        if (dirty && now - lastCommit >= interval) {
          lastCommit = now;
          dirty = false;
          commit(library);
        }
      };
      try {
        await job(library, scan, report);
      } finally {
        sweep.current = null;
        if (dirty && current()) commit(library);
        if (!signal.aborted) setProgress(null);
      }
    },
    [libraryRef, aborter, commit],
  );

  const expandAll = useCallback(
    (nodes: GraphNode[]) =>
      run(async (library, signal, report) => {
        const targets = expandableNodes(library.expanded, nodes);
        if (!targets.length) return;
        const total = targets.length;
        report({ kind: 'expand', done: 0, total });
        const { rateLimited } = await expandSweep(library, targets, {
          signal,
          onProgress: (done, changed) => report({ kind: 'expand', done, total }, changed),
        });
        if (rateLimited && !signal.aborted) notifyDone(t('expand.rateLimited'));
      }),
    [run],
  );

  const deepWeb = useCallback(
    (hidden: string[], scope: 'all' | 'following' = 'all') =>
      run(async (library, signal, report) => {
        const kind = scope === 'all' ? 'deep' : 'following';
        const previous = library.followingScan;
        if (
          kind === 'following' &&
          previous &&
          (library.followerUris || previous.rateLimited || previous.failed)
        ) {
          const interval =
            previous.rateLimited || previous.failed ? FOLLOWING_RETRY_MS : FOLLOWING_REFRESH_MS;
          if (Date.now() - previous.checkedAt < interval) return;
        }
        const result = await expandDeepWeb(library, {
          scope,
          signal,
          hidden: new Set(hidden),
          onProgress: (status, changed) => report({ kind, ...status }, changed),
        });
        if (signal.aborted && kind === 'following' && libraryRef.current === library)
          saveCachedLibrary(library);
        if (!signal.aborted) {
          if (kind === 'following') {
            library.followingScan = { ...result, checkedAt: Date.now() };
            report({ kind, ...result }, true);
          }
          if (result.rateLimited) notifyDone(t('deep.rateLimited'));
          else if (result.failed)
            notifyDone(
              t(kind === 'deep' ? 'deep.partial' : 'following.partial', { count: result.failed }),
            );
          else if (kind === 'deep') notifyDone(t('deep.complete'));
        }
      }),
    [run, libraryRef],
  );

  const cancelExpandAll = useCallback(() => sweep.current?.abort(), []);

  return { expandAll, deepWeb, cancelExpandAll, expandProgress: progress };
};
