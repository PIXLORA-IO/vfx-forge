import { createCanvas, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

/**
 * Themed wave: an expanding energy ring that thins, cracks into angular gaps,
 * and dithers away, trailed by a faint lagging echo ring. "ground" squashes
 * the ring into a perspective ellipse anchored below center.
 */
export function renderWave(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed, shape } = ctx;
  const rng = createRng(mixSeed(seed, 0x3a7e));
  const ground = shape === 'ground';
  const cx = size / 2;
  const cy = ground ? size * 0.58 : size / 2;
  const squash = ground ? 0.48 : 1;
  const maxR = size * 0.44 * rng.range(0.96, 1.04);
  const baseThickness = Math.max(1.1, size * 0.07);
  const angleSeed = mixSeed(seed, 0xa19e);
  const fadeSeed = mixSeed(seed, 0xfade);
  const echoSeed = mixSeed(seed, 0xe0c0);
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
      const echoRadius = radius * 0.68;
      const echoHalf = Math.max(0.55, thickness * 0.45);

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - cx;
          const dy = (y + 0.5 - cy) / squash;
          const d = Math.sqrt(dx * dx + dy * dy);
          const delta = d - radius;
          const inMain = Math.abs(delta) <= thickness;
          const inEcho = !inMain && Math.abs(d - echoRadius) <= echoHalf;
          if (!inMain && !inEcho) continue;

          if (inEcho) {
            if (!dither(x, y) || hash2(x, y, echoSeed) < 0.25) continue;
            if (hash2(x, y, fadeSeed) > fade * 1.05) continue;
            setPixel(canvas, x, y, rampColor(ramp, t > 0.4 ? 3 : 2));
            continue;
          }

          const a = Math.atan2(dy, dx);
          const bin = Math.floor(((a + Math.PI) / (Math.PI * 2)) * bins);
          const gap = hash2(bin, 7, angleSeed);
          if (gap < breakup * (0.55 + 0.45 * hash2(bin, 13, angleSeed))) continue;
          if (fade < 0.999 && hash2(x, y, fadeSeed) > fade) continue;

          const q = (delta + thickness) / (2 * thickness);
          let tier: number;
          if (q >= 0.62) {
            tier = 0;
          } else if (q >= 0.28) {
            tier = 1;
          } else {
            tier = t > 0.45 ? 3 : 2;
          }
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
