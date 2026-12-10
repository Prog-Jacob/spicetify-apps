import type { RenderNode, RenderLink } from './render-data';

// Per disc: radius, colour bytes, handover, cover cell, birth time, dimmed, then for bubble
// contents the bubble's radius, how far apart its contents sit, and a fixed random number that
// decides whether this one belongs to the sample shown far out.
const DISC_FLOATS = 9;
const DISC_STRIDE = DISC_FLOATS * 4;
const LINK_STRIDE = 8;
// Below this a dot keeps its size on screen and thins out instead, so far zooms stay readable.
export const MIN_DOT_PX = 0.8;
const MIN_DOT_ALPHA = 0.4;
const FILL_DOT_ALPHA = 0.85;
/** Edge length of one cover in the atlas, and how many mip levels each cover carries. */
export const COVER_PX = 16;
export const COVER_LEVELS = 4;
const ATLAS_PX = 4096;
const SMALL_ATLAS_PX = 2048;
// Fetch thumbnails once a disc spans at least one physical pixel.
// Below this disc size (device pixels) a cover is a smudge of colour: it is neither fetched nor drawn.
export const COVER_FROM_PX = 2.5;
/** How long something new takes to grow and fade in. */
export const BIRTH_MS = 520;
// Links fainter than this opacity are not drawn at all.
const LINK_CULL_ALPHA = 0.03;
// Node positions live in a float texture of this width; discs and links read them by slot, so a
// frame of motion uploads one position per node and nothing per link.
const POSITIONS_W = 2048;
const POSITIONS_UNIT = 1;
const fetchAt = (slot: string) =>
  `texelFetch(positions, ivec2(int(${slot}) % ${POSITIONS_W}, int(${slot}) / ${POSITIONS_W}), 0).xy`;

