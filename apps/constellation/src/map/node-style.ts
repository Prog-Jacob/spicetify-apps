import { SPOTIFY_URI } from '@shared/lib';
import type { NodeType } from '../types/graph';

const NODE_REL_SIZE = 4;
export const AVATAR_MIN_SCREEN_RADIUS = 6;
export const LABEL_MIN_SCREEN_RADIUS = 13;

// Fixed categorical hues (not theme-derived) so types stay distinct on any theme; only `accent`
// follows the live Spicetify accent. Track is muted so the mass of tracks recedes behind entities.
export const NODE_STYLE = {
  user: { area: 12, hue: 'accent' },
  artist: { area: 6, hue: 'hsl(340, 72%, 66%)' },
  album: { area: 4, hue: 'hsl(190, 68%, 58%)' },
  playlist: { area: 5, hue: 'hsl(255, 68%, 72%)' },
  track: { area: 2, hue: 'hsl(38, 46%, 56%)' },
} satisfies Record<NodeType, { area: number; hue: string }>;

// Declaration order is a view ordering: legend and filter chips read largest entity to smallest.
export const NODE_LEGEND_ORDER = Object.keys(NODE_STYLE) as NodeType[];

// Log-compressed and capped so mega-hubs don't dwarf the rest.
const DEGREE_SCALE_K = 0.35;
const DEGREE_SCALE_MAX = 3;
/** The radius in graph units. `degree` counts only when nodes are sized by their connections. */
export const nodeRadius = (type: NodeType, degree = 0): number =>
  Math.sqrt(NODE_STYLE[type].area) *
  NODE_REL_SIZE *
  Math.min(1 + Math.log2(1 + degree) * DEGREE_SCALE_K, DEGREE_SCALE_MAX);

// Golden-angle hues keep adjacent ids apart; whole degrees cap colorRgba's cache at 360 entries.
const GOLDEN_ANGLE = 137.508;
export const clusterColor = (community: number): string =>
  `hsl(${Math.round((community * GOLDEN_ANGLE) % 360)}, 60%, 58%)`;

// A heart reads as Liked Songs in every language; text presentation keeps it a glyph, not an emoji.
const LIKED_SONGS_MONOGRAM = '\u2665\uFE0E';

export const monogram = (label: string, uri: string): string => {
  if (uri === SPOTIFY_URI.LIKED_SONGS) return LIKED_SONGS_MONOGRAM;
  const stripped = label.trim().replace(/^[^\p{L}\p{N}]+/u, '');
  const [first] = stripped;
  return (first || '?').toUpperCase();
};

/** Whether a label reads right to left, from its first letter. */
export const labelRtl = (label: string): boolean =>
  /^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u.test(label);

const LABEL_MAX_CHARS = 22;
export const shortLabel = (label: string): string => {
  const chars = [...label]; // count by code point so truncation never splits a surrogate pair
  return chars.length > LABEL_MAX_CHARS
    ? `${chars
        .slice(0, LABEL_MAX_CHARS - 1)
        .join('')
        .trimEnd()}…`
    : label;
};
