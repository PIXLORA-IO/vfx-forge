import { createCanvas, setPixel } from '../../draw';
import { easeOutCubic } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Drop {
  startX: number;
  impactX: number;
  groundY: number;
  delay: number;
  travel: number;
  trail: number;
  impactLife: number;
  phase: number;
}

/**
 * Themed rain: slanted streaks of energy fall from the top edge, each
 * dragging a tapering, dithered trail, then burst on the ground into a
 * spreading splash that thins out and fades.
 */
export function renderRain(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x7a17));
  const grainSeed = mixSeed(seed, 0x7a18);
  const topY = size * 0.04;
  const dropCount = Math.max(5, Math.min(10, Math.round(size / 4)));
  const drops: Drop[] = [];
  for (let i = 0; i < dropCount; i += 1) {
    const slant = rng.range(0.14, 0.28);
    const groundY = size * rng.range(0.64, 0.88);
    let startX = size * rng.range(0.22, 0.94);
    let impactX = startX - slant * (groundY - topY);
    if (impactX < size * 0.08) {
      impactX = size * 0.08;
      startX = impactX + slant * (groundY - topY);
    }
    drops.push({
      startX,
      impactX,
      groundY,
      delay: i === 0 ? 0 : rng.range(0.04, 0.3),
      travel: rng.range(0.34, 0.44),
      trail: rng.range(0.16, 0.28),
      impactLife: rng.range(0.16, 0.22),
      phase: rng.range(0, Math.PI * 2),
    });
  }

  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t < 1) {
      for (const drop of drops) {
        if (t < drop.delay) continue;
        const local = t - drop.delay;
        if (local < drop.travel) {
          const fall = local / drop.travel;
          const x = drop.startX + (drop.impactX - drop.startX) * fall;
          const y = topY + (drop.groundY - topY) * fall;
          const fallX = drop.impactX - drop.startX;
          const fallY = drop.groundY - topY;
          const length = Math.sqrt(fallX * fallX + fallY * fallY) || 1;
          const dirX = fallX / length;
          const dirY = fallY / length;
          const trailPx = Math.max(
            2,
            Math.round(size * drop.trail * (0.85 + 0.15 * Math.sin(fall * 9 + drop.phase))),
          );
          for (let k = 0; k < trailPx; k += 1) {
            const px = Math.floor(x - dirX * k);
            const py = Math.floor(y - dirY * k);
            if (px < 0 || py < 0 || px >= size || py >= size) continue;
            const q = k / trailPx;
            if (q > 0.5 && hash2(px, py, grainSeed) < (q - 0.5) * 1.5) continue;
            const tier = q < 0.18 ? 0 : q < 0.45 ? 1 : q < 0.72 ? 2 : 3;
            setPixel(canvas, px, py, rampColor(ramp, tier));
          }
        } else {
          const q = (local - drop.travel) / drop.impactLife;
          if (q >= 1) continue;
          const cx = Math.floor(drop.impactX);
          const gy = Math.floor(drop.groundY);
          const spread = Math.max(1, Math.round(size * 0.16 * easeOutCubic(q)));
          const height = Math.max(1, Math.round(size * 0.09 * (1 - q)));
          // Horizontal splash runs along the ground line.
          for (let s = -spread; s <= spread; s += 1) {
            const px = cx + s;
            if (px < 0 || px >= size || gy < 0 || gy >= size) continue;
            if (!dither(px, gy)) continue;
            if (hash2(px, gy, grainSeed) < q * 0.85) continue;
            setPixel(canvas, px, gy, rampColor(ramp, Math.abs(s) <= spread * 0.35 ? 1 : 3));
          }
          // Vertical splash kicks back up from the impact point.
          for (let k = 1; k <= height; k += 1) {
            const py = gy - k;
            if (cx < 0 || cx >= size || py < 0 || py >= size) continue;
            if (k > 1 && hash2(cx, py, grainSeed) < q * 0.9) continue;
            setPixel(canvas, cx, py, rampColor(ramp, k === 1 ? 0 : 2));
          }
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
