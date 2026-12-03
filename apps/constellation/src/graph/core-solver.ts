import type { Spring } from './cluster-layout';
import type { RenderNode } from './render-data';

// Barnes-Hut opening angle, squared: a cell this far away acts as one charge.
const THETA2 = 1;
const REPEL_EVERY = 2;
const MAX_DEPTH = 40;
const EMPTY = -1;
// Nodes with a larger collision radius skip the grid and are tested against what they cover.
const GRID_RADIUS = 20;
const MAX_GRID_SIDE = 512;
const JIGGLE = 1e-6;

export type CoreShape = {
  reachOf: (node: RenderNode) => number;
  /** Extra room a node keeps clear of other large nodes only, for what gathers around it. */
  haloOf: (node: RenderNode) => number;
  chargeOf: (node: RenderNode) => number;
  restOf: (spring: Spring) => number;
};

export type StepOptions = {
  alpha: number;
  /** How hard every node is drawn back to where `rememberPlaces` last saw it; 0 for not at all. */
  homing: number;
  gravity: number;
  chargeReach: number;
  collideStrength: number;
  collidePasses: number;
};

/**
 * The forces on the simulated core, on typed arrays instead of node objects: d3's generic forces
 * take two orders of magnitude longer per tick once a graph has thousands of nodes.
 */
export class CoreSolver {
  private nodes: RenderNode[] = [];
  private count = 0;
  private x = new Float64Array(0);
  private y = new Float64Array(0);
  private vx = new Float64Array(0);
  private vy = new Float64Array(0);
  private reach = new Float64Array(0);
  private halo = new Float64Array(0);
  private fixed = new Uint8Array(0);
  private homeX = new Float64Array(0);
  private homeY = new Float64Array(0);
  private homing = false;
  private repinned = false;
  /** The node under the pointer: it goes where it is dragged, whatever it lands on. */
  held: RenderNode | null = null;
  private heldAt = -1;
  private charge = new Float64Array(0);

  private from = new Int32Array(0);
  private to = new Int32Array(0);
  private rest = new Float64Array(0);
  private stiffness = new Float64Array(0);
  private bias = new Float64Array(0);

  private small = new Int32Array(0);
  private large = new Int32Array(0);
  private leftEdge = new Float64Array(0);
  private cellStart = new Int32Array(0);
  private cellCursor = new Int32Array(0);
  private cellItems = new Int32Array(0);
  private cellOf = new Int32Array(0);
  private readonly grid = { minX: 0, minY: 0, side: 1, columns: 0, rows: 0 };

  private child = new Int32Array(0);
  private cellCharge = new Float64Array(0);
  private cellX = new Float64Array(0);
  private cellY = new Float64Array(0);
  private cellSize = new Float64Array(0);
  private stack = new Int32Array(256);
  private cells = 0;
  private pushX = new Float64Array(0);
  private pushY = new Float64Array(0);
  private ticks = 0;

  private seed = 1;

