import { idbStore } from '@shared/lib';
import { nameLikedSongs } from './liked-songs';
import type { GraphEdge, GraphNode } from '../types/graph';
import type { LibraryGraph, FollowScan } from './library-crawler';
import { fromSnapshot, SNAPSHOT_VERSION, type GraphSnapshot } from '../graph/graph-snapshot';

const KEY = 'library';
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;
const FRESH_MS = 1000 * 60 * 60 * 6;
const WRITE_DEBOUNCE_MS = 400;
// A save copies the whole library. A large one is therefore saved less often, and in parts,
// each small enough to copy between two frames instead of freezing the view for half a second.
const MAX_SAVE_GAP_MS = 15_000;
const NODES_PER_GAP_MS = 20;
const PART_SIZE = { nodes: 15_000, links: 30_000, images: 30_000 } as const;

type PartKind = keyof typeof PART_SIZE;
type Parts = { generation: number } & Record<PartKind, number>;

export type CachedLibrary = {
  savedAt: number;
  crawledAt?: number;
  /** Older caches kept the whole graph in this one record. */
  snapshot?: GraphSnapshot;
  /** Newer ones keep it in parts under their own keys, listed here. */
  parts?: Parts;
  snapshotVersion?: number;
  rootUri: string;
  images?: [string, string][];
  expanded?: string[];
  followingUris?: string[];
  followerUris?: string[];
  followingScan?: FollowScan;
  followingChecked?: [string, number][];
};

/** `fresh` means the crawl can be skipped: re-reading the library would only reshuffle it. */
export type CachedRead = { library: LibraryGraph; fresh: boolean };

export type CacheStore = {
  get: <T>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
  del: (key: string) => Promise<void>;
  keys: () => Promise<string[]>;
};

// Only a crawl refreshes: a graph expanded since must not pass as recently read.
export const isFresh = ({ crawledAt }: Pick<CachedLibrary, 'crawledAt'>, now: number): boolean =>
  crawledAt !== undefined && now - crawledAt < FRESH_MS;

const partKey = (generation: number, kind: PartKind, index: number) =>
  `${KEY}:${generation}:${kind}:${index}`;

const nextSlice = (): Promise<void> =>
  new Promise((resolve) => {
    const idle = (globalThis as { requestIdleCallback?: typeof requestIdleCallback })
      .requestIdleCallback;
    if (idle) idle(() => resolve(), { timeout: 1000 });
    else setTimeout(resolve, 0);
  });

