import { validateResponse } from './cosmos';
import type { ProgressInfo, LibraryPage } from '../types/platform';

export const PAGE_SIZE = 200;
export const WRITE_BATCH_SIZE = 50;

type WriteOptions = {
  label: string;
  signal?: AbortSignal;
  onProgress?: (p: ProgressInfo) => void;
};

type PaginateOptions = {
  label?: string;
  context: string;
  signal?: AbortSignal;
  /** The read ended before the total Spotify reported. */
  onShort?: () => void;
  onProgress?: (p: ProgressInfo) => void;
};

export async function batchedWrite(
  items: string[],
  write: (batch: string[]) => Promise<void>,
  { label, signal, onProgress }: WriteOptions,
): Promise<void> {
  for (let i = 0; i < items.length; i += WRITE_BATCH_SIZE) {
    signal?.throwIfAborted();
    await write(items.slice(i, i + WRITE_BATCH_SIZE));
    onProgress?.({
      current: Math.min(i + WRITE_BATCH_SIZE, items.length),
      total: items.length,
      label,
    });
  }
}

function validatePage<T>(response: unknown, context: string): LibraryPage<T> {
  const res = validateResponse<Record<string, unknown>>(response, context, true);
  if (!Array.isArray(res.items) || typeof res.totalLength !== 'number')
    throw new Error(`${context}: invalid page structure`);
  return res as LibraryPage<T>;
}

/** Reads a `{ items, totalLength }` endpoint to the end, e.g. `LibraryAPI.getTracks`. */
export async function paginate<T>(
  fetch: (params: { limit: number; offset: number }) => Promise<LibraryPage<T>>,
  options: PaginateOptions,
): Promise<T[]> {
  const items: T[] = [];
  const { context, signal, onShort, onProgress, label = context } = options;

  for (;;) {
    signal?.throwIfAborted();
    const page = validatePage<T>(await fetch({ limit: PAGE_SIZE, offset: items.length }), context);
    items.push(...page.items);
    onProgress?.({ current: items.length, total: Math.max(page.totalLength, items.length), label });
    if (!page.items.length) {
      if (items.length < page.totalLength) onShort?.();
      break;
    }
    // Spotify may send less than a full page before the end; only a missing total makes that the end.
    if (page.totalLength > 0 ? items.length >= page.totalLength : page.items.length < PAGE_SIZE)
      break;
  }

  return items;
}