const DISC_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 corner;
layout(location = 1) in float slot;
layout(location = 2) in float radius;
layout(location = 3) in vec4 color;
layout(location = 4) in float handover;
layout(location = 5) in float cell;
layout(location = 6) in float born;
layout(location = 7) in float dimmed;
layout(location = 8) in float bubble;
layout(location = 9) in float spread;
layout(location = 10) in float seed;
uniform vec3 view;
uniform vec2 size;
uniform float pixelRatio;
uniform float minDot;
uniform float atlasSide;
uniform float now;
uniform float dimAlpha;
uniform float riderFrom;
uniform float riderAlpha;
// x: 1 while far-out bubbles keep a sample of their contents; y, z: bubble radius on screen where
// the sample starts and where it is complete; w: spacing of the sampled dots on screen.
uniform vec4 fill;
// How far a focus has faded in: what it is connected to shows at any zoom.
uniform float focus;
uniform highp sampler2D positions;
out vec2 offset;
out float reach;
out vec4 tint;
out vec2 origin;
out float art;
void main() {
  // Something new grows and fades in instead of popping up.
  float age = born > 0.0 ? clamp((now - born) / ${(BIRTH_MS / 1000).toFixed(3)}, 0.0, 1.0) : 1.0;
  float grow = age * age * (3.0 - 2.0 * age);
  float px = radius * view.x * mix(0.35, 1.0, grow);
  float shade = (dimmed > 0.5 ? dimAlpha : 1.0) * grow;
  // Far out the contents of a bubble are below a pixel; they fade as a whole with the zoom.
  // A bubble still large on screen keeps a fixed sample of them, so it does not look empty.
  float sampled = 0.0;
  if (float(gl_InstanceID) >= riderFrom) {
    float large = fill.x * smoothstep(fill.y, fill.z, bubble * view.x);
    // As many as fit at that spacing: a bubble with few contents shows all of them.
    float share = min(1.0, pow(spread * view.x / fill.w, 2.0));
    float kept = share > 0.0 ? clamp((share - seed) / (share * 0.35), 0.0, 1.0) : 0.0;
    float shown = max(large * kept, dimmed < 0.5 ? focus : 0.0);
    sampled = shown * (1.0 - riderAlpha);
    shade *= max(riderAlpha, shown);
  }
  // A negative handover leaves the node to the 2D layer at any size, a positive one from there.
  if (slot < 0.0 || color.a == 0.0 || shade <= 0.0 || handover < 0.0 || (handover > 0.0 && px >= handover * pixelRatio)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 center = ${fetchAt('slot')};
  float shown = max(px, minDot);
  float thin = px / shown;
  float extent = shown + 1.0;
  vec2 at = center * view.x + view.yz + corner * extent;
  gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
  offset = corner * extent;
  reach = shown;
  // A sampled dot stands for many: it is drawn brighter than a single faint one.
  float least = mix(${MIN_DOT_ALPHA}, ${FILL_DOT_ALPHA}, sampled);
  tint = vec4(color.rgb, color.a * shade * max(thin * thin, least));
  art = cell >= 0.0 && shown >= ${COVER_FROM_PX.toFixed(1)} ? 1.0 : 0.0;
  origin = vec2(mod(cell, atlasSide), floor(cell / atlasSide));
}`;

const DISC_FRAGMENT = `#version 300 es
precision highp float;
in vec2 offset;
in float reach;
in vec4 tint;
in vec2 origin;
in float art;
uniform sampler2D atlas;
uniform float atlasSide;
uniform float pixelRatio;
uniform float rim;
out vec4 pixel;
void main() {
  float far = length(offset);
  float cover = clamp(reach + 0.5 - far, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec3 rgb = tint.rgb;
  float alpha = tint.a;
  if (art > 0.5) {
    vec2 local = clamp(offset / reach * 0.5 + 0.5, 0.02, 0.98);
    vec3 picture = texture(atlas, (origin + local) / atlasSide).rgb;
    // The bubble's colour stays on as a thin ring, so a cover still shows where it belongs.
    float ring = min(reach * 0.14, 2.0 * pixelRatio);
    rgb = mix(picture, tint.rgb, smoothstep(reach - ring - 0.5, reach - ring + 0.5, far));
  }
  // Backdrops only: a brighter edge makes the bubble read as one shape.
  alpha *= 1.0 + rim * smoothstep(reach - 2.0 * pixelRatio, reach - 0.5, far);
  alpha *= cover;
  pixel = vec4(rgb * alpha, alpha);
}`;

const LINK_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 corner;
layout(location = 1) in float fromSlot;
layout(location = 2) in float toSlot;
layout(location = 3) in vec4 color;
layout(location = 4) in float width;
uniform vec3 view;
uniform vec2 size;
uniform float pixelRatio;
uniform vec2 fade;
uniform float riderFrom;
uniform float riderAlpha;
uniform highp sampler2D positions;
out float across;
out float halfWidth;
out vec4 tint;
void main() {
  if (fromSlot < 0.0 || toSlot < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 a = ${fetchAt('fromSlot')} * view.x + view.yz;
  vec2 b = ${fetchAt('toSlot')} * view.x + view.yz;
  vec2 along = b - a;
  float span = length(along);
  vec2 normal = span > 0.0 ? vec2(-along.y, along.x) / span : vec2(0.0, 1.0);
  halfWidth = abs(width) * pixelRatio * 0.5;
  across = corner.y * (halfWidth + 0.5);
  vec2 at = mix(a, b, corner.x) + normal * across;
  gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
  // A negative width marks a link that must stay at full strength however long it is.
  float keep = width < 0.0 ? 1.0 : clamp(fade.x * view.x / max(span, 1e-6), fade.y, 1.0);
  // A lit link belongs to the focus and stays at any zoom, like what it leads to.
  if (float(gl_InstanceID) >= riderFrom && width >= 0.0) keep *= riderAlpha;
  // A link fainter than this, or shorter than a pixel, cannot be seen: it is dropped before it
  // reaches the rasterizer, where the long faint ones across a big library cost the most.
  if (keep * color.a < ${LINK_CULL_ALPHA.toFixed(3)} || span < 0.75) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  tint = vec4(color.rgb, color.a * keep);
}`;

const LINK_FRAGMENT = `#version 300 es
precision highp float;
in float across;
in float halfWidth;
in vec4 tint;
uniform vec3 backdrop;
out vec4 pixel;
void main() {
  float alpha = tint.a * clamp(halfWidth + 0.5 - abs(across), 0.0, 1.0);
  if (alpha <= 0.0) discard;
  // Already mixed with the backdrop, so MIN/MAX blending keeps crossing links from piling up.
  pixel = vec4(mix(backdrop, tint.rgb, alpha), 1.0);
}`;

export type Rgba = readonly [number, number, number, number];

const parsed = new Map<string, Rgba>();
const PARSED_MAX = 1 << 16;
let probe: CanvasRenderingContext2D | null = null;

const channel = (value: string, scale: number): number => {
  const number = parseFloat(value);
  return value.trim().endsWith('%') ? (number / 100) * scale : number;
};

const hue = (p: number, q: number, t: number): number => {
  const k = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
  if (k < 1 / 6) return p + (q - p) * 6 * k;
  if (k < 1 / 2) return q;
  if (k < 2 / 3) return p + (q - p) * (2 / 3 - k) * 6;
  return p;
};

// The forms this app produces itself, read without a canvas: a bubble's colour is an hsl()
// string, and reading one back through getImageData costs far more than the drawing it serves.
const quickParse = (color: string): Rgba | undefined => {
  const text = color.trim();
  if (text[0] === '#') {
    const hex = text.slice(1);
    const long = hex.length === 3 || hex.length === 4 ? [...hex].map((c) => c + c).join('') : hex;
    if (long.length !== 6 && long.length !== 8) return undefined;
    const value = parseInt(long, 16);
    if (Number.isNaN(value)) return undefined;
    return long.length === 6
      ? [(value >> 16) & 255, (value >> 8) & 255, value & 255, 255]
      : [(value >>> 24) & 255, (value >> 16) & 255, (value >> 8) & 255, value & 255];
  }
  const match = /^(rgba?|hsla?)\(([^)]*)\)$/i.exec(text);
  if (!match) return undefined;
  const parts = match[2].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return undefined;
  const alpha = parts[3] === undefined ? 1 : channel(parts[3], 1);
  if (match[1].toLowerCase().startsWith('rgb')) {
    const [r, g, b] = parts.map((part) => Math.round(channel(part, 255)));
    return [r, g, b, Math.round(alpha * 255)];
  }
  const h = (((parseFloat(parts[0]) % 360) + 360) % 360) / 360;
  const sat = channel(parts[1], 1);
  const light = channel(parts[2], 1);
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  return [
    Math.round(hue(p, q, h + 1 / 3) * 255),
    Math.round(hue(p, q, h) * 255),
    Math.round(hue(p, q, h - 1 / 3) * 255),
    Math.round(alpha * 255),
  ];
};

/** Any CSS color as 0-255 channels; common forms are parsed directly, the rest by a canvas. */
export const parseColor = (color: string): Rgba => {
  const known = parsed.get(color);
  if (known) return known;
  let rgba = quickParse(color);
  if (!rgba || rgba.some((part) => !Number.isFinite(part))) {
    probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!probe) return [128, 128, 128, 255];
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = '#000';
    probe.fillStyle = color;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    rgba = [r, g, b, a];
  }
  if (parsed.size >= PARSED_MAX) parsed.clear();
  parsed.set(color, rgba);
  return rgba;
};

