import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { ENERGY_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { dither, frameTime, type RenderContext } from './util';

const ROTATIONS = {
  horizontal: 0,
  vertical: Math.PI / 2,
  diagonal: Math.PI / 4,
} as const;

const BINS = 18; // width-pulse segments along the beam

/**
 * Energy beam that punches out from the center along the chosen axis: a
 * white-hot core, a pale halo, and a checker-dithered outer glow. The width
 * pulses along the beam in seeded segments and flickers frame to frame.
 */
export function renderBeam(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed, direction } = ctx;
  const energy = resolveRamp(ctx.ramp, ENERGY_RAMP);
  const rng = createRng(mixSeed(seed, 0xbea3));
  const rotation = ROTATIONS[direction];
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  const center = size / 2;
  const baseWidth = Math.max(0.5, size * 0.024 * rng.range(0.9, 1.2));
  const haloScale = rng.range(1.9, 2.4);
  const glowScale = rng.range(3.6, 4.4);
  // A diagonal beam reaches corner to corner; straight beams span the canvas.
  const maxHalf = size * (direction === 'diagonal' ? 0.7 : 0.5);
  const pulseSeed = mixSeed(seed, 0xb1a5);
  const flickerSeed = mixSeed(seed, 0xf11c);
  const fadeSeed = mixSeed(seed, 0xfade);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const grow = easeOutCubic(Math.min(1, t / 0.2));
    const fade = 1 - smoothstep(0.42, 0.96, t);

    if (fade > 0) {
      const halfLength = maxHalf * (0.42 + 0.58 * grow);
      const flicker = 0.82 + 0.32 * hash2(index, 3, flickerSeed);

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - center;
          const dy = y + 0.5 - center;
          const lx = dx * cosR + dy * sinR;
          const ly = -dx * sinR + dy * cosR;
          if (Math.abs(lx) > halfLength) continue;

          const xNorm = Math.abs(lx) / halfLength;
          const capTaper = Math.sqrt(Math.max(0, 1 - Math.pow(xNorm, 8)));
          const bin = Math.min(BINS - 1, Math.max(0, Math.floor((lx / maxHalf) * 0.5 * BINS + BINS / 2)));
          const core = baseWidth * flicker * (0.82 + 0.36 * hash2(bin, 5, pulseSeed)) * capTaper;
          const absLy = Math.abs(ly);
          if (absLy > core * glowScale) continue;
          if (fade < 0.98 && hash2(x, y, fadeSeed) > fade * 1.05) continue;

          if (absLy <= core) {
            setPixel(canvas, x, y, energy[0] as RGBA);
          } else if (absLy <= core * haloScale) {
            setPixel(canvas, x, y, energy[1] as RGBA);
          } else if (dither(x, y)) {
            const color = hash2(bin, 23, pulseSeed) < 0.35 ? energy[3] : energy[2];
            setPixel(canvas, x, y, color as RGBA);
          }
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
