import { createCanvas, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

/**
 * Themed flare: an impact star with a hot core, four long cardinal spikes and
 * four short diagonals, tilted slightly off-axis so it reads as a fresh spark
 * burst. It pops, peaks, then breaks into dissolve dither and vanishes.
 */
export function renderFlare(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0xf1a2));
  const center = size / 2;
  const rotation = rng.range(-0.16, 0.16);
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  const lengthJitter = rng.range(0.88, 1.06);
  const diagonalRatio = rng.range(0.45, 0.65);
  const coreJitter = rng.range(0.9, 1.08);
  const dissolveSeed = mixSeed(seed, 0xf1a3);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const grow = easeOutCubic(Math.min(1, t / 0.28));
    const fade = 1 - smoothstep(0.3, 0.92, t);

    if (fade > 0) {
      const coreRadius = Math.max(0.75, size * (0.035 + 0.085 * grow) * (0.45 + 0.55 * fade) * coreJitter);
      const longLength = size * (0.1 + 0.22 * grow) * fade * lengthJitter;
      const shortLength = longLength * diagonalRatio;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - center;
          const dy = y + 0.5 - center;
          const d = Math.sqrt(dx * dx + dy * dy);
          const rx = dx * cosR + dy * sinR;
          const ry = -dx * sinR + dy * cosR;
          const c4 = Math.cos(4 * Math.atan2(ry, rx));
          const cardinal = Math.pow(Math.max(0, c4), 7);
          const diagonal = Math.pow(Math.max(0, -c4), 11);
          const reach = coreRadius + longLength * cardinal + shortLength * diagonal;
          if (d > reach) continue;
          if (fade < 0.98 && hash2(x, y, dissolveSeed) > fade * 1.05) continue;

          let tier: number;
          if (d <= coreRadius * 0.8) {
            tier = 0;
          } else if (reach > 0 && d / reach < 0.5) {
            tier = 1;
          } else {
            tier = 2;
          }
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
