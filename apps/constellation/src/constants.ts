export const NODE_TYPE = {
  TRACK: 'track',
  ARTIST: 'artist',
  ALBUM: 'album',
  PLAYLIST: 'playlist',
  USER: 'user',
} as const;

export const EDGE_TYPE = {
  PERFORMED_BY: 'performed_by',
  ON_ALBUM: 'on_album',
  MADE_BY: 'made_by',
  SAVED: 'saved',
  OWNS: 'owns',
  FOLLOWS: 'follows',
  CONTAINS: 'contains',
  COLLABORATED: 'collaborated',
  RELATED_TO: 'related_to',
} as const;

export const ALL_NODE_TYPES = Object.values(NODE_TYPE);

// The map stays smooth up to about this many items; beyond it, expand one node at a time.
export const EXPAND_ALL_LIMIT = 100_000;
