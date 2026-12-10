import type { RenderNode } from './render-data';
import { MIN_DOT_PX } from './gl-layer';

/** Test round dots in paint order. A nearby dot's tolerance never covers a real hit. */
export function pickDot(
  nodes: readonly RenderNode[],
  radii: Float32Array,
  x: number,
  y: number,
  zoom: number,
  /** Only nodes from `from` up to `count` take part, e.g. the contents of one bubble. */
  count = nodes.length,
  from = 0,
): RenderNode | null {
  const pad = 1 / zoom;
  const minRadius = MIN_DOT_PX / zoom;
  let nearest: RenderNode | null = null;
  let gap = pad;
  for (let i = Math.min(count, nodes.length) - 1; i >= from; i--) {
    const node = nodes[i];
    if (node.x === undefined || node.y === undefined) continue;
    const r = Math.max(radii[i], minRadius);
    const dx = x - node.x;
    if (Math.abs(dx) > r + gap) continue;
    const dy = y - node.y;
    if (Math.abs(dy) > r + gap) continue;
    const distance2 = dx * dx + dy * dy;
    if (distance2 <= r * r) return node;
    const outside = Math.sqrt(distance2) - r;
    if (outside < gap) {
      nearest = node;
      gap = outside;
    }
  }
  return nearest;
}

export function wheelPan(event: WheelEvent, width: number, height: number) {
  if (!event.metaKey && !event.shiftKey) return null;
  // macOS may already have converted Shift + wheel to a horizontal delta.
  const horizontal = !event.metaKey;
  const delta =
    horizontal && Math.abs(event.deltaX) > Math.abs(event.deltaY)
      ? event.deltaX
      : event.deltaY || event.deltaX;
  const page = horizontal ? width : height;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? page : 1;
  return horizontal ? { x: delta * unit, y: 0 } : { x: 0, y: delta * unit };
}
