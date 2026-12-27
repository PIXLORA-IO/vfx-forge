import { createCanvas, drawCircle, drawLine, setPixel } from './draw';
import { frameTime } from './effects/util';
import { clamp, easeOutCubic, smoothstep } from './math';
import { createRng, mixSeed } from './rng';
import type { PixelGrid, RGBA } from '../types';

const TAU = Math.PI * 2;
/** RNG salt for the particle lot, so it never collides with seed mixing elsewhere. */
const PARTICLE_SALT = 0x7ea1;
/** Fraction of the animation over which births can be staggered. */
const STAGGER_SPAN = 0.45;
/** Fraction of the animation a full-length streak trails behind its particle. */
const TRAIL_SPAN = 0.35;
/** How much particle size can shrink at jitter = 1. */
const SIZE_JITTER_SHARE = 0.35;
/** Core flash fades out between these two frame times. */
const CORE_FADE_START = 0.15;
const CORE_FADE_END = 0.9;
/** Share of the color-tier depth that comes from age vs. distance travelled. */
const DEPTH_AGE_SHARE = 0.55;
const DEPTH_DISTANCE_SHARE = 0.45;
/** Distance (as a canvas fraction) at which a particle reaches the coolest tier. */
const DEPTH_DISTANCE_SCALE = 0.75;
const PARAM_DECIMALS = 10000;

/**
 * Parameters of the trained procedural particle-emitter model. Every value
 * is normalized so one model renders at any canvas size and frame count.
 */
export interface TrainedEffectParams {
  /** Number of emitted particles (1-48). */
  count: number;
  /** Emitter origin as a canvas fraction (0-1). */
  originX: number;
  originY: number;
  /** Base emission direction in turns: 0 right, 0.25 down, 0.5 left, 0.75 up. */
  aim: number;
  /** Emission cone as a fraction of a full circle (0-1; 1 sprays everywhere). */
  spread: number;
  /** Travel distance at full lifetime as a canvas fraction (0-1.4). */
  speed: number;
  /** Starting distance from the origin as a canvas fraction (0-0.6). */
  innerRadius: number;
  /** Blends linear motion (0) toward ease-out motion (1). */
  ease: number;
  /** Linear drift over the particle lifetime as a canvas fraction (-1-1). */
  driftX: number;
  driftY: number;
  /** Angular bend over the particle lifetime in turns (-1-1), for arcs and swirls. */
  bend: number;
  /** Particle radius at birth as a canvas fraction (0.01-0.4). */
  sizeStart: number;
  /** Particle radius at death as a canvas fraction (0-0.4). */
  sizeEnd: number;
  /** Radius of the central flash at t = 0 as a canvas fraction (0-0.5). */
  core: number;
  /** Trail length behind each particle relative to its travel (0-1). */
  streak: number;
  /** Per-particle variation of distance and size (0-1). */
  jitter: number;
  /** Window over which particle births are staggered (0-0.8). */
  stagger: number;
  /** Particle lifetime as a fraction of the animation (0.2-2; above 1 keeps particles alive past the last frame). */
  life: number;
}

export interface TrainedParamSpec {
  key: keyof TrainedEffectParams;
  min: number;
  max: number;
  /** Optimizer step at epoch 1, in parameter units (integer counts use whole particles). */
  step: number;
  integer?: boolean;
  /** Wrap around 1 instead of clamping (turn-based aim). */
  wrap?: boolean;
}

/** Bounds and optimizer step sizes for every trained parameter, in a fixed order. */
export const TRAINED_PARAM_SPECS: readonly TrainedParamSpec[] = Object.freeze([
  { key: 'count', min: 1, max: 48, step: 4, integer: true },
  { key: 'originX', min: 0, max: 1, step: 0.12 },
  { key: 'originY', min: 0, max: 1, step: 0.12 },
  { key: 'aim', min: 0, max: 1, step: 0.12, wrap: true },
  { key: 'spread', min: 0, max: 1, step: 0.12 },
  { key: 'speed', min: 0, max: 1.4, step: 0.12 },
  { key: 'innerRadius', min: 0, max: 0.6, step: 0.08 },
  { key: 'ease', min: 0, max: 1, step: 0.15 },
  { key: 'driftX', min: -1, max: 1, step: 0.1 },
  { key: 'driftY', min: -1, max: 1, step: 0.1 },
  { key: 'bend', min: -1, max: 1, step: 0.15 },
  { key: 'sizeStart', min: 0.01, max: 0.4, step: 0.05 },
  { key: 'sizeEnd', min: 0, max: 0.4, step: 0.05 },
  { key: 'core', min: 0, max: 0.5, step: 0.06 },
  { key: 'streak', min: 0, max: 1, step: 0.15 },
  { key: 'jitter', min: 0, max: 1, step: 0.15 },
  { key: 'stagger', min: 0, max: 0.8, step: 0.12 },
  { key: 'life', min: 0.2, max: 2, step: 0.12 },
]);

