/** Reads a CSS custom property off `<html>`, where Spicetify themes set `--spice-*`. */
export const cssVar = (name: string, fallback: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Any CSS color at `alpha` opacity; valid wherever CSS colors are, canvas `fillStyle` included. */
export const withAlpha = (color: string, alpha: number): string =>
  `color-mix(in srgb, ${color} ${Math.round(alpha * 100)}%, transparent)`;

export type Rgba = readonly [number, number, number, number];

const channels = new Map<string, Rgba>();
let probe: CanvasRenderingContext2D | null = null;

export const colorRgba = (css: string): Rgba => {
  let rgba = channels.get(css);
  if (rgba) return rgba;
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return [128, 128, 128, 255];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000';
  probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  channels.set(css, (rgba = [r, g, b, a]));
  return rgba;
};
