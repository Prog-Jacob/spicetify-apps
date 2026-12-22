import { EDGE_TYPE } from '../constants';
import type { GlLayer } from './gl-layer';
import { clusterColor } from './node-style';
import type { NodeType } from '../types/graph';
import { pushTo, colorRgba } from '@shared/lib';
import type { DetailLayer } from './detail-layer';
import type { Focus, LiveProps } from './live-props';
import type { RenderNode, RenderLink } from './render-data';

export const FLAG_DIM = 1;
export const FLAG_ACTIVE = 2;
export const FLAG_MARKED = 4;
export const FLAG_HOVER = 8;
export const FLAG_SPECIAL = FLAG_ACTIVE | FLAG_MARKED | FLAG_HOVER;
export const FLAG_NEAR = 16;
const NEAR_MAX = 240;
export const NEAR_ORDER: Record<NodeType, number> = {
  user: 0,
  playlist: 1,
  artist: 2,
  album: 2,
  track: 3,
};
const PLACEHOLDER_FROM_PX = 14;
// From this size a node wears a sharp cover and may wear a label.
export const CLOSE_UP_PX = 12;
// The GPU layer hands a node over a hair late rather than early, or it would vanish for a frame.
const HANDOVER_SLACK = 1.001;
const LINK_ALPHA = 0.64;
const CROSS_LINK_ALPHA = 0.3;
const LIT_LINK_ALPHA = 0.85;
export const BACKDROP_ALPHA = 0.13;
export const BUBBLE_BACKDROP_PAD = 5;

export type SceneSource = {
  readonly live: LiveProps;
  readonly focus: Focus;
  readonly gl: GlLayer | null;
  readonly detail: Pick<DetailLayer, 'sprites'>;
};

/** What fades on the whole map: bubble contents, dimmed nodes, and what the focus links to. */
export type Fading = { riderAlpha: number; dimAlpha: number; focus: number; now: number };

/** What the layers draw: nodes in drawing order, bubble contents after the rest, and their looks. */
export class Scene {
  nodes: RenderNode[] = [];
  links: RenderLink[] = [];
  bubbles: RenderNode[] = [];
  coreCount = 0;
  coreLinkCount = 0;
  /** Where the contents of each core node's bubble start, largest first. */
  riderStart: number[] = [0];
  radii = new Float32Array(0);
  flags = new Uint8Array(0);
  /** Whether the GPU layer has the cover of a node. */
  covered = new Uint8Array(0);
  /** What the focus links to, drawn at any zoom. */
  near: number[] = [];
  private byCover: Map<string, number[]> | null = null;
  private litHot: string | null = null;
  private readonly tints = new Map<string, string>();

  constructor(
    private readonly source: SceneSource,
    private readonly byUri: ReadonlyMap<string, RenderNode>,
  ) {}

  arrange(core: RenderNode[], riders: RenderNode[], links: RenderLink[]): void {
    const contents = new Map<RenderNode, RenderNode[]>();
    for (const rider of riders) pushTo(contents, rider.hub!, rider);
    this.nodes = core.slice();
    this.riderStart = core.map((hub) => {
      const start = this.nodes.length;
      for (const rider of contents.get(hub) ?? []) this.nodes.push(rider);
      return start;
    });
    this.riderStart.push(this.nodes.length);
    this.nodes.forEach((node, i) => {
      node.drawIndex = i;
      node.tint = undefined;
    });
    this.bubbles = core.filter((node) => node.discRadius);
    // A bubble keeps the color it was first given, whatever the filters do to the rest.
    for (const { uri } of this.bubbles)
      if (!this.tints.has(uri)) this.tints.set(uri, clusterColor(this.tints.size));
    for (const bubble of this.bubbles) bubble.tint = this.tints.get(bubble.uri);
    const inBubble = ({ source, target }: RenderLink) => Boolean(source.hub || target.hub);
    const between = links.filter((link) => !inBubble(link));
    this.links = between.concat(links.filter(inBubble));
    this.coreCount = core.length;
    this.coreLinkCount = between.length;
    this.radii = Float32Array.from(this.nodes, (node) => node.radius);
    this.flags = new Uint8Array(this.nodes.length);
    this.covered = new Uint8Array(this.nodes.length);
    this.byCover = null;
  }

  indexOf(uri: string | null): number {
    const node = uri ? this.byUri.get(uri) : undefined;
    const i = node?.drawIndex;
    return i !== undefined && this.nodes[i] === node ? i : -1;
  }

  /** The node of `uri`, if the filters show it. */
  nodeOf(uri: string | null): RenderNode | undefined {
    return this.nodes[this.indexOf(uri)];
  }

  colorOf(node: RenderNode): string {
    const { live } = this.source;
    const tint = live.colorByCluster && node.type === 'track' && (node.hub?.tint ?? node.tint);
    return tint || live.nodeColor(node);
  }

  /** Screen radius from which the 2D layer draws a node: 0 never, -1 always. */
  handover(i: number): number {
    if (this.covered[i]) {
      if (!(this.flags[i] & FLAG_DIM)) return 0;
      // A dimmed cover drawn by both layers would show twice as strong.
      const { live, detail } = this.source;
      return detail.sprites.peek(live.images.get(this.nodes[i].uri)) ? CLOSE_UP_PX : 0;
    }
    if (this.flags[i] & FLAG_SPECIAL) return -1;
    return this.nodes[i].type === 'track' ? 0 : PLACEHOLDER_FROM_PX;
  }