const luminance = ([r, g, b]: Rgba): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const compile = (gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram => {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(shader) ?? 'shader failed to compile');
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? 'program failed to link');
  return program;
};

type Attribute = { location: number; size: number; bytes: boolean; stride: number; offset: number };

// The unit quad on location 0, then one buffer slice per instance for every other attribute.
const instanced = (
  gl: WebGL2RenderingContext,
  quad: number[],
  attributes: [WebGLBuffer, Attribute][],
): WebGLVertexArrayObject => {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(quad), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  for (const [buffer, { location, size, bytes, stride, offset }] of attributes) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(
      location,
      size,
      bytes ? gl.UNSIGNED_BYTE : gl.FLOAT,
      bytes,
      stride,
      offset,
    );
    gl.vertexAttribDivisor(location, 1);
  }
  gl.bindVertexArray(null);
  return vao;
};

export type DrawOptions = {
  /** Device pixels per graph unit, then the translation in device pixels. */
  scale: number;
  x: number;
  y: number;
  pixelRatio: number;
  background: Rgba;
  link: Rgba;
  fadeLength: number;
  fadeFloor: number;
  /** How much brighter the edge of a bubble's backdrop is than its fill. */
  backdropRim: number;
  /** Seconds on the clock the birth times were stamped with. */
  now: number;
  /** Opacity of a dimmed node: it eases without the styles being written again. */
  dimAlpha: number;
  /** Discs and links from this index on are bubble contents, faded as a whole by `riderAlpha`. */
  riderFrom: number;
  linkRiderFrom: number;
  riderAlpha: number;
  /** Whether bubbles keep a sample of their contents while those are faded out. */
  fill: boolean;
  /** Bubble radius on screen, in device pixels, where that sample starts and where it is complete. */
  fillFrom: number;
  fillTo: number;
  /** Spacing of the sampled dots on screen, in device pixels. */
  fillSpacing: number;
  /** How far a focus has faded in, 0 without one: its connections then show at any zoom. */
  focus: number;
};

