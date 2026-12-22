import type { Bounds } from './camera';

const CELL_PX = 4;

const distanceToCell = (at: number, cell: number): number =>
  Math.max(cell * CELL_PX - at, 0, at - (cell + 1) * CELL_PX);

// Boxes are in zoomed graph pixels (graph units times the zoom), so a pan never moves a cell edge.
export class LabelGrid {
  private left = 0;
  private top = 0;
  private columns = 0;
  private rows = 0;
  private labels = new Uint8Array(0);
  // The node on each cell, counted from 1.
  private owners = new Int32Array(0);

  /** Covers `view` and forgets the last frame. */
  reset(view: Bounds): void {
    this.left = Math.floor(view.left / CELL_PX);
    this.top = Math.floor(view.top / CELL_PX);
    this.columns = Math.floor(view.right / CELL_PX) - this.left + 1;
    this.rows = Math.floor(view.bottom / CELL_PX) - this.top + 1;
    const size = this.columns * this.rows;
    if (this.labels.length < size) {
      this.labels = new Uint8Array(size);
      this.owners = new Int32Array(size);
    } else {
      this.labels.fill(0);
      this.owners.fill(0);
    }
  }

  markNode(x: number, y: number, r: number, owner: number): void {
    const box = { left: x - r, top: y - r, right: x + r, bottom: y + r };
    this.some(box, (cell, column, row) => {
      if (distanceToCell(x, column) ** 2 + distanceToCell(y, row) ** 2 < r * r)
        this.owners[cell] = owner + 1;
      return false;
    });
  }

  claim(box: Bounds): void {
    this.some(box, (cell) => {
      this.labels[cell] = 1;
      return false;
    });
  }

  hasLabel(box: Bounds): boolean {
    return this.some(box, (cell) => this.labels[cell] > 0);
  }

  hasNode(box: Bounds, except = -1): boolean {
    return this.some(box, (cell) => this.owners[cell] > 0 && this.owners[cell] !== except + 1);
  }

  // A box edge exactly on a cell edge does not reach into the next cell.
  private some(
    { left, top, right, bottom }: Bounds,
    test: (cell: number, column: number, row: number) => boolean,
  ): boolean {
    const first = Math.max(this.left, Math.floor(left / CELL_PX));
    const lastColumn = Math.min(this.left + this.columns, Math.ceil(right / CELL_PX));
    const lastRow = Math.min(this.top + this.rows, Math.ceil(bottom / CELL_PX));
    for (let row = Math.max(this.top, Math.floor(top / CELL_PX)); row < lastRow; row += 1)
      for (let column = first; column < lastColumn; column += 1)
        if (test((row - this.top) * this.columns + column - this.left, column, row)) return true;
    return false;
  }
}
