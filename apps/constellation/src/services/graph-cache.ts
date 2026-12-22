import { idbStore } from '@shared/lib';
import type { LibraryGraph } from './library';
import { nameLikedSongs } from './liked-songs';
import type { GraphEdge, GraphNode } from '../types/graph';
import { fromSnapshot, SNAPSHOT_VERSION, type GraphSnapshot } from '../graph/graph-snapshot';

const KEY = 'library';
const MAX_AGE_MS = 1000 * 60 * 60 * 24 * 7;
const FRESH_MS = 1000 * 60 * 60 * 6;
// A save copies the whole library, so a burst of changes shares one.
const SAVE_DELAY_MS = 30_000;
// Small parts fit between frames, and Chromium finishes them when a reload cuts the page off.
const PART_SIZE = 2_000;

type CachedLibrary = {
  savedAt: number;
  crawledAt?: number;
  version?: number;
  rootUri: string;
  expanded?: string[];
  followingChecked?: [string, number][];
  /** Before version 3 this record held everything. It has no mutual follows, so it is stale. */
  snapshot?: GraphSnapshot;
  images?: [string, string][];
};

/** `fresh` means the crawl can be skipped: re-reading the library would only reshuffle it. */
type CachedRead = { library: LibraryGraph; fresh: boolean };

export type CacheStore = Pick<ReturnType<typeof idbStore>, 'entries' | 'replace'>;

const split = (kind: string, list: unknown[]): [string, unknown][] =>
  Array.from({ length: Math.ceil(list.length / PART_SIZE) }, (_, i) => [
    `${kind}:${i}`,
    list.slice(i * PART_SIZE, (i + 1) * PART_SIZE),
  ]);

const join = <T>(records: ReadonlyMap<string, unknown>, kind: string): T[] => {
  const parts: T[][] = [];
  for (let i = 0; records.has(`${kind}:${i}`); i++) parts.push(records.get(`${kind}:${i}`) as T[]);
  return parts.flat();
};

export const libraryCache = (store: CacheStore) => {
  let pending: LibraryGraph | null = null;
  let writing: LibraryGraph | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = async (urgent = false): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    // The page cuts off a slow write when it goes, so an urgent flush replaces it.
    const saved = pending ?? (urgent ? writing : null);
    if (!saved) return;
    const { graph, images, crawledAt, rootUri, expanded, followingChecked } = saved;
    pending = null;
    writing = urgent ? null : saved;
    const library: CachedLibrary = {
      savedAt: Date.now(),
      crawledAt,
      version: SNAPSHOT_VERSION,
      rootUri,
      expanded: [...expanded],
      followingChecked: followingChecked && [...followingChecked],
    };
    const records: [string, unknown][] = [
      [KEY, library],
      ...split('nodes', graph.nodes()),
      ...split('links', graph.links()),
      ...split('images', [...images]),
    ];
    await store.replace(records, urgent).catch(() => {});
    writing = null;
  };

  /** A change worth no write of its own is not `soon`: it waits for the next save or a flush. */
  const save = (library: LibraryGraph, soon = true): void => {
    pending = library;
    if (soon) timer ??= setTimeout(() => void flush(), SAVE_DELAY_MS);
  };

  const load = async (): Promise<CachedRead | null> => {
    await flush();
    const records = new Map(await store.entries());
    const cached = records.get(KEY) as CachedLibrary | undefined;
    const now = Date.now();
    if (!cached || now - cached.savedAt >= MAX_AGE_MS) return null;
    const graph = fromSnapshot(
      cached.snapshot ?? {
        nodes: join<GraphNode>(records, 'nodes'),
        links: join<GraphEdge>(records, 'links'),
      },
    );
    if (!graph.node(cached.rootUri)) return null;
    nameLikedSongs(graph);
    const library: LibraryGraph = {
      graph,
      rootUri: cached.rootUri,
      images: new Map(cached.images ?? join<[string, string]>(records, 'images')),
      expanded: new Set(cached.expanded),
      crawledAt: cached.crawledAt,
      followingChecked: new Map(cached.followingChecked),
    };
    // Only a crawl refreshes: a graph expanded since must not pass as recently read.
    const fresh = cached.version === SNAPSHOT_VERSION && now - (cached.crawledAt ?? 0) < FRESH_MS;
    return { library, fresh };
  };

  return { load, save, flush };
};

// Its pre-namespacing database, so caches saved by earlier versions keep their expansions.
export const cachedLibrary = libraryCache(idbStore('cache', 'constellation'));
