import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { FIRE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { dither, frameTime, type RenderContext } from './util';

interface Tongue {
  x: number;
  height: number;
  width: number;
  delay: number;
  phase: number;
  swayPhase: number;
  swayFreq: number;
}

interface Ember {
  x: number;
  rise: number;
  sway: number;
  life: number;
  birth: number;
  phase: number;
}

/**
 * Wall of flame: a row of flame tongues across the ground flares up taller in
 * the middle, flickers with staggered growth, sheds drifting embers, and
 * burns down into a dissolving base line.
 */
export function renderFirewall(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0xf3a1));
  const baseY = size * 0.86;
  const bodySeed = mixSeed(seed, 0xb0f3);
  const dissolveSeed = mixSeed(seed, 0xd1f3);
  const tongueCount = Math.max(4, Math.min(8, Math.round(size / 5)));
  const tongues: Tongue[] = [];
  for (let i = 0; i < tongueCount; i += 1) {
    const lane = (i + 0.5) / tongueCount;
    const pos = Math.min(0.92, Math.max(0.08, lane + rng.range(-0.05, 0.05)));
    const centerBoost = 0.82 + 0.34 * Math.sin(Math.PI * pos);
    tongues.push({
      x: pos * size,
      height: size * rng.range(0.3, 0.56) * centerBoost,
      width: Math.max(0.9, size * rng.range(0.07, 0.095)),
      delay: rng.range(0, 0.16),
      phase: rng.range(0, Math.PI * 2),
      swayPhase: rng.range(0, Math.PI * 2),
      swayFreq: rng.range(4.2, 5.6),
    });
  }
  const emberCount = Math.max(3, Math.min(8, Math.round(size / 6)));
  const embers: Ember[] = [];
  for (let i = 0; i < emberCount; i += 1) {
    embers.push({
      x: rng.range(0.12, 0.88) * size,
      rise: size * rng.range(0.24, 0.48),
      sway: size * rng.range(0.02, 0.06),
      life: rng.range(0.28, 0.42),
      birth: rng.range(0.04, 0.46),
      phase: rng.range(0, Math.PI * 2),
    });
  }

  const heatGrid = new Float32Array(size * size);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t < 1) {
      const burn = smoothstep(0.56, 0.98, t);
      const dissolve = Math.min(1.2, burn * 1.02 + (burn > 0.7 ? (burn - 0.7) * 1.2 : 0));
      const baseFade = 1 - smoothstep(0.42, 0.92, t);

      // Glowing base line anchors the wall to the ground.
      if (baseFade > 0.02) {
        const bandRows = Math.max(1, Math.round(size * 0.045));
        const startY = Math.floor(baseY);
        const left = Math.floor(size * 0.07);
        const right = Math.ceil(size * 0.93);
        for (let row = 0; row < bandRows; row += 1) {
          const y = startY + row;
          if (y >= size) break;
          for (let x = left; x <= right; x += 1) {
            if (!dither(x + row, y)) continue;
            if (hash2(x, y, dissolveSeed) > baseFade * 1.05) continue;
            setPixel(canvas, x, y, row === 0 ? (fire[2] as RGBA) : (fire[4] as RGBA));
          }
        }
      }

      if (dissolve < 1) {
        heatGrid.fill(9);
        for (const tongue of tongues) {
          const grow = easeOutCubic(Math.min(1, Math.max(0, (t - tongue.delay) / 0.26)));
          const height = Math.max(0.6, tongue.height * (0.3 + 0.7 * grow) * (1 - 0.68 * burn));
          const width = tongue.width * (0.55 + 0.45 * grow) * (1 - 0.4 * burn);
          const minY = Math.max(0, Math.floor(baseY - height));
          for (let y = minY; y < size; y += 1) {
            const py = y + 0.5;
            if (py > baseY) break;
            const h = (baseY - py) / height;
            if (h < 0 || h > 1) continue;
            const taper = Math.pow(1 - h, 0.62);
            const bulge = Math.min(1, 0.5 + h * 3);
            const half = width * taper * bulge;
            if (half <= 0.05) continue;
            const sway =
              (Math.sin(h * tongue.swayFreq + tongue.swayPhase + t * 5.2) * 0.6 +
                Math.sin(h * 9.7 + tongue.phase - t * 7.4) * 0.4) *
              width *
              0.55 *
              h;
            const midX = tongue.x + sway;
            const minX = Math.max(0, Math.floor(midX - half));
            const maxX = Math.min(size - 1, Math.ceil(midX + half));
            for (let x = minX; x <= maxX; x += 1) {
              const nx = (x + 0.5 - midX) / half;
              const absNx = Math.abs(nx);
              if (absNx > 1) continue;
              if (absNx + (hash2(x, y, bodySeed) - 0.5) * 0.16 > 1) continue;
              const heat =
                0.52 * absNx +
                0.46 * h +
                0.18 * absNx * h +
                Math.sin(h * 11 + tongue.phase + t * 8.3) * 0.05;
              const cell = y * size + x;
              if (heat < (heatGrid[cell] as number)) heatGrid[cell] = heat;
            }
          }
        }

        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const heat = heatGrid[y * size + x] as number;
            if (heat > 8) continue;
            if (hash2(x, y, dissolveSeed) < dissolve * (0.35 + 0.85 * heat)) continue;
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
      }

      for (const ember of embers) {
        if (t <= ember.birth) continue;
        const local = (t - ember.birth) / ember.life;
        if (local >= 1) continue;
        const ex = ember.x + Math.sin(local * 5 + ember.phase) * ember.sway;
        const ey = baseY - size * 0.08 - ember.rise * easeOutCubic(local);
        const color = local < 0.45 ? (fire[1] as RGBA) : (fire[3] as RGBA);
        setPixel(canvas, Math.floor(ex), Math.floor(ey), color);
      }
    }

    out.push(canvas);
  }

  return out;
}
