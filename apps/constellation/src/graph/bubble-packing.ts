import type { RenderNode } from './render-data';

const CELL_SIZE = 96;
const MARGIN = 0.01;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const RADIAL_DIRECTIONS = 7;

type Circle = { x: number; y: number; radius: number };

/** Resolve the overlaps still present when the force simulation runs out of time or ticks. */
export function* packBubbles(
  nodes: RenderNode[],
  radiusOf: (node: RenderNode) => number,
): Generator<void> {
  const rows = new Map<number, Map<number, Circle[]>>();
  const cell = (position: number) => Math.floor(position / CELL_SIZE);

  const blockerAt = (x: number, y: number, radius: number) => {
    const right = cell(x + radius);
    const bottom = cell(y + radius);
    for (let row = cell(y - radius); row <= bottom; row += 1) {
      const entries = rows.get(row);
      if (!entries) continue;
      for (let col = cell(x - radius); col <= right; col += 1) {
        for (const other of entries.get(col) ?? []) {
          const reach = radius + other.radius;
          if ((other.x - x) ** 2 + (other.y - y) ** 2 < reach * reach) return other;
        }
      }
    }
    return undefined;
  };

  const reserve = (circle: Circle) => {
    const { x, y, radius } = circle;
    const right = cell(x + radius);
    const bottom = cell(y + radius);
    for (let row = cell(y - radius); row <= bottom; row += 1) {
      let columns = rows.get(row);
      if (!columns) rows.set(row, (columns = new Map()));
      for (let col = cell(x - radius); col <= right; col += 1) {
        const circles = columns.get(col);
        if (circles) circles.push(circle);
        else columns.set(col, [circle]);
      }
    }
  };

  const ordered = nodes.map((node) => ({
    node,
    radius: radiusOf(node),
    x: node.fx ?? node.x ?? 0,
    y: node.fy ?? node.y ?? 0,
    pinned: node.fx != null,
  }));
  ordered.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.radius - a.radius);
  for (const [index, circle] of ordered.entries()) {
    const { x, y, radius } = circle;
    const first = blockerAt(x, y, radius);
    if (first) {
      let best = Infinity;
      const normal =
        x !== first.x || y !== first.y
          ? Math.atan2(y - first.y, x - first.x)
          : index * GOLDEN_ANGLE;
      // Along each ray, jump directly to the far side of the blocking circle, including the
      // moving bubble's own radius. Each jump clears that blocker permanently on this ray.
      const nearestExit = radius + first.radius - Math.hypot(x - first.x, y - first.y);
      for (let ray = 0; ray <= RADIAL_DIRECTIONS; ray += 1) {
        const angle =
          ray === 0 ? normal : index * GOLDEN_ANGLE + ray * ((2 * Math.PI) / RADIAL_DIRECTIONS);
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        let blocker: Circle | undefined = first;
        let travel = 0;
        while (blocker && travel < best) {
          const dx = blocker.x - x;
          const dy = blocker.y - y;
          const reach = radius + blocker.radius;
          const cross = dx * uy - dy * ux;
          const exit = dx * ux + dy * uy + Math.sqrt(Math.max(0, reach * reach - cross * cross));
          travel = Math.max(travel, exit) + MARGIN;
          if (travel >= best) break;
          blocker = blockerAt(x + travel * ux, y + travel * uy, radius);
        }
        if (!blocker && travel < best) {
          best = travel;
          circle.x = x + travel * ux;
          circle.y = y + travel * uy;
          if (ray === 0 && travel <= nearestExit + 2 * MARGIN) break;
        }
      }
    }
    reserve(circle);
    yield;
  }
  // Commit together so cancelling a superseded layout never leaves half of it on the map.
  for (const { node, x, y, pinned } of ordered) {
    node.x = x;
    node.y = y;
    node.vx = node.vy = 0;
    if (pinned) {
      node.fx = x;
      node.fy = y;
    }
  }
}
