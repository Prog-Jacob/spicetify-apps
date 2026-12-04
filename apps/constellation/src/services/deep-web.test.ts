import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { EDGE_TYPE, NODE_TYPE } from '../constants';
import { MusicGraph } from '../graph/music-graph';
import { fromSnapshot, toSnapshot } from '../graph/graph-snapshot';
import { outgoingProfiles } from '../graph/social-path';
import type { LibraryGraph } from './library-crawler';
import { expandDeepWeb, keepSocialConnections } from './deep-web';

const profile = (name: string) => ({ uri: `spotify:user:${name}`, name });
const root = profile('root');

const libraryGraph = (): LibraryGraph => {
  const graph = new MusicGraph();
  graph.addNode({ uri: root.uri, label: root.name, type: NODE_TYPE.USER });
  return { graph, images: new Map(), expanded: new Set(), rootUri: root.uri };
};

const connections = (following: ReturnType<typeof profile>[], flags = {}) => ({
  following,
  followers: [],
  friends: following,
  incomplete: false,
  rateLimited: false,
  ...flags,
});

test('follows newly discovered profiles until exhausted, reading cycles and shared contacts once', async () => {
  const library = libraryGraph();
  const friend = profile('friend');
  const follower = profile('follower');
  const hidden = profile('hidden');
  const chain = Array.from({ length: 28 }, (_, i) => profile(`level-${i}`));
  const children = new Map(chain.map(({ uri }, i) => [uri, chain.slice(i + 1, i + 2)]));
  children.set(root.uri, [friend, hidden]);
  children.set(friend.uri, [root, chain[0]]);
  children.set(follower.uri, [chain[0]]);
  const requested: string[] = [];
  const progress = await expandDeepWeb(library, {
    signal: new AbortController().signal,
    hidden: new Set([hidden.uri]),
    onProgress: () => {},
    readProfile: async (uri) => {
      assert.ok(uri);
      requested.push(uri);
      const following = children.get(uri) ?? [];
      return uri === root.uri
        ? connections(following, { followers: [follower], friends: [...following, follower] })
        : connections(following);
    },
  });

  assert.deepEqual(progress, { done: 31, total: 31, failed: 0, rateLimited: false });
  assert.equal(new Set(requested).size, requested.length);
  assert.equal(library.graph.size, 31);
  assert.equal(library.graph.linkCount, 31);
  assert.ok(library.graph.node(chain[27].uri));
  assert.equal(library.graph.node(hidden.uri), undefined);
  assert.ok(
    library.graph.links().some((edge) => edge.source === follower.uri && edge.target === root.uri),
  );
});

test('cancellation keeps discovered profiles and stops reading the queued branch', async () => {
  const library = libraryGraph();
  const cancel = new AbortController();
  const friend = profile('friend');
  const requested: Array<string | undefined> = [];
  const progress = await expandDeepWeb(library, {
    signal: cancel.signal,
    hidden: new Set(),
    onProgress: ({ done }) => {
      if (done) cancel.abort();
    },
    readProfile: async (uri) => {
      requested.push(uri);
      return connections([friend]);
    },
  });
  assert.deepEqual(requested, [root.uri]);
  assert.equal(progress.done, 1);
  assert.equal(library.graph.linkCount, 1);
});

test('newly discovered profiles can start while another request is still in flight', async () => {
  const library = libraryGraph();
  const friends = Array.from({ length: 6 }, (_, index) => profile(`friend-${index}`));
  const next = profile('next');
  let releaseSlow!: () => void;
  let releaseFast!: () => void;
  const slow = new Promise<void>((resolve) => (releaseSlow = resolve));
  const fast = new Promise<void>((resolve) => (releaseFast = resolve));
  const reads: string[] = [];
  const run = expandDeepWeb(library, {
    signal: new AbortController().signal,
    hidden: new Set(),
    onProgress: () => {},
    readProfile: async (uri) => {
      assert.ok(uri);
      reads.push(uri);
      if (uri === root.uri) return connections(friends);
      if (uri === friends[0].uri) await slow;
      if (uri === friends[1].uri) {
        await fast;
        return connections([next]);
      }
      return connections([]);
    },
  });

  try {
    await nextTurn();
    assert.deepEqual(reads, [root.uri, ...friends.map(({ uri }) => uri)]);
    releaseFast();
    await nextTurn();
    assert.equal(reads.at(-1), next.uri);
  } finally {
    releaseFast();
    releaseSlow();
    await run;
  }
});

test('a rate limit stops further reads while keeping successful results from the same profile', async () => {
  const library = libraryGraph();
  const discovered = profile('discovered');
  const requested: Array<string | undefined> = [];
  const progress = await expandDeepWeb(library, {
    signal: new AbortController().signal,
    hidden: new Set(),
    onProgress: () => {},
    readProfile: async (uri) => {
      requested.push(uri);
      return connections([discovered], { incomplete: true, rateLimited: true });
    },
  });
  assert.deepEqual(requested, [root.uri]);
  assert.deepEqual(progress, { done: 1, total: 2, failed: 1, rateLimited: true });
  assert.ok(library.graph.node(discovered.uri));
});

