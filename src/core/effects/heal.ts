import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { HEAL_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { dither, frameTime, type RenderContext } from './util';

interface Sparkle {
  x: number;
  startY: number;
  rise: number;
  size: number; // 1 = compact plus, 2 = wide plus
  phase: number;
  life: number;
  birth: number;
}

/**
 * Healing sparkles: plus-shaped motes rise from a soft ground ring, drifting
 * upward while they shrink and dither away. A few are wide five-pixel crosses;
 * the rest are compact three-pixel pluses.
 */
export function renderHeal(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const heal = resolveRamp(ctx.ramp, HEAL_RAMP);
  const rng = createRng(mixSeed(seed, 0x4ea1));
  const center = size / 2;
  const ringY = size * 0.74;
  const count = Math.max(6, Math.min(14, Math.round(size / 3.2)));
  const sparkles: Sparkle[] = [];
  for (let i = 0; i < count; i += 1) {
    // The final two sparkles are held back so a couple of motes always carry the tail.
    const late = i >= count - 2;
    sparkles.push({
      x: center + rng.range(-0.3, 0.3) * size,
      startY: size * rng.range(0.6, 0.86),
      rise: size * rng.range(0.34, 0.56),
      size: late ? 2 : rng.next() < 0.35 ? 2 : 1,
      phase: rng.range(0, Math.PI * 2),
      life: late ? 0.62 : rng.range(0.44, 0.62),
      birth: i === 0 ? 0 : late ? 0.3 + (i - (count - 2)) * 0.04 : rng.range(0.05, 0.36),
    });
  }
  const fadeSeed = mixSeed(seed, 0x4ea2);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    // Ground ring expands and dithers out during the first half.
    const ringFade = 1 - smoothstep(0.3, 0.72, t);
    if (ringFade > 0) {
      const radius = size * (0.1 + 0.24 * easeOutCubic(Math.min(1, t / 0.7)));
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
          const color = delta < half * 0.45 ? (heal[1] as RGBA) : (heal[2] as RGBA);
          setPixel(canvas, x, y, color);
        }
      }
    }

    for (const sparkle of sparkles) {
      if (t < sparkle.birth) continue;
      const local = (t - sparkle.birth) / sparkle.life;
      if (local >= 1) continue;
      const appear = smoothstep(0, 0.12, local);
      const die = 1 - smoothstep(0.62, 0.97, local);
      if (die <= 0.01) continue;

      const eased = 0.3 * local + 0.7 * easeOutCubic(local);
      const px = sparkle.x + Math.sin(local * 5 + sparkle.phase) * size * 0.025;
      const py = sparkle.startY - sparkle.rise * eased;
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      const wide = sparkle.size === 2 && appear > 0.4 && local < 0.72;

      const place = (x: number, y: number, color: RGBA): void => {
        if (die < 0.99 && hash2(x, y, fadeSeed) > die * 1.05) return;
        setPixel(canvas, x, y, color);
      };

      if (wide) {
        const tipColor = heal[4] as RGBA;
        place(cx - 2, cy, tipColor);
        place(cx + 2, cy, tipColor);
        place(cx, cy - 2, tipColor);
        place(cx, cy + 2, tipColor);
      }
      const armColor = (wide ? heal[1] : heal[2]) as RGBA;
      place(cx - 1, cy, armColor);
      place(cx + 1, cy, armColor);
      place(cx, cy - 1, armColor);
      place(cx, cy + 1, armColor);
      place(cx, cy, heal[0] as RGBA);
    }

    out.push(canvas);
  }

  return out;
}
