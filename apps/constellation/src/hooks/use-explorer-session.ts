import type { PinnedPositions } from '../types/graph';
import { useState, useCallback, useRef, useMemo } from 'react';
import {
  union,
  loadSession,
  emptySession,
  mergeSessions,
  persistSession,
  type ExplorerSession,
} from '../services/session-store';

export const useExplorerSession = () => {
  const [session, setSession] = useState<ExplorerSession>(emptySession);
  const sessionRef = useRef(session);
  const dirty = useRef(false);

  // Edits made before the stored session arrives layer over it rather than being lost to it.
  const ready = useRef<Promise<void>>();
  ready.current ??= loadSession().then((loaded) => {
    const next = dirty.current ? mergeSessions(loaded, sessionRef.current) : loaded;
    sessionRef.current = next;
    setSession(next);
    if (dirty.current) void persistSession(next);
  });

  /** The session as it is now, once the stored one has loaded. */
  const readSession = useCallback(() => ready.current!.then(() => sessionRef.current), []);

  const mutate = useCallback((fn: (s: ExplorerSession) => ExplorerSession) => {
    const next = fn(sessionRef.current);
    if (next === sessionRef.current) return;
    dirty.current = true;
    sessionRef.current = next;
    setSession(next);
    void persistSession(next);
  }, []);

  const addSeed = useCallback(
    (uri: string) =>
      mutate((s) => (s.seeds.includes(uri) ? s : { ...s, seeds: [...s.seeds, uri] })),
    [mutate],
  );

  // Batched: hiding a multi-node selection (plus any subtrees its gate keeps) is one write, not N.
  const hide = useCallback(
    (uris: string[], keptAnchors: string[] = []) =>
      mutate((s) => {
        const hidden = union(s.hidden, uris);
        if (hidden.length === s.hidden.length && !keptAnchors.length) return s;
        const anchors = { ...s.anchors };
        if (keptAnchors.length)
          for (const uri of uris) anchors[uri] = union(anchors[uri] ?? [], keptAnchors);
        return { ...s, hidden, anchors };
      }),
    [mutate],
  );

  const unhide = useCallback(
    (uris: string[]) =>
      mutate((s) => {
        const drop = new Set(uris);
        const hidden = s.hidden.filter((uri) => !drop.has(uri));
        if (hidden.length === s.hidden.length) return s;
        const anchors = { ...s.anchors };
        for (const uri of uris) delete anchors[uri];
        return { ...s, hidden, anchors };
      }),
    [mutate],
  );

  const pinNodes = useCallback(
    (moved: PinnedPositions) => mutate((s) => ({ ...s, pins: { ...s.pins, ...moved } })),
    [mutate],
  );

  const unpinNode = useCallback(
    (uri: string) =>
      mutate((s) => {
        if (!(uri in s.pins)) return s;
        const pins = { ...s.pins };
        delete pins[uri];
        return { ...s, pins };
      }),
    [mutate],
  );

  const releaseAllPins = useCallback(
    () => mutate((s) => (Object.keys(s.pins).length ? { ...s, pins: {} } : s)),
    [mutate],
  );

  const anchors = useMemo(
    () => union([], Object.values(session.anchors).flat()),
    [session.anchors],
  );

  return {
    seeds: session.seeds,
    anchors,
    hidden: session.hidden,
    pins: session.pins,
    readSession,
    addSeed,
    hide,
    unhide,
    pinNodes,
    unpinNode,
    releaseAllPins,
  };
};
