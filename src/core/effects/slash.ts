import { createCanvas, setPixel } from '../draw';
import { SLASH_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

const HALF_SPAN = 1.5; // radians (~86 degrees) on each side of the bulge

/**
 * Crescent blade arc. The arc is the difference of two equal circles offset by
 * the blade thickness, rotated by direction, and revealed through a sweeping
 * angular window: the head races ahead, the tail follows and catches up, so
 * the arc thins from its trailing tip as the slash finishes.
 */
export function renderSlash(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed, direction } = ctx;
  const slash = resolveRamp(ctx.ramp, SLASH_RAMP);
  const rng = createRng(mixSeed(seed, 0x51a5));
  const rotation = direction === 'horizontal' ? 0 : direction === 'vertical' ? Math.PI / 2 : Math.PI / 4;
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  const center = size / 2;
  const radius = size * rng.range(0.4, 0.43);
  const thickness = Math.max(2, radius * rng.range(0.31, 0.37));
  const dissolveSeed = mixSeed(seed, 0x7a11);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const headProgress = Math.min(1, Math.max(0, (t + 0.22) / 0.66));
    const tailProgress = Math.min(1, Math.max(0, (t - 0.12) / 0.88));

    if (headProgress > tailProgress) {
      const headAngle = -HALF_SPAN + 2 * HALF_SPAN * headProgress;
      const tailAngle = -HALF_SPAN + 2 * HALF_SPAN * tailProgress;
      const span = headAngle - tailAngle;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - center;
          const dy = y + 0.5 - center;
          const rx = dx * cosR + dy * sinR;
          const ry = -dx * sinR + dy * cosR;
          const r = Math.sqrt(rx * rx + ry * ry);
          if (r > radius || r === 0) continue;

          const theta = Math.atan2(ry, rx);
          if (theta < tailAngle || theta > headAngle) continue;
          const q = (theta - tailAngle) / span;
          const taper = Math.pow(Math.max(0, Math.sin(Math.PI * q)), 0.45);
          const blade = thickness * taper;
          if (blade <= 0.05) continue;

          const sinT = Math.sin(theta);
          const disc = radius * radius - blade * blade * sinT * sinT;
          if (disc <= 0) continue;
          const inner = -blade * Math.cos(theta) + Math.sqrt(disc);
          if (r <= inner) continue;

          if (q < 0.28 && hash2(x, y, dissolveSeed) < (0.28 - q) * 2.6) continue;

          const u = (r - inner) / (radius - inner);
          let color: RGBA;
          if (q > 0.78 || u >= 0.6) {
            color = slash[0] as RGBA;
          } else if (u >= 0.28) {
            color = slash[1] as RGBA;
          } else {
            color = slash[2] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
