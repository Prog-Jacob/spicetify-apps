import { CoverCache } from './covers';
import type { Camera } from './camera';
import type { GraphPalette } from './theme';
import type { Scene, Fading } from './scene';
import { BIRTH_S, COVER_FADE_S } from './clock';
import type { RenderNode } from './render-data';
import { colorRgba, type Rgba } from '@shared/lib';

// Below this a dot keeps its size on screen and thins out instead, so far zooms stay readable.
export const MIN_DOT_PX = 0.8;
const MIN_DOT_ALPHA = 0.4;
// Device pixels: a smaller cover is a smudge of color, neither fetched nor drawn.
export const COVER_FROM_PX = 2.5;
// CSS pixels: a bubble this large keeps a sample of its faded contents, dots this far apart.
const SAMPLE_FROM_PX = 6;
const SAMPLE_TO_PX = 18;
const SAMPLE_SPACING_PX = 3;
const COVER_PX = 16;
const ATLAS_SIDE = 256;
const COVER_LEVELS = 4;
const COVER_LOADS = 48;
const LINK_CULL_ALPHA = 0.03;
// Long links fade so the few that cross the whole graph do not bury it; small graphs keep theirs.
const LINK_FADE_LENGTH = 200;
const LINK_FADE_FLOOR = 0.14;
const LINK_FADE_FROM = 4000;
const BACKDROP_RIM = 2.2;
// Positions live in a float texture, so a frame of motion uploads one texel per node and none per link.
const POSITIONS_W = 2048;

const SHARED_VERTEX = `#version 300 es
precision highp float;
uniform vec3 view;
uniform vec2 size;
uniform float pixelRatio;
uniform float riderFrom;
uniform float riderAlpha;
uniform highp sampler2D positions;
const vec4 HIDDEN = vec4(2.0, 2.0, 2.0, 1.0);
vec2 placeOf(float slot) {
  ivec2 texel = ivec2(int(slot) % ${POSITIONS_W}, int(slot) / ${POSITIONS_W});
  return texelFetch(positions, texel, 0).xy * view.x + view.yz;
}
vec4 onScreen(vec2 at) {
  return vec4(at.x / size.x * 2.0 - 1.0, 1.0 - at.y / size.y * 2.0, 0.0, 1.0);
}`;

const DISC_FIELDS = 11;
const DISC_VERTEX = `${SHARED_VERTEX}
layout(location = 0) in vec4 color;
layout(location = 1) in float slot;
layout(location = 2) in float radius;
layout(location = 3) in float handover;
layout(location = 4) in float cell;
layout(location = 5) in float born;
layout(location = 6) in float dimmed;
layout(location = 7) in float bubble;
layout(location = 8) in float spread;
layout(location = 9) in float seed;
layout(location = 10) in float coverAt;
uniform float minDot;
uniform float now;
uniform float dimAlpha;
uniform float focus;
out vec2 offset;
out float reach;
out vec4 tint;
out vec2 origin;
out float art;
void main() {
  float age = born > 0.0 ? clamp((now - born) / ${BIRTH_S}, 0.0, 1.0) : 1.0;
  float grow = age * age * (3.0 - 2.0 * age);
  float px = radius * view.x * mix(0.35, 1.0, grow);
  float shade = (dimmed > 0.5 ? dimAlpha : 1.0) * grow;
  if (float(gl_InstanceID) >= riderFrom) {
    float zoom = view.x / pixelRatio;
    float large = smoothstep(${SAMPLE_FROM_PX}.0, ${SAMPLE_TO_PX}.0, bubble * zoom);
    float share = min(1.0, pow(spread * zoom / ${SAMPLE_SPACING_PX}.0, 2.0));
    float kept = share > 0.0 ? clamp((share - seed) / (share * 0.35), 0.0, 1.0) : 0.0;
    shade *= max(riderAlpha, max(large * kept, dimmed < 0.5 ? focus : 0.0));
  }
  // A negative handover leaves the node to the 2D layer at any size, a positive one from there.
  if (color.a == 0.0 || shade <= 0.0 || handover < 0.0 || (handover > 0.0 && px >= handover * pixelRatio)) {
    gl_Position = HIDDEN;
    return;
  }
  reach = max(px, minDot);
  float thin = px / reach;
  vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;
  offset = corner * (reach + 1.0);
  gl_Position = onScreen(placeOf(slot) + offset);
  tint = vec4(color.rgb, color.a * shade * max(thin * thin, ${MIN_DOT_ALPHA}));
  float arrived = clamp((now - coverAt) / ${COVER_FADE_S}, 0.0, 1.0);
  art = cell >= 0.0 && reach >= ${COVER_FROM_PX} ? arrived : 0.0;
  origin = vec2(mod(cell, ${ATLAS_SIDE}.0), floor(cell / ${ATLAS_SIDE}.0));
}`;

