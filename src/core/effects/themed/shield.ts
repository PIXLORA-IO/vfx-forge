import { createCanvas, setPixel } from '../../draw';
import { clamp, easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Glint {
  angle: number;
  speed: number;
  phase: number;
}

/**
 * Themed shield: a protective dome rises from a glowing ground line, its
 * rim lit from the top-left with a shimmering dithered membrane inside and
 * twinkling glints on the arc, then erodes away pixel by pixel.
 */
export function renderShield(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x51e1));
  const dissolveSeed = mixSeed(seed, 0xd1e1);
  const cx = size / 2;
  const baseY = size * 0.8;
  const maxRadius = size * 0.42 * rng.range(0.95, 1.03);
  const phase = rng.range(0, Math.PI * 2);
  const sweep = rng.range(0, Math.PI * 2);
  const glints: Glint[] = [];
  for (let i = 0; i < 3; i += 1) {
    glints.push({
      angle: rng.range(0.35, Math.PI - 0.35),
      speed: rng.range(-1.1, 1.1),
      phase: rng.range(0, Math.PI * 2),
    });
  }
  const shell = Math.max(1, size * 0.07);
  const baseRow = Math.min(size - 1, Math.floor(baseY));
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t < 1) {
      const grow = easeOutCubic(Math.min(1, t / 0.22));
      const erode = smoothstep(0.58, 0.98, t);
      const pulse = 0.5 + 0.5 * Math.sin(t * 9 + phase);
      const radius = Math.max(1, maxRadius * (0.62 + 0.38 * grow) * (1 - 0.12 * erode));

      // Glowing anchor line along the ground.
      const left = Math.max(0, Math.floor(cx - radius));
      const right = Math.min(size - 1, Math.ceil(cx + radius));
      for (let x = left; x <= right; x += 1) {
        if (!dither(x, baseRow)) continue;
        if (hash2(x, baseRow, dissolveSeed) < erode) continue;
        const mid = Math.abs(x + 0.5 - cx) / radius;
        setPixel(canvas, x, baseRow, rampColor(ramp, mid < 0.35 ? 1 : mid < 0.75 ? 2 : 3));
      }

      for (let y = 0; y < size; y += 1) {
        const dy = baseY - (y + 0.5);
        if (dy < 0) continue;
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - cx;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d > radius + 0.5) continue;
          const edge = d - radius;
          const angle = Math.atan2(dy, dx);
          const shimmer = 0.5 + 0.5 * Math.sin(angle * 5 - t * 7 + sweep);

          // Outer rim: lit from the upper-left with a travelling shimmer.
          if (edge >= -shell * 0.58 && edge <= shell * 0.42) {
            if (hash2(x, y, dissolveSeed) < erode * 1.02) continue;
            const lit = Math.max(0, Math.cos(angle - 2.35));
            const outer = edge > -shell * 0.14;
            let tier: number;
            if (outer && (lit > 0.82 || shimmer > 0.86)) tier = 0;
            else if (lit > 0.55 || shimmer > 0.66) tier = 1;
            else if (lit > 0.25) tier = 2;
            else if (lit > 0.08) tier = 3;
            else tier = 4;
            setPixel(canvas, x, y, rampColor(ramp, tier));
            continue;
          }

          // Inner membrane: dithered stipple that breathes with the pulse.
          const inset = -shell * 0.58 - edge;
          if (inset <= 0 || inset > shell * 1.05) continue;
          if (!dither(x + Math.floor(t * 4), y)) continue;
          if (hash2(x, y, dissolveSeed) < erode * 1.08) continue;
          setPixel(canvas, x, y, rampColor(ramp, shimmer + pulse * 0.25 > 0.72 ? 2 : 3));
        }
      }

      for (const glint of glints) {
        const blink = 0.5 + 0.5 * Math.sin(t * 12 + glint.phase);
        if (blink < 0.25) continue;
        const a = clamp(glint.angle + glint.speed * t, 0.12, Math.PI - 0.12);
        const gx = Math.floor(cx + Math.cos(a) * radius);
        const gy = Math.floor(baseY - Math.sin(a) * radius);
        if (gx < 0 || gy < 0 || gx >= size || gy >= size) continue;
        if (hash2(gx, gy, dissolveSeed) < erode * 1.02) continue;
        setPixel(canvas, gx, gy, rampColor(ramp, 0));
        if (size >= 24) {
          setPixel(canvas, gx - 1, gy, rampColor(ramp, 1));
          setPixel(canvas, gx + 1, gy, rampColor(ramp, 1));
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