/** Clamps (or wraps for `aim`, rounds for `count`) one parameter into its valid range. */
export function normalizeParamValue(spec: TrainedParamSpec, value: number): number {
  if (spec.wrap) return value - Math.floor(value);
  const clamped = clamp(value, spec.min, spec.max);
  return spec.integer ? Math.round(clamped) : clamped;
}

/** Returns a copy of the params with every value clamped into range and rounded to 4 decimals. */
export function roundTrainedParams(params: TrainedEffectParams): TrainedEffectParams {
  const output = {} as TrainedEffectParams;
  for (const spec of TRAINED_PARAM_SPECS) {
    const normalized = normalizeParamValue(spec, params[spec.key]);
    output[spec.key] = spec.integer
      ? normalized
      : Math.round(normalized * PARAM_DECIMALS) / PARAM_DECIMALS;
  }
  return output;
}

export interface TrainedRenderContext {
  /** Square canvas edge in pixels. */
  size: number;
  frames: number;
  seed: number;
  /** Hot-to-cool ramp, at least one color (the learner always supplies two or more). */
  ramp: readonly RGBA[];
}

/**
 * Deterministic renderer for the trained particle-emitter family. Each
 * particle consumes the same four RNG draws in order, so raising `count`
 * keeps existing particles stable — which makes the parameter landscape
 * kind to coordinate descent. Colors cool from the ramp's hot end toward its
 * cool end with particle age and distance from the emitter.
 */
export function renderTrainedFrames(
  params: TrainedEffectParams,
  ctx: TrainedRenderContext,
): PixelGrid[] {
  const { size, frames, seed, ramp } = ctx;
  const colors = ramp.length > 0 ? ramp : [];
  const lastTier = Math.max(0, colors.length - 1);
  const ox = params.originX * size;
  const oy = params.originY * size;
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (params.core > 0 && colors.length > 0) {
      const coreRadius = params.core * size * (1 - smoothstep(CORE_FADE_START, CORE_FADE_END, t));
      if (coreRadius >= 0.5) drawCircle(canvas, ox, oy, coreRadius, colors[0] as RGBA);
    }

    if (colors.length === 0) {
      out.push(canvas);
      continue;
    }
    const rng = createRng(mixSeed(seed, PARTICLE_SALT));
    for (let i = 0; i < params.count; i += 1) {
      const birthRoll = rng.next();
      const angleRoll = rng.next();
      const distanceRoll = rng.next();
      const sizeRoll = rng.next();

      const birth = params.stagger * STAGGER_SPAN * birthRoll;
      const local = params.life > 0 ? (t - birth) / params.life : 2;
      if (local < 0 || local >= 1) continue;

      const angle = (params.aim + (angleRoll - 0.5) * params.spread) * TAU;
      const distanceFactor = 1 - params.jitter * distanceRoll;
      const sizeFactor = 1 - SIZE_JITTER_SHARE * params.jitter * sizeRoll;
      const position = (l: number): [number, number] => {
        const angleAt = angle + params.bend * l * TAU;
        const eased = l + (easeOutCubic(l) - l) * params.ease;
        const travel = (params.innerRadius + params.speed * eased * distanceFactor) * size;
        return [
          ox + Math.cos(angleAt) * travel + params.driftX * size * l,
          oy + Math.sin(angleAt) * travel + params.driftY * size * l,
        ];
      };

      const [hx, hy] = position(local);
      const radius =
        Math.max(0, params.sizeStart + (params.sizeEnd - params.sizeStart) * local) *
        size *
        sizeFactor;
      const away = clamp(Math.hypot(hx - ox, hy - oy) / (size * DEPTH_DISTANCE_SCALE), 0, 1);
      const depth = clamp(DEPTH_AGE_SHARE * local + DEPTH_DISTANCE_SHARE * away, 0, 1);
      const tier = Math.min(lastTier, Math.floor(depth * colors.length));
      const trailTier = Math.min(lastTier, tier + 1);

      if (params.streak > 0) {
        const [tx, ty] = position(Math.max(0, local - params.streak * TRAIL_SPAN));
        if (Math.round(tx) !== Math.round(hx) || Math.round(ty) !== Math.round(hy)) {
          drawLine(canvas, tx, ty, hx, hy, colors[trailTier] as RGBA);
        }
      }
      if (radius >= 0.5) {
        drawCircle(canvas, hx, hy, radius, colors[tier] as RGBA);
      } else {
        setPixel(canvas, Math.floor(hx), Math.floor(hy), colors[tier] as RGBA);
      }
    }

    out.push(canvas);
  }

  return out;
}
