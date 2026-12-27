import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, lerp, smoothstep } from '../math';
import { FIRE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { FacingDirection, PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

interface Spark {
  lag: number;
  offset: number;
  drift: number;
  life: number;
  birth: number;
}

const FACING_VECTORS: Record<FacingDirection, readonly [number, number]> = {
  right: [1, 0],
  left: [-1, 0],
  up: [0, -1],
  down: [0, 1],
};

/**
 * Aimed fireball projectile: a white-hot head with a tapering, swaying flame
 * tail that streams opposite the facing direction. It flares up, drifts
 * forward, sheds sparks, then cools and dithers away from the tail tip.
 */
export function renderFireball(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed, facing } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0xf1b0));
  const [dx, dy] = FACING_VECTORS[facing];
  const cx = size / 2;
  const cy = size / 2;
  const headJitter = rng.range(0.92, 1.08);
  const tailJitter = rng.range(0.9, 1.08);
  const phase = rng.range(0, Math.PI * 2);
  const swayPhase = rng.range(0, Math.PI * 2);
  const bodySeed = mixSeed(seed, 0xb0d1);
  const dissolveSeed = mixSeed(seed, 0xd15b);

  const sparkCount = Math.max(2, Math.min(5, Math.round(size / 10)));
  const sparks: Spark[] = [];
  for (let i = 0; i < sparkCount; i += 1) {
    sparks.push({
      lag: rng.range(0.55, 1.15),
      offset: rng.range(-0.1, 0.1),
      drift: rng.range(-0.06, 0.06),
      life: rng.range(0.3, 0.46),
      birth: rng.range(0.04, 0.4),
    });
  }

  const maxHeadRadius = size * 0.175 * headJitter;
  const maxTailLength = size * 0.4 * tailJitter;
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const grow = easeOutCubic(Math.min(1, t / 0.2));
    const burn = smoothstep(0.58, 0.96, t);
    const fade = 1 - burn;
    const headU = size * lerp(0.02, 0.14, easeOutCubic(Math.min(1, t / 0.85)));
    const tailLength = maxTailLength * (0.32 + 0.68 * grow) * (0.3 + 0.7 * fade);

    if (t < 1 && fade > 0.001) {
      const radius = Math.max(0.75, maxHeadRadius * (0.62 + 0.38 * grow) * (0.72 + 0.28 * fade));
      const dissolve = burn * 0.92;

      for (let y = 0; y < size; y += 1) {
        const py = y + 0.5 - cy;
        for (let x = 0; x < size; x += 1) {
          const px = x + 0.5 - cx;
          const u = px * dx + py * dy;
          const v = px * -dy + py * dx;

          const du = u - headU;
          const headDist = Math.sqrt(du * du + v * v) / radius + (hash2(x, y, bodySeed) - 0.5) * 0.18;
          if (headDist <= 1) {
            if (hash2(x, y, dissolveSeed) < dissolve) continue;
            let color: RGBA;
            if (headDist < 0.34) {
              color = fire[0] as RGBA;
            } else if (headDist < 0.58) {
              color = fire[1] as RGBA;
            } else if (headDist < 0.82) {
              color = fire[2] as RGBA;
            } else {
              color = fire[3] as RGBA;
            }
            setPixel(canvas, x, y, color);
            continue;
          }

          const back = headU - u;
          if (back <= 0 || back > tailLength) continue;
          const q = back / tailLength;
          const taper = Math.pow(1 - q, 0.72) * (1 + 0.14 * Math.sin(q * 8.4 + phase + t * 7.2));
          const half = radius * 0.94 * taper;
          if (half <= 0.1) continue;
          const sway = Math.sin(q * 5.2 + swayPhase + t * 6.1) * radius * 0.24 * q;
          const nx = (v - sway) / half;
          const absNx = Math.abs(nx);
          if (absNx > 1) continue;
          if (absNx + (hash2(x, y, bodySeed) - 0.5) * 0.22 > 1) continue;
          const threshold = Math.min(1, dissolve * (0.35 + 0.75 * q) + q * q * 0.2);
          if (hash2(x, y, dissolveSeed) < threshold) continue;

          const heat = 0.24 + 0.54 * q + 0.24 * absNx + Math.sin(q * 9 + phase - t * 8) * 0.04;
          let color: RGBA;
          if (heat < 0.3) {
            color = fire[1] as RGBA;
          } else if (heat < 0.46) {
            color = fire[2] as RGBA;
          } else if (heat < 0.64) {
            color = fire[3] as RGBA;
          } else if (heat < 0.8) {
            color = fire[4] as RGBA;
          } else {
            color = fire[5] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }
    }

    if (t < 1) {
      for (const spark of sparks) {
        if (t <= spark.birth) continue;
        const local = (t - spark.birth) / spark.life;
        if (local >= 1) continue;
        const su = headU - spark.lag * Math.max(tailLength, size * 0.12) * (0.55 + 0.45 * local);
        const sv = (spark.offset + spark.drift * local) * size + Math.sin(local * 6 + phase) * size * 0.025;
        const sx = Math.floor(cx + dx * su - dy * sv);
        const sy = Math.floor(cy + dy * su + dx * sv);
        const color = local < 0.45 ? (fire[1] as RGBA) : (fire[3] as RGBA);
        setPixel(canvas, sx, sy, color);
        if (size >= 40 && local < 0.5) {
          setPixel(canvas, Math.floor(cx + dx * (su - 1) - dy * sv), Math.floor(cy + dy * (su - 1) + dx * sv), fire[2] as RGBA);
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
