import { PROFILE_PIN_PX, profilePinColor, showsProfileRim, type PinGroup } from './profile-pins';
import { watchArtwork } from '../services/artwork-image';
import type { GraphPalette } from './theme';
import type { RenderNode } from './render-data';

const ARROW_PX = 7;
const EDGE_GAP_PX = 12;
const PIN_LIFT_PX = 8;
const SPREAD_ROUNDS = 4;
// Off screen, only the nearest few friends get a chip: a full row of them points nowhere.
const EDGE_FRIENDS = 5;
// Small profiles can cover the whole map after a deep scan. Keep the nearest pins readable.
const MAP_FRIENDS = 24;

/** Screen space the chips keep clear of, in CSS pixels from each edge of the canvas. */
export type GuideInsets = { left: number; top: number; right: number; bottom: number };
export type GuideOptions = {
  insets: GuideInsets;
  groups: ReadonlyMap<string, PinGroup>;
  hiddenGroups: readonly PinGroup[];
  goTo: (name: string, group: PinGroup) => string;
  goToSelf: string;
};
export type GuideView = { scale: number; x: number; y: number; width: number; height: number };

type Chip = {
  button: HTMLButtonElement;
  picture: HTMLImageElement;
  imageUrl?: string;
  stopPicture?: () => void;
  letter: HTMLSpanElement;
  arrow: HTMLSpanElement;
  x: number;
  y: number;
  toX: number;
  toY: number;
  alongX: boolean;
};

type Placement = {
  color: string;
  node: RenderNode;
  x: number;
  y: number;
  toX: number;
  toY: number;
  alongX: boolean;
  distance: number;
};

const css = (el: HTMLElement, style: Partial<CSSStyleDeclaration>) =>
  Object.assign(el.style, style);

/**
 * Markers for your profile and direct friends. Off screen, a chip waits at the edge with an arrow
 * towards its profile. On screen but too small to spot, the chip stands over it like a map pin.
 * Either way a click flies there.
 */
export class Guides {
  private readonly layer: HTMLDivElement;
  private readonly chips = new Map<string, Chip>();

  private hovered: string | null = null;

  constructor(
    host: HTMLElement,
    private readonly onPick: (uri: string, event: MouseEvent) => void,
    private readonly onHover: (uri: string | null) => void,
  ) {
    this.layer = document.createElement('div');
    css(this.layer, {
      position: 'absolute',
      inset: '0',
      zIndex: '5',
      overflow: 'hidden',
      pointerEvents: 'none',
    });
    host.append(this.layer);
  }

