import { t } from '../i18n';
import type { RunJob } from './use-job-slot';
import type { GraphNode } from '../types/graph';
import { useAbortController } from '@shared/hooks';
import { scanFollows } from '../services/follow-scan';
import { notifyDone, notifyWarning } from '@shared/lib';
import type { LibraryGraph } from '../services/library';
import { useState, useCallback, type RefObject } from 'react';
import { type Sweep, expandSweep, type SweepResult } from '../services/expand-sweep';

const COMMIT_INTERVAL_MS = 1500;

export type SweepProgress = { stage: 'expand' | 'following'; done: number; total: number };

type Options = {
  libraryRef: RefObject<LibraryGraph | null>;
  hiddenRef: RefObject<string[]>;
  runJob: RunJob;
  commit: (library: LibraryGraph) => void;
};

const notifyResult = (stage: SweepProgress['stage'], { failed, stopped }: SweepResult): void => {
  if (stage === 'expand') {
    if (stopped) notifyWarning(t('expand.stopped', { count: failed }));
  } else if (stopped) notifyWarning(t('following.rateLimited'));
  else if (failed) notifyWarning(t('following.partial', { count: failed }));
  else notifyDone(t('following.done'));
};

// Cancel or leaving the app keeps what finished; a swap drops it.
export const useLibrarySweep = ({ libraryRef, hiddenRef, runJob, commit }: Options) => {
  const [progress, setProgress] = useState<SweepProgress | null>(null);
  const aborter = useAbortController();
  const canceler = useAbortController();

  const run = useCallback(
    (stage: SweepProgress['stage'], job: Sweep) =>
      runJob('sweep', async (library) => {
        const cancel = canceler.start();
        const { signal } = aborter.start();
        const sweepSignal = AbortSignal.any([signal, cancel.signal]);
        const current = () => !signal.aborted && libraryRef.current === library;
        let dirty = false;
        let lastCommit = performance.now();
        const onProgress = (done: number, total: number) => {
          if (!current()) return cancel.abort();
          dirty ||= done > 0;
          setProgress({ stage, done, total });
          const now = performance.now();
          if (dirty && now - lastCommit >= COMMIT_INTERVAL_MS) {
            lastCommit = now;
            dirty = false;
            commit(library);
          }
        };
        try {
          const result = await job(library, { signal: sweepSignal, onProgress });
          if (!sweepSignal.aborted) notifyResult(stage, result);
        } finally {
          if (dirty && libraryRef.current === library) commit(library);
          if (signal.aborted) notifyWarning(t('sweep.left'));
          else setProgress(null);
        }
      }),
    [libraryRef, runJob, aborter, canceler, commit],
  );

  const expandAll = useCallback(
    (nodes: GraphNode[]) =>
      run('expand', (library, options) => expandSweep(library, nodes, options)),
    [run],
  );

  const loadFollowConnections = useCallback(
    () =>
      run('following', (library, options) =>
        scanFollows(library, { ...options, hidden: new Set(hiddenRef.current) }),
      ),
    [run, hiddenRef],
  );

  return {
    expandAll,
    loadFollowConnections,
    cancelSweep: canceler.abort,
    sweepProgress: progress,
  };
};
