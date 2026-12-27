import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { FIRE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { FacingDirection, PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

interface Spark {
  forward: number;
  slope: number;
  wobble: number;
  birth: number;
  life: number;
  phase: number;
}

const FACING_VECTORS: Record<FacingDirection, readonly [number, number]> = {
  right: [1, 0],
  left: [-1, 0],
  up: [0, -1],
  down: [0, 1],
};

/**
 * Directional flame breath: a white-hot mouth flares and blasts a widening
 * cone of fire along the facing axis. The cone flickers with turbulence,
 * cools from yellow near the mouth to dark red at the ragged tip, throws
 * sparks, then recedes and dithers away from the far end inward.
 */
export function renderFlameBreath(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed, facing } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0xfb4e));
  const [dx, dy] = FACING_VECTORS[facing];
  const cx = size / 2;
  const cy = size / 2;
  const originU = -size * 0.28;
  const maxLength = size * rng.range(0.72, 0.78);
  const maxHalf = size * rng.range(0.3, 0.34);
  const phase = rng.range(0, Math.PI * 2);
  const swayPhase = rng.range(0, Math.PI * 2);
  const bodySeed = mixSeed(seed, 0xb0fb);
  const dissolveSeed = mixSeed(seed, 0xd1fb);

  const sparkCount = Math.max(2, Math.min(5, Math.round(size / 9)));
  const sparks: Spark[] = [];
  for (let i = 0; i < sparkCount; i += 1) {
    sparks.push({
      forward: rng.range(0.55, 0.95),
      slope: rng.range(-0.42, 0.42),
      wobble: rng.range(0.02, 0.07) * size,
      birth: rng.range(0.04, 0.3),
      life: rng.range(0.32, 0.46),
      phase: rng.range(0, Math.PI * 2),
    });
  }

  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const grow = easeOutCubic(Math.min(1, t / 0.26));
    const burn = smoothstep(0.52, 0.97, t);
    const fade = 1 - burn;

    if (t < 1 && fade > 0.001) {
      const reach = (0.24 + 0.76 * grow) * (1 - 0.5 * burn);
      const length = Math.max(size * 0.1, maxLength * reach);
      const mouthHalf = Math.max(0.75, size * 0.04);
      const coneHalf = Math.max(mouthHalf, maxHalf * reach);

      for (let y = 0; y < size; y += 1) {
        const py = y + 0.5 - cy;
        for (let x = 0; x < size; x += 1) {
          const px = x + 0.5 - cx;
          const u = px * dx + py * dy;
          const v = px * -dy + py * dx;
          const b = (u - originU) / length;
          if (b < 0 || b > 1) continue;
          const half =
            mouthHalf +
            (coneHalf - mouthHalf) *
              Math.pow(b, 0.82) *
              (1 + 0.16 * Math.sin(b * 8.5 + phase + t * 6.5));
          const sway =
            (Math.sin(b * 5.5 + swayPhase - t * 5) * 0.6 + Math.sin(b * 11.3 + phase + t * 7.3) * 0.4) *
            size *
            0.06 *
            b;
          const absN = Math.abs(v - sway) / half;
          if (absN > 1) continue;
          if (absN + (hash2(x, y, bodySeed) - 0.5) * 0.24 > 1) continue;
          const threshold = burn * (0.42 + 0.6 * b) + (b > 0.55 ? (b - 0.55) * 0.72 : 0);
          if (hash2(x, y, dissolveSeed) < Math.min(1, threshold)) continue;

          const heat =
            0.64 * Math.pow(b, 0.9) +
            0.3 * absN +
            Math.sin(b * 14 + phase + t * 9) * 0.05 +
            (hash2(x, y, bodySeed) - 0.5) * 0.08;
          let color: RGBA;
          if (heat < 0.12) {
            color = fire[0] as RGBA;
          } else if (heat < 0.32) {
            color = fire[1] as RGBA;
          } else if (heat < 0.52) {
            color = fire[2] as RGBA;
          } else if (heat < 0.72) {
            color = fire[3] as RGBA;
          } else if (heat < 0.88) {
            color = fire[4] as RGBA;
          } else {
            color = fire[5] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }

      // White-hot flare right at the mouth.
      const flare = Math.max(0.75, size * 0.055 * (0.6 + 0.4 * grow) * (0.45 + 0.55 * fade));
      const mouthX = cx + dx * originU;
      const mouthY = cy + dy * originU;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const ox = x + 0.5 - mouthX;
          const oy = y + 0.5 - mouthY;
          if (ox * ox + oy * oy <= flare * flare) setPixel(canvas, x, y, fire[0] as RGBA);
        }
      }
    }

    if (t < 1) {
      for (const spark of sparks) {
        if (t <= spark.birth) continue;
        const local = (t - spark.birth) / spark.life;
        if (local >= 1) continue;
        const fu = originU + maxLength * spark.forward * easeOutCubic(local) * (1 - 0.35 * burn);
        const sv = spark.slope * (fu - originU) + Math.sin(local * 7 + spark.phase) * spark.wobble * local;
        const sx = cx + dx * fu - dy * sv;
        const sy = cy + dy * fu + dx * sv;
        const color = local < 0.45 ? (fire[1] as RGBA) : (fire[3] as RGBA);
        setPixel(canvas, Math.floor(sx), Math.floor(sy), color);
        if (size >= 40 && local < 0.5) {
          setPixel(canvas, Math.floor(sx - dx * 1.4), Math.floor(sy - dy * 1.4), fire[2] as RGBA);
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
