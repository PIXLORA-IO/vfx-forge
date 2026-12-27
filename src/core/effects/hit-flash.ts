import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { FIRE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

/**
 * Snap impact flash: a bright core with four long cardinal spikes and four
 * short diagonals. It pops, peaks, then breaks into dither and disappears.
 */
export function renderHitFlash(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0x0f1a5));
  const center = size / 2;
  const lengthJitter = rng.range(0.88, 1.06);
  const diagonalRatio = rng.range(0.45, 0.65);
  const coreJitter = rng.range(0.9, 1.08);
  const dissolveSeed = mixSeed(seed, 0xfa11);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const grow = easeOutCubic(Math.min(1, t / 0.34));
    const fade = 1 - smoothstep(0.34, 0.94, t);

    if (fade > 0) {
      const coreRadius = Math.max(0.75, size * (0.035 + 0.085 * grow) * (0.45 + 0.55 * fade) * coreJitter);
      const longLength = size * (0.1 + 0.215 * grow) * fade * lengthJitter;
      const shortLength = longLength * diagonalRatio;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - center;
          const dy = y + 0.5 - center;
          const d = Math.sqrt(dx * dx + dy * dy);
          const a = Math.atan2(dy, dx);
          const c4 = Math.cos(4 * a);
          const cardinalSpike = Math.pow(Math.max(0, c4), 7);
          const diagonalSpike = Math.pow(Math.max(0, -c4), 11);
          const reach = coreRadius + longLength * cardinalSpike + shortLength * diagonalSpike;
          if (d > reach) continue;
          if (fade < 0.98 && hash2(x, y, dissolveSeed) > fade * 1.05) continue;

          let color: RGBA;
          if (d <= coreRadius * 0.8) {
            color = fire[0] as RGBA;
          } else if (reach > 0 && d / reach < 0.55) {
            color = fire[1] as RGBA;
          } else {
            color = fire[2] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
