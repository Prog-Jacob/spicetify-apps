import type { EdgeType, NodeType } from '../types/graph';
import type { RenderNode } from './render-data';

export function connectionType(edge: EdgeType, target?: NodeType): NodeType {
  switch (edge) {
    case 'on_album':
      return 'album';
    case 'performed_by':
    case 'made_by':
    case 'related_to':
    case 'collaborated':
      return 'artist';
    case 'contains':
      return 'track';
    case 'follows':
      return 'user';
    case 'owns':
    case 'saved':
      return target ?? 'playlist';
  }
}

// Separate coincident routes (e.g. the same pair of tracks shares both album and artist).
const BEND_PX = { track: -3, album: -11, artist: 11, playlist: 4, user: 0 };

export function paintConnectionPath(
  ctx: CanvasRenderingContext2D,
  scale: number,
  uris: readonly string[],
  nodes: ReadonlyMap<string, RenderNode>,
  radius: (node: RenderNode) => number,
  color: string,
  type: NodeType,
  glow: boolean,
): void {
  if (uris.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = (glow ? 1.65 : 1.15) / scale;
  ctx.beginPath();
  for (let i = 1; i < uris.length; i++) {
    const a = nodes.get(uris[i - 1]),
      b = nodes.get(uris[i]);
    if (a?.x == null || a.y == null || b?.x == null || b.y == null) continue;
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy);
    const start = radius(a),
      end = radius(b),
      room = len - start - end;
    if (room * scale < 1) continue;
    const ux = dx / len,
      uy = dy / len;
    const x = a.x + ux * start,
      y = a.y + uy * start,
      ex = b.x - ux * end,
      ey = b.y - uy * end;
    const bend = Math.sign(BEND_PX[type]) * Math.min(Math.abs(BEND_PX[type]) / scale, room * 0.16);
    const mx = (x + ex) / 2,
      my = (y + ey) / 2;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(mx - uy * bend, my + ux * bend, ex, ey);
    if (room * scale < 40) continue;
    // At the midpoint the tangent of this symmetric curve is parallel to its chord.
    const tipX = mx - (uy * bend) / 2,
      tipY = my + (ux * bend) / 2;
    const arm = 3.5 / scale,
      wing = 2.1 / scale;
    ctx.moveTo(tipX - ux * arm - uy * wing, tipY - uy * arm + ux * wing);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX - ux * arm + uy * wing, tipY - uy * arm - ux * wing);
  }
  if (glow) {
    ctx.globalAlpha = 0.06;
    ctx.lineWidth = 7 / scale;
    ctx.stroke();
    ctx.globalAlpha = 0.15;
    ctx.lineWidth = 4 / scale;
    ctx.stroke();
    ctx.lineWidth = 1.65 / scale;
  }
  ctx.globalAlpha = glow ? 0.95 : 0.72;
  ctx.stroke();
  ctx.restore();
}
