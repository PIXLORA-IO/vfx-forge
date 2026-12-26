import { createCanvas, setPixel } from '../../draw';
import { clamp, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { axisRotation, rampColor } from './shared';

interface Ember {
  u: number;
  v: number;
  drift: number;
  birth: number;
  life: number;
}

/**
 * Themed trail: a comet-like head flies along the chosen axis dragging a
 * tapering, gently wobbling tail that dithers and crumbles from the back.
 * A few loose embers drift off the tail as it fades.
 */
export function renderTrail(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed, direction } = ctx;
  const rng = createRng(mixSeed(seed, 0x7a11));
  const rotation = axisRotation(direction);
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  const center = size / 2;
  const maxHalf = size * (direction === 'diagonal' ? 0.7 : 0.5);
  const headJitter = rng.range(0.92, 1.08);
  const headBase = size * 0.08 * headJitter;
  const wobblePhase = rng.range(0, Math.PI * 2);
  const wobbleAmp = rng.range(0.02, 0.045) * size;
  const emberCount = Math.max(3, Math.min(7, Math.round(size / 6)));
  const embers: Ember[] = [];
  for (let i = 0; i < emberCount; i += 1) {
    embers.push({
      u: rng.range(0.2, 1),
      v: rng.range(-1, 1),
      drift: rng.range(-1, 1) * size * 0.12,
      birth: rng.range(0.05, 0.4),
      life: rng.range(0.3, 0.5),
    });
  }
  const trailSeed = mixSeed(seed, 0x7a12);
  const fadeSeed = mixSeed(seed, 0xfade);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.78, 0.97, t);

    if (fade > 0.001) {
      const travel = smoothstep(0, 0.85, t);
      const headLx = maxHalf * (1.44 * travel - 0.72);
      const headRadius = Math.max(
        0.9,
        headBase * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, t * 1.15))) * (0.55 + 0.45 * fade),
      );
      const trailLength = size * 0.34 * (0.4 + 0.6 * (1 - t));

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - center;
          const dy = y + 0.5 - center;
          const lx = dx * cosR + dy * sinR;
          const ly = -dx * sinR + dy * cosR;
          const wobble =
            Math.sin(lx * 0.35 + t * 6 + wobblePhase) *
            wobbleAmp *
            clamp((headLx - lx) / Math.max(1, trailLength), 0, 1);
          const lyW = ly - wobble;
          const hd = Math.hypot(lx - headLx, lyW);

          let tier = -1;
          if (hd <= headRadius) {
            const shade = hd / headRadius;
            if (!(shade > 0.85 && !dither(x, y))) tier = shade < 0.55 ? 0 : 1;
          } else if (lx <= headLx && lx >= headLx - trailLength) {
            const behind = (headLx - lx) / trailLength;
            const halfW = headRadius * 0.92 * Math.pow(1 - behind, 1.2) * (0.8 + 0.2 * (1 - t));
            if (halfW > 0.25 && Math.abs(lyW) <= halfW) {
              const u = Math.abs(lyW) / halfW;
              const ditherSkip = u > 0.72 && !dither(x, y);
              const dissolve = behind > 0.62 && hash2(x, y, trailSeed) < (behind - 0.62) / 0.38;
              if (!ditherSkip && !dissolve) {
                if (u < 0.45 && behind < 0.45) tier = 0;
                else if (u < 0.75 && behind < 0.65) tier = 1;
                else if (behind < 0.78) tier = 2;
                else tier = 3;
              }
            }
          }
          if (tier < 0) continue;
          if (fade < 0.999 && hash2(x, y, fadeSeed) > fade * 1.05) continue;
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }

      for (const ember of embers) {
        if (t <= ember.birth) continue;
        const local = (t - ember.birth) / ember.life;
        if (local >= 1) continue;
        const along = headLx - maxHalf * 0.3 * ember.u - size * 0.1;
        const lateral = ember.v * headRadius + ember.drift * local;
        const wx = center + cosR * along - sinR * lateral;
        const wy = center + sinR * along + cosR * lateral;
        const px = Math.floor(wx);
        const py = Math.floor(wy);
        if (px < 0 || py < 0 || px >= size || py >= size) continue;
        if (fade < 0.999 && hash2(px, py, fadeSeed) > fade * 1.05) continue;
        setPixel(canvas, px, py, rampColor(ramp, local < 0.5 ? 1 : 3));
      }
    }

    out.push(canvas);
  }

  return out;
}
