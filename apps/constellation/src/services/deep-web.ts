import { sleep } from '@shared/lib';
import { isRateLimited, listSocialGraph } from '@shared/api';
import { EDGE_TYPE, NODE_TYPE } from '../constants';
import type { LibraryGraph } from './library-crawler';
import { rememberImage } from './ingest';
import { outgoingProfiles } from '../graph/social-path';

const PROFILE_CONCURRENCY = 6;
export const FOLLOWING_REFRESH_MS = 6 * 60 * 60 * 1000;
export const FOLLOWING_RETRY_MS = 5 * 60 * 1000;

export type DeepWebProgress = { done: number; total: number; failed: number };

type Options = {
  signal: AbortSignal;
  hidden: ReadonlySet<string>;
  onProgress: (progress: DeepWebProgress, changed: boolean) => void;
  scope?: 'all' | 'following';
  profileIntervalMs?: number;
  readProfile?: typeof listSocialGraph;
};

/** Read each discovered profile once, retaining completed branches if the sweep is cancelled. */
export async function expandDeepWeb(
  library: LibraryGraph,
  {
    signal,
    hidden,
    onProgress,
    scope = 'all',
    profileIntervalMs = scope === 'following' ? 1200 : 0,
    readProfile = listSocialGraph,
  }: Options,
): Promise<DeepWebProgress & { rateLimited: boolean; limitedUri?: string }> {
  const { graph, images, rootUri } = library;
  const completed = scope === 'following' ? (library.followingChecked ??= new Map()) : null;
  if (completed) {
    const cutoff = Date.now() - FOLLOWING_REFRESH_MS;
    for (const [uri, checkedAt] of completed) if (checkedAt <= cutoff) completed.delete(uri);
  }
  let done = 0;
  const seen = new Set([rootUri]);
  const queue = [rootUri];
  const enqueue = (uri: string) => {
    if (seen.has(uri) || hidden.has(uri)) return;
    seen.add(uri);
    if (completed?.has(uri)) done += 1;
    else queue.push(uri);
  };
  if (scope === 'all')
    for (const node of graph.nodes()) if (node.type === NODE_TYPE.USER) enqueue(node.uri);

  const enqueueFollowing = (following: Set<string>) => {
    const targets = [...following];
    // After a 429, give the next profile a turn before revisiting the one that was limited.
    const last = library.followingScan?.limitedUri;
    const start = last ? targets.indexOf(last) + 1 : 0;
    for (let i = 0; i < targets.length; i++) enqueue(targets[(start + i) % targets.length]);
  };

  let failed = 0;
  let limitedUri: string | undefined;
  let rateLimited = false;
  const visit = async (uri: string) => {
    if (completed?.has(uri) && (uri !== rootUri || library.followerUris)) {
      if (uri === rootUri)
        enqueueFollowing(library.followingUris ?? outgoingProfiles(graph, rootUri));
      onProgress({ done: ++done, total: seen.size, failed }, false);
      return;
    }
    if (uri !== rootUri && profileIntervalMs) {
      await sleep(profileIntervalMs);
      if (signal.aborted) return;
    }
    const connections = await readProfile(uri).catch((error: unknown) => {
      if (isRateLimited(error)) rateLimited = true;
      return null;
    });
    if (signal.aborted) return;
    done += 1;
    if (!connections || connections.incomplete) failed += 1;
    const before = graph.size + graph.linkCount + images.size;
    let relationsChanged = false;
    if (uri === rootUri) {
      if (connections && (connections.followersComplete ?? !connections.incomplete)) {
        const followers = new Set(connections.followers.map((person) => person.uri));
        const old = library.followerUris;
        if (!old || old.size !== followers.size || [...followers].some((uri) => !old.has(uri))) {
          library.followerUris = followers;
          relationsChanged = true;
        }
      }
      const known = library.followingUris ?? outgoingProfiles(graph, rootUri);
      const following = new Set(connections?.following.map((person) => person.uri));
      const complete = connections && (connections.followingComplete ?? !connections.incomplete);
      if (!complete) for (const uri of known) following.add(uri);
      if (complete || connections?.following.length) {
        const previous = library.followingUris;
        if (
          !previous ||
          following.size !== previous.size ||
          [...following].some((uri) => !previous.has(uri))
        ) {
          library.followingUris = following;
          library.followingScan = undefined;
          relationsChanged = true;
        }
      }
      if (scope === 'following') enqueueFollowing(following);
    }
    if (connections) {
      if (connections.rateLimited) rateLimited = true;

      for (const person of connections.friends) {
        if (hidden.has(person.uri)) continue;
        graph.addNode({ uri: person.uri, type: NODE_TYPE.USER, label: person.name });
        rememberImage(images, person.uri, person.imageUrl);
        if (scope === 'all') enqueue(person.uri);
      }
      for (const person of connections.following) {
        if (!hidden.has(person.uri) && graph.addEdge(uri, person.uri, EDGE_TYPE.FOLLOWS))
          relationsChanged = true;
      }
      for (const person of connections.followers) {
        if (!hidden.has(person.uri) && graph.addEdge(person.uri, uri, EDGE_TYPE.FOLLOWS))
          relationsChanged = true;
      }
    }
    if (scope === 'following' && rateLimited) limitedUri = uri;
    if (completed && connections && !connections.incomplete) completed.set(uri, Date.now());
    onProgress(
      { done, total: seen.size, failed },
      relationsChanged || before !== graph.size + graph.linkCount + images.size,
    );
  };

  onProgress({ done, total: seen.size, failed }, false);
  // Any completed request can feed newly found profiles to idle slots immediately.
  await new Promise<void>((resolve, reject) => {
    const concurrency = scope === 'following' ? 1 : PROFILE_CONCURRENCY;
    let cursor = 0;
    let active = 0;
    let failure: { error: unknown } | undefined;
    const complete = () => {
      active -= 1;
      schedule();
    };
    const schedule = () => {
      while (
        !signal.aborted &&
        !rateLimited &&
        !failure &&
        active < concurrency &&
        cursor < queue.length
      ) {
        active += 1;
        void visit(queue[cursor++]).then(complete, (error: unknown) => {
          failure = { error };
          complete();
        });
      }
      if (active) return;
      if (failure) reject(failure.error);
      else resolve();
    };
    schedule();
  });
  return { done, total: seen.size, failed, rateLimited, ...(limitedUri && { limitedUri }) };
}

