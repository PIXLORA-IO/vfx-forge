import { createCanvas, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Mote {
  x: number;
  startY: number;
  rise: number;
  kind: number; // 1 = single pixel, 2 = compact plus, 3 = wide plus
  phase: number;
  life: number;
  birth: number;
}

/**
 * Themed motes: twinkling pixel sparkles and plus-shaped glints rise from a
 * soft ground ring, drifting upward while they shrink and dither away. The
 * last two motes are held back so a couple always carry the tail.
 */
export function renderMotes(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x307e));
  const center = size / 2;
  const ringY = size * 0.74;
  const count = Math.max(7, Math.min(16, Math.round(size / 2.3)));
  const motes: Mote[] = [];
  for (let i = 0; i < count; i += 1) {
    const late = i >= count - 2;
    const roll = rng.next();
    motes.push({
      x: center + rng.range(-0.32, 0.32) * size,
      startY: size * rng.range(0.58, 0.86),
      rise: size * rng.range(0.34, 0.56),
      kind: late ? 2 : roll < 0.3 ? 3 : roll < 0.65 ? 1 : 2,
      phase: rng.range(0, Math.PI * 2),
      life: late ? 0.62 : rng.range(0.44, 0.6),
      birth: i === 0 ? 0 : late ? 0.26 + (i - (count - 2)) * 0.04 : rng.range(0.04, 0.28),
    });
  }
  const fadeSeed = mixSeed(seed, 0x307f);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    // Ground ring expands and dithers out early.
    const ringFade = 1 - smoothstep(0.25, 0.65, t);
    if (ringFade > 0) {
      const radius = size * (0.08 + 0.22 * easeOutCubic(Math.min(1, t / 0.6)));
      const half = Math.max(0.75, size * 0.045);
      const squash = 0.42;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - center;
          const dy = (y + 0.5 - ringY) / squash;
          const delta = Math.abs(Math.sqrt(dx * dx + dy * dy) - radius);
          if (delta > half) continue;
          if (!dither(x, y)) continue;
          if (hash2(x, y, fadeSeed) > ringFade * 1.05) continue;
          setPixel(canvas, x, y, rampColor(ramp, delta < half * 0.45 ? 1 : 2));
        }
      }
    }

    for (const mote of motes) {
      if (t < mote.birth) continue;
      const local = (t - mote.birth) / mote.life;
      if (local >= 1) continue;
      const appear = smoothstep(0, 0.12, local);
      const die = 1 - smoothstep(0.62, 0.97, local);
      if (die <= 0.01) continue;

      const eased = 0.3 * local + 0.7 * easeOutCubic(local);
      const px = mote.x + Math.sin(local * 5 + mote.phase) * size * 0.03;
      const py = mote.startY - mote.rise * eased;
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      const place = (x: number, y: number, color: RGBA): void => {
        if (die < 0.99 && hash2(x, y, fadeSeed) > die * 1.05) return;
        setPixel(canvas, x, y, color);
      };

      if (mote.kind === 1) {
        place(cx, cy, local < 0.5 ? rampColor(ramp, 0) : rampColor(ramp, 1));
        continue;
      }

      const wide = mote.kind === 3 && appear > 0.4 && local < 0.72;
      if (wide) {
        const tipColor = rampColor(ramp, 3);
        place(cx - 2, cy, tipColor);
        place(cx + 2, cy, tipColor);
        place(cx, cy - 2, tipColor);
        place(cx, cy + 2, tipColor);
      }
      const armColor = local < 0.5 ? rampColor(ramp, 1) : rampColor(ramp, 2);
      place(cx - 1, cy, armColor);
      place(cx + 1, cy, armColor);
      place(cx, cy - 1, armColor);
      place(cx, cy + 1, armColor);
      place(cx, cy, rampColor(ramp, 0));
    }

    out.push(canvas);
  }

  return out;
}