/** The library cache over any key-value store; the app uses its IndexedDB one below. */
export const libraryCache = (store: CacheStore) => {
  const readParts = async <T>(parts: Parts, kind: PartKind): Promise<T[] | null> => {
    const chunks = await Promise.all(
      Array.from({ length: parts[kind] }, (_, i) =>
        store.get<T[]>(partKey(parts.generation, kind, i)),
      ),
    );
    // A missing part means the save never finished; such a cache is no cache.
    return chunks.every(Array.isArray) ? (chunks as T[][]).flat() : null;
  };

  const load = async (): Promise<CachedRead | null> => {
    const cached = await store.get<CachedLibrary>(KEY);
    const now = Date.now();
    if (!cached?.rootUri || now - cached.savedAt >= MAX_AGE_MS) return null;
    let snapshot = cached.snapshot;
    let images = cached.images;
    if (!snapshot && cached.parts && cached.snapshotVersion === SNAPSHOT_VERSION) {
      const [nodes, links, parted] = await Promise.all([
        readParts<GraphNode>(cached.parts, 'nodes'),
        readParts<GraphEdge>(cached.parts, 'links'),
        readParts<[string, string]>(cached.parts, 'images'),
      ]);
      if (!nodes || !links || !parted) return null;
      snapshot = { version: SNAPSHOT_VERSION, nodes, links };
      images = parted;
    }
    if (snapshot?.version !== SNAPSHOT_VERSION) return null;
    const graph = fromSnapshot(snapshot);
    nameLikedSongs(graph);
    return {
      fresh: isFresh(cached, now),
      library: {
        graph,
        rootUri: cached.rootUri,
        images: new Map(images ?? []),
        expanded: new Set(cached.expanded ?? []),
        crawledAt: cached.crawledAt,
        followerUris: cached.followerUris && new Set(cached.followerUris),
        followingUris: cached.followingUris && new Set(cached.followingUris),
        followingScan: cached.followingScan,
        followingChecked: new Map(cached.followingChecked),
      },
    };
  };

  /**
   * Writes the parts first and the record naming them last, so a save cut short leaves the
   * previous cache intact. `urgent` writes everything at once, for a window that is closing.
   */
  const write = async (library: LibraryGraph, urgent = false): Promise<void> => {
    // Taken in one go, so every part comes from the same moment of a graph still growing.
    const items: Record<PartKind, unknown[]> = {
      nodes: library.graph.nodes(),
      links: library.graph.links(),
      images: [...library.images],
    };
    const generation = Date.now();
    const parts: Parts = { generation, nodes: 0, links: 0, images: 0 };
    const writes: Promise<void>[] = [];
    for (const kind of Object.keys(PART_SIZE) as PartKind[]) {
      const size = PART_SIZE[kind];
      for (let start = 0; start < items[kind].length; start += size) {
        if (!urgent) await nextSlice();
        writes.push(
          store.set(partKey(generation, kind, parts[kind]), items[kind].slice(start, start + size)),
        );
        parts[kind] += 1;
        if (!urgent) await writes[writes.length - 1];
      }
    }
    if (!urgent) await Promise.all(writes);
    const { crawledAt, rootUri, expanded, followingUris, followerUris } = library;
    const header: CachedLibrary = {
      savedAt: Date.now(),
      crawledAt,
      rootUri,
      parts,
      snapshotVersion: SNAPSHOT_VERSION,
      expanded: [...expanded],
      followerUris: followerUris && [...followerUris],
      followingUris: followingUris && [...followingUris],
      followingScan: library.followingScan,
      followingChecked: library.followingChecked && [...library.followingChecked],
    };
    const done = store.set(KEY, header);
    if (urgent) return;
    await done;
    // Parts of earlier saves are dropped once nothing names them any more.
    const prefix = `${KEY}:`;
    const current = `${KEY}:${generation}:`;
    for (const key of await store.keys())
      if (key.startsWith(prefix) && !key.startsWith(current)) await store.del(key);
  };

  let pending: LibraryGraph | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let lastDone = 0;

  const run = async (): Promise<void> => {
    timer = undefined;
    const library = pending;
    pending = null;
    if (!library) return;
    running = true;
    try {
      await write(library);
    } catch {
      // best-effort cache: a failed save leaves the previous one in place
    } finally {
      running = false;
      lastDone = Date.now();
      if (pending) schedule();
    }
  };

  function schedule(): void {
    if (running || timer || !pending) return;
    const gap = Math.min(MAX_SAVE_GAP_MS, pending.graph.size / NODES_PER_GAP_MS);
    const wait = Math.max(WRITE_DEBOUNCE_MS, lastDone + gap - Date.now());
    timer = setTimeout(() => void run(), wait);
  }

  /** Queues a save of the latest state; bursts of changes are written once. */
  const save = (library: LibraryGraph): void => {
    pending = library;
    schedule();
  };

  /** Writes a queued save now: in parts on navigation, all at once when the window closes. */
  const flush = (urgent = false): void => {
    if (!pending) return;
    clearTimeout(timer);
    timer = undefined;
    if (!urgent) return void run();
    const library = pending;
    pending = null;
    void write(library, true);
  };

  return { load, save, flush };
};

// Its pre-namespacing database, so caches saved by earlier versions keep their expansions.
const cache = libraryCache(idbStore('cache', 'constellation'));

export const loadCachedLibrary = cache.load;
export const saveCachedLibrary = cache.save;

/** Navigating away inside the debounce would otherwise lose the write it was holding. */
export const flushCachedLibrary = (): void => cache.flush();

/** For a closing window there is no next frame to spread the save over. */
export const flushCachedLibraryNow = (): void => cache.flush(true);