const DISC_FRAGMENT = `#version 300 es
precision highp float;
in vec2 offset;
in float reach;
in vec4 tint;
in vec2 origin;
in float art;
uniform sampler2D atlas;
uniform float pixelRatio;
uniform float rim;
out vec4 pixel;
void main() {
  float far = length(offset);
  float cover = clamp(reach + 0.5 - far, 0.0, 1.0);
  if (cover <= 0.0) discard;
  vec3 rgb = tint.rgb;
  float alpha = tint.a;
  if (art > 0.0) {
    vec2 local = clamp(offset / reach * 0.5 + 0.5, 0.02, 0.98);
    vec3 picture = texture(atlas, (origin + local) / ${ATLAS_SIDE}.0).rgb;
    float ring = min(reach * 0.14, 2.0 * pixelRatio);
    picture = mix(picture, tint.rgb, smoothstep(reach - ring - 0.5, reach - ring + 0.5, far));
    rgb = mix(tint.rgb, picture, art);
  }
  alpha *= 1.0 + rim * smoothstep(reach - 2.0 * pixelRatio, reach - 0.5, far);
  alpha *= cover;
  pixel = vec4(rgb * alpha, alpha);
}`;

const LINK_FIELDS = 4;
const LINK_VERTEX = `${SHARED_VERTEX}
layout(location = 0) in vec4 color;
layout(location = 1) in float source;
layout(location = 2) in float target;
layout(location = 3) in float width;
uniform vec2 fade;
out float across;
out float halfWidth;
out vec4 tint;
void main() {
  vec2 a = placeOf(source);
  vec2 b = placeOf(target);
  vec2 along = b - a;
  float span = length(along);
  // A negative width marks a lit link: full strength at any length and zoom.
  float keep = width < 0.0 ? 1.0 : clamp(fade.x * view.x / max(span, 1e-6), fade.y, 1.0);
  if (float(gl_InstanceID) >= riderFrom && width >= 0.0) keep *= riderAlpha;
  if (keep * color.a < ${LINK_CULL_ALPHA} || span < 0.75) {
    gl_Position = HIDDEN;
    return;
  }
  halfWidth = abs(width) * pixelRatio * 0.5;
  across = (float(gl_VertexID / 2) * 2.0 - 1.0) * (halfWidth + 0.5);
  gl_Position = onScreen(mix(a, b, float(gl_VertexID % 2)) + vec2(-along.y, along.x) / span * across);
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
  pixel = vec4(mix(backdrop, tint.rgb, alpha), 1.0);
}`;

const luminance = ([r, g, b]: Rgba): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

type Uniforms = Record<string, number | readonly number[]>;

/** Quads drawn in one call. Each has a color, then one number per other attribute of its shader. */
class Quads {
  count = 0;
  private numbers = new Float32Array(0);
  private bytes = new Uint8Array(0);
  private stale = false;
  private readonly program: WebGLProgram;
  private readonly attributes: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    vertex: string,
    fragment: string,
    private readonly fields: number,
  ) {
    this.program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(this.program) ?? 'program failed to link');

    this.attributes = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.attributes);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let field = 0; field < fields; field += 1) {
      const [size, type] = field ? [1, gl.FLOAT] : [4, gl.UNSIGNED_BYTE];
      gl.enableVertexAttribArray(field);
      gl.vertexAttribPointer(field, size, type, !field, fields * 4, field * 4);
      gl.vertexAttribDivisor(field, 1);
    }
  }

  resize(count: number): void {
    this.count = count;
    this.numbers = new Float32Array(count * this.fields);
    this.bytes = new Uint8Array(this.numbers.buffer);
  }

  write(index: number, color: Rgba, alpha: number, ...values: number[]): void {
    // An index past the end is of a new graph, whose restyle is still to come.
    if (index >= this.count) return;
    const at = index * this.fields;
    // Loops, because `set` with a small array is slow and a restyle writes every node.
    for (let k = 0; k < values.length; k += 1) this.numbers[at + 1 + k] = values[k];
    for (let k = 0; k < 3; k += 1) this.bytes[at * 4 + k] = color[k];
    this.bytes[at * 4 + 3] = color[3] * alpha;
    this.stale = true;
  }

  draw(uniforms: Uniforms, count = this.count): void {
    if (!count) return;
    const { gl, program } = this;
    gl.useProgram(program);
    for (const [name, value] of Object.entries(uniforms)) {
      const values = [value].flat();
      gl[`uniform${values.length as 1 | 2 | 3 | 4}fv`](
        gl.getUniformLocation(program, name),
        values,
      );
    }
    gl.uniform1i(gl.getUniformLocation(program, 'positions'), 1);
    if (this.stale) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.numbers, gl.DYNAMIC_DRAW);
      this.stale = false;
    }
    gl.bindVertexArray(this.attributes);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
}

export class GlLayer {
  readonly covers: CoverCache<void>;
  readonly dots: Quads;
  readonly links: Quads;
  readonly backdrops: Quads;
  private places = new Float32Array(0);
  private coversStale = false;