/** One instanced set of discs: where they are, and how each one looks. */
class Discs {
  readonly vao: WebGLVertexArrayObject;
  private readonly place: WebGLBuffer;
  private readonly look: WebGLBuffer;
  private at: RenderNode[] = [];
  private floats = new Float32Array(0);
  private colors = new Uint8Array(0);

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.place = gl.createBuffer();
    this.look = gl.createBuffer();
    const look = (location: number, size: number, offset: number, bytes = false): Attribute => ({
      location,
      size,
      bytes,
      stride: DISC_STRIDE,
      offset,
    });
    this.vao = instanced(
      gl,
      [-1, -1, 1, -1, -1, 1, 1, 1],
      [
        [this.place, { location: 1, size: 1, bytes: false, stride: 4, offset: 0 }],
        [this.look, look(2, 1, 0)],
        [this.look, look(3, 4, 4, true)],
        [this.look, look(4, 1, 8)],
        [this.look, look(5, 1, 12)],
        [this.look, look(6, 1, 16)],
        [this.look, look(7, 1, 20)],
        [this.look, look(8, 1, 24)],
        [this.look, look(9, 1, 28)],
        [this.look, look(10, 1, 32)],
      ],
    );
  }

  get count(): number {
    return this.at.length;
  }

  /** Each disc reads its position from the slot its node holds in the position texture. */
  follow(nodes: RenderNode[]): void {
    this.at = nodes;
    const slots = new Float32Array(nodes.length);
    for (let i = 0; i < nodes.length; i += 1) slots[i] = nodes[i].slot ?? -1;
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.place);
    gl.bufferData(gl.ARRAY_BUFFER, slots, gl.STATIC_DRAW);
    if (this.floats.length >= nodes.length * DISC_FLOATS) return;
    // Headroom, so a graph that grows by expansion does not reallocate on every step.
    const room = Math.ceil(nodes.length * 1.25) + 64;
    const bytes = new ArrayBuffer(room * DISC_STRIDE);
    this.floats = new Float32Array(bytes);
    this.colors = new Uint8Array(bytes);
  }

  style(
    index: number,
    radius: number,
    color: Rgba,
    alpha: number,
    handover: number,
    cell: number,
    born = 0,
    dimmed = false,
    bubble = 0,
    spread = 0,
    seed = 0,
  ): void {
    const at = index * DISC_FLOATS;
    this.floats[at] = radius;
    this.floats[at + 2] = handover;
    this.floats[at + 3] = cell;
    this.floats[at + 4] = born;
    this.floats[at + 5] = dimmed ? 1 : 0;
    this.floats[at + 6] = bubble;
    this.floats[at + 7] = spread;
    this.floats[at + 8] = seed;
    const byte = index * DISC_STRIDE + 4;
    this.colors[byte] = color[0];
    this.colors[byte + 1] = color[1];
    this.colors[byte + 2] = color[2];
    this.colors[byte + 3] = color[3] * alpha;
  }

  commit(): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.look);
    gl.bufferData(gl.ARRAY_BUFFER, this.floats, gl.DYNAMIC_DRAW, 0, this.at.length * DISC_FLOATS);
  }

  dim(index: number, dimmed: boolean): void {
    this.floats[index * DISC_FLOATS + 5] = dimmed ? 1 : 0;
  }

  cover(index: number, handover: number, cell: number): void {
    this.floats[index * DISC_FLOATS + 2] = handover;
    this.floats[index * DISC_FLOATS + 3] = cell;
  }
}

