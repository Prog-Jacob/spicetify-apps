import { MIN_DOT_PX } from './gl-layer';
import { FLAG_DIM, type Scene } from './scene';
import type { RenderNode } from './render-data';

type Dots = Pick<Scene, 'nodes' | 'radii' | 'flags' | 'coreCount' | 'riderStart'>;

/** The dot under a point, or else the nearest within a pixel. `riders`: which bubble contents show. */
export function nodeAt(
  { nodes, radii, flags, coreCount, riderStart }: Dots,
  x: number,
  y: number,
  zoom: number,
  riders: 'all' | 'lit' | 'none',
): RenderNode | null {
  const nearest = (from: number, to: number, litOnly = false): RenderNode | null => {
    let found: RenderNode | null = null;
    let gap = 1 / zoom;
    // The last one is drawn on top.
    for (let i = to - 1; i >= from; i -= 1) {
      const node = nodes[i];
      if (litOnly && flags[i] & FLAG_DIM) continue;
      const outside =
        Math.sqrt((x - node.x!) ** 2 + (y - node.y!) ** 2) - Math.max(radii[i], MIN_DOT_PX / zoom);
      if (outside <= 0) return node;
      if (outside < gap) [found, gap] = [node, outside];
    }
    return found;
  };
  for (let c = coreCount - 1; c >= 0 && riders !== 'none'; c -= 1) {
    const { x: hubX, y: hubY, discRadius } = nodes[c];
    if (!discRadius || (x - hubX!) ** 2 + (y - hubY!) ** 2 > (discRadius + 2 / zoom) ** 2) continue;
    const hit = nearest(riderStart[c], riderStart[c + 1], riders === 'lit');
    if (hit) return hit;
  }
  return nearest(0, coreCount);
}
