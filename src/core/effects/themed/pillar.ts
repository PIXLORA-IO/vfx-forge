import { createCanvas, drawCircle, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Mote {
  offset: number;
  rise: number;
  life: number;
  birth: number;
}

/**
 * Themed pillar: a column of energy flares up from a ground ring, sways as
 * it rises with banded shading, sheds rising motes, then burns down and
 * dissolves while the base ring dithers away.
 */
export function renderPillar(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0xb11a));
  const cx = size / 2;
  const baseY = size * 0.9;
  const heightJitter = rng.range(0.94, 1.04);
  const widthJitter = rng.range(0.9, 1.1);
  const phase = rng.range(0, Math.PI * 2);
  const swayPhase = rng.range(0, Math.PI * 2);
  const grainSeed = mixSeed(seed, 0xb1a7);
  const dissolveSeed = mixSeed(seed, 0xd1a5);
  const maxHeight = size * 0.8 * heightJitter;
  const maxHalf = Math.max(0.9, size * 0.11 * widthJitter);

  const moteCount = Math.max(3, Math.min(7, Math.round(size / 7)));
  const motes: Mote[] = [];
  for (let i = 0; i < moteCount; i += 1) {
    motes.push({
      offset: rng.range(-0.12, 0.12),
      rise: rng.range(0.3, 0.5),
      life: rng.range(0.34, 0.52),
      birth: rng.range(0.06, 0.3),
    });
  }
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.55, 0.95, t);

    if (fade > 0.001) {
      const grow = easeOutCubic(Math.min(1, t / 0.2));
      const burnDown = smoothstep(0.55, 0.95, t);
      const height = maxHeight * (0.12 + 0.88 * grow) * (1 - 0.55 * burnDown);
      const width = maxHalf * (0.55 + 0.45 * grow) * (1 - 0.35 * burnDown);

      // Base flare and dithered ground ring anchor the column.
      const flareRadius = Math.max(0.8, size * 0.075 * (0.55 + 0.45 * grow) * (0.45 + 0.55 * fade));
      drawCircle(canvas, cx, baseY, flareRadius, rampColor(ramp, 0));
      const ringFade = 1 - smoothstep(0.35, 0.8, t);
      if (ringFade > 0.01) {
        const ringRadius = size * (0.06 + 0.22 * easeOutCubic(Math.min(1, t / 0.55)));
        const ringHalf = Math.max(0.6, size * 0.04);
        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const dx = x + 0.5 - cx;
            const dy = (y + 0.5 - baseY) / 0.35;
            const delta = Math.abs(Math.sqrt(dx * dx + dy * dy) - ringRadius);
            if (delta > ringHalf) continue;
            if (!dither(x, y)) continue;
            if (hash2(x, y, dissolveSeed) > ringFade * 1.05) continue;
            setPixel(canvas, x, y, rampColor(ramp, delta < ringHalf * 0.45 ? 1 : 2));
          }
        }
      }

      for (let y = 0; y < size; y += 1) {
        const py = y + 0.5;
        if (py > baseY) continue;
        const h = (baseY - py) / height;
        if (h < 0 || h > 1) continue;
        const taper = Math.pow(1 - h, 0.5) * Math.min(1, 0.55 + h * 2.4);
        const half = width * taper;
        if (half <= 0.05) continue;
        const sway =
          (Math.sin(h * 3.2 + phase + t * 4.6) * 0.75 + Math.sin(h * 5.3 + swayPhase - t * 3.1) * 0.25) *
          width *
          0.35 *
          h;
        const midX = cx + sway;

        for (let x = 0; x < size; x += 1) {
          const nx = (x + 0.5 - midX) / half;
          const absNx = Math.abs(nx);
          if (absNx > 1) continue;
          const edgeNoise = (hash2(x, y, grainSeed) - 0.5) * 0.16;
          if (absNx + edgeNoise > 1) continue;
          if (fade < 0.999 && hash2(x, y, dissolveSeed) > fade * 1.05) continue;

          const heat =
            0.56 * absNx + 0.5 * h + 0.18 * absNx * h + Math.sin(h * 10 + phase + t * 6.4) * 0.05;
          let tier: number;
          if (heat < 0.12) tier = 0;
          else if (heat < 0.34) tier = 1;
          else if (heat < 0.54) tier = 2;
          else if (heat < 0.72) tier = 3;
          else tier = 4;
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }

      for (const mote of motes) {
        if (t <= mote.birth) continue;
        const local = (t - mote.birth) / mote.life;
        if (local >= 1) continue;
        const mx = cx + mote.offset * size + Math.sin(local * 5 + phase) * size * 0.03;
        const my = baseY - height - mote.rise * size * easeOutCubic(local);
        if (fade < 0.999 && hash2(Math.floor(mx), Math.floor(my), dissolveSeed) > fade * 1.05) continue;
        setPixel(canvas, Math.floor(mx), Math.floor(my), rampColor(ramp, local < 0.45 ? 1 : 2));
      }
    }

    out.push(canvas);
  }

  return out;
}
