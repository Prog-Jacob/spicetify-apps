import type { LibraryGraph } from './library';
import { EDGE_TYPE, NODE_TYPE } from '../constants';
import { follows, followLinks } from '../graph/follows';
import { sleep, mapLimit, parseUserId } from '@shared/lib';
import type { SweepResult, SweepOptions } from './expand-sweep';
import { urisOf, followsNow, type ProfileReads } from './profile-reads';
import { getFollowers, getFollowing, RateLimitError } from '@shared/api';

const RECHECK_MS = 6 * 60 * 60 * 1000;
// Spotify rate-limits bursts of profile reads, and the limit is shared with the client.
const PACE_MS = 1200;

type Options = SweepOptions & { hidden: ReadonlySet<string>; paceMs?: number };

// Adds no profiles. Skips accounts read recently, so a run stopped by a rate limit resumes.
export async function scanFollows(
  library: LibraryGraph,
  { signal, hidden, onProgress, paceMs = PACE_MS }: Options,
): Promise<SweepResult> {
  const { graph, rootUri } = library;
  const checked = (library.followingChecked ??= new Map());
  const cutoff = Date.now() - RECHECK_MS;
  for (const [uri, at] of checked) if (at <= cutoff) checked.delete(uri);
  const targets = [...followLinks(graph, rootUri)].filter(
    (uri) => follows(graph, rootUri, uri) && !checked.has(uri) && !hidden.has(uri),
  );
  const reads: ProfileReads = new Map();
  const result = { failed: 0, stopped: false };

  const scan = async (uri: string): Promise<boolean> => {
    if (reads.size) await sleep(paceMs);
    if (signal.aborted) return false;
    const id = parseUserId(uri);
    const lists = await Promise.allSettled([getFollowing(id), getFollowers(id)]);
    if (signal.aborted) return false;
    const refused = (list: PromiseSettledResult<unknown>) =>
      list.status === 'rejected' && list.reason instanceof RateLimitError;
    if (lists.some(refused)) {
      result.stopped = true;
      return false;
    }
    const [following, followers] = lists.map((list) =>
      list.status === 'fulfilled' ? urisOf(list.value) : undefined,
    );
    reads.set(uri, { following, followers });
    if (following && followers) checked.set(uri, Date.now());
    else result.failed += 1;
    for (const other of new Set([
      ...(following ?? []),
      ...(followers ?? []),
      ...followLinks(graph, uri),
    ])) {
      if (other === rootUri || graph.node(other)?.type !== NODE_TYPE.USER) continue;
      const out = followsNow(library, reads, uri, other);
      const back = followsNow(library, reads, other, uri);
      graph.removeEdge(uri, other, EDGE_TYPE.FOLLOWS);
      if (out) graph.addEdge(uri, other, EDGE_TYPE.FOLLOWS);
      if (back) graph.addEdge(other, uri, EDGE_TYPE.FOLLOWS);
    }
    return true;
  };

  onProgress(0, targets.length);
  await mapLimit(targets, 1, scan, {
    signal,
    onDone: (done) => onProgress(done, targets.length),
  });
  return result;
}
