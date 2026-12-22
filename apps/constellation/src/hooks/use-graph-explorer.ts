import { t } from '../i18n';
import { notifyError } from '@shared/lib';
import { carryOver } from '../services/carry-over';
import { useLibrarySweep } from './use-library-sweep';
import { firstLevelOfTypes } from '../graph/node-query';
import { cachedLibrary } from '../services/graph-cache';
import type { LibraryGraph } from '../services/library';
import { useJobSlot, type RunJob } from './use-job-slot';
import { expandAllFull } from '../services/expand-sweep';
import type { NodeType, GraphNode } from '../types/graph';
import { addExternalEntity } from '../services/add-entity';
import { useExplorerSession } from './use-explorer-session';
import { useRef, useState, useEffect, useCallback } from 'react';
import { useLatestRef, useAbortController } from '@shared/hooks';
import { MusicGraph, type GraphView } from '../graph/music-graph';
import { expandNode, isExpandable } from '../services/expand-node';
import { type CrawlPhase, buildLibraryGraph } from '../services/library-crawler';

type Shown = { library: LibraryGraph | null; view: GraphView };
const NOTHING: Shown = { library: null, view: { graph: new MusicGraph() } };

// For the life of the page: a job can still save after the app closes.
window.addEventListener('beforeunload', () => void cachedLibrary.flush(true));

export const useGraphExplorer = () => {
  const [{ library, view }, setShown] = useState(NOTHING);
  const [failed, setFailed] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [expandingUri, setExpandingUri] = useState<string | null>(null);
  const [crawlPhase, setCrawlPhase] = useState<CrawlPhase | null>(null);
  const aborter = useAbortController();
  const { job, claim, run, idle } = useJobSlot();

  // Written with the state, not after commit: work aimed at a swapped-out library must see it at once.
  const libraryRef = useRef(library);
  const show = useCallback((lib: LibraryGraph | null) => {
    libraryRef.current = lib;
    setShown(lib ? { library: lib, view: { graph: lib.graph } } : NOTHING);
  }, []);
  // Expansion mutates the graph in place, so each commit shows it again; removal only hides nodes.
  const commit = useCallback(
    (lib: LibraryGraph) => {
      show(lib);
      cachedLibrary.save(lib);
    },
    [show],
  );

  const runJob = useCallback<RunJob>(
    async (kind, work) => {
      const lib = libraryRef.current;
      if (!lib || (kind === 'sweep' && refreshing)) return undefined;
      return run(kind, () => work(lib));
    },
    [run, refreshing],
  );

  const session = useExplorerSession();
  const { readSession, addSeed, hide } = session;
  const hiddenRef = useLatestRef(session.hidden);

  const sweep = useLibrarySweep({ libraryRef, hiddenRef, runJob, commit });

  const saveImages = useCallback(() => {
    if (libraryRef.current) cachedLibrary.save(libraryRef.current, false);
  }, []);

  useEffect(() => {
    const { signal } = aborter.start();
    let end = claim('crawl');

    const onPhase = (phase: CrawlPhase) => {
      if (!signal.aborted) setCrawlPhase(phase);
    };

    const load = async () => {
      if (reloadToken === 0) {
        const [cached, me] = await Promise.all([
          cachedLibrary.load(),
          Spicetify.Platform.UserAPI.getUser().catch(() => null),
        ]);
        signal.throwIfAborted();
        if (cached && (!me?.uri || me.uri === cached.library.rootUri)) {
          show(cached.library);
          if (cached.fresh) return;
        }
      }

      // The shown library stays in use meanwhile, and fills any read that fails below.
      const previous = libraryRef.current;
      if (previous) {
        setRefreshing(true);
        end();
      }
      const { library: lib, reads } = await buildLibraryGraph({ signal, onProgress: onPhase });
      if (previous) {
        // Jobs on the shown library finish first, so the replay below carries their work over.
        await idle();
        signal.throwIfAborted();
        end = claim('crawl');
      }
      const { seeds } = await readSession();
      signal.throwIfAborted();
      await carryOver(lib, { previous, reads, seeds, signal, onPhase });
      signal.throwIfAborted();
      commit(lib);
      setCrawlPhase(null);
    };

    load()
      .catch((e: unknown) => {
        if (signal.aborted) return;
        setCrawlPhase(null);
        setFailed(true);
        notifyError(e, t('app.error'));
      })
      .finally(() => {
        if (!signal.aborted) setRefreshing(false);
        end();
      });
  }, [aborter, readSession, show, commit, claim, idle, reloadToken]);

  // Urgent, because a reload right after the app closes cuts off a slow write.
  useEffect(() => () => void cachedLibrary.flush(true), []);

  const reload = useCallback(() => {
    setFailed(false);
    setCrawlPhase(null);
    setRefreshing(false);
    setReloadToken((n) => n + 1);
  }, []);
  // The library crashed the render, so it must not be re-shown while the crawl runs.
  const recover = useCallback(() => {
    show(null);
    reload();
  }, [show, reload]);

  const expand = useCallback(
    (node: GraphNode) =>
      runJob('expand', async (lib) => {
        if (!isExpandable(node, lib.expanded)) return;
        setExpandingUri(node.uri);
        try {
          await expandNode(lib, node);
          if (!lib.graph.node(node.uri)) return;
          lib.expanded.add(node.uri);
          if (libraryRef.current === lib) commit(lib);
        } catch (e) {
          notifyError(e, t('expand.failed'));
        } finally {
          setExpandingUri(null);
        }
      }),
    [runJob, commit],
  );

  const addEntity = useCallback(
    async (input: string): Promise<GraphNode | null> =>
      (await runJob('add', async (lib) => {
        try {
          const node = await addExternalEntity(lib, input);
          addSeed(node.uri);
          if (libraryRef.current === lib) commit(lib);
          return node;
        } catch (e) {
          notifyError(e, t('add.failed'));
          return null;
        }
      })) ?? null,
    [runJob, addSeed, commit],
  );

  const removeEntities = useCallback(
    (uris: string[], keep?: ReadonlySet<NodeType>): string[] => {
      const lib = libraryRef.current;
      if (!lib) return [];
      // Your own node roots the graph; re-hiding a node would double its undo entry.
      const hidden = new Set(hiddenRef.current);
      const present = uris.filter(
        (uri) => uri !== lib.rootUri && !hidden.has(uri) && lib.graph.node(uri),
      );
      if (!present.length) return [];
      const keptAnchors = keep?.size ? firstLevelOfTypes(lib.graph, present, keep) : [];
      hide(present, keptAnchors);
      return present;
    },
    [hide, hiddenRef],
  );

  // A refresh also holds sweeps back: its swap would replay every request they made.
  const busy = refreshing ? 'crawl' : job;

  return {
    library,
    view,
    failed,
    crawlPhase,
    busy,
    job,
    reload,
    recover,
    expand,
    expandingUri,
    ...sweep,
    ...session,
    expandFull: !!library && expandAllFull(library.graph),
    addEntity,
    removeEntities,
    saveImages,
  };
};

export type GraphExplorer = ReturnType<typeof useGraphExplorer>;
