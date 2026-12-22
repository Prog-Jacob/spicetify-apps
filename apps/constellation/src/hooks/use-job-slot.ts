import { useRef, useState, useCallback } from 'react';
import type { LibraryGraph } from '../services/library';

type ExplorerJob = 'crawl' | 'sweep' | 'expand' | 'add';
type LibraryJob = Exclude<ExplorerJob, 'crawl'>;
export type RunJob = <T>(
  job: LibraryJob,
  work: (library: LibraryGraph) => Promise<T>,
) => Promise<T | undefined>;

/** One job at a time. A crawl claims the slot over a running job, which then drops its result. */
export const useJobSlot = () => {
  const [job, setJob] = useState<ExplorerJob | null>('crawl');
  const slotRef = useRef<Promise<void> | null>(null);

  const claim = useCallback((kind: ExplorerJob) => {
    let release!: () => void;
    const slot = new Promise<void>((resolve) => (release = resolve));
    slotRef.current = slot;
    setJob(kind);
    return () => {
      release();
      if (slotRef.current !== slot) return;
      slotRef.current = null;
      setJob(null);
    };
  }, []);

  /** Does nothing while another job runs. */
  const run = useCallback(
    async <T>(kind: LibraryJob, work: () => Promise<T>): Promise<T | undefined> => {
      if (slotRef.current) return undefined;
      const end = claim(kind);
      try {
        return await work();
      } finally {
        end();
      }
    },
    [claim],
  );

  const idle = useCallback(async () => {
    while (slotRef.current) await slotRef.current;
  }, []);

  return { job, claim, run, idle };
};
