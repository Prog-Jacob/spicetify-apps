import type { NODE_TYPE, EDGE_TYPE } from '../constants';

export type NodeType = (typeof NODE_TYPE)[keyof typeof NODE_TYPE];
export type EdgeType = (typeof EDGE_TYPE)[keyof typeof EDGE_TYPE];

export type GraphNode = {
  uri: string;
  type: NodeType;
  label: string;
  addedAt?: number;
  /** A playlist names a track's album and artists, which may have no node of their own. */
  credits?: GraphNode[];
};

export type GraphEdge = {
  source: string;
  target: string;
  type: EdgeType;
  /** Both Spotify profiles follow each other, represented by one map edge. */
  reciprocal?: true;
};

/** A line drawn over the map through `uris`, in the color of its type. */
type Route = { type: NodeType; uris: string[]; glow: boolean };
/** The routes of a selection, and the nodes that stay lit while the rest dims. */
export type Highlight = { routes: Route[]; lit: ReadonlySet<string> };

export type PinnedPositions = Record<string, { x: number; y: number }>;

export type EntityRef = { uri: string; name: string; image?: string };
export type TrackRef = EntityRef & { artists: EntityRef[] };
