import type { LiveProps } from './live-props';
import type { RenderNode } from './render-data';
import type { DetailLayer } from './detail-layer';
import { footprint } from './layout/cluster-layout';
import type { ProfileGroup } from '../graph/follows';
import { overlaps, type Point, type Camera } from './camera';

export const CHIP_PX = 30;
export const ARROW_PX = 7;
const EDGE_GAP_PX = 12;
const EDGE_FRIENDS = 5;
const HALF = CHIP_PX / 2;
const REACH = HALF + ARROW_PX * 1.5 + EDGE_GAP_PX;
const CHIP_GAP_PX = 4;
const STEP_PX = 4;
// How far a chip slides along the edge to get off a node or a bubble.
const SLIDE_PX = CHIP_PX * 3;

/** A button at the edge of the safe area, in its pixels, that points to a profile outside it. */
export type EdgeChip = Point & {
  node: RenderNode;
  group: ProfileGroup;
  image?: string;
  turn: number;
};
type Disc = Point & { r: number };
type Track = { left: number; top: number; across: number; down: number };

type ChipSource = {
  readonly live: Pick<LiveProps, 'groups' | 'images'>;
  readonly detail: Pick<DetailLayer, 'covers'>;
};

const NO_CHIPS: readonly EdgeChip[] = [];

const inside = (point: Point, { x, y, r }: Disc) => (point.x - x) ** 2 + (point.y - y) ** 2 < r * r;

// The track is walked clockwise from its top left corner.
const distanceAlong = ({ left, top, across, down }: Track, { x, y }: Point): number =>
  y <= top || x >= left + across
    ? x - left + y - top
    : 2 * (across + down) - (x - left) - (y - top);

const pointAt = ({ left, top, across, down }: Track, distance: number): Point => {
  const half = across + down;
  const at = ((distance % (2 * half)) + 2 * half) % (2 * half);
  const x = Math.min(at % half, across);
  const y = (at % half) - x;
  return at < half ? { x: left + x, y: top + y } : { x: left + across - x, y: top + down - y };
};

/** Chips for the profiles out of view: the user's own, then the nearest, none on top of another. */
export const edgeChips = (
  { live, detail }: ChipSource,
  { t, safe }: Pick<Camera, 't' | 'safe'>,
  profiles: readonly RenderNode[],
  bubbles: readonly RenderNode[],
): readonly EdgeChip[] => {
  const area = { left: 0, top: 0, right: safe.right - safe.left, bottom: safe.bottom - safe.top };
  const across = area.right - 2 * REACH;
  const down = area.bottom - 2 * REACH;
  if (across <= 0 || down <= 0) return NO_CHIPS;
  const track = { left: REACH, top: REACH, across, down };
  const onScreen = (node: RenderNode, r: number): Disc => ({
    x: t.applyX(node.x!) - safe.left,
    y: t.applyY(node.y!) - safe.top,
    r: r * t.k,
  });
  const away = profiles
    .flatMap((node) => {
      const group = live.groups.get(node.uri);
      const own = onScreen(node, footprint(node));
      if (!group || overlaps(area, own.x, own.y, 0)) return [];
      const x = Math.min(REACH + across, Math.max(REACH, own.x));
      const y = Math.min(REACH + down, Math.max(REACH, own.y));
      const distance = group === 'self' ? -1 : Math.hypot(own.x - x, own.y - y);
      own.r += HALF + CHIP_GAP_PX;
      return [{ node, group, own, start: distanceAlong(track, { x, y }), distance }];
    })
    .sort((a, b) => a.distance - b.distance);
  if (!away.length) return NO_CHIPS;

  const blockers = bubbles
    .filter((hub) => hub.discRadius! * t.k >= HALF)
    .map((hub) => onScreen(hub, hub.discRadius!))
    .filter(({ x, y, r }) => overlaps(area, x, y, r))
    .map(({ x, y, r }) => ({ x, y, r: r + HALF }));
  const clear = HALF + CHIP_GAP_PX / 2;
  const chips: EdgeChip[] = [];
  const cost = (spot: Point): number => {
    const x = spot.x + safe.left - t.x;
    const y = spot.y + safe.top - t.y;
    const onNode = detail.covers({
      left: x - clear,
      top: y - clear,
      right: x + clear,
      bottom: y + clear,
    });
    return (onNode ? 2 : 0) + (blockers.some((bubble) => inside(spot, bubble)) ? 1 : 0);
  };
  // Off chips and its own node, then off nodes and bubbles if near; null if its node fills the edge.
  const freeSpot = (start: number, own: Disc): Point | null => {
    let best: Point | null = null;
    let least = Infinity;
    for (let slid = 0; slid <= across + down; slid += STEP_PX) {
      const far = slid > SLIDE_PX;
      if (far && best) return best;
      for (const at of slid ? [start - slid, start + slid] : [start]) {
        const spot = pointAt(track, at);
        if (chips.some(({ x, y }) => inside(spot, { x, y, r: CHIP_PX + CHIP_GAP_PX }))) continue;
        const onOwn = inside(spot, own);
        if (far) return onOwn ? null : spot;
        const price = onOwn ? Infinity : cost(spot);
        if (!price) return spot;
        if (price < least) [best, least] = [spot, price];
      }
    }
    return best;
  };
  for (const { node, group, own, start } of away.slice(
    0,
    EDGE_FRIENDS + (away[0].distance < 0 ? 1 : 0),
  )) {
    const spot = freeSpot(start, own);
    if (!spot) continue;
    const turn = Math.atan2(own.x - spot.x, spot.y - own.y);
    chips.push({ ...spot, node, group, image: live.images.get(node.uri), turn });
  }
  // In a fixed order, so React never moves a focused button, which would drop its focus.
  return chips.sort((a, b) => (a.node.uri < b.node.uri ? -1 : 1));
};

/** `shown` moved to the places of `next`, or `next` itself when the chips are not the same ones. */
export const moveChips = (
  shown: readonly EdgeChip[],
  next: readonly EdgeChip[],
): readonly EdgeChip[] => {
  const same = ({ node, group, image }: EdgeChip, i: number) =>
    node === shown[i].node && group === shown[i].group && image === shown[i].image;
  if (next.length !== shown.length || !next.every(same)) return next;
  shown.forEach((chip, i) => Object.assign(chip, next[i]));
  return shown;
};
