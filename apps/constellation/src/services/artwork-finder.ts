import { NODE_TYPE } from '../constants';
import type { GraphNode } from '../types/graph';
import { resolveUriMetadata } from '@shared/api';
import type { MusicGraph } from '../graph/music-graph';

const READS_AT_ONCE = 6;

const albumOf = (graph: MusicGraph, track: GraphNode): string | undefined =>
  [...graph.neighbors(track.uri), ...(track.credits ?? [])].find(
    ({ type }) => type === NODE_TYPE.ALBUM,
  )?.uri;

// Each uri is looked at once a session. Tracks borrow their album cover; oEmbed has no profiles.
export class ArtworkFinder {
  private readonly tried = new Set<string>();
  private active = 0;
  private closed = false;

  constructor(
    private readonly graph: MusicGraph,
    private readonly images: Map<string, string>,
    /** Runs after each lookup, with the uris it found a cover for. */
    private readonly onSettled: (found: string[]) => void,
  ) {}

  want(uri: string): void {
    if (this.active >= READS_AT_ONCE) return;
    const node = this.graph.node(uri);
    if (this.closed || !node || this.images.has(uri) || this.tried.has(uri)) return;
    this.tried.add(uri);
    if (node.type === NODE_TYPE.TRACK) {
      const cover = this.images.get(albumOf(this.graph, node) ?? '');
      if (cover) this.settle([uri], cover);
      return;
    }
    if (node.type === NODE_TYPE.USER) return;
    this.active += 1;
    void resolveUriMetadata([uri]).then((metas) => {
      this.active -= 1;
      if (this.closed) return;
      const linked = node.type === NODE_TYPE.ALBUM ? this.graph.neighbors(uri) : [];
      const tracks = linked.filter(({ type }) => type === NODE_TYPE.TRACK);
      this.settle([uri, ...tracks.map((track) => track.uri)], metas.get(uri)?.imageUrl);
    });
  }

  close(): void {
    this.closed = true;
  }

  private settle(uris: string[], url?: string): void {
    const found = url ? uris.filter((uri) => !this.images.has(uri)) : [];
    for (const uri of found) this.images.set(uri, url!);
    this.onSettled(found);
  }
}
