import { coverUrl, loadCoverImage } from '../services/artwork-image';
import type { GraphPalette } from './theme';
import type { RenderNode } from './render-data';
import { effectiveRadius, AVATAR_MIN_SCREEN_RADIUS } from './node-style';

const TWO_PI = Math.PI * 2;
const LABEL_SCREEN_PX = 11;

const SPRITE_PX = 128;
const SPRITES_MAX = 700;
const SPRITE_LOADS = 12;
// A cover painted this recently is on screen; dropping it would only fetch it again.
const SPRITE_KEEP_FRAMES = 90;

// Covers drawn up close, already cut to a circle so painting one is a single drawImage.
// `null` marks a cover that is loading or that failed, so neither is asked for twice.
type Sprite = { picture: HTMLCanvasElement; seen: number };
const sprites = new Map<string, Sprite | null>();
const retrySprite = new Map<string, number>();
let spriteLoads = 0;
let spriteFrame = 0;
let spriteReady: () => void = () => {};

/** Called once per painted frame, so the cache knows which covers are still in use. */
export const nextSpriteFrame = (): void => {
  spriteFrame += 1;
};

/** Who to tell when a cover has arrived and the canvas should repaint. */
export const onSpriteReady = (listener: () => void): void => {
  spriteReady = listener;
};

const roundSprite = (image: HTMLImageElement): HTMLCanvasElement | null => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SPRITE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const half = SPRITE_PX / 2;
  ctx.beginPath();
  ctx.arc(half, half, half, 0, TWO_PI);
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    image,
    (image.naturalWidth - side) / 2,
    (image.naturalHeight - side) / 2,
    side,
    side,
    0,
    0,
    SPRITE_PX,
    SPRITE_PX,
  );
  return canvas;
};

/** The cover behind `url` once it has loaded; asking is what starts the download. */
export const spriteFor = (url?: string, original = url): HTMLCanvasElement | undefined => {
  if (!url) return undefined;
  const known = sprites.get(url);
  if (known) {
    // Re-inserting keeps the map in order of last use, oldest first.
    known.seen = spriteFrame;
    sprites.delete(url);
    sprites.set(url, known);
    return known.picture;
  }
  if (known === null || spriteLoads >= SPRITE_LOADS || (retrySprite.get(url) ?? 0) > Date.now())
    return undefined;
  // Full of covers that are all on screen: one more would push out one still in use.
  const [oldest] = sprites.values();
  if (sprites.size >= SPRITES_MAX && oldest && spriteFrame - oldest.seen < SPRITE_KEEP_FRAMES)
    return undefined;
  sprites.set(url, null);
  spriteLoads += 1;
  retrySprite.delete(url);
  loadCoverImage(url, original ?? url, (image) => {
    spriteLoads -= 1;
    const picture = image && roundSprite(image);
    if (picture) sprites.set(url, { picture, seen: spriteFrame });
    else {
      sprites.delete(url);
      retrySprite.set(url, Date.now() + 60_000);
    }
    for (const [key, sprite] of sprites) {
      if (sprites.size <= SPRITES_MAX) break;
      if (sprite && spriteFrame - sprite.seen < SPRITE_KEEP_FRAMES) break;
      sprites.delete(key);
    }
    spriteReady();
  });
  return undefined;
};

let sheenGradient: CanvasGradient | null = null;
const unitSheen = (ctx: CanvasRenderingContext2D): CanvasGradient => {
  if (sheenGradient) return sheenGradient;
  sheenGradient = ctx.createLinearGradient(0, -1, 0, 1);
  sheenGradient.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  sheenGradient.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
  return sheenGradient;
};