  linkLook({ source, target, type }: RenderLink): { color: string; width: number; lit: boolean } {
    const { focus, live } = this.source;
    const { palette } = live;
    if (focus.hot !== null && (source.uri === focus.hot || target.uri === focus.hot))
      return { color: palette.accent, width: 1.4, lit: true };
    if (type === EDGE_TYPE.COLLABORATED)
      return { color: palette.color.artist, width: 1.5, lit: false };
    return { color: palette.link, width: 0.85, lit: false };
  }

  restyle(): void {
    const { nodes, links, bubbles } = this;
    const { live, gl } = this.source;
    gl?.dots.resize(nodes.length);
    gl?.links.resize(links.length);
    gl?.backdrops.resize(bubbles.length);
    this.litHot = this.source.focus.hot;
    this.findLit();
    for (let i = 0; i < nodes.length; i += 1) this.styleNode(i, this.flagsOf(nodes[i]));
    for (let k = 0; k < links.length; k += 1) this.styleLink(k);
    bubbles.forEach((hub, k) => {
      const color = colorRgba(hub.tint ?? live.palette.link);
      const radius = hub.discRadius! + BUBBLE_BACKDROP_PAD;
      gl?.backdrops.write(
        k,
        color,
        live.colorByCluster ? BACKDROP_ALPHA : 0,
        hub.drawIndex!,
        radius,
        0,
        -1,
      );
    });
  }

  restyleFlags(): void {
    this.findLit();
    this.nodes.forEach((node, i) => {
      const flags = this.flagsOf(node);
      if (flags !== this.flags[i]) this.styleNode(i, flags);
    });
    this.relight();
  }

  restyleNodes(uris: readonly (string | null)[]): void {
    // A focus that lets go keeps dimming while it fades, so only its hot node changes.
    for (const i of [...uris, this.litHot].map((uri) => this.indexOf(uri)))
      if (i >= 0) this.styleNode(i, this.flagsOf(this.nodes[i]));
    this.relight();
  }

  artworkFound(uris: readonly string[]): void {
    for (const uri of uris) {
      const i = this.indexOf(uri);
      if (i < 0) continue;
      const cover = this.source.live.images.get(uri);
      if (cover && this.byCover) pushTo(this.byCover, cover, i);
      this.styleNode(i, this.flags[i]);
    }
  }

  coverChanged(url: string): void {
    this.byCover ??= this.indexCovers();
    for (const i of this.byCover.get(url) ?? []) this.styleNode(i, this.flags[i]);
  }

  private indexCovers(): Map<string, number[]> {
    const index = new Map<string, number[]>();
    this.nodes.forEach(({ uri }, i) => {
      const cover = this.source.live.images.get(uri);
      if (cover) pushTo(index, cover, i);
    });
    return index;
  }

  private findLit(): void {
    const order = (i: number) => NEAR_ORDER[this.nodes[i].type];
    this.near = Array.from(this.source.focus.near ?? [], (uri) => this.indexOf(uri))
      .filter((i) => i >= 0)
      .sort((a, b) => order(a) - order(b))
      .slice(0, NEAR_MAX);
  }

  private flagsOf({ uri }: RenderNode): number {
    const { live, focus } = this.source;
    const marked = live.marked.has(uri) ? FLAG_MARKED : 0;
    if (uri === focus.hot) return marked | FLAG_ACTIVE;
    if (uri === focus.hover) return marked | FLAG_HOVER;
    if (focus.uri === null) return marked;
    const lit = focus.near!.has(uri) || live.highlight.lit.has(uri);
    if (lit) return marked | FLAG_NEAR;
    return marked || FLAG_DIM;
  }

  private styleNode(i: number, flags: number): void {
    const { live, gl } = this.source;
    const node = this.nodes[i];
    const cover = gl?.covers.peek(live.images.get(node.uri));
    this.flags[i] = flags;
    this.covered[i] = cover ? 1 : 0;
    const bubble = node.hub?.discRadius ?? 0;
    gl?.dots.write(
      i,
      colorRgba(this.colorOf(node)),
      1,
      i,
      this.radii[i],
      this.handover(i) * HANDOVER_SLACK,
      cover?.cell ?? -1,
      node.born ?? 0,
      flags & FLAG_DIM,
      bubble,
      bubble * Math.sqrt(Math.PI / (node.hub?.riderCount || 1)),
      node.seed,
      cover?.at ?? 0,
    );
  }

  private relight(): void {
    const { hot } = this.source.focus;
    const before = this.litHot;
    if (hot === before) return;
    this.litHot = hot;
    const changed = ({ uri }: RenderNode) => uri === hot || uri === before;
    this.links.forEach(({ source, target }, k) => {
      if (changed(source) || changed(target)) this.styleLink(k);
    });
  }

  private styleLink(k: number): void {
    const link = this.links[k];
    const { source, target } = link;
    const { color, width, lit } = this.linkLook(link);
    const within = source.hub === target || target.hub === source;
    const alpha = lit ? LIT_LINK_ALPHA : within ? LINK_ALPHA : LINK_ALPHA * CROSS_LINK_ALPHA;
    // A negative width marks a lit link.
    const look = lit ? -width : width;
    this.source.gl?.links.write(
      k,
      colorRgba(color),
      alpha,
      source.drawIndex!,
      target.drawIndex!,
      look,
    );
  }
}
