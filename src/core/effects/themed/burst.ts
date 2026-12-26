import { createCanvas, drawCircle, linePixels, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Streak {
  angle: number;
  speed: number;
  trail: number;
  life: number;
  birth: number;
}

/**
 * Themed burst: a quick central pop followed by radial streak sparks that
 * stretch outward, thin, and dissolve from the tail toward the fading head.
 */
export function renderBurst(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0xb005));
  const center = size / 2;
  const count = Math.max(8, Math.min(20, Math.round(size / 2.1)));
  const streaks: Streak[] = [];
  for (let i = 0; i < count; i += 1) {
    const speed = rng.range(0.34, 0.62) * size;
    streaks.push({
      angle: (i / count) * Math.PI * 2 + rng.range(-0.22, 0.22),
      speed,
      trail: speed * rng.range(0.32, 0.55),
      life: rng.range(0.58, 0.95),
      birth: i === 0 ? 0 : rng.range(0, 0.09),
    });
  }
  const trailSeed = mixSeed(seed, 0x7a11);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t < 1) {
      const pop = 1 - smoothstep(0.08, 0.42, t);
      if (pop > 0.02) {
        const radius = Math.max(0.8, size * 0.075 * pop * (0.7 + 0.3 * pop));
        drawCircle(canvas, center, center, radius, rampColor(ramp, 0));
      }

      for (const spark of streaks) {
        if (t <= spark.birth) continue;
        const local = (t - spark.birth) / spark.life;
        if (local >= 1) continue;
        const head = spark.speed * easeOutCubic(local);
        const trailLength = spark.trail * (0.35 + 0.65 * (1 - local));
        const tail = Math.max(0, head - trailLength);
        const dx = Math.cos(spark.angle);
        const dy = Math.sin(spark.angle);
        const pixels = linePixels(
          Math.round(center + dx * tail),
          Math.round(center + dy * tail),
          Math.round(center + dx * head),
          Math.round(center + dy * head),
        );
        const last = pixels.length - 1;
        const fadeOut = local > 0.62 ? (local - 0.62) / 0.38 : 0;
        for (let p = 0; p <= last; p += 1) {
          const [px, py] = pixels[p] as [number, number];
          const along = last === 0 ? 1 : p / last;
          if (fadeOut > 0 && hash2(px, py, trailSeed) < fadeOut * 1.05) continue;
          let tier: number;
          if (along >= 0.72) {
            tier = local < 0.45 ? 0 : 1;
          } else if (along >= 0.38) {
            tier = local < 0.45 ? 1 : 2;
          } else {
            tier = 3;
          }
          setPixel(canvas, px, py, rampColor(ramp, tier));
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
