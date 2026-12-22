import type { RenderNode } from '../render-data';

const REACH = 300;
const CELL = REACH / 2;

type Cell = { nodes: RenderNode[]; charge: number; x: number; y: number };

/** Pushes nodes away from what crowds the cells around them, a whole cell at a time. */
export const repulsion = (chargeOf: (node: RenderNode) => number) => {
  let nodes: RenderNode[] = [];
  const force = (alpha: number): void => {
    const cells = new Map<number, Cell>();
    for (const node of nodes) {
      const key = Math.floor(node.y! / CELL) * 2 ** 20 + Math.floor(node.x! / CELL);
      let cell = cells.get(key);
      if (!cell) cells.set(key, (cell = { nodes: [], charge: 0, x: 0, y: 0 }));
      const charge = chargeOf(node);
      cell.nodes.push(node);
      cell.charge += charge;
      cell.x += charge * node.x!;
      cell.y += charge * node.y!;
    }
    for (const [key, cell] of cells)
      for (let row = -2; row <= 2; row += 1)
        for (let column = -2; column <= 2; column += 1) {
          const other = cells.get(key + row * 2 ** 20 + column);
          if (!other) continue;
          for (const node of cell.nodes) {
            const own = other === cell ? chargeOf(node) : 0;
            const charge = other.charge - own;
            if (!charge) continue;
            const dx = node.x! - (other.x - own * node.x!) / charge;
            const dy = node.y! - (other.y - own * node.y!) / charge;
            const far = dx * dx + dy * dy;
            if (!far || far > REACH * REACH) continue;
            const push = (charge * alpha) / Math.max(far, Math.sqrt(far));
            node.vx! += dx * push;
            node.vy! += dy * push;
          }
        }
  };
  force.initialize = (all: RenderNode[]) => void (nodes = all);
  return force;
};
