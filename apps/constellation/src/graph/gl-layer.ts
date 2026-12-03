import type { RenderNode, RenderLink } from './render-data';

const DISC_STRIDE = 16;
const LINK_STRIDE = 8;
// Below this a dot keeps its size on screen and thins out instead, so far zooms stay readable.
export const MIN_DOT_PX = 0.8;
const MIN_DOT_ALPHA = 0.4;
/** Edge length of one cover in the atlas, and how many mip levels each cover carries. */
export const COVER_PX = 16;
export const COVER_LEVELS = 4;
const ATLAS_PX = 4096;
const SMALL_ATLAS_PX = 2048;
// Fetch thumbnails once a disc spans at least one physical pixel.
export const COVER_FROM_PX = 0.5;

const DISC_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 corner;
layout(location = 1) in vec2 center;
layout(location = 2) in float radius;
layout(location = 3) in vec4 color;
layout(location = 4) in float handover;
layout(location = 5) in float cell;
uniform vec3 view;
uniform vec2 size;
uniform float pixelRatio;
uniform float minDot;
uniform float atlasSide;
out vec2 offset;
out float reach;
out vec4 tint;
out vec2 origin;
out float art;
void main() {
  float px = radius * view.x;
  // A negative handover leaves the node to the 2D layer at any size, a positive one from there.
  if (color.a == 0.0 || handover < 0.0 || (handover > 0.0 && px >= handover * pixelRatio)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float shown = max(px, minDot);
  float thin = px / shown;
  float extent = shown + 1.0;
  vec2 at = center * view.x + view.yz + corner * extent;
  gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
  offset = corner * extent;
  reach = shown;
  tint = vec4(color.rgb, color.a * max(thin * thin, ${MIN_DOT_ALPHA}));
  art = cell >= 0.0 ? 1.0 : 0.0;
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
layout(location = 1) in vec2 from;
layout(location = 2) in vec2 to;
layout(location = 3) in vec4 color;
layout(location = 4) in float width;
uniform vec3 view;
uniform vec2 size;
uniform float pixelRatio;
uniform vec2 fade;
out float across;
out float halfWidth;
out vec4 tint;
void main() {
  vec2 a = from * view.x + view.yz;
  vec2 b = to * view.x + view.yz;
  vec2 along = b - a;
  float span = length(along);
  vec2 normal = span > 0.0 ? vec2(-along.y, along.x) / span : vec2(0.0, 1.0);
  halfWidth = abs(width) * pixelRatio * 0.5;
  across = corner.y * (halfWidth + 0.5);
  vec2 at = mix(a, b, corner.x) + normal * across;
  gl_Position = vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
  // A negative width marks a link that must stay at full strength however long it is.
  float keep = width < 0.0 ? 1.0 : clamp(fade.x * view.x / max(span, 1e-6), fade.y, 1.0);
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
let probe: CanvasRenderingContext2D | null = null;

/** Any CSS color as 0-255 channels; the canvas does the parsing so every syntax works. */
export const parseColor = (color: string): Rgba => {
  const known = parsed.get(color);
  if (known) return known;
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return [128, 128, 128, 255];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000';
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
  const rgba: Rgba = [r, g, b, a];
  if (parsed.size > 4096) parsed.clear();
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
};

/** One instanced set of discs: where they are, and how each one looks. */
class Discs {
  readonly vao: WebGLVertexArrayObject;
  private readonly place: WebGLBuffer;
  private readonly look: WebGLBuffer;
  private at: RenderNode[] = [];
  private xy = new Float32Array(0);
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
        [this.place, { location: 1, size: 2, bytes: false, stride: 8, offset: 0 }],
        [this.look, look(2, 1, 0)],
        [this.look, look(3, 4, 4, true)],
        [this.look, look(4, 1, 8)],
        [this.look, look(5, 1, 12)],
      ],
    );
  }

  get count(): number {
    return this.at.length;
  }

  follow(nodes: RenderNode[]): void {
    this.at = nodes;
    if (this.xy.length >= nodes.length * 2) return;
    // Headroom, so a graph that grows by expansion does not reallocate on every step.
    const room = Math.ceil(nodes.length * 1.25) + 64;
    this.xy = new Float32Array(room * 2);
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
  ): void {
    const at = index * 4;
    this.floats[at] = radius;
    this.floats[at + 2] = handover;
    this.floats[at + 3] = cell;
    const byte = index * DISC_STRIDE + 4;
    this.colors[byte] = color[0];
    this.colors[byte + 1] = color[1];
    this.colors[byte + 2] = color[2];
    this.colors[byte + 3] = color[3] * alpha;
  }

  commit(): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.look);
    gl.bufferData(gl.ARRAY_BUFFER, this.floats, gl.DYNAMIC_DRAW, 0, this.at.length * 4);
  }

  cover(index: number, handover: number, cell: number): void {
    this.floats[index * 4 + 2] = handover;
    this.floats[index * 4 + 3] = cell;
  }

  sync(): void {
    const { gl, at, xy } = this;
    for (let i = 0; i < at.length; i += 1) {
      xy[i * 2] = at[i].x ?? 0;
      xy[i * 2 + 1] = at[i].y ?? 0;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.place);
    gl.bufferData(gl.ARRAY_BUFFER, xy, gl.STREAM_DRAW, 0, at.length * 2);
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
  private linkXY = new Float32Array(0);
  private linkFloats = new Float32Array(0);
  private linkColors = new Uint8Array(0);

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
        [this.linkPlace, { location: 1, size: 2, bytes: false, stride: 16, offset: 0 }],
        [this.linkPlace, { location: 2, size: 2, bytes: false, stride: 16, offset: 8 }],
        [this.linkLook, { location: 3, size: 4, bytes: true, stride: LINK_STRIDE, offset: 0 }],
        [this.linkLook, { location: 4, size: 1, bytes: false, stride: LINK_STRIDE, offset: 4 }],
      ],
    );

    this.blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
  }

  setGraph(nodes: RenderNode[], links: RenderLink[], bubbles: RenderNode[]): void {
    this.dots.follow(nodes);
    this.backdrops.follow(bubbles);
    this.links = links;
    if (this.linkXY.length >= links.length * 4) return;
    const room = Math.ceil(links.length * 1.25) + 64;
    this.linkXY = new Float32Array(room * 4);
    const bytes = new ArrayBuffer(room * LINK_STRIDE);
    this.linkFloats = new Float32Array(bytes);
    this.linkColors = new Uint8Array(bytes);
  }

  /** `handover` is the on-screen radius from which the 2D layer draws the node; `cell` its cover. */
  styleNode(
    index: number,
    radius: number,
    color: Rgba,
    alpha: number,
    handover: number,
    cell: number,
  ): void {
    this.dots.style(index, radius, color, alpha, handover, cell);
  }

  styleBackdrop(index: number, radius: number, color: Rgba, alpha: number): void {
    this.backdrops.style(index, radius, color, alpha, 0, -1);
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

  syncPositions(): void {
    const { gl, links, linkXY } = this;
    this.dots.sync();
    this.backdrops.sync();
    for (let i = 0; i < links.length; i += 1) {
      const source = links[i].source as RenderNode;
      const target = links[i].target as RenderNode;
      linkXY[i * 4] = source.x ?? 0;
      linkXY[i * 4 + 1] = source.y ?? 0;
      linkXY[i * 4 + 2] = target.x ?? 0;
      linkXY[i * 4 + 3] = target.y ?? 0;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linkPlace);
    gl.bufferData(gl.ARRAY_BUFFER, linkXY, gl.STREAM_DRAW, 0, links.length * 4);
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

    const activate = (program: WebGLProgram) => {
      gl.useProgram(program);
      gl.uniform3f(this.uniform(program, 'view'), options.scale, options.x, options.y);
      gl.uniform2f(this.uniform(program, 'size'), canvas.width, canvas.height);
      gl.uniform1f(this.uniform(program, 'pixelRatio'), options.pixelRatio);
    };
    const discs = (set: Discs, rim: number, minDot: number) => {
      if (!set.count) return;
      activate(discProgram);
      gl.uniform1f(this.uniform(discProgram, 'atlasSide'), this.atlasSide);
      gl.uniform1i(this.uniform(discProgram, 'atlas'), 0);
      gl.uniform1f(this.uniform(discProgram, 'rim'), rim);
      gl.uniform1f(this.uniform(discProgram, 'minDot'), minDot);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.atlas ?? this.blank);
      gl.blendEquation(gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(set.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, set.count);
    };

    discs(this.backdrops, options.backdropRim, 0);
    if (this.links.length) {
      activate(linkProgram);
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
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.links.length);
    }
    discs(this.dots, 0, MIN_DOT_PX * options.pixelRatio);
    gl.bindVertexArray(null);
  }

  destroy(): void {
    this.lost = true;
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
