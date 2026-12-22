import type { RenderNode } from './render-data';

// In graph units: a smaller move is not worth an animation.
const GLIDE_FROM = 0.5;
const GLIDE_MS = 420;

type Motion = {
  nodes: readonly RenderNode[];
  from: Float64Array;
  to: Float64Array;
  start: number;
};

export const nodePositions = (nodes: readonly RenderNode[]): Float64Array => {
  const at = new Float64Array(nodes.length * 2);
  nodes.forEach((node, i) => {
    at[i * 2] = node.x!;
    at[i * 2 + 1] = node.y!;
  });
  return at;
};

/** Eases nodes from where they were to where a layout put them. */
export class Glide {
  private motion: Motion | null = null;

  begin(nodes: readonly RenderNode[], from: Float64Array): void {
    const to = nodePositions(nodes);
    if (from.some((place, i) => Math.abs(place - to[i]) > GLIDE_FROM))
      this.motion = { nodes, from, to, start: performance.now() };
  }

  /** True when it moved the nodes. */
  step(): boolean {
    const { motion } = this;
    if (!motion) return false;
    this.place((performance.now() - motion.start) / GLIDE_MS);
    return true;
  }

  end(): void {
    if (this.motion) this.place(1);
  }

  private place(progress: number): void {
    const { nodes, from, to } = this.motion!;
    const left = Math.max(0, 1 - progress) ** 3;
    nodes.forEach((node, i) => {
      node.x = to[i * 2] + (from[i * 2] - to[i * 2]) * left;
      node.y = to[i * 2 + 1] + (from[i * 2 + 1] - to[i * 2 + 1]) * left;
    });
    if (!left) this.motion = null;
  }
}
