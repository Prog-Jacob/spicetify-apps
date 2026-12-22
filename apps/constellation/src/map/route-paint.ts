import type { NodeType } from '../types/graph';
import type { RenderNode } from './render-data';

// Bends coincident routes apart, e.g. two tracks that share both an album and an artist.
const BEND_PX = { track: -3, album: -11, artist: 11, playlist: 4, user: 0 };
const GLOW = [
  { alpha: 0.06, width: 7 },
  { alpha: 0.15, width: 4 },
  { alpha: 0.95, width: 1.65 },
];
const PLAIN = [{ alpha: 0.72, width: 1.15 }];

/** Lines from node to node, each with an arrow at its middle where there is room for one. */
export function paintRoute(
  ctx: CanvasRenderingContext2D,
  scale: number,
  route: readonly (RenderNode | undefined)[],
  color: string,
  type: NodeType,
  glow: boolean,
): void {
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.beginPath();
  route.slice(1).forEach((to, i) => {
    const from = route[i];
    if (from?.x === undefined || to?.x === undefined) return;
    const [dx, dy] = [to.x - from.x, to.y! - from.y!];
    const start = from.radius;
    const end = Math.hypot(dx, dy) - to.radius;
    const room = end - start;
    if (room * scale < 1) return;
    const middle = (start + end) / 2;
    const bend = Math.sign(BEND_PX[type]) * Math.min(Math.abs(BEND_PX[type]) / scale, room * 0.16);
    ctx.save();
    ctx.translate(from.x, from.y!);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.moveTo(start, 0);
    ctx.quadraticCurveTo(middle, bend, end, 0);
    if (room * scale >= 40) {
      const tail = middle - 3.5 / scale;
      const wing = 2.1 / scale;
      ctx.moveTo(tail, bend / 2 + wing);
      ctx.lineTo(middle, bend / 2);
      ctx.lineTo(tail, bend / 2 - wing);
    }
    ctx.restore();
  });
  for (const { alpha, width } of glow ? GLOW : PLAIN) {
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width / scale;
    ctx.stroke();
  }
  ctx.restore();
}
