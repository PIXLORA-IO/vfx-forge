import { createCanvas, drawCircle, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

/**
 * Themed shatter: a brief core flash releases an expanding ring that cracks
 * into jagged arc fragments. Each fragment drifts, spins, thins, and dithers
 * apart at its own pace, and the whole ring dissolves outward-in.
 */
export function renderShatter(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x5a77));
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.46 * rng.range(0.96, 1.04);
  const bins = rng.int(10, 16);
  const binSeed = mixSeed(seed, 0x5a78);
  const dissolveSeed = mixSeed(seed, 0x5a79);
  const fadeSeed = mixSeed(seed, 0xfade);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.6, 0.97, t);

    if (fade > 0.001) {
      const grow = easeOutCubic(Math.min(1, t / 0.5));
      const baseRadius = maxR * (0.1 + 0.9 * grow);
      const thicknessBase = Math.max(0.7, size * 0.065 * Math.pow(1 - t, 1.1) + 0.3);
      const dissolve = smoothstep(0.5, 0.9, t) * 0.9;
      const shrinkSpan = smoothstep(0.15, 0.9, t);

      const coreFade = 1 - smoothstep(0, 0.28, t);
      if (coreFade > 0.02) {
        drawCircle(canvas, cx, cy, Math.max(0.8, size * 0.13 * coreFade), rampColor(ramp, 0));
      }

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - cy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < 0.001) continue;

          const a = Math.atan2(dy, dx);
          const rawBin = Math.floor(((a + Math.PI) / (Math.PI * 2)) * bins);
          const bin = ((rawBin % bins) + bins) % bins;
          const h1 = hash2(bin, 1, binSeed);
          const h2 = hash2(bin, 2, binSeed);
          const h3 = hash2(bin, 3, binSeed);
          const h4 = hash2(bin, 4, binSeed);

          const life = 0.68 + 0.26 * h1;
          if (t >= life) continue;

          const drift = 0.86 + 0.24 * h2;
          const rBin = baseRadius * drift + size * 0.05 * t * (h4 - 0.2);
          const thickness = thicknessBase * (0.7 + 0.5 * h3);
          const spin = (h2 - 0.5) * 0.9;
          const aBin = -Math.PI + ((bin + 0.5) / bins) * Math.PI * 2 + spin * t;
          let deltaA = a - aBin;
          deltaA = Math.atan2(Math.sin(deltaA), Math.cos(deltaA));
          const arcHalf =
            (Math.PI / bins) * (1 - (0.15 + 0.25 * h3) * shrinkSpan) * (0.75 + 0.25 * h1);
          if (Math.abs(deltaA) > arcHalf) continue;

          const delta = d - rBin;
          if (Math.abs(delta) > thickness) continue;
          if (
            dissolve > 0 &&
            hash2(x, y, dissolveSeed) < dissolve * (0.5 + 0.5 * (1 - Math.abs(delta) / thickness))
          ) {
            continue;
          }
          if (fade < 0.999 && hash2(x, y, fadeSeed) > fade * 1.05) continue;

          const q = (delta + thickness) / (2 * thickness);
          let tier: number;
          if (q >= 0.62) tier = 0;
          else if (q >= 0.3) tier = 1;
          else if (q >= 0.12) tier = 2;
          else tier = 3;
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
