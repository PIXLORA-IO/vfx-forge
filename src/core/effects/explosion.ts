import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { FIRE_RAMP, SMOKE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { dither, frameTime, type RenderContext } from './util';

interface Spark {
  angle: number;
  speed: number;
  life: number;
  birth: number;
}

function fireBand(u: number): number {
  if (u < 0.28) return 0;
  if (u < 0.48) return 1;
  if (u < 0.66) return 2;
  if (u < 0.82) return 3;
  if (u < 0.93) return 4;
  return 5;
}

function smokeBand(u: number): number {
  if (u < 0.3) return 0;
  if (u < 0.55) return 1;
  if (u < 0.8) return 2;
  return 3;
}

/**
 * Seeded fireball: a white-hot core expands into banded fire, cools tone by
 * tone, then the outer shell turns to dithered smoke that breaks apart while
 * sparks fly outward.
 */
export function renderExplosion(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0x0e1));
  const center = size / 2;
  const maxR = size * 0.44;
  const lobe1 = rng.range(0, Math.PI * 2);
  const lobe2 = rng.range(0, Math.PI * 2);
  const lobe3 = rng.range(0, Math.PI * 2);

  const sparkCount = Math.max(5, Math.min(12, Math.round(size / 3.5)));
  const sparks: Spark[] = [];
  for (let i = 0; i < sparkCount; i += 1) {
    sparks.push({
      angle: (i / sparkCount) * Math.PI * 2 + rng.range(-0.35, 0.35),
      speed: rng.range(0.26, 0.45) * size,
      life: rng.range(0.45, 0.82),
      birth: rng.range(0, 0.08),
    });
  }

  const dissolveSeed = mixSeed(seed, 0x51ed);
  const ditherSeed = mixSeed(seed, 0x77);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const radius = maxR * (0.42 + 0.58 * easeOutCubic(Math.min(1, t / 0.55)));
    const burn = 1 - smoothstep(0.3, 0.78, t);
    const smokeFront = smoothstep(0.34, 0.72, t);
    const dissolve = smoothstep(0.4, 1, t);
    const coolShift = Math.round((1 - burn) * 5);
    const smokeStart = 1 - smokeFront * 0.95;

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = x + 0.5 - center;
        const dy = y + 0.5 - center;
        const d = Math.sqrt(dx * dx + dy * dy);
        const a = Math.atan2(dy, dx);
        const edge =
          1 +
          0.14 * Math.sin(3 * a + lobe1 + t * 2.6) +
          0.09 * Math.sin(5 * a + lobe2 - t * 1.8) +
          0.05 * Math.sin(9 * a + lobe3);
        const reach = radius * edge;
        if (d > reach) continue;
        const u = d / reach;

        if (dissolve > 0) {
          const holeBias = Math.min(1, Math.max(0, (u - 0.12) / 0.88));
          const threshold = Math.min(
            1,
            dissolve * Math.pow(0.42 + 0.58 * holeBias, 0.85) + Math.max(0, dissolve - 0.8) * 5,
          );
          if (hash2(x, y, dissolveSeed) < threshold) continue;
        }

        let color: RGBA;
        if (u >= smokeStart) {
          if (u > 0.55 && dither(x, y) && hash2(x, y, ditherSeed) < 0.7) continue;
          color = SMOKE_RAMP[smokeBand(u)] as RGBA;
        } else {
          const band = Math.min(5, fireBand(u) + coolShift);
          color = fire[band] as RGBA;
        }
        setPixel(canvas, x, y, color);
      }
    }

    for (const spark of sparks) {
      if (t <= spark.birth) continue;
      const local = (t - spark.birth) / spark.life;
      if (local >= 1) continue;
      const dist = spark.speed * easeOutCubic(local);
      const sx = Math.floor(center + Math.cos(spark.angle) * dist);
      const sy = Math.floor(center + Math.sin(spark.angle) * dist);
      const color = local < 0.45 ? (fire[1] as RGBA) : (fire[3] as RGBA);
      setPixel(canvas, sx, sy, color);
      if (size >= 40 && local < 0.5) {
        setPixel(canvas, sx + 1, sy, fire[2] as RGBA);
      }
    }

    out.push(canvas);
  }

  return out;
}
