import { createCanvas, drawCircle, drawLine, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Droplet {
  angle: number;
  speed: number;
  radius: number;
  life: number;
  birth: number;
}

/**
 * Themed geyser: an early central jet tongue shoots up from a pulsing ground
 * ring, then droplets launch upward in seeded arcs, trailing streaks and
 * falling back under gravity until they fade out.
 */
export function renderGeyser(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x9e75));
  const cx = size / 2;
  const baseY = size * 0.88;
  const gravity = size * 0.5;
  const count = Math.max(8, Math.min(18, Math.round(size / 2.6)));
  const droplets: Droplet[] = [];
  for (let i = 0; i < count; i += 1) {
    droplets.push({
      angle: -Math.PI / 2 + rng.range(-0.5, 0.5),
      speed: rng.range(0.45, 0.85) * size,
      radius: rng.range(0.7, 1.1),
      life: rng.range(0.55, 0.78),
      birth: i === 0 ? 0 : rng.range(0, 0.2),
    });
  }
  const fadeSeed = mixSeed(seed, 0x9e76);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t < 1) {
      // Central jet tongue that shoots up first and fades quickly.
      const jetFade = 1 - smoothstep(0.08, 0.42, t);
      if (jetFade > 0.02) {
        const jetHeight = Math.max(0.8, size * 0.55 * (0.2 + 0.8 * easeOutCubic(Math.min(1, t / 0.2))));
        const baseWidth = Math.max(0.75, size * 0.09 * jetFade);
        for (let y = 0; y < size; y += 1) {
          const py = y + 0.5;
          if (py > baseY) continue;
          const h = (baseY - py) / jetHeight;
          if (h > 1) continue;
          const half = baseWidth * Math.pow(1 - h, 0.7) + 0.35;
          for (let x = 0; x < size; x += 1) {
            const absDx = Math.abs(x + 0.5 - cx);
            if (absDx > half) continue;
            if (absDx > half * 0.55 && !dither(x, y)) continue;
            setPixel(canvas, x, y, rampColor(ramp, absDx < half * 0.45 ? 0 : 1));
          }
        }
        drawCircle(canvas, cx, baseY, Math.max(0.8, size * 0.075 * jetFade), rampColor(ramp, 0));
      }

      // Ground ring pulse.
      const ringFade = 1 - smoothstep(0.35, 0.8, t);
      if (ringFade > 0.01) {
        const radius = size * (0.08 + 0.24 * easeOutCubic(Math.min(1, t / 0.65)));
        const half = Math.max(0.6, size * 0.045);
        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const dx = x + 0.5 - cx;
            const dy = (y + 0.5 - baseY) / 0.42;
            const delta = Math.abs(Math.sqrt(dx * dx + dy * dy) - radius);
            if (delta > half) continue;
            if (!dither(x, y)) continue;
            if (hash2(x, y, fadeSeed) > ringFade * 1.05) continue;
            setPixel(canvas, x, y, rampColor(ramp, delta < half * 0.45 ? 1 : 2));
          }
        }
      }

      for (const drop of droplets) {
        if (t <= drop.birth) continue;
        const local = (t - drop.birth) / drop.life;
        if (local >= 1) continue;
        const dx = Math.cos(drop.angle);
        const dy = Math.sin(drop.angle);
        const pos = (u: number): [number, number] => [
          cx + dx * drop.speed * u,
          baseY + dy * drop.speed * u + 0.5 * gravity * u * u,
        ];
        const [hx, hy] = pos(local);
        const [tx, ty] = pos(Math.max(0, local - 0.12));
        drawLine(canvas, Math.round(tx), Math.round(ty), Math.round(hx), Math.round(hy), rampColor(ramp, local > 0.55 ? 4 : 3));
        const shrink = local > 0.7 ? 1 - ((local - 0.7) / 0.3) * 0.6 : 1;
        let tier = 0;
        if (local >= 0.8) tier = 3;
        else if (local >= 0.55) tier = 2;
        else if (local >= 0.3) tier = 1;
        drawCircle(canvas, hx, hy, Math.max(0.55, drop.radius * shrink), rampColor(ramp, tier));
        if (local < 0.5) setPixel(canvas, Math.floor(hx), Math.floor(hy), rampColor(ramp, 0));
      }
    }

    out.push(canvas);
  }

  return out;
}
