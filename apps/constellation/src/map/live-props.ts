import type { GraphPalette } from './theme';
import type { RenderNode } from './render-data';
import type { ProfileGroup } from '../graph/follows';
import type { MusicGraph } from '../graph/music-graph';
import type { PhysicsParams } from './layout/force-config';
import type { Highlight, GraphNode, PinnedPositions } from '../types/graph';

// `uri` outlives `hot` while the dimming fades out.
export type Focus = {
  uri: string | null;
  near: ReadonlySet<string> | null;
  hot: string | null;
  hover: string | null;
};

export type LiveProps = {
  graph: MusicGraph;
  images: ReadonlyMap<string, string>;
  palette: GraphPalette;
  physics: PhysicsParams;
  sizeByDegree: boolean;
  frozen: boolean;
  reducedMotion: boolean;
  canExpand: (node: GraphNode) => boolean;
  expandingUri: string | null;
  marked: Set<string>;
  selectedUri?: string;
  highlight: Highlight;
  pins: PinnedPositions;
  nodeColor: (node: RenderNode) => string;
  colorByCluster: boolean;
  onWantArtwork: (uri: string) => void;
  groups: ReadonlyMap<string, ProfileGroup>;
  onSelect: (node: GraphNode | null) => void;
  onGoTo: (node: GraphNode) => void;
  onToggleMark: (node: GraphNode) => void;
  onBackgroundClick: () => void;
  onExpand: (node: GraphNode) => void;
  onPins: (moved: PinnedPositions) => void;
};