  static create(
    host: HTMLElement,
    onContext: (layer: GlLayer | null) => void,
    onCover: (url: string) => void,
  ): GlLayer | null {
    const canvas = document.createElement('canvas');
    // It keeps its alpha: an opaque canvas is black until the first draw.
    const gl = canvas.getContext('webgl2', { depth: false, stencil: false, antialias: false });
    const build = () => {
      try {
        return gl && new GlLayer(canvas, gl, onCover);
      } catch {
        return null;
      }
    };
    const layer = build();
    if (!layer) return null;
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      canvas.hidden = true;
      onContext(null);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      const restored = build();
      canvas.hidden = !restored;
      onContext(restored);
    });
    canvas.className = 'tw:pointer-events-none tw:absolute tw:inset-0 tw:size-full';
    host.prepend(canvas);
    return layer;
  }

  private constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly gl: WebGL2RenderingContext,
    onCover: (url: string) => void,
  ) {
    this.dots = new Quads(gl, DISC_VERTEX, DISC_FRAGMENT, DISC_FIELDS);
    this.backdrops = new Quads(gl, DISC_VERTEX, DISC_FRAGMENT, DISC_FIELDS);
    this.links = new Quads(gl, LINK_VERTEX, LINK_FRAGMENT, LINK_FIELDS);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Each texture keeps a unit of its own: 0 the covers, 1 the positions.
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    const side = ATLAS_SIDE * COVER_PX;
    gl.texStorage2D(gl.TEXTURE_2D, COVER_LEVELS, gl.RGB565, side, side);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    const limits = { px: COVER_PX, room: ATLAS_SIDE ** 2, loadsAtOnce: COVER_LOADS };
    this.covers = new CoverCache(
      limits,
      (picture, cell) => this.writeCover(picture, cell),
      onCover,
    );
  }

  syncPositions(nodes: readonly RenderNode[]): void {
    const { gl } = this;
    const rows = Math.ceil(nodes.length / POSITIONS_W);
    const size = POSITIONS_W * rows * 2;
    if (this.places.length !== size) this.places = new Float32Array(size);
    nodes.forEach((node, i) => {
      this.places[i * 2] = node.x!;
      this.places[i * 2 + 1] = node.y!;
    });
    const { TEXTURE_2D, RG32F, RG, FLOAT } = gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(TEXTURE_2D, 0, RG32F, POSITIONS_W, rows, 0, RG, FLOAT, this.places);
  }

  draw(
    fading: Fading,
    { t, pixelRatio, surface }: Pick<Camera, 't' | 'pixelRatio' | 'surface'>,
    scene: Pick<Scene, 'bubbles' | 'coreCount' | 'coreLinkCount'>,
    palette: GraphPalette,
  ): void {
    const { gl, canvas, dots, links, backdrops } = this;
    const { width, height } = surface;
    this.covers.nextFrame();
    if (canvas.width !== width || canvas.height !== height)
      Object.assign(canvas, { width, height });
    if (this.coversStale) {
      gl.activeTexture(gl.TEXTURE0);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.coversStale = false;
    }
    const background = colorRgba(palette.background);
    const [red, green, blue] = background.map((channel) => channel / 255);
    gl.viewport(0, 0, width, height);
    gl.clearColor(red, green, blue, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const view = [t.k, t.x, t.y].map((part) => part * pixelRatio);
    const shared = { ...fading, view, pixelRatio, size: [width, height] };
    gl.blendEquation(gl.FUNC_ADD);
    const flat = { minDot: 0, rim: BACKDROP_RIM, dimAlpha: 1, riderFrom: backdrops.count };
    backdrops.draw({ ...shared, ...flat });

    // Links are premixed with the backdrop, so MIN or MAX blending keeps crossings from piling up.
    const lighter = luminance(colorRgba(palette.link)) >= luminance(background);
    gl.blendEquation(lighter ? gl.MAX : gl.MIN);
    const floor = Math.min(1, Math.max(LINK_FADE_FLOOR, LINK_FADE_FROM / links.count));
    const lines = { fade: [LINK_FADE_LENGTH, floor], backdrop: [red, green, blue] };
    const inBubbles = fading.riderAlpha > 0 || fading.focus > 0;
    links.draw(
      { ...shared, ...lines, riderFrom: scene.coreLinkCount },
      inBubbles ? links.count : scene.coreLinkCount,
    );

    gl.blendEquation(gl.FUNC_ADD);
    const sampled = scene.bubbles.some((hub) => hub.discRadius! * t.k > SAMPLE_FROM_PX);
    dots.draw(
      { ...shared, minDot: MIN_DOT_PX * pixelRatio, rim: 0, riderFrom: scene.coreCount },
      inBubbles || sampled ? dots.count : scene.coreCount,
    );
  }

  destroy(): void {
    this.covers.close();
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private writeCover(picture: ImageBitmap, cell: number): void {
    const { gl } = this;
    const [left, top] = [(cell % ATLAS_SIDE) * COVER_PX, Math.floor(cell / ATLAS_SIDE) * COVER_PX];
    const { TEXTURE_2D, RGB, UNSIGNED_SHORT_5_6_5 } = gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.texSubImage2D(TEXTURE_2D, 0, left, top, RGB, UNSIGNED_SHORT_5_6_5, picture);
    picture.close();
    this.coversStale = true;
  }
}
