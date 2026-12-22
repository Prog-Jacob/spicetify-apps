import { pushTo } from '@shared/lib';

const CELL = 96;
const MARGIN = 0.01;
const RAYS = 8;
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export type Circle = { x: number; y: number; radius: number };

/** Moves each circle, in turn, the least that clears it of the circles before it. */
export function* packCircles(circles: readonly Circle[]): Generator<void> {
  const grid = new Map<number, Circle[]>();
  const cellsUnder = (x: number, y: number, radius: number): number[] => {
    const cells: number[] = [];
    const [right, bottom] = [Math.floor((x + radius) / CELL), Math.floor((y + radius) / CELL)];
    for (let row = Math.floor((y - radius) / CELL); row <= bottom; row += 1)
      for (let column = Math.floor((x - radius) / CELL); column <= right; column += 1)
        cells.push(row * 2 ** 20 + column);
    return cells;
  };
  const blockerAt = (x: number, y: number, radius: number): Circle | undefined => {
    for (const cell of cellsUnder(x, y, radius))
      for (const other of grid.get(cell) ?? [])
        if ((other.x - x) ** 2 + (other.y - y) ** 2 < (radius + other.radius) ** 2) return other;
    return undefined;
  };

  for (const circle of circles) {
    const { x, y, radius } = circle;
    const first = blockerAt(x, y, radius);
    if (first) {
      const away = Math.atan2(y - first.y, x - first.x);
      const nearest = radius + first.radius - Math.hypot(x - first.x, y - first.y);
      let best = Infinity;
      for (let ray = 0; ray < RAYS && best > nearest + 2 * MARGIN; ray += 1) {
        const ux = Math.cos(away + ray * GOLDEN_ANGLE);
        const uy = Math.sin(away + ray * GOLDEN_ANGLE);
        let blocker: Circle | undefined = first;
        let travel = 0;
        while (blocker && travel < best) {
          const [dx, dy] = [blocker.x - x, blocker.y - y];
          const across = dx * uy - dy * ux;
          const reach = Math.sqrt(Math.max(0, (radius + blocker.radius) ** 2 - across ** 2));
          travel = Math.max(travel, dx * ux + dy * uy + reach) + MARGIN;
          blocker = blockerAt(x + travel * ux, y + travel * uy, radius);
        }
        if (travel >= best) continue;
        best = travel;
        circle.x = x + travel * ux;
        circle.y = y + travel * uy;
      }
    }
    for (const cell of cellsUnder(circle.x, circle.y, radius)) pushTo(grid, cell, circle);
    yield;
  }
}
