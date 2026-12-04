import type { NODE_TYPE, EDGE_TYPE } from '../constants';

export type NodeType = (typeof NODE_TYPE)[keyof typeof NODE_TYPE];
export type EdgeType = (typeof EDGE_TYPE)[keyof typeof EDGE_TYPE];

export type TrackCredits = { artists: string[]; album?: string; labels?: Record<string, string> };

export type GraphNode = {
  uri: string;
  type: NodeType;
  label: string;
  addedAt?: number;
  credits?: TrackCredits;
};

export type GraphEdge = {
  source: string;
  target: string;
  type: EdgeType;
  /** Both Spotify profiles follow each other, represented by one map edge. */
  reciprocal?: true;
};

export type EntityRef = { uri: string; name: string };
export type TrackRef = EntityRef & { artists: EntityRef[] };
