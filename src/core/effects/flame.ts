import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { FIRE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

interface Ember {
  offset: number;
  rise: number;
  sway: number;
  life: number;
  birth: number;
}

/**
 * Anchored flame: a teardrop body that flares up from the base, sways and
 * flickers with two overlapping sine tongues, sheds a few rising embers, then
 * burns down and dissolves from the tip.
 */
export function renderFlame(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0xf1a3));
  const cx = size / 2;
  const baseY = size * 0.86;
  const heightJitter = rng.range(0.92, 1.04);
  const widthJitter = rng.range(0.9, 1.08);
  const phase = rng.range(0, Math.PI * 2);
  const swayFreq = rng.range(4.4, 5.6);
  const swayPhase = rng.range(0, Math.PI * 2);
  const dissolveSeed = mixSeed(seed, 0xd15a);
  const bodySeed = mixSeed(seed, 0xb0d7);

  const emberCount = Math.max(2, Math.min(5, Math.round(size / 10)));
  const embers: Ember[] = [];
  for (let i = 0; i < emberCount; i += 1) {
    embers.push({
      offset: rng.range(-0.09, 0.09),
      rise: rng.range(0.3, 0.52),
      sway: rng.range(0.03, 0.08),
      life: rng.range(0.3, 0.5),
      birth: rng.range(0.12, 0.5),
    });
  }

  const maxHeight = size * 0.7 * heightJitter;
  const maxWidth = size * 0.25 * widthJitter;
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t < 1) {
      const grow = easeOutCubic(Math.min(1, t / 0.24));
      const burnDown = smoothstep(0.55, 1, t);
      const height = maxHeight * (0.32 + 0.68 * grow) * (1 - 0.55 * burnDown);
      const width = maxWidth * (0.55 + 0.45 * grow) * (1 - 0.35 * burnDown);
      const dissolve = burnDown * 0.85 + (burnDown > 0.72 ? (burnDown - 0.72) * 3.4 : 0);

      for (let y = 0; y < size; y += 1) {
        const py = y + 0.5;
        if (py > baseY) continue;
        const h = (baseY - py) / height;
        if (h > 1) continue;
        const taper = Math.pow(1 - h, 0.62);
        const baseBulge = Math.min(1, 0.42 + h * 3.2);
        const half = width * taper * baseBulge;
        if (half <= 0.05) continue;
        const sway =
          (Math.sin(h * swayFreq + swayPhase + t * 5.2) * 0.6 +
            Math.sin(h * 9.7 + phase - t * 7.4) * 0.4) *
          width *
          0.5 *
          h;
        const midX = cx + sway;

        for (let x = 0; x < size; x += 1) {
          const nx = (x + 0.5 - midX) / half;
          const absNx = Math.abs(nx);
          if (absNx > 1) continue;
          const edgeNoise = (hash2(x, y, bodySeed) - 0.5) * 0.16;
          if (absNx + edgeNoise > 1) continue;
          if (dissolve > 0) {
            const threshold = Math.min(1, dissolve * (0.5 + 0.5 * Math.min(1, h + absNx * 0.5)));
            if (hash2(x, y, dissolveSeed) < threshold) continue;
          }

          const heat =
            0.56 * absNx +
            0.5 * h +
            0.2 * absNx * h +
            Math.sin(h * 11 + phase + t * 8.3) * 0.05;
          let color: RGBA;
          if (heat < 0.1) {
            color = fire[0] as RGBA;
          } else if (heat < 0.3) {
            color = fire[1] as RGBA;
          } else if (heat < 0.5) {
            color = fire[2] as RGBA;
          } else if (heat < 0.68) {
            color = fire[3] as RGBA;
          } else if (heat < 0.84) {
            color = fire[4] as RGBA;
          } else {
            color = fire[5] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }

      for (const ember of embers) {
        if (t <= ember.birth) continue;
        const local = (t - ember.birth) / ember.life;
        if (local >= 1) continue;
        const ex = cx + ember.offset * size + Math.sin(local * 5 + ember.sway * 40) * ember.sway * size;
        const ey = baseY - height - ember.rise * size * easeOutCubic(local);
        const color = local < 0.45 ? (fire[1] as RGBA) : (fire[3] as RGBA);
        setPixel(canvas, Math.floor(ex), Math.floor(ey), color);
      }
    }

    out.push(canvas);
  }

  return out;
}
