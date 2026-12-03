import { EDGE_TYPE, NODE_TYPE } from '../constants';
import type { MusicGraph } from './music-graph';

export const PIN_COLORS = { friends: '#bf8aff', contacts: '#ffffff', ignored: '#9399a1' } as const;
export type PinGroup = keyof typeof PIN_COLORS;
export const PIN_GROUPS = Object.keys(PIN_COLORS) as PinGroup[];

// Once the portrait is as large as the floating pin, its own rim takes over.
export const PROFILE_PIN_PX = 30;
export const showsProfileRim = (screenRadius: number): boolean =>
  screenRadius * 2 >= PROFILE_PIN_PX;

export function profilePinColor(
  uri: string,
  rootUri: string | undefined,
  {
    groups,
    hiddenGroups,
  }: { groups: ReadonlyMap<string, PinGroup>; hiddenGroups: readonly PinGroup[] },
): string | undefined {
  if (uri === rootUri) return '#1ed760';
  const group = groups.get(uri);
  return group && !hiddenGroups.includes(group) ? PIN_COLORS[group] : undefined;
}

export function profilePinGroups(
  graph: MusicGraph,
  root: string,
  following?: ReadonlySet<string>,
  followers?: ReadonlySet<string>,
): Map<string, PinGroup> {
  const groups = new Map<string, PinGroup>();
  for (const edge of graph.edgesOf(root)) {
    if (edge.type !== EDGE_TYPE.FOLLOWS) continue;
    const uri = edge.source === root ? edge.target : edge.source;
    if (graph.node(uri)?.type !== NODE_TYPE.USER) continue;
    const outgoing = following?.has(uri) ?? (edge.source === root || edge.reciprocal);
    const incoming = followers?.has(uri) ?? (edge.target === root || edge.reciprocal);
    if (outgoing) groups.set(uri, incoming ? 'friends' : 'contacts');
    else if (incoming) groups.set(uri, 'ignored');
  }
  return groups;
}
