import { createCanvas, drawCircle, drawLine, setPixel } from '../../draw';
import { smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Orbiter {
  phase: number;
  turns: number;
  radiusFactor: number;
}

/**
 * Themed orb: a breathing sphere with a hot highlight, banded shading, a
 * checker-dithered glow ring, and a few orbiting sparks that leave short
 * streak trails before the whole orb dissolves.
 */
export function renderOrb(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x0b1a));
  const cx = size / 2;
  const cy = size / 2;
  const baseRadius = size * rng.range(0.15, 0.175);
  const glowScale = rng.range(1.35, 1.5);
  const hiAngle = rng.range(-2.6, -1.9);
  const orbitCount = Math.max(2, Math.min(4, Math.round(size / 11)));
  const orbiters: Orbiter[] = [];
  for (let i = 0; i < orbitCount; i += 1) {
    orbiters.push({
      phase: rng.range(0, Math.PI * 2),
      turns: rng.range(1.1, 1.9) * (i % 2 === 0 ? 1 : -1),
      radiusFactor: rng.range(1.28, 1.48),
    });
  }
  const glowSeed = mixSeed(seed, 0x0b1b);
  const fadeSeed = mixSeed(seed, 0xfade);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.72, 0.98, t);

    if (fade > 0.001) {
      const breathe = 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.3));
      const r = Math.max(0.9, baseRadius * breathe * (0.75 + 0.25 * fade));
      const glowR = r * glowScale;
      const hx = cx + Math.cos(hiAngle) * r * 0.42;
      const hy = cy + Math.sin(hiAngle) * r * 0.42;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d > glowR) continue;
          if (fade < 0.999 && hash2(x, y, fadeSeed) > fade * 1.05) continue;

          if (d <= r) {
            const u = d / r;
            const dh = Math.hypot(x + 0.5 - hx, y + 0.5 - hy) / r;
            const grain = (hash2(x, y, glowSeed) - 0.5) * 0.1;
            const shade = u * 0.7 + (dy / r) * 0.22 + (dx / r) * 0.12 + grain;
            let tier: number;
            if (dh < 0.42) tier = 0;
            else if (shade < 0.34) tier = 1;
            else if (shade < 0.6) tier = 2;
            else if (shade < 0.86) tier = 3;
            else tier = 4;
            // Dithered rim fades into the glow ring.
            if (u > 0.94 && !dither(x, y)) continue;
            setPixel(canvas, x, y, rampColor(ramp, tier));
          } else {
            if (!dither(x, y) || hash2(x, y, glowSeed) < 0.28) continue;
            setPixel(canvas, x, y, rampColor(ramp, t > 0.5 ? 4 : 2));
          }
        }
      }

      for (const orbiter of orbiters) {
        const angle = orbiter.phase + t * orbiter.turns * Math.PI * 2;
        const orbR = baseRadius * orbiter.radiusFactor * (0.8 + 0.2 * breathe);
        const px = cx + Math.cos(angle) * orbR;
        const py = cy + Math.sin(angle) * orbR * 0.92;
        const prevAngle = angle - Math.sign(orbiter.turns) * 0.4;
        const qx = cx + Math.cos(prevAngle) * orbR;
        const qy = cy + Math.sin(prevAngle) * orbR * 0.92;
        drawLine(canvas, Math.round(qx), Math.round(qy), Math.round(px), Math.round(py), rampColor(ramp, 2));
        drawCircle(canvas, px, py, Math.max(0.6, size * 0.018), rampColor(ramp, 0));
      }
    }

    out.push(canvas);
  }

  return out;
}
