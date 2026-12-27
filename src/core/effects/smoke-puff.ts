import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { SMOKE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

interface Puff {
  ox: number;
  oy: number;
  radius: number;
  rise: number;
  spread: number;
  wobble: number;
  phase: number;
}

/**
 * Billowing smoke puff: a cluster of overlapping seeded puffs that swells,
 * spreads, and drifts upward. Shading runs from a light top-left to a dark
 * underside, and a hash dissolve opens holes until the cloud breaks apart.
 */
export function renderSmokePuff(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const smoke = resolveRamp(ctx.ramp, SMOKE_RAMP);
  const rng = createRng(mixSeed(seed, 0x5a0e));
  const centerX = size / 2;
  const centerY = size * 0.56;
  const count = Math.max(6, Math.min(10, Math.round(size / 3.8)));
  const puffs: Puff[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + rng.range(-0.5, 0.5);
    const dist = rng.range(0.04, 0.17) * size;
    puffs.push({
      ox: Math.cos(angle) * dist,
      oy: Math.sin(angle) * dist * 0.72 + size * 0.03,
      radius: size * rng.range(0.1, 0.16),
      rise: rng.range(0.16, 0.34),
      spread: rng.range(0.4, 1),
      wobble: rng.range(0.01, 0.035),
      phase: rng.range(0, Math.PI * 2),
    });
  }
  const dissolveSeed = mixSeed(seed, 0xd155);
  const textureSeed = mixSeed(seed, 0x7e47);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const grow = easeOutCubic(Math.min(1, t / 0.8));
    const fade = 1 - smoothstep(0.52, 0.97, t);

    if (fade > 0) {
      const puffScale = 0.55 + 0.6 * grow;
      const dissolve = (1 - fade) * 0.95;
      const centers = puffs.map((puff) => ({
        x: centerX + puff.ox * (0.6 + puff.spread * grow) + Math.sin(puff.phase + t * 3.1) * puff.wobble * size,
        y: centerY + puff.oy * (0.6 + 0.5 * grow) - puff.rise * size * grow,
        r: puff.radius * puffScale * (1 + 0.08 * Math.sin(puff.phase * 2 + t * 4)),
      }));
      const shadeCenterY = centerY - size * 0.18 * grow;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          let inside = -1; // normalized distance to the nearest puff center (0 center, 1 rim)
          for (const c of centers) {
            const dx = x + 0.5 - c.x;
            const dy = y + 0.5 - c.y;
            const d2 = dx * dx + dy * dy;
            if (d2 >= c.r * c.r) continue;
            const u = Math.sqrt(d2) / c.r;
            if (inside < 0 || u < inside) inside = u;
          }
          if (inside < 0) continue;

          if (dissolve > 0) {
            const threshold = Math.min(
              1,
              dissolve * (0.55 + 0.45 * inside) + Math.max(0, dissolve - 0.82) * 5,
            );
            if (hash2(x, y, dissolveSeed) < threshold) continue;
          }

          const relY = (y + 0.5 - shadeCenterY) / size;
          const relX = (x + 0.5 - centerX) / size;
          const grain = (hash2(x, y, textureSeed) - 0.5) * 0.22;
          const shade = 0.12 + inside * 0.62 + relY * 0.72 + relX * 0.22 + grain;
          let color: RGBA;
          if (shade < 0.28) {
            color = smoke[0] as RGBA;
          } else if (shade < 0.5) {
            color = smoke[1] as RGBA;
          } else if (shade < 0.72) {
            color = smoke[2] as RGBA;
          } else {
            color = smoke[3] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