  bind(nodes: RenderNode[], springs: Spring[], shape: CoreShape): void {
    const count = nodes.length;
    this.nodes = nodes;
    this.count = count;
    this.x = new Float64Array(count);
    this.y = new Float64Array(count);
    this.vx = new Float64Array(count);
    this.vy = new Float64Array(count);
    this.reach = new Float64Array(count);
    this.halo = new Float64Array(count);
    this.fixed = new Uint8Array(count);
    this.homeX = new Float64Array(count);
    this.homeY = new Float64Array(count);
    this.charge = new Float64Array(count);
    this.pushX = new Float64Array(count);
    this.pushY = new Float64Array(count);
    this.ticks = 0;

    const slot = new Map<RenderNode, number>();
    const small: number[] = [];
    const large: number[] = [];
    nodes.forEach((node, i) => {
      slot.set(node, i);
      this.reach[i] = shape.reachOf(node);
      this.halo[i] = shape.haloOf(node);
      this.charge[i] = shape.chargeOf(node);
      (this.reach[i] > GRID_RADIUS || this.halo[i] > 0 ? large : small).push(i);
    });
    this.small = Int32Array.from(small);
    this.large = Int32Array.from(large);
    this.leftEdge = new Float64Array(large.length);
    this.cellOf = new Int32Array(small.length);
    this.cellItems = new Int32Array(small.length);

    const total = springs.length;
    this.from = new Int32Array(total);
    this.to = new Int32Array(total);
    this.rest = new Float64Array(total);
    this.stiffness = new Float64Array(total);
    this.bias = new Float64Array(total);
    const pull = new Float64Array(count);
    springs.forEach((spring, i) => {
      this.from[i] = slot.get(spring.source)!;
      this.to[i] = slot.get(spring.target)!;
      this.rest[i] = shape.restOf(spring);
      pull[this.from[i]] += spring.weight;
      pull[this.to[i]] += spring.weight;
    });
    // As in d3, per link: as stiff as its less connected end allows, and moving that end more.
    springs.forEach((spring, i) => {
      const a = pull[this.from[i]];
      const b = pull[this.to[i]];
      this.stiffness[i] = spring.weight / Math.min(a, b);
      this.bias[i] = a / (a + b);
    });

    const capacity = Math.max(64, count * 3);
    this.child = new Int32Array(capacity * 4);
    this.cellCharge = new Float64Array(capacity);
    this.cellX = new Float64Array(capacity);
    this.cellY = new Float64Array(capacity);
    this.cellSize = new Float64Array(capacity);
  }

  /** Notes where every node is now, for `homing` to hold it near. */
  rememberPlaces(): void {
    this.nodes.forEach((node, i) => {
      this.homeX[i] = node.x ?? 0;
      this.homeY[i] = node.y ?? 0;
    });
  }

  step(options: StepOptions): void {
    const { nodes, count, x, y, vx, vy } = this;
    if (!count) return;
    this.heldAt = -1;
    for (let i = 0; i < count; i += 1) {
      const node = nodes[i];
      x[i] = node.x!;
      y[i] = node.y!;
      vx[i] = node.vx!;
      vy[i] = node.vy!;
      this.fixed[i] = node.fx == null ? 0 : 1;
      if (node === this.held) this.heldAt = i;
    }

    if (options.alpha > 0) {
      this.pullSprings(options.alpha);
      // The repulsion field changes slowly, so every other tick reuses the last one.
      if (this.ticks++ % REPEL_EVERY === 0) this.repel(options.chargeReach);
    }
    const { pushX, pushY, homeX, homeY, fixed } = this;
    const pull = options.gravity * options.alpha;
    const { homing } = options;
    this.homing = homing > 0;
    for (let i = 0; i < count; i += 1) {
      // A pinned node goes nowhere, and collisions must see it exactly where it is.
      if (fixed[i]) {
        vx[i] = 0;
        vy[i] = 0;
        continue;
      }
      vx[i] += pushX[i] * options.alpha - x[i] * pull + (homeX[i] - x[i]) * homing;
      vy[i] += pushY[i] * options.alpha - y[i] * pull + (homeY[i] - y[i]) * homing;
    }
    this.repinned = false;
    if (options.collidePasses > 0) this.collide(options.collideStrength, options.collidePasses);

    for (let i = 0; i < count; i += 1) {
      const node = nodes[i];
      node.vx = vx[i];
      node.vy = vy[i];
      if (!this.repinned || !fixed[i] || i === this.heldAt) continue;
      node.x = node.fx = x[i];
      node.y = node.fy = y[i];
    }
  }

  // Deterministic, so the same library settles into the same picture every time.
  private jiggle(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
    return ((this.seed >>> 8) / 16777216 - 0.5) * JIGGLE;
  }

  private pullSprings(alpha: number): void {
    const { x, y, vx, vy, from, to, rest, stiffness, bias } = this;
    for (let i = 0; i < from.length; i += 1) {
      const s = from[i];
      const t = to[i];
      let dx = x[t] + vx[t] - x[s] - vx[s] || this.jiggle();
      let dy = y[t] + vy[t] - y[s] - vy[s] || this.jiggle();
      const length = Math.sqrt(dx * dx + dy * dy);
      const pull = ((length - rest[i]) / length) * alpha * stiffness[i];
      dx *= pull;
      dy *= pull;
      vx[t] -= dx * bias[i];
      vy[t] -= dy * bias[i];
      vx[s] += dx * (1 - bias[i]);
      vy[s] += dy * (1 - bias[i]);
    }
  }

