import { CoverCache } from './covers';
import { CHIP_PX } from './edge-chips';
import { LabelGrid } from './label-grid';
import { COVER_FROM_PX } from './gl-layer';
import { paintRoute } from './route-paint';
import type { RenderNode } from './render-data';
import { LABEL_MIN_SCREEN_RADIUS } from './node-style';
import { overlaps, type Bounds, type Camera } from './camera';
import {
  paintNode,
  SPRITE_PX,
  fillCircle,
  paintLabel,
  labelHalfPx,
  LABEL_GAP_PX,
  LABEL_LINE_PX,
} from './node-paint';
import {
  FLAG_DIM,
  FLAG_NEAR,
  NEAR_ORDER,
  type Scene,
  type Fading,
  CLOSE_UP_PX,
  FLAG_SPECIAL,
  BACKDROP_ALPHA,
  BUBBLE_BACKDROP_PAD,
  type SceneSource,
} from './scene';

const LABEL_REACH_PX = 120;
const MAX_LABELS = 360;
const SPRITE_LIMITS = { px: SPRITE_PX, room: 700, loadsAtOnce: 12 };
const COVER_SCAN_FRAMES = 6;

type Frame = Fading & { scale: number; pixelRatio: number; view: Bounds };

/** The 2D canvas on top: labels, sharp covers and marks, or the whole map where WebGL is missing. */
export class DetailLayer {
  readonly sprites: CoverCache<CanvasPattern>;
  private readonly ctx: CanvasRenderingContext2D;
  private frame!: Frame;
  private stamp = 0;
  private painted = new Uint32Array(0);
  private scanning = false;
  private readonly labels: number[] = [];
  private readonly grid = new LabelGrid();
  // Bubbles in view whose smaller contents are drawn but not yet marked on the grid.
  private readonly unmarked = new Set<number>();

  constructor(
    private readonly camera: Camera,
    private readonly scene: Scene,
    private readonly source: SceneSource,
    onCover: (url: string) => void,
  ) {
    this.ctx = camera.context;
    const toPattern = (picture: ImageBitmap) => {
      const pattern = this.ctx.createPattern(picture, 'no-repeat')!;
      picture.close();
      return pattern;
    };
    this.sprites = new CoverCache(SPRITE_LIMITS, toPattern, onCover);
  }

  draw(fading: Fading, scanCovers: boolean): void {
    const { ctx, camera, scene, labels, unmarked } = this;
    const { live, focus, gl } = this.source;
    const { nodes, coreCount, riderStart, radii } = scene;
    const { t, pixelRatio, bounds: view, surface } = camera;
    const scale = t.k;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, surface.width, surface.height);
    ctx.scale(pixelRatio, pixelRatio);
    ctx.translate(t.x, t.y);
    ctx.scale(scale, scale);
    this.frame = { ...fading, scale, pixelRatio, view };
    this.stamp += 1;
    this.scanning = scanCovers || this.stamp % COVER_SCAN_FRAMES === 0;
    if (this.painted.length < nodes.length) this.painted = new Uint32Array(nodes.length);
    this.sprites.nextFrame();
    labels.length = 0;
    unmarked.clear();
    this.grid.reset({
      left: view.left * scale,
      top: view.top * scale,
      right: view.right * scale,
      bottom: view.bottom * scale,
    });
    if (!gl) this.drawPlain();
    this.drawRoutes();

