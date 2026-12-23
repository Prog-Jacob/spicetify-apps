export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Rejects when `work` takes longer than `ms`: some Spotify calls never answer. */
export const withTimeout = <T>(work: Promise<T>, ms: number, context: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${context}: no answer`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** Runs `fn` over `items` with at most `limit` in flight, stopping early once `signal` aborts or `fn` gives false. */
export const mapLimit = async <T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void | boolean>,
  { signal, onDone }: { signal?: AbortSignal; onDone?: (done: number) => void } = {},
): Promise<void> => {
  let cursor = 0;
  let done = 0;
  const worker = async () => {
    while (cursor < items.length && !signal?.aborted) {
      if ((await fn(items[cursor++])) === false) cursor = items.length;
      onDone?.(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
};

/** Coalesces writes: `schedule` keeps only the latest value, `flush` writes it now. */
export const debounced = <T>(write: (value: T) => void, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { value: T } | undefined;
  const flush = (): void => {
    clearTimeout(timer);
    if (!pending) return;
    const { value } = pending;
    pending = undefined;
    write(value);
  };
  const schedule = (value: T): void => {
    pending = { value };
    clearTimeout(timer);
    timer = setTimeout(flush, ms);
  };
  return { schedule, flush };
};
