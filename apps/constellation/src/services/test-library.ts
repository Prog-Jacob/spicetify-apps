import type { LibraryGraph } from './library';
import { testGraph } from '../graph/test-graph';

/** A library for tests, rooted at the first node. */
export const testLibrary = (...args: Parameters<typeof testGraph>): LibraryGraph => {
  const graph = testGraph(...args);
  const rootUri = graph.nodes()[0]?.uri ?? '';
  return { graph, rootUri, images: new Map(), expanded: new Set() };
};

/** Answers profile reads from `lists`; a list that is not there is refused. Returns the reads. */
export const serveProfiles = (lists: Record<string, Record<string, string[]>>): string[] => {
  const reads: string[] = [];
  const request = async (url: string) => {
    const [, id, side] = /profile\/(\w+)\/?(\w*)/.exec(url)!;
    reads.push(`${id}/${side}`);
    const uris = lists[id]?.[side];
    if (!uris) return { ok: false, status: 429 };
    const entries = uris.map((uri) => ({ uri, name: uri }));
    return { ok: true, status: 200, body: { profiles: entries, public_playlists: entries } };
  };
  Object.assign(globalThis, { Spicetify: { Platform: { Transport: { request } } } });
  return reads;
};