    const smallest = gl ? (this.scanning ? COVER_FROM_PX / pixelRatio : CLOSE_UP_PX) / scale : 0;
    for (let c = 0; c < coreCount; c += 1) {
      const { x, y, discRadius } = nodes[c];
      if (!overlaps(view, x!, y!, (discRadius || radii[c]) + LABEL_REACH_PX / scale)) continue;
      this.drawNode(c);
      if (!fading.riderAlpha) continue;
      const [first, end] = [riderStart[c], riderStart[c + 1]];
      if (gl && radii[first] * scale * pixelRatio >= COVER_FROM_PX) unmarked.add(c);
      for (let i = first; i < end && radii[i] >= smallest; i += 1) this.drawNode(i);
    }
    for (const uri of [focus.hot, focus.hover, live.expandingUri, ...live.marked])
      this.drawNode(scene.indexOf(uri));
    for (const i of scene.near) this.drawNode(i);
    this.drawLabels();
  }

  /** Whether a box, in zoomed graph pixels, covers a node drawn this frame, dimmed ones included. */
  covers(box: Bounds, except?: number): boolean {
    const { nodes, radii, riderStart } = this.scene;
    const { scale, view, pixelRatio } = this.frame;
    // Bubble contents below the detail size are marked only where a label or chip wants to go.
    for (const c of this.unmarked) {
      const { x, y, discRadius } = nodes[c];
      if (!overlaps(box, x! * scale, y! * scale, (discRadius || radii[c]) * scale)) continue;
      this.unmarked.delete(c);
      for (let i = riderStart[c]; i < riderStart[c + 1]; i += 1) {
        if (radii[i] * scale * pixelRatio < COVER_FROM_PX) break;
        if (overlaps(view, nodes[i].x!, nodes[i].y!, radii[i])) this.markOnGrid(i);
      }
    }
    return this.grid.hasNode(box, except);
  }

  private markOnGrid(i: number): void {
    const { scale } = this.frame;
    const { x, y } = this.scene.nodes[i];
    this.grid.markNode(x! * scale, y! * scale, this.scene.radii[i] * scale, i);
  }

  private drawRoutes(): void {
    const { palette, highlight } = this.source.live;
    for (const { type, uris, glow } of highlight.routes) {
      const route = uris.map((uri) => this.scene.nodeOf(uri));
      const color = type === 'user' ? palette.color.user : palette.sharedPath;
      paintRoute(this.ctx, this.frame.scale, route, color, type, glow);
    }
  }

  private drawPlain(): void {
    const { ctx, scene } = this;
    const { scale, riderAlpha } = this.frame;
    ctx.globalAlpha = BACKDROP_ALPHA;
    for (const { x, y, tint, discRadius } of this.source.live.colorByCluster ? scene.bubbles : [])
      if (tint) fillCircle(ctx, x!, y!, discRadius! + BUBBLE_BACKDROP_PAD, tint);
    ctx.globalAlpha = 1;

    const strokes = new Map<string, { path: Path2D; width: number; lit: boolean }>();
    for (const link of riderAlpha > 0 ? scene.links : scene.links.slice(0, scene.coreLinkCount)) {
      const { color, width, lit } = scene.linkLook(link);
      let stroke = strokes.get(color);
      if (!stroke) strokes.set(color, (stroke = { path: new Path2D(), width, lit }));
      stroke.path.moveTo(link.source.x!, link.source.y!);
      stroke.path.lineTo(link.target.x!, link.target.y!);
    }
    // The lit links go on top.
    const inOrder = [...strokes].sort(([, a], [, b]) => Number(a.lit) - Number(b.lit));
    for (const [color, { path, width }] of inOrder) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width / scale;
      ctx.stroke(path);
    }
  }

  private drawNode(i: number): void {
    if (i < 0 || this.painted[i] === this.stamp) return;
    this.painted[i] = this.stamp;
    const { scene, frame } = this;
    const { gl, live } = this.source;
    const { scale, view, pixelRatio, now, dimAlpha } = frame;
    const node = scene.nodes[i];
    const flags = scene.flags[i];
    const r = scene.radii[i];
    const px = r * scale;
    // A label hangs below its node, so one past the bottom edge has nothing left to show.
    if (!overlaps(view, node.x!, node.y!, r + LABEL_REACH_PX / scale)) return;
    if (node.y! - r > view.bottom) return;
    const inView = overlaps(view, node.x!, node.y!, r);
    const pictured = px * pixelRatio >= COVER_FROM_PX;
    if (inView && pictured) {
      this.markOnGrid(i);
      if (this.scanning) this.wantCover(node);
    }
    const special = (flags & FLAG_SPECIAL) !== 0;
    const lit = special || (flags & FLAG_NEAR) !== 0;
    if (gl && !lit && px < CLOSE_UP_PX) return;
    if (lit || px >= LABEL_MIN_SCREEN_RADIUS) this.labels.push(i);
    if (!inView) return;

    const handover = scene.handover(i);
    const base = !gl || handover < 0 || (handover > 0 && px >= handover);
    // Up close the atlas thumbnail turns soft, so a full-size cover goes on top.
    const sharp = base || scene.covered[i] > 0;
    const closeUp = gl ? px >= CLOSE_UP_PX && sharp : pictured;
    const pinned = !node.hub && live.pins[node.uri] !== undefined;
    const expanding = live.expandingUri === node.uri;
    // A profile drawn as large as its edge pin wears the pin's rim.
    const large = node.type === 'user' && px * 2 >= CHIP_PX;
    const group = large ? live.groups.get(node.uri) : undefined;
    if (!base && !special && !closeUp && !pinned && !expanding && !group) return;
    const url = closeUp ? live.images.get(node.uri) : undefined;
    paintNode(this.ctx, node, r, scale, {
      flags,
      color: scene.colorOf(node),
      palette: live.palette,
      profileRim: group && live.palette.group[group],
      expandable: live.canExpand(node),
      expanding,
      pinned,
      dimAlpha,
      base,
      cover: url ? this.sprites.use(url) : undefined,
      now,
    });
  }

  private wantCover({ uri }: RenderNode): void {
    const { gl, live } = this.source;
    const url = live.images.get(uri);
    if (url) gl?.covers.use(url);
    else live.onWantArtwork(uri);
  }

  // Off labels, and off nodes unless special; a stable rank keeps the same winners each frame.
  private drawLabels(): void {
    const { ctx, labels, grid } = this;
    const { nodes, flags, radii } = this.scene;
    const { scale, dimAlpha, focus } = this.frame;
    const rank = (i: number) =>
      (flags[i] & FLAG_SPECIAL ? 1e6 : flags[i] & FLAG_NEAR ? 5e5 - NEAR_ORDER[nodes[i].type] : 0) +
      radii[i];
    labels.sort((a, b) => rank(b) - rank(a) || nodes[a].seed - nodes[b].seed);
    let painted = 0;
    for (const i of labels) {
      const node = nodes[i];
      const half = labelHalfPx(node);
      const x = node.x! * scale;
      const top = (node.y! + radii[i]) * scale + LABEL_GAP_PX;
      const box = { left: x - half, top, right: x + half, bottom: top + LABEL_LINE_PX };
      const special = (flags[i] & FLAG_SPECIAL) !== 0;
      if (!special && (grid.hasLabel(box) || (!node.discRadius && this.covers(box, i)))) continue;
      grid.claim(box);
      const onlyNear = (flags[i] & FLAG_NEAR) !== 0 && radii[i] * scale < LABEL_MIN_SCREEN_RADIUS;
      ctx.globalAlpha = flags[i] & FLAG_DIM ? dimAlpha : onlyNear ? focus : 1;
      paintLabel(ctx, node, radii[i], scale, this.source.live.palette);
      painted += 1;
      if (painted >= MAX_LABELS) break;
    }
    ctx.globalAlpha = 1;
  }
}