  private chipFor(node: RenderNode): Chip {
    const known = this.chips.get(node.uri);
    if (known) return known;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'constellation-profile-pin';
    button.addEventListener('pointerenter', () => {
      this.hovered = node.uri;
      this.onHover(node.uri);
    });
    button.addEventListener('pointerleave', () => this.leave(node.uri));
    css(button, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: `${PROFILE_PIN_PX}px`,
      height: `${PROFILE_PIN_PX}px`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      margin: `${-PROFILE_PIN_PX / 2}px 0 0 ${-PROFILE_PIN_PX / 2}px`,
      padding: '0',
      borderRadius: '50%',
      borderStyle: 'solid',
      borderWidth: '2px',
      cursor: 'pointer',
      pointerEvents: 'auto',
      boxShadow: '0 2px 10px rgba(0, 0, 0, 0.45)',
    });
    const picture = document.createElement('img');
    picture.alt = '';
    picture.draggable = false;
    css(picture, { width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' });
    const letter = document.createElement('span');
    css(letter, { fontWeight: '700', fontSize: `${PROFILE_PIN_PX * 0.42}px`, lineHeight: '1' });
    const showPicture = (ready: boolean) => {
      picture.style.display = ready ? 'block' : 'none';
      letter.style.display = ready ? 'none' : 'inline';
    };
    showPicture(false);
    picture.onload = () => showPicture(true);
    picture.onerror = () => showPicture(false);
    const arrow = document.createElement('span');
    css(arrow, {
      position: 'absolute',
      left: '50%',
      top: '50%',
      width: '0',
      height: '0',
      margin: `${-ARROW_PX}px 0 0 ${-ARROW_PX}px`,
      borderLeft: `${ARROW_PX}px solid transparent`,
      borderRight: `${ARROW_PX}px solid transparent`,
      borderBottomStyle: 'solid',
      borderBottomWidth: `${ARROW_PX * 1.5}px`,
    });
    button.append(picture, letter, arrow);
    // The canvas underneath must not read this as a click on its background or the start of a pan.
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'wheel'] as const)
      button.addEventListener(type, (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      this.onPick(node.uri, event);
    });
    this.layer.append(button);
    const chip: Chip = {
      button,
      picture,
      letter,
      arrow,
      x: 0,
      y: 0,
      toX: 0,
      toY: 0,
      alongX: false,
    };
    this.chips.set(node.uri, chip);
    return chip;
  }

  update(
    targets: readonly RenderNode[],
    rootUri: string | undefined,
    view: GuideView,
    options: GuideOptions,
    radiusOf: (node: RenderNode) => number,
    images: Map<string, string>,
    palette: GraphPalette,
  ): void {
    const { groups, insets } = options;
    const pins: Placement[] = [];
    const edge: Placement[] = [];
    let self: Placement | undefined;
    const middleX = (insets.left + view.width - insets.right) / 2;
    const middleY = (insets.top + view.height - insets.bottom) / 2;
    const half = PROFILE_PIN_PX / 2;
    const reach = half + ARROW_PX * 1.5 + EDGE_GAP_PX;
    const minX = insets.left + reach;
    const maxX = view.width - insets.right - reach;
    const minY = insets.top + reach;
    const maxY = view.height - insets.bottom - reach;
    for (const node of targets) {
      if (node.x === undefined || node.y === undefined || maxX <= minX || maxY <= minY) continue;

      const isSelf = node.uri === rootUri;
      const color = profilePinColor(node.uri, rootUri, options);
      if (!color) continue;

      const sx = node.x * view.scale + view.x;
      const sy = node.y * view.scale + view.y;
      const sr = radiusOf(node) * view.scale;
      const inside = sx >= insets.left && sx <= view.width - insets.right && sy >= insets.top;
      const onScreen = inside && sy <= view.height - insets.bottom;
      if (onScreen && showsProfileRim(sr)) continue;

      const x = Math.min(maxX, Math.max(minX, sx));
      const y = Math.min(
        maxY,
        Math.max(minY, onScreen ? sy - sr - PIN_LIFT_PX - ARROW_PX * 1.5 - half : sy),
      );
      const away = onScreen ? 0 : Math.hypot(sx - x, sy - y);
      const placement = {
        color,
        node,
        x,
        y,
        toX: sx,
        toY: sy,
        alongX: onScreen || y === minY || y === maxY,
        distance: onScreen ? Math.hypot(sx - middleX, sy - middleY) : away,
      };
      if (isSelf) self = placement;
      else if (onScreen) pins.push(placement);
      else edge.push(placement);
    }

    const nearest = (placements: Placement[], limit: number) =>
      placements.length > limit
        ? placements.sort((a, b) => a.distance - b.distance).slice(0, limit)
        : placements;
    const placements = [...nearest(edge, EDGE_FRIENDS), ...nearest(pins, MAP_FRIENDS)];
    if (self) placements.unshift(self);
    const wanted = new Set(placements.map(({ node }) => node.uri));
    for (const [uri, chip] of this.chips) {
      if (wanted.has(uri)) continue;
      this.leave(uri);
      chip.stopPicture?.();
      chip.button.remove();
      this.chips.delete(uri);
    }

    const shown: Chip[] = [];
    for (const { node, color, x, y, toX, toY, alongX } of placements) {
      const chip = this.chipFor(node);
      Object.assign(chip, { x, y, toX, toY, alongX });
      shown.push(chip);

      const url = images.get(node.uri);
      if (url !== chip.imageUrl) {
        chip.stopPicture?.();
        chip.imageUrl = url;
        chip.picture.removeAttribute('src');
        chip.picture.style.display = 'none';
        chip.letter.style.display = 'inline';
        chip.stopPicture = url
          ? watchArtwork(url, 'small', (src) => {
              chip.picture.src = src;
            })
          : undefined;
      }
      if (chip.letter.textContent !== node.monogram) chip.letter.textContent = node.monogram;
      const isSelf = node.uri === rootUri;
      const group = groups.get(node.uri);
      const title = group ? options.goTo(node.label, group) : options.goToSelf;
      if (chip.button.title !== title) {
        chip.button.title = title;
        chip.button.setAttribute('aria-label', title);
      }
      css(chip.button, {
        borderColor: color,
        zIndex: isSelf ? '1' : '',
        background: palette.background,
        color: palette.text,
      });
      chip.arrow.style.borderBottomColor = color;
    }

    // Keep your pin anchored first, then give edge arrows priority over other pins.
    for (let round = 0; round < SPREAD_ROUNDS; round += 1) {
      for (let i = 0; i < shown.length; i += 1) {
        for (let j = i + 1; j < shown.length; j += 1) {
          const a = shown[i];
          const b = shown[j];
          const room = PROFILE_PIN_PX + 4;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          if (Math.abs(dx) >= room || Math.abs(dy) >= room) continue;
          if (b.alongX) b.x = a.x + (dx < 0 ? -room : room);
          else b.y = a.y + (dy < 0 ? -room : room);
        }
      }
    }

    for (const chip of shown) {
      chip.x = Math.min(maxX, Math.max(minX, chip.x));
      chip.y = Math.min(maxY, Math.max(minY, chip.y));
      chip.button.style.transform = `translate(${chip.x.toFixed(1)}px, ${chip.y.toFixed(1)}px)`;
      // The triangle points up by default; turn it towards the profile and set it on the rim.
      const turn = Math.atan2(chip.toX - chip.x, chip.y - chip.toY);
      const out = half + ARROW_PX * 0.9;
      chip.arrow.style.transform = `rotate(${turn.toFixed(3)}rad) translateY(${-out}px)`;
    }
  }

  private leave(uri: string): void {
    if (this.hovered !== uri) return;
    this.hovered = null;
    this.onHover(null);
  }

  destroy(): void {
    for (const chip of this.chips.values()) chip.stopPicture?.();
    this.layer.remove();
    this.chips.clear();
  }
}