const paintPlaceholder = (
  node: RenderNode,
  ctx: CanvasRenderingContext2D,
  r: number,
  color: string,
  monogramColor: string,
) => {
  const x = node.x ?? 0;
  const y = node.y ?? 0;

  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TWO_PI);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  ctx.fillStyle = unitSheen(ctx);
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
  ctx.fillStyle = monogramColor;
  ctx.font = `600 ${r}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(node.monogram, x, y + 0.5);
  ctx.restore();
};

let labelFont = '';
let labelFontScale = NaN;

export const paintLabel = (
  node: RenderNode,
  ctx: CanvasRenderingContext2D,
  scale: number,
  r: number,
  palette: GraphPalette,
) => {
  if (scale !== labelFontScale) {
    labelFontScale = scale;
    labelFont = `600 ${LABEL_SCREEN_PX / scale}px sans-serif`;
  }
  const x = node.x ?? 0;
  const y = (node.y ?? 0) + r + 3 / scale;
  ctx.font = labelFont;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineWidth = 3 / scale;
  ctx.strokeStyle = palette.surface;
  ctx.strokeText(node.shortLabel, x, y);
  ctx.fillStyle = palette.text;
  ctx.fillText(node.shortLabel, x, y);
};

type NodeEmphasis = 'active' | 'hover' | 'dim' | 'none';

export type PaintOptions = {
  profileRim?: string;
  color: string;
  palette: GraphPalette;
  images: Map<string, string>;
  sizeByDegree: boolean;
  emphasis: NodeEmphasis;
  expandable: boolean;
  expanding: boolean;
  pinned: boolean;
  marked: boolean;
  dimAlpha: number;
  /** False when the GPU layer already drew this node and only the extras are missing. */
  base: boolean;
  /** Whether the node is large enough on screen to be worth its full-size cover. */
  closeUp: boolean;
};

export const DIM_ALPHA = { hover: 0.4, held: 0.16 };

const paintPinBadge = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  palette: GraphPalette,
) => {
  const bx = x - r * 0.72;
  const by = y - r * 0.72;
  const br = r * 0.28;
  ctx.fillStyle = palette.surface;
  ctx.beginPath();
  ctx.arc(bx, by, br + r * 0.05, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = palette.text;
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(bx, by, br * 0.5, 0, TWO_PI);
  ctx.fill();
};

const paintExpandBadge = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  palette: GraphPalette,
  expanding: boolean,
) => {
  const bx = x + r * 0.72;
  const by = y - r * 0.72;
  const br = r * 0.3;
  ctx.fillStyle = palette.surface;
  ctx.beginPath();
  ctx.arc(bx, by, br + r * 0.05, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, TWO_PI);
  ctx.fill();
  ctx.strokeStyle = palette.text;
  ctx.lineWidth = br * 0.28;
  const s = br * 0.5;
  ctx.beginPath();
  if (expanding) {
    ctx.moveTo(bx - s, by);
    ctx.lineTo(bx + s, by);
  } else {
    ctx.moveTo(bx - s, by);
    ctx.lineTo(bx + s, by);
    ctx.moveTo(bx, by - s);
    ctx.lineTo(bx, by + s);
  }
  ctx.stroke();
};

export const paintNode = (
  node: RenderNode,
  ctx: CanvasRenderingContext2D,
  scale: number,
  opts: PaintOptions,
) => {
  const { color, palette, images, sizeByDegree, emphasis, expandable, pinned, marked } = opts;
  const r = effectiveRadius(node.radius, node.degree, sizeByDegree);
  const screenR = r * scale;
  const x = node.x ?? 0;
  const y = node.y ?? 0;

  ctx.save();
  if (emphasis === 'dim' && !marked) ctx.globalAlpha = opts.dimAlpha;
  if (emphasis === 'active') {
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
  }

  const url = opts.closeUp ? images.get(node.uri) : undefined;
  const sprite = url ? spriteFor(coverUrl(url, 'large'), url) : undefined;
  const placeholder =
    !sprite && opts.base && screenR >= AVATAR_MIN_SCREEN_RADIUS && node.type !== 'track';
  if (sprite) {
    ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  } else if (placeholder) {
    paintPlaceholder(node, ctx, r, color, palette.text);
  } else if (opts.base) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.fill();
  }
  if (sprite || placeholder || opts.profileRim) {
    ctx.save();
    if (opts.profileRim) ctx.globalAlpha = 1;
    ctx.lineWidth = 2 / scale;
    ctx.strokeStyle = opts.profileRim ?? color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.stroke();
    ctx.restore();
  }
  ctx.shadowBlur = 0;

  if (emphasis === 'active' || emphasis === 'hover') {
    ctx.lineWidth = (emphasis === 'active' ? 2.5 : 1.5) / scale;
    ctx.strokeStyle = palette.ring;
    ctx.beginPath();
    ctx.arc(x, y, r + 3 / scale, 0, TWO_PI);
    ctx.stroke();
  }

  if (marked) {
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.5 / scale;
    ctx.strokeStyle = palette.mark;
    ctx.beginPath();
    ctx.arc(x, y, r + 4 / scale, 0, TWO_PI);
    ctx.stroke();
  }

  if (
    (emphasis === 'active' || opts.expanding) &&
    expandable &&
    screenR >= AVATAR_MIN_SCREEN_RADIUS
  )
    paintExpandBadge(ctx, x, y, r, palette, opts.expanding);

  if (pinned && screenR >= AVATAR_MIN_SCREEN_RADIUS) paintPinBadge(ctx, x, y, r, palette);
  ctx.restore();
};
