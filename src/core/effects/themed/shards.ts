import { createCanvas, drawCircle, pointInPolygon, setPixel, type Point } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Shard {
  angle: number;
  speed: number;
  spin: number;
  phase: number;
  length: number;
  width: number;
  life: number;
  birth: number;
  tier: number;
}

/**
 * Themed shards: a quick core flash releases angular crystal shards that fly
 * outward along gravity arcs, tumbling and shrinking until they dissolve.
 */
export function renderShards(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x5a4d));
  const center = size / 2;
  const count = Math.max(6, Math.min(12, Math.round(size / 2.8)));
  const shards: Shard[] = [];
  for (let i = 0; i < count; i += 1) {
    const length = Math.max(1.3, size * rng.range(0.07, 0.11));
    shards.push({
      angle: (i / count) * Math.PI * 2 + rng.range(-0.28, 0.28),
      speed: rng.range(0.32, 0.55) * size,
      spin: rng.range(-6, 6),
      phase: rng.range(0, Math.PI * 2),
      length,
      width: length * rng.range(0.3, 0.42),
      life: rng.range(0.6, 0.9),
      birth: i === 0 ? 0 : rng.range(0, 0.06),
      tier: rng.next() < 0.5 ? 1 : 2,
    });
  }
  const dissolveSeed = mixSeed(seed, 0x5a4e);
  const gravity = size * 0.22;
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    const coreFade = 1 - smoothstep(0, 0.3, t);
    if (coreFade > 0.02) {
      drawCircle(canvas, center, center, Math.max(0.8, size * 0.12 * coreFade), rampColor(ramp, 0));
    }

    for (const shard of shards) {
      if (t < shard.birth) continue;
      const local = (t - shard.birth) / shard.life;
      if (local >= 1) continue;
      const travel = shard.speed * easeOutCubic(local);
      const x = center + Math.cos(shard.angle) * travel;
      const y = center + Math.sin(shard.angle) * travel + gravity * local * local;
      const shrink = local > 0.6 ? 1 - ((local - 0.6) / 0.4) * 0.75 : 1;
      const rotation = shard.phase + shard.spin * local;
      const len = shard.length * shrink;
      const wid = shard.width * shrink;
      const cosR = Math.cos(rotation);
      const sinR = Math.sin(rotation);
      const points: Point[] = [
        [x + cosR * len, y + sinR * len],
        [x - sinR * wid, y + cosR * wid],
        [x - cosR * len * 0.6, y - sinR * len * 0.6],
        [x + sinR * wid, y - cosR * wid],
      ];
      const dissolve = local > 0.65 ? ((local - 0.65) / 0.35) * 0.85 : 0;

      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const [px, py] of points) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const startX = Math.max(0, Math.floor(minX));
      const endX = Math.min(size - 1, Math.ceil(maxX));
      const startY = Math.max(0, Math.floor(minY));
      const endY = Math.min(size - 1, Math.ceil(maxY));

      for (let py = startY; py <= endY; py += 1) {
        for (let px = startX; px <= endX; px += 1) {
          if (!pointInPolygon(px + 0.5, py + 0.5, points)) continue;
          if (dissolve > 0 && hash2(px, py, dissolveSeed) < dissolve) continue;
          const ddx = px + 0.5 - x;
          const ddy = py + 0.5 - y;
          const along = (ddx * cosR + ddy * sinR) / (len || 1);
          let tier: number;
          if (along > 0.45) tier = 0;
          else if (along > -0.1) tier = shard.tier;
          else tier = 3;
          setPixel(canvas, px, py, rampColor(ramp, tier));
        }
      }
      // Sub-pixel shards still leave a single bright pixel while they survive.
      if (len < 1.4 && dissolve < 0.5) {
        const px = Math.floor(x);
        const py = Math.floor(y);
        if (hash2(px, py, dissolveSeed) >= dissolve) {
          setPixel(canvas, px, py, rampColor(ramp, shard.tier));
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
