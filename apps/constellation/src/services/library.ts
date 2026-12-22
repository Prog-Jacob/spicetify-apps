import type { MusicGraph } from '../graph/music-graph';

export type LibraryGraph = {
  graph: MusicGraph;
  images: Map<string, string>;
  /** Your own node: what the rest of the graph hangs off, and what a prune measures from. */
  rootUri: string;
  expanded: Set<string>;
  followingChecked?: Map<string, number>;
  /** When the library was last read from Spotify; expanding or adding does not refresh it. */
  crawledAt?: number;
};

export type LibraryContents = Pick<LibraryGraph, 'graph' | 'images'>;