  private newCell(size: number): number {
    if (this.cells === this.cellSize.length) {
      const grow = <T extends Int32Array | Float64Array>(old: T): T => {
        const next = new (old.constructor as new (n: number) => T)(old.length * 2);
        next.set(old);
        return next;
      };
      this.child = grow(this.child);
      this.cellCharge = grow(this.cellCharge);
      this.cellX = grow(this.cellX);
      this.cellY = grow(this.cellY);
      this.cellSize = grow(this.cellSize);
    }
    const cell = this.cells++;
    this.child.fill(EMPTY, cell * 4, cell * 4 + 4);
    this.cellCharge[cell] = 0;
    this.cellX[cell] = 0;
    this.cellY[cell] = 0;
    this.cellSize[cell] = size;
    return cell;
  }

  // Child slots hold EMPTY, a cell index, or a body encoded as -(index + 2).
  private buildTree(): void {
    const { count, x, y, charge } = this;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i += 1) {
      if (x[i] < minX) minX = x[i];
      if (x[i] > maxX) maxX = x[i];
      if (y[i] < minY) minY = y[i];
      if (y[i] > maxY) maxY = y[i];
    }
    const size = Math.max(maxX - minX, maxY - minY, 1) * 1.0001;
    this.cells = 0;
    this.newCell(size);

