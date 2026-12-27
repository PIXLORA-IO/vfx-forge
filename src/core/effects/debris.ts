import { createCanvas, pointInPolygon, setPixel, type Point } from '../draw';
import { FIRE_RAMP, ROCK_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

interface FragmentSide {
  angle: number;
  radius: number;
}

interface Fragment {
  vx: number;
  vy: number;
  spin: number;
  phase: number;
  life: number;
  sides: FragmentSide[];
  color: RGBA;
}

/**
 * Burst of tumbling debris: irregular convex chunks (rock and glowing embers)
 * fly outward from the center along gravity arcs, spinning and shrinking until
 * they dissolve with dither holes.
 */
export function renderDebris(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0xdeb5));
  const center = size / 2;
  const scale = size / 32;
  const gravity = size * 0.3;
  const count = Math.max(5, Math.min(14, Math.round(size / 3.2)));
  const dissolveSeed = mixSeed(seed, 0xab1e);
  const fragments: Fragment[] = [];

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const speed = rng.range(0.22, 0.38) * size;
    const ember = rng.next() < 0.3;
    const sideCount = rng.int(3, 5);
    const baseRadius = Math.max(0.9, rng.range(1.9, 3.4) * scale);
    const sides: FragmentSide[] = [];
    for (let side = 0; side < sideCount; side += 1) {
      sides.push({
        angle: (side / sideCount) * Math.PI * 2 + rng.range(-0.4, 0.4),
        radius: baseRadius * rng.range(0.65, 1.15),
      });
    }
    const rockColor = ROCK_RAMP[rng.next() < 0.5 ? 1 : 2] as RGBA;
    fragments.push({
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - size * 0.05,
      spin: rng.range(-7, 7),
      phase: rng.range(0, Math.PI * 2),
      life: rng.range(0.8, 1),
      sides,
      color: ember ? (fire[rng.next() < 0.5 ? 2 : 3] as RGBA) : rockColor,
    });
  }

  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    for (const fragment of fragments) {
      if (t >= fragment.life) continue;
      const local = t / fragment.life;
      const x = center + fragment.vx * t;
      const y = center + fragment.vy * t + 0.5 * gravity * t * t;
      const shrink = local > 0.7 ? 1 - ((local - 0.7) / 0.3) * 0.6 : 1;
      const rotation = fragment.phase + fragment.spin * t;
      const points: Point[] = fragment.sides.map((side) => {
        const angle = side.angle + rotation;
        const radius = side.radius * shrink;
        return [x + Math.cos(angle) * radius, y + Math.sin(angle) * radius] as const;
      });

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
      const dissolve = local > 0.6 ? ((local - 0.6) / 0.4) * 0.8 : 0;

      for (let py = startY; py <= endY; py += 1) {
        for (let px = startX; px <= endX; px += 1) {
          if (!pointInPolygon(px + 0.5, py + 0.5, points)) continue;
          if (dissolve > 0 && hash2(px, py, dissolveSeed) < dissolve) continue;
          setPixel(canvas, px, py, fragment.color);
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
