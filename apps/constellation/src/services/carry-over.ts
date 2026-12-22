import { mapLimit } from '@shared/lib';
import { rememberImage } from './ingest';
import type { LibraryGraph } from './library';
import type { GraphEdge } from '../types/graph';
import { addExternalEntity } from './add-entity';
import { EDGE_TYPE, NODE_TYPE } from '../constants';
import type { CrawlPhase } from './library-crawler';
import { followsNow, type ProfileReads } from './profile-reads';
import { writesOf, nodeReader, type Writes, EXPAND_CONCURRENCY } from './expand-node';

type Options = {
  /** The shown library: its added entities, follows and expansions come back. */
  previous: LibraryGraph | null;
  reads: ProfileReads;
  seeds: readonly string[];
  signal: AbortSignal;
  onPhase?: (phase: CrawlPhase) => void;
};

const copyNode = (into: LibraryGraph, from: LibraryGraph, uri: string): void => {
  into.graph.addNode(from.graph.node(uri)!);
  rememberImage(into.images, uri, from.images.get(uri));
};

/** Copies `uri`, the links a read of it wrote last time, and the credits of tracks they reach. */
const keepLastResult = (
  into: LibraryGraph,
  from: LibraryGraph,
  uri: string,
  writes?: Writes,
): void => {
  const node = from.graph.node(uri);
  if (!node) return;
  copyNode(into, from, uri);
  const written = writes ?? writesOf(node);
  const copy = ({ source, target, type }: GraphEdge) => {
    copyNode(into, from, source);
    copyNode(into, from, target);
    into.graph.addEdge(source, target, type);
  };
  for (const edge of from.graph.edgesOf(uri)) {
    const out = edge.source === uri;
    if (!(out ? written.out : written.in)?.includes(edge.type)) continue;
    copy(edge);
    const other = out ? edge.target : edge.source;
    if (from.graph.node(other)!.type !== NODE_TYPE.TRACK) continue;
    for (const credit of from.graph.edgesOf(other))
      if (credit.source === other && written.out?.includes(credit.type)) copy(credit);
  }
};

/** A profile list that was read replaces the old one; one that was not keeps it. */
const keepUnreadLists = (library: LibraryGraph, previous: LibraryGraph, reads: ProfileReads) => {
  const { graph, rootUri } = library;
  for (const { source, target, type } of previous.graph.links()) {
    if (type !== EDGE_TYPE.FOLLOWS) continue;
    const yours = source === rootUri || target === rootUri;
    if (!yours && !(graph.node(source) && graph.node(target))) continue;
    for (const [from, to] of [
      [source, target],
      [target, source],
    ]) {
      if (!followsNow(previous, reads, from, to)) continue;
      copyNode(library, previous, from);
      copyNode(library, previous, to);
      graph.addEdge(from, to, type);
    }
  }
  for (const { uri, type } of graph.nodes()) {
    if (type !== NODE_TYPE.USER) continue;
    const { playlists, following } = reads.get(uri) ?? {};
    if (!playlists) keepLastResult(library, previous, uri, { out: [EDGE_TYPE.OWNS] });
    // A followed artist is listed with the follows, except yours, which the library lists.
    if (!following && uri !== rootUri)
      keepLastResult(library, previous, uri, { out: [EDGE_TYPE.SAVED] });
  }
  library.followingChecked = new Map(previous.followingChecked);
};

/** In rounds: one replay can bring back the next one's node. A failed one retries next refresh. */
const reexpand = async (
  library: LibraryGraph,
  previous: LibraryGraph,
  { signal, onPhase }: Pick<Options, 'signal' | 'onPhase'>,
): Promise<void> => {
  const { graph, expanded } = library;
  const total = previous.expanded.size;
  let done = 0;
  const reader = nodeReader(library, signal);
  const replay = async (uri: string): Promise<void> => {
    const node = graph.node(uri)!;
    expanded.add(uri);
    // An album's tracks do not change.
    const skip = node.type === NODE_TYPE.ALBUM || reader.limited();
    if (skip || !(await reader.read(node))) keepLastResult(library, previous, uri);
  };
  onPhase?.({ stage: 'replay', done, total });
  for (;;) {
    const ready = [...previous.expanded].filter((uri) => !expanded.has(uri) && graph.node(uri));
    if (!ready.length) return;
    await mapLimit(ready, EXPAND_CONCURRENCY, replay, {
      signal,
      onDone: () => onPhase?.({ stage: 'replay', done: ++done, total }),
    });
    signal.throwIfAborted();
  }
};

/** Brings what the shown library held onto a new crawl. */
export async function carryOver(
  library: LibraryGraph,
  { previous: shown, reads, seeds, signal, onPhase }: Options,
): Promise<void> {
  const previous = shown?.rootUri === library.rootUri ? shown : null;
  // Added entities come back first: the follows and expansions after them can hang off one.
  await Promise.all(
    seeds
      .filter((uri) => !library.graph.node(uri))
      .map((uri) =>
        addExternalEntity(library, uri, { signal, reads }).catch(() => {
          if (previous) keepLastResult(library, previous, uri);
        }),
      ),
  );
  if (!previous) return;
  keepUnreadLists(library, previous, reads);
  await reexpand(library, previous, { signal, onPhase });
}