/**
 * Draws bubbles, links, dots and covers on the GPU, under force-graph's 2D canvas. Canvas 2D
 * needs tens of milliseconds per frame for a library-sized graph; this needs about one.
 */
export class GlLayer {
  readonly canvas: HTMLCanvasElement;
  lost = false;
  /** Covers per atlas row; the atlas holds this many squared. */
  readonly atlasSide: number;

  private readonly gl: WebGL2RenderingContext;
  private readonly discProgram: WebGLProgram;
  private readonly linkProgram: WebGLProgram;
  private readonly uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private readonly dots: Discs;
  private readonly backdrops: Discs;
  private readonly linkVao: WebGLVertexArrayObject;
  private readonly linkPlace: WebGLBuffer;
  private readonly linkLook: WebGLBuffer;
  private atlas: WebGLTexture | null = null;
  // Bound until the first cover arrives, so the sampler never reads an unbound unit.
  private readonly blank: WebGLTexture;

  private links: RenderLink[] = [];
  private linkFloats = new Float32Array(0);
  private linkColors = new Uint8Array(0);
  private nodes: RenderNode[] = [];
  private readonly positions: WebGLTexture;
  private positionRows = 0;
  private positionData = new Float32Array(0);
  // How many nodes the position texture holds; a prefix can then be refreshed on its own.
  private placed = 0;

