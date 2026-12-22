export type PhysicsParams = {
  repulsion: number;
  linkLength: number;
  gravity: number;
  spacing: number;
};

type Knob = { min: number; max: number; step: number; default: number };

export const PHYSICS: Record<keyof PhysicsParams, Knob> = {
  repulsion: { min: 20, max: 400, step: 5, default: 140 },
  linkLength: { min: 0.4, max: 2.5, step: 0.05, default: 1 },
  gravity: { min: 0, max: 0.3, step: 0.005, default: 0.055 },
  spacing: { min: 0, max: 20, step: 1, default: 4 },
};

export const PHYSICS_DEFAULTS = Object.fromEntries(
  Object.entries(PHYSICS).map(([key, knob]) => [key, knob.default]),
) as PhysicsParams;
