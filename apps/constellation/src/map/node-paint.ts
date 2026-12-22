import type { GraphPalette } from './theme';
import type { RenderNode } from './render-data';
import { BIRTH_S, COVER_FADE_S } from './clock';
import { AVATAR_MIN_SCREEN_RADIUS } from './node-style';
import { FLAG_DIM, FLAG_HOVER, FLAG_ACTIVE, FLAG_MARKED } from './scene';

/** Device pixels across a close-up cover: drawn any larger, it turns soft. */
export const SPRITE_PX = 128;
const LABEL_SCREEN_PX = 11;
const LABEL_OUTLINE_PX = 3;
const LABEL_CLEAR_PX = 2;
const LABEL_CHAR_PX = 6.4;
const RIM_PX = 2;
const RING_OFFSET_PX = 3;
const RING_PX = { active: 2.5, hover: 1.5 };
const MARK_OFFSET_PX = 4;
const MARK_PX = 2.5;
/** Screen pixels from a node's edge to its label box: past the widest ring the node can wear. */
export const LABEL_GAP_PX = MARK_OFFSET_PX + MARK_PX / 2 + LABEL_CLEAR_PX;
/** Screen height of a label box, outline included. */
export const LABEL_LINE_PX = LABEL_SCREEN_PX + LABEL_OUTLINE_PX;
/** Screen pixels a label takes below its node. */
export const LABEL_DROP_PX = LABEL_GAP_PX + LABEL_LINE_PX;
export const DIM_ALPHA = { hover: 0.4, held: 0.16 };

/** Screen pixels a label reaches on either side of its node, estimated. */
export const labelHalfPx = (node: RenderNode): number =>
  (node.shortLabel.length * LABEL_CHAR_PX) / 2;

type Canvas2d = CanvasRenderingContext2D;
type Fill = string | CanvasGradient | CanvasPattern;

export const fillCircle = (ctx: Canvas2d, x: number, y: number, r: number, fill: Fill) => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};

const strokeCircle = (
  ctx: Canvas2d,
  x: number,
  y: number,
  r: number,
  width: number,
  color: string,
) => {
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
};

const paintMonogram = (ctx: Canvas2d, node: RenderNode, r: number, color: string) => {
  const [x, y] = [node.x!, node.y!];
  const sheen = ctx.createLinearGradient(0, y - r, 0, y + r);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  ctx.save();
  ctx.shadowBlur = 0;
  fillCircle(ctx, x, y, r, sheen);
  ctx.fillStyle = color;
  ctx.font = `600 ${r}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(node.monogram, x, y + 0.5);
  ctx.restore();
};

export const paintLabel = (
  ctx: Canvas2d,
  node: RenderNode,
  r: number,
  scale: number,
  palette: GraphPalette,
) => {
  const y = node.y! + r + (LABEL_GAP_PX + LABEL_OUTLINE_PX / 2) / scale;
  ctx.font = `600 ${LABEL_SCREEN_PX / scale}px sans-serif`;
  // A Latin label in an Arabic page keeps its ellipsis at its own end.
  ctx.direction = node.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineWidth = LABEL_OUTLINE_PX / scale;
  ctx.strokeStyle = palette.surface;
  ctx.strokeText(node.shortLabel, node.x!, y);
  ctx.fillStyle = palette.text;
  ctx.fillText(node.shortLabel, node.x!, y);
};

const paintPinBadge = (ctx: Canvas2d, node: RenderNode, r: number, palette: GraphPalette) => {
  const [x, y] = [node.x! - r * 0.72, node.y! - r * 0.72];
  fillCircle(ctx, x, y, r * 0.33, palette.surface);
  fillCircle(ctx, x, y, r * 0.28, palette.text);
  fillCircle(ctx, x, y, r * 0.14, palette.accent);
};

const paintExpandBadge = (
  ctx: Canvas2d,
  node: RenderNode,
  r: number,
  palette: GraphPalette,
  expanding: boolean,
) => {
  const [x, y] = [node.x! + r * 0.72, node.y! - r * 0.72];
  const arm = r * 0.15;
  fillCircle(ctx, x, y, r * 0.35, palette.surface);
  fillCircle(ctx, x, y, r * 0.3, palette.accent);
  ctx.strokeStyle = palette.onAccent;
  ctx.lineWidth = r * 0.084;
  ctx.beginPath();
  ctx.moveTo(x - arm, y);
  ctx.lineTo(x + arm, y);
  if (!expanding) {
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y + arm);
  }
  ctx.stroke();
};

export type NodeLook = {
  flags: number;
  color: string;
  palette: GraphPalette;
  profileRim?: string;
  expandable: boolean;
  expanding: boolean;
  pinned: boolean;
  dimAlpha: number;
  /** False when the GPU layer drew the disc and only the extras remain. */
  base: boolean;
  cover?: { picture: CanvasPattern; at: number };
  /** Seconds on the canvas clock. */
  now: number;
};

export const paintNode = (
  ctx: Canvas2d,
  node: RenderNode,
  r: number,
  scale: number,
  look: NodeLook,
) => {
  const { flags, color, palette, profileRim, base, cover, now } = look;
  const [x, y] = [node.x!, node.y!];
  const active = (flags & FLAG_ACTIVE) !== 0;
  const marked = (flags & FLAG_MARKED) !== 0;
  const roomy = r * scale >= AVATAR_MIN_SCREEN_RADIUS;
  const grown = node.born ? Math.min(1, (now - node.born) / BIRTH_S) : 1;
  const alpha = flags & FLAG_DIM ? look.dimAlpha : grown;

  ctx.save();
  ctx.globalAlpha = alpha;
  if (active) {
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
  }
  // A new cover fades in over its disc. A dimmed one takes over from its thumbnail at once.
  const age = flags & FLAG_DIM ? 1 : (now - (cover?.at ?? now)) / COVER_FADE_S;
  const shown = cover ? Math.min(1, age) : 0;
  const placeholder = shown < 1 && base && roomy && node.type !== 'track';
  if (shown < 1 && base) fillCircle(ctx, x, y, r, color);
  if (placeholder) paintMonogram(ctx, node, r, palette.text);
  if (cover) {
    const zoom = (2 * r) / SPRITE_PX;
    cover.picture.setTransform({ a: zoom, d: zoom, e: x - r, f: y - r });
    ctx.globalAlpha = alpha * shown;
    fillCircle(ctx, x, y, r, cover.picture);
  }
  ctx.globalAlpha = profileRim ? 1 : alpha;
  if (cover || placeholder || profileRim)
    strokeCircle(ctx, x, y, r, RIM_PX / scale, profileRim ?? color);
  ctx.shadowBlur = 0;

  ctx.globalAlpha = alpha;
  if (active || flags & FLAG_HOVER) {
    const width = active ? RING_PX.active : RING_PX.hover;
    strokeCircle(ctx, x, y, r + RING_OFFSET_PX / scale, width / scale, palette.ring);
  }
  if (marked) {
    ctx.globalAlpha = 1;
    strokeCircle(ctx, x, y, r + MARK_OFFSET_PX / scale, MARK_PX / scale, palette.mark);
  }
  if (roomy && look.expandable && (active || look.expanding))
    paintExpandBadge(ctx, node, r, palette, look.expanding);
  if (roomy && look.pinned) paintPinBadge(ctx, node, r, palette);
  ctx.restore();
};