  static create(host: HTMLElement, onLost: () => void): GlLayer | null {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      depth: false,
      stencil: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) return null;
    try {
      const layer = new GlLayer(canvas, gl);
      canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        if (!layer.lost) onLost();
      });
      Object.assign(canvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      });
      host.prepend(canvas);
      return layer;
    } catch {
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.gl = gl;
    this.discProgram = compile(gl, DISC_VERTEX, DISC_FRAGMENT);
    this.linkProgram = compile(gl, LINK_VERTEX, LINK_FRAGMENT);
    this.dots = new Discs(gl);
    this.backdrops = new Discs(gl);
    const roomy = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= ATLAS_PX * 2;
    this.atlasSide = (roomy ? ATLAS_PX : SMALL_ATLAS_PX) / COVER_PX;

    this.linkPlace = gl.createBuffer();
    this.linkLook = gl.createBuffer();
    this.linkVao = instanced(
      gl,
      [0, -1, 1, -1, 0, 1, 1, 1],
      [
        [this.linkPlace, { location: 1, size: 1, bytes: false, stride: 8, offset: 0 }],
        [this.linkPlace, { location: 2, size: 1, bytes: false, stride: 8, offset: 4 }],
        [this.linkLook, { location: 3, size: 4, bytes: true, stride: LINK_STRIDE, offset: 0 }],
        [this.linkLook, { location: 4, size: 1, bytes: false, stride: LINK_STRIDE, offset: 4 }],
      ],
    );

    this.positions = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.positions);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
  }

  setGraph(nodes: RenderNode[], links: RenderLink[], bubbles: RenderNode[]): void {
    const { gl } = this;
    for (let i = 0; i < nodes.length; i += 1) nodes[i].slot = i;
    this.nodes = nodes;
    this.placed = 0;
    const rows = Math.max(1, Math.ceil(nodes.length / POSITIONS_W));
    if (rows > this.positionRows) {
      // Headroom, so a graph that grows by expansion does not reallocate on every step.
      this.positionRows = Math.ceil(rows * 1.25) + 1;
      this.positionData = new Float32Array(POSITIONS_W * this.positionRows * 2);
      gl.bindTexture(gl.TEXTURE_2D, this.positions);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RG32F,
        POSITIONS_W,
        this.positionRows,
        0,
        gl.RG,
        gl.FLOAT,
        null,
      );
    }
    this.dots.follow(nodes);
    this.backdrops.follow(bubbles);

    this.links = links;
    const ends = new Float32Array(links.length * 2);
    const slotOf = (end: RenderLink['source']) =>
      typeof end === 'object' && end !== null && end.slot !== undefined && nodes[end.slot] === end
        ? end.slot
        : -1;
    for (let i = 0; i < links.length; i += 1) {
      ends[i * 2] = slotOf(links[i].source);
      ends[i * 2 + 1] = slotOf(links[i].target);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linkPlace);
    gl.bufferData(gl.ARRAY_BUFFER, ends, gl.STATIC_DRAW);
    if (this.linkFloats.length >= links.length * 2) return;
    const room = Math.ceil(links.length * 1.25) + 64;
    const bytes = new ArrayBuffer(room * LINK_STRIDE);
    this.linkFloats = new Float32Array(bytes);
    this.linkColors = new Uint8Array(bytes);
  }

  /** `handover` is the on-screen radius from which the 2D layer draws the node; `cell` its cover. */
  /**
   * `bubble` is the radius of the bubble a node rides in and `spread` how far apart its contents
   * sit, both 0 for the bubbles themselves.
   */
  styleNode(
    index: number,
    radius: number,
    color: Rgba,
    handover: number,
    cell: number,
    born: number,
    dimmed: boolean,
    bubble: number,
    spread: number,
    seed: number,
  ): void {
    this.dots.style(index, radius, color, 1, handover, cell, born, dimmed, bubble, spread, seed);
  }

  styleBackdrop(index: number, radius: number, color: Rgba, alpha: number): void {
    this.backdrops.style(index, radius, color, alpha, 0, -1);
  }

  styleDim(index: number, dimmed: boolean): void {
    this.dots.dim(index, dimmed);
  }

  commitLinkStyles(): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linkLook);
    gl.bufferData(gl.ARRAY_BUFFER, this.linkFloats, gl.DYNAMIC_DRAW, 0, this.links.length * 2);
  }

  styleCover(index: number, handover: number, cell: number): void {
    this.dots.cover(index, handover, cell);
  }

  commitCovers(): void {
    this.dots.commit();
  }

  styleLink(index: number, color: Rgba, alpha: number, width: number, fades: boolean): void {
    const byte = index * LINK_STRIDE;
    this.linkColors[byte] = color[0];
    this.linkColors[byte + 1] = color[1];
    this.linkColors[byte + 2] = color[2];
    this.linkColors[byte + 3] = color[3] * alpha;
    this.linkFloats[index * 2 + 1] = fades ? width : -width;
  }

  commitStyles(): void {
    const { gl } = this;
    this.dots.commit();
    this.backdrops.commit();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linkLook);
    gl.bufferData(gl.ARRAY_BUFFER, this.linkFloats, gl.DYNAMIC_DRAW, 0, this.links.length * 2);
  }

  /**
   * Copies node positions into the position texture. Far out only the bubbles themselves are
   * drawn, so only the first `limit` nodes are refreshed; the contents follow once they show.
   */
  syncPositions(limit = Infinity): void {
    const { gl, nodes, positionData } = this;
    const count = this.placed < nodes.length ? nodes.length : Math.min(limit, nodes.length);
    if (!count) return;
    for (let i = 0; i < count; i += 1) {
      positionData[i * 2] = nodes[i].x ?? 0;
      positionData[i * 2 + 1] = nodes[i].y ?? 0;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.positions);
    const rows = Math.ceil(count / POSITIONS_W);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, POSITIONS_W, rows, gl.RG, gl.FLOAT, positionData, 0);
    if (count === nodes.length) this.placed = nodes.length;
  }

  /** Like `syncPositions`, but only `index` moved since the last time. */
  syncSome(index: Int32Array, limit = Infinity): void {
    const { gl, nodes, positionData } = this;
    if (this.placed < nodes.length) return this.syncPositions(limit);
    for (let k = 0; k < index.length; k += 1) {
      const i = index[k];
      positionData[i * 2] = nodes[i].x ?? 0;
      positionData[i * 2 + 1] = nodes[i].y ?? 0;
    }
    const count = Math.min(limit, nodes.length);
    if (!count) return;
    gl.bindTexture(gl.TEXTURE_2D, this.positions);
    const rows = Math.ceil(count / POSITIONS_W);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, POSITIONS_W, rows, gl.RG, gl.FLOAT, positionData, 0);
  }

  /** Stores one cover, `levels[n]` being its picture at half the size of `levels[n - 1]`. */
  writeCover(cell: number, levels: TexImageSource[]): void {
    const { gl, atlasSide } = this;
    if (!this.atlas) {
      const side = atlasSide * COVER_PX;
      this.atlas = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      gl.texStorage2D(gl.TEXTURE_2D, COVER_LEVELS, gl.RGBA8, side, side);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, COVER_LEVELS - 1);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    const column = cell % atlasSide;
    const row = Math.floor(cell / atlasSide);
    levels.forEach((source, level) => {
      const px = COVER_PX >> level;
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        level,
        column * px,
        row * px,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        source,
      );
    });
  }

  private uniform(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let known = this.uniforms.get(program);
    if (!known) this.uniforms.set(program, (known = new Map()));
    let location = known.get(name);
    if (location === undefined)
      known.set(name, (location = this.gl.getUniformLocation(program, name)));
    return location;
  }

  resize(width: number, height: number): void {
    if (this.canvas.width === width && this.canvas.height === height) return;
    this.canvas.width = width;
    this.canvas.height = height;
  }

  draw(options: DrawOptions): void {
    const { gl, canvas, discProgram, linkProgram } = this;
    const { background } = options;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(background[0] / 255, background[1] / 255, background[2] / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.activeTexture(gl.TEXTURE0 + POSITIONS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.positions);
    const activate = (program: WebGLProgram) => {
      gl.useProgram(program);
      gl.uniform1i(this.uniform(program, 'positions'), POSITIONS_UNIT);
      gl.uniform3f(this.uniform(program, 'view'), options.scale, options.x, options.y);
      gl.uniform2f(this.uniform(program, 'size'), canvas.width, canvas.height);
      gl.uniform1f(this.uniform(program, 'pixelRatio'), options.pixelRatio);
    };
    const discs = (set: Discs, rim: number, minDot: number, riders: boolean) => {
      // Without their contents only the bubbles' anchors at the front are drawn at all.
      const count =
        riders || options.riderAlpha > 0 || options.fill || options.focus > 0
          ? set.count
          : Math.min(set.count, options.riderFrom);
      if (!count) return;
      activate(discProgram);
      gl.uniform1f(this.uniform(discProgram, 'now'), options.now);
      gl.uniform1f(this.uniform(discProgram, 'dimAlpha'), riders ? 1 : options.dimAlpha);
      gl.uniform1f(this.uniform(discProgram, 'riderFrom'), riders ? 1e9 : options.riderFrom);
      gl.uniform1f(this.uniform(discProgram, 'riderAlpha'), options.riderAlpha);
      gl.uniform1f(this.uniform(discProgram, 'focus'), riders ? 0 : options.focus);
      gl.uniform4f(
        this.uniform(discProgram, 'fill'),
        options.fill ? 1 : 0,
        options.fillFrom,
        options.fillTo,
        options.fillSpacing,
      );
      gl.uniform1f(this.uniform(discProgram, 'atlasSide'), this.atlasSide);
      gl.uniform1i(this.uniform(discProgram, 'atlas'), 0);
      gl.uniform1f(this.uniform(discProgram, 'rim'), rim);
      gl.uniform1f(this.uniform(discProgram, 'minDot'), minDot);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlas ?? this.blank);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(set.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    };

    // Backdrops are bubbles, never contents: the flag keeps them clear of the rider fade.
    discs(this.backdrops, options.backdropRim, 0, true);
    const linkCount =
      options.riderAlpha > 0 || options.focus > 0
        ? this.links.length
        : Math.min(this.links.length, options.linkRiderFrom);
    if (linkCount) {
      activate(linkProgram);
      gl.uniform1f(this.uniform(linkProgram, 'riderFrom'), options.linkRiderFrom);
      gl.uniform1f(this.uniform(linkProgram, 'riderAlpha'), options.riderAlpha);
      gl.uniform2f(this.uniform(linkProgram, 'fade'), options.fadeLength, options.fadeFloor);
      gl.uniform3f(
        this.uniform(linkProgram, 'backdrop'),
        background[0] / 255,
        background[1] / 255,
        background[2] / 255,
      );
      gl.blendEquation(luminance(options.link) >= luminance(background) ? gl.MAX : gl.MIN);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(this.linkVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, linkCount);
    }
    discs(this.dots, 0, MIN_DOT_PX * options.pixelRatio, false);
    gl.bindVertexArray(null);
  }

  destroy(): void {
    this.lost = true;
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