    for (let body = 0; body < count; body += 1) {
      const q = charge[body];
      if (!q) continue;
      let cell = 0;
      let left = minX;
      let top = minY;
      let half = size / 2;
      for (let depth = 0; ; depth += 1) {
        this.cellCharge[cell] += q;
        this.cellX[cell] += q * x[body];
        this.cellY[cell] += q * y[body];
        // Coincident bodies would split forever; past this depth the cell just absorbs them.
        if (depth === MAX_DEPTH) break;
        const east = x[body] >= left + half ? 1 : 0;
        const south = y[body] >= top + half ? 1 : 0;
        const at = cell * 4 + east + south * 2;
        const occupant = this.child[at];
        if (occupant === EMPTY) {
          this.child[at] = -(body + 2);
          break;
        }
        left += east * half;
        top += south * half;
        half /= 2;
        if (occupant >= 0) {
          cell = occupant;
          continue;
        }
        // A body already sits here: push it one level down and keep descending after it.
        const other = -occupant - 2;
        const next = this.newCell(half * 2);
        const quad = (x[other] >= left + half ? 1 : 0) + (y[other] >= top + half ? 2 : 0);
        this.child[at] = next;
        this.child[next * 4 + quad] = occupant;
        this.cellCharge[next] = charge[other];
        this.cellX[next] = charge[other] * x[other];
        this.cellY[next] = charge[other] * y[other];
        cell = next;
      }
    }
  }

  private repel(reach: number): void {
    this.buildTree();
    const { count, x, y, charge, child, cellCharge, cellX, cellY, cellSize, pushX, pushY } = this;
    const reach2 = reach * reach;
    let { stack } = this;

    for (let body = 0; body < count; body += 1) {
      const bx = x[body];
      const by = y[body];
      let ax = 0;
      let ay = 0;
      let top = 0;
      stack[top++] = 0;
      while (top) {
        const cell = stack[--top];
        for (let at = cell * 4; at < cell * 4 + 4; at += 1) {
          const occupant = child[at];
          if (occupant === EMPTY) continue;
          let q: number;
          let dx: number;
          let dy: number;
          if (occupant < 0) {
            const other = -occupant - 2;
            if (other === body) continue;
            q = charge[other];
            dx = x[other] - bx;
            dy = y[other] - by;
          } else {
            q = cellCharge[occupant];
            dx = cellX[occupant] / q - bx;
            dy = cellY[occupant] / q - by;
            const size = cellSize[occupant];
            const far = dx * dx + dy * dy;
            if (size * size >= THETA2 * far) {
              // Too close to lump together: open it, unless all of it is out of reach.
              const edge = reach + size;
              if (far < edge * edge) {
                if (top === stack.length) {
                  const next = new Int32Array(stack.length * 2);
                  next.set(stack);
                  this.stack = stack = next;
                }
                stack[top++] = occupant;
              }
              continue;
            }
          }
          let far = dx * dx + dy * dy;
          if (far >= reach2) continue;
          if (far === 0) {
            dx = this.jiggle();
            dy = this.jiggle();
            far = dx * dx + dy * dy;
          }
          if (far < 1) far = Math.sqrt(far);
          const push = q / far;
          ax -= dx * push;
          ay -= dy * push;
        }
      }
      pushX[body] = ax;
      pushY[body] = ay;
    }
  }

  private separate(a: number, b: number, strength: number, extra = 0): void {
    const { x, y, vx, vy, reach } = this;
    let dx = x[a] + vx[a] - x[b] - vx[b];
    let dy = y[a] + vy[a] - y[b] - vy[b];
    let room = reach[a] + reach[b] + extra;
    let far = dx * dx + dy * dy;
    if (far >= room * room) return;
    if (this.homing) {
      // Two nodes that already sat this close keep doing so: only new crowding is undone,
      // or the whole pack would spread out the moment nothing presses it together.
      const { homeX, homeY } = this;
      const homeGapX = homeX[a] - homeX[b];
      const homeGapY = homeY[a] - homeY[b];
      const homeGap = homeGapX * homeGapX + homeGapY * homeGapY;
      if (far >= homeGap) return;
      if (homeGap < room * room) room = Math.sqrt(homeGap);
    }
    if (far === 0) {
      dx = this.jiggle();
      dy = this.jiggle();
      far = dx * dx + dy * dy;
    }
    const distance = Math.sqrt(far);
    const push = ((room - distance) / distance) * strength;
    // The larger one moves less. A pinned one does not move at all, so the other yields fully.
    const { fixed, heldAt } = this;
    const share =
      a === heldAt
        ? 0
        : b === heldAt
          ? 1
          : fixed[a] === fixed[b]
            ? reach[b] / (reach[a] + reach[b])
            : fixed[a]
              ? 0
              : 1;
    if (fixed[a] && fixed[b]) {
      // Two pins on top of each other: no velocity can part them, so the pins give way.
      x[a] += dx * push * share;
      y[a] += dy * push * share;
      x[b] -= dx * push * (1 - share);
      y[b] -= dy * push * (1 - share);
      this.repinned = true;
      return;
    }
    vx[a] += dx * push * share;
    vy[a] += dy * push * share;
    vx[b] -= dx * push * (1 - share);
    vy[b] -= dy * push * (1 - share);
  }

  private collide(strength: number, passes: number): void {
    const { large } = this;
    for (let pass = 0; pass < passes; pass += 1) {
      this.collideLarge(strength);
      this.collideSmall(strength);
      for (let k = 0; k < large.length; k += 1) this.sweepAround(large[k], strength);
    }
    // Small against small has the last word: a pile of tracks reads worse than a tight rim.
    this.collideCells(strength);
  }

  // Sweep and prune: sorted by left edge, a disc only meets those starting before it ends.
  private collideLarge(strength: number): void {
    const { x, vx, reach, halo, large, leftEdge } = this;
    for (let k = 0; k < large.length; k += 1) {
      const i = large[k];
      leftEdge[k] = x[i] + vx[i] - reach[i] - halo[i];
    }
    // Insertion sort: the order barely changes from one tick to the next.
    for (let k = 1; k < large.length; k += 1) {
      const i = large[k];
      const edge = leftEdge[k];
      let at = k - 1;
      for (; at >= 0 && leftEdge[at] > edge; at -= 1) {
        large[at + 1] = large[at];
        leftEdge[at + 1] = leftEdge[at];
      }
      large[at + 1] = i;
      leftEdge[at + 1] = edge;
    }
    for (let k = 0; k < large.length; k += 1) {
      const a = large[k];
      const rightEdge = leftEdge[k] + 2 * (reach[a] + halo[a]);
      for (let m = k + 1; m < large.length && leftEdge[m] < rightEdge; m += 1) {
        const b = large[m];
        // Halos only hold two gathering points apart; a hub's own neighbours belong inside.
        this.separate(a, b, strength, halo[a] && halo[b] ? halo[a] + halo[b] : 0);
      }
    }
  }

  // Small nodes only ever overlap within a cell or across to a neighbouring one.
  private collideSmall(strength: number): void {
    const { x, y, vx, vy, small, cellOf, cellItems } = this;
    const grid = this.grid;
    grid.columns = 0;
    grid.rows = 0;
    if (!small.length) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < small.length; k += 1) {
      const i = small[k];
      const px = x[i] + vx[i];
      const py = y[i] + vy[i];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const side = Math.max(GRID_RADIUS * 2, Math.max(maxX - minX, maxY - minY) / MAX_GRID_SIDE);
    const columns = Math.floor((maxX - minX) / side) + 1;
    const rows = Math.floor((maxY - minY) / side) + 1;
    const total = columns * rows;
    Object.assign(grid, { minX, minY, side, columns, rows });

    if (this.cellStart.length < total + 1) {
      this.cellStart = new Int32Array(total + 1);
      this.cellCursor = new Int32Array(total + 1);
    }
    const { cellStart, cellCursor } = this;
    cellStart.fill(0, 0, total + 1);
    for (let k = 0; k < small.length; k += 1) {
      const i = small[k];
      const column = Math.floor((x[i] + vx[i] - minX) / side);
      const row = Math.floor((y[i] + vy[i] - minY) / side);
      cellOf[k] = row * columns + column;
      cellStart[cellOf[k] + 1] += 1;
    }
    for (let c = 0; c < total; c += 1) cellStart[c + 1] += cellStart[c];
    cellCursor.set(cellStart.subarray(0, total));
    for (let k = 0; k < small.length; k += 1) cellItems[cellCursor[cellOf[k]]++] = small[k];
    this.collideCells(strength);
  }

  private collideCells(strength: number): void {
    const { cellStart, cellItems } = this;
    const { columns, rows } = this.grid;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const cell = row * columns + column;
        const end = cellStart[cell + 1];
        for (let p = cellStart[cell]; p < end; p += 1) {
          const a = cellItems[p];
          for (let q = p + 1; q < end; q += 1) this.separate(a, cellItems[q], strength);
          // Each pair once: only the cells ahead in reading order.
          if (column + 1 < columns) this.sweep(a, cell + 1, strength);
          if (row + 1 === rows) continue;
          if (column > 0) this.sweep(a, cell + columns - 1, strength);
          this.sweep(a, cell + columns, strength);
          if (column + 1 < columns) this.sweep(a, cell + columns + 1, strength);
        }
      }
    }
  }

  private sweepAround(a: number, strength: number): void {
    const { minX, minY, side, columns, rows } = this.grid;
    if (!columns) return;
    const px = this.x[a] + this.vx[a];
    const py = this.y[a] + this.vy[a];
    const room = this.reach[a] + GRID_RADIUS;
    const firstColumn = Math.max(0, Math.floor((px - room - minX) / side));
    const lastColumn = Math.min(columns - 1, Math.floor((px + room - minX) / side));
    const firstRow = Math.max(0, Math.floor((py - room - minY) / side));
    const lastRow = Math.min(rows - 1, Math.floor((py + room - minY) / side));
    for (let row = firstRow; row <= lastRow; row += 1)
      for (let column = firstColumn; column <= lastColumn; column += 1)
        this.sweep(a, row * columns + column, strength);
  }

  private sweep(a: number, cell: number, strength: number): void {
    const { cellStart, cellItems } = this;
    for (let p = cellStart[cell]; p < cellStart[cell + 1]; p += 1)
      this.separate(a, cellItems[p], strength);
  }
}