test('refresh keeps discovered social edges but takes direct connections from the new crawl', () => {
  const previous = libraryGraph();
  const fresh = libraryGraph();
  const friend = profile('friend');
  const distant = profile('distant');
  for (const person of [friend, distant]) {
    previous.graph.addNode({ uri: person.uri, label: person.name, type: NODE_TYPE.USER });
    previous.images.set(person.uri, `https://example.test/${person.name}`);
  }
  previous.graph.addEdge(friend.uri, distant.uri, EDGE_TYPE.FOLLOWS);
  previous.graph.addEdge(root.uri, distant.uri, EDGE_TYPE.FOLLOWS);
  fresh.graph.addNode({ uri: friend.uri, label: friend.name, type: NODE_TYPE.USER });
  fresh.graph.addEdge(root.uri, friend.uri, EDGE_TYPE.FOLLOWS);
  keepSocialConnections(fresh, previous);

  assert.deepEqual([...fresh.graph.neighborUris(root.uri)], [friend.uri]);
  assert.deepEqual([...fresh.graph.neighborUris(distant.uri)], [friend.uri]);
  assert.equal(fresh.images.get(distant.uri), 'https://example.test/distant');
});

test('following-pin extraction checks only the root and its outgoing profiles, and keeps both directions in the snapshot', async () => {
  const library = libraryGraph();
  const mutual = profile('mutual'),
    outgoing = profile('outgoing'),
    follower = profile('follower'),
    next = profile('next');
  library.graph.addNode({ uri: mutual.uri, label: mutual.name, type: NODE_TYPE.USER });
  library.graph.addEdge(mutual.uri, root.uri, EDGE_TYPE.FOLLOWS); // Legacy snapshot kept the incoming edge first.
  library.followingUris = new Set([follower.uri]);
  const checked = new Set<string>();
  const result = await expandDeepWeb(library, {
    scope: 'following',
    profileIntervalMs: 0,
    signal: new AbortController().signal,
    hidden: new Set(),
    onProgress: () => {},
    readProfile: async (uri) => {
      checked.add(uri!);
      if (uri === root.uri)
        return connections([outgoing, mutual], {
          followers: [follower, mutual],
          friends: [outgoing, mutual, follower],
        });
      if (uri === outgoing.uri)
        return connections([next], { followers: [root, next], friends: [root, next] });
      return connections([]);
    },
  });
  assert.equal(result.failed, 0);
  assert.deepEqual(checked, new Set([root.uri, outgoing.uri, mutual.uri]));
  assert.deepEqual(library.followingUris, new Set([outgoing.uri, mutual.uri]));
  const restored = fromSnapshot(toSnapshot(library.graph));
  assert.deepEqual(outgoingProfiles(restored, root.uri), library.followingUris);
  assert.deepEqual(outgoingProfiles(restored, outgoing.uri), new Set([next.uri]));
  assert.deepEqual(outgoingProfiles(restored, next.uri), new Set([outgoing.uri]));
  assert.equal(restored.linkCount, 4);
});

test('a failed root following read still checks known follows and never promotes incoming-only contacts', async () => {
  const library = libraryGraph();
  const outgoing = profile('known'),
    incoming = profile('incoming');
  library.followingUris = new Set([outgoing.uri]);
  const checked = new Set<string>();
  const result = await expandDeepWeb(library, {
    scope: 'following',
    profileIntervalMs: 0,
    signal: new AbortController().signal,
    hidden: new Set(),
    onProgress: () => {},
    readProfile: async (uri) => {
      checked.add(uri!);
      return uri === root.uri
        ? connections([], { incomplete: true, followers: [incoming], friends: [incoming] })
        : connections([]);
    },
  });
  assert.equal(result.failed, 1);
  assert.deepEqual(checked, new Set([root.uri, outgoing.uri]));
  assert.deepEqual(library.followingUris, new Set([outgoing.uri]));
});

test('resuming a rate-limited following scan reuses completed connection lists', async () => {
  const library = libraryGraph();
  const members = [profile('first'), profile('second'), profile('third')];
  let limited = true;
  const checked: string[] = [];
  const run = () =>
    expandDeepWeb(library, {
      scope: 'following',
      profileIntervalMs: 0,
      signal: new AbortController().signal,
      hidden: new Set(),
      onProgress: () => {},
      readProfile: async (uri) => {
        checked.push(uri!);
        if (uri === root.uri) return connections(members);
        if (limited && uri === members[1].uri)
          return connections([], { rateLimited: true, incomplete: true });
        return connections([]);
      },
    });
  const first = await run();
  assert.equal(first.rateLimited, true);
  library.followingScan = { ...first, checkedAt: Date.now() };
  limited = false;
  checked.length = 0;
  assert.deepEqual(await run(), { done: 4, total: 4, failed: 0, rateLimited: false });
  assert.deepEqual(checked, [members[2].uri, members[1].uri]);
});

test('a refresh keeps the last known followers when only that endpoint failed', () => {
  const previous = libraryGraph();
  const fresh = libraryGraph();
  const mutual = profile('mutual'),
    former = profile('former');
  for (const person of [mutual, former]) {
    previous.graph.addNode({ uri: person.uri, type: NODE_TYPE.USER, label: person.name });
  }
  previous.followingUris = new Set([mutual.uri, former.uri]);
  previous.followerUris = new Set([mutual.uri]);
  fresh.followingUris = new Set();
  keepSocialConnections(fresh, previous);
  assert.deepEqual(fresh.followerUris, previous.followerUris);
  assert.equal(fresh.followingUris.size, 0);
  assert.deepEqual([...fresh.graph.neighborUris(root.uri)], [mutual.uri]);
});