/** A routine library crawl refreshes root connections and keeps the discovered extensions. */
export function keepSocialConnections(library: LibraryGraph, previous: LibraryGraph): void {
  if (library.rootUri !== previous.rootUri) return;
  const { graph, rootUri, images } = library;
  // A failed endpoint must not turn a mutual follow into a one-way contact.
  for (const side of ['followingUris', 'followerUris'] as const) {
    const saved = previous[side];
    if (library[side] || !saved) continue;
    library[side] = new Set(saved);
    for (const uri of saved) {
      const profile = previous.graph.node(uri);
      if (profile?.type !== NODE_TYPE.USER) continue;
      graph.addNode(profile);
      rememberImage(images, uri, previous.images.get(uri));
      if (side === 'followingUris') graph.addEdge(rootUri, uri, EDGE_TYPE.FOLLOWS);
      else graph.addEdge(uri, rootUri, EDGE_TYPE.FOLLOWS);
    }
  }
  for (const { source, target, type, reciprocal } of previous.graph.links()) {
    if (type !== EDGE_TYPE.FOLLOWS || source === rootUri || target === rootUri) continue;
    const from = previous.graph.node(source);
    const to = previous.graph.node(target);
    if (from?.type !== NODE_TYPE.USER || to?.type !== NODE_TYPE.USER) continue;
    graph.addNode(from);
    graph.addNode(to);
    graph.addEdge(source, target, type, reciprocal);
    rememberImage(images, source, previous.images.get(source));
    rememberImage(images, target, previous.images.get(target));
  }
}
