import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { ENERGY_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

/**
 * Expanding energy ring that thins as it grows, breaks into uneven angular
 * gaps, then dithers away. "ground" squashes the ring into a perspective
 * ellipse anchored below center.
 */
export function renderShockwave(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed, shape } = ctx;
  const energy = resolveRamp(ctx.ramp, ENERGY_RAMP);
  const rng = createRng(mixSeed(seed, 0x5c0c));
  const ground = shape === 'ground';
  const cx = size / 2;
  const cy = ground ? size * 0.58 : size / 2;
  const squash = ground ? 0.48 : 1;
  const maxR = size * 0.44 * rng.range(0.96, 1.04);
  const baseThickness = Math.max(1.1, size * 0.07);
  const angleSeed = mixSeed(seed, 0xa19e);
  const fadeSeed = mixSeed(seed, 0xfade);
  const bins = Math.max(12, Math.round(size * 0.75));
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.5, 0.97, t);

    if (fade > 0.001) {
      const radius = maxR * (0.12 + 0.88 * easeOutCubic(t));
      const thickness = Math.max(0.55, baseThickness * Math.pow(1 - t, 1.25) + 0.35);
      const breakup = smoothstep(0.3, 0.92, t) * 0.85;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - cx;
          const dy = (y + 0.5 - cy) / squash;
          const d = Math.sqrt(dx * dx + dy * dy);
          const delta = d - radius;
          if (Math.abs(delta) > thickness) continue;

          const a = Math.atan2(dy, dx);
          const bin = Math.floor(((a + Math.PI) / (Math.PI * 2)) * bins);
          const gap = hash2(bin, 7, angleSeed);
          if (gap < breakup * (0.55 + 0.45 * hash2(bin, 13, angleSeed))) continue;
          if (fade < 0.999 && hash2(x, y, fadeSeed) > fade) continue;

          const q = (delta + thickness) / (2 * thickness);
          let color: RGBA;
          if (q >= 0.62) {
            color = energy[0] as RGBA;
          } else if (q >= 0.28) {
            color = energy[1] as RGBA;
          } else if (t > 0.45) {
            color = energy[3] as RGBA;
          } else {
            color = energy[2] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
