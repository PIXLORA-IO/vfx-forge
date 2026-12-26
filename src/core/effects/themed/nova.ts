import { createCanvas, drawCircle, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

/**
 * Themed nova: a bright core flash that shrinks while an expanding ring
 * reaches outward, breaks into uneven angular gaps, and dithers away over a
 * faint lagging echo ring.
 */
export function renderNova(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x20a1));
  const center = size / 2;
  const radiusJitter = rng.range(0.96, 1.04);
  const coreJitter = rng.range(0.9, 1.1);
  const echoRatio = rng.range(0.58, 0.66);
  const maxR = size * 0.44 * radiusJitter;
  const angleSeed = mixSeed(seed, 0xa19e);
  const fadeSeed = mixSeed(seed, 0xfade);
  const echoSeed = mixSeed(seed, 0xe0c0);
  const bins = Math.max(12, Math.round(size * 0.75));
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.52, 0.98, t);

    if (fade > 0.001) {
      const grow = easeOutCubic(Math.min(1, t / 0.72));
      const radius = maxR * (0.08 + 0.92 * grow);
      const thickness = Math.max(0.55, size * 0.06 * Math.pow(1 - t, 1.1) + 0.35);
      const breakup = smoothstep(0.25, 0.9, t) * 0.8;
      const echoRadius = radius * echoRatio;
      const echoHalf = Math.max(0.55, thickness * 0.45);

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - center;
          const dy = y + 0.5 - center;
          const d = Math.sqrt(dx * dx + dy * dy);
          const delta = d - radius;
          const inMain = Math.abs(delta) <= thickness;
          const inEcho = !inMain && d > 0.5 && Math.abs(d - echoRadius) <= echoHalf;
          if (!inMain && !inEcho) continue;
          if (fade < 0.999 && hash2(x, y, fadeSeed) > fade * 1.05) continue;

          if (inEcho) {
            if (!dither(x, y) || hash2(x, y, echoSeed) < 0.25) continue;
            setPixel(canvas, x, y, rampColor(ramp, t > 0.45 ? 3 : 2));
            continue;
          }

          const a = Math.atan2(dy, dx);
          const bin = Math.floor(((a + Math.PI) / (Math.PI * 2)) * bins);
          const gap = hash2(bin, 11, angleSeed);
          if (gap < breakup * (0.5 + 0.5 * hash2(bin, 17, angleSeed))) continue;

          const q = (delta + thickness) / (2 * thickness);
          let tier: number;
          if (q >= 0.6) {
            tier = 0;
          } else if (q >= 0.28) {
            tier = 1;
          } else {
            tier = t > 0.5 ? 3 : 2;
          }
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }

      const coreFade = 1 - smoothstep(0, 0.34, t);
      if (coreFade > 0.02) {
        const coreRadius = Math.max(0.8, size * 0.15 * coreFade * coreJitter);
        drawCircle(canvas, center, center, coreRadius, rampColor(ramp, 0));
      }
    }

    out.push(canvas);
  }

  return out;
}
