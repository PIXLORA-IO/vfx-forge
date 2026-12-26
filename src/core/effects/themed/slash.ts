import { createCanvas, setPixel } from '../../draw';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { frameTime, type RenderContext } from '../util';
import { axisRotation, rampColor } from './shared';

const HALF_SPAN = 1.5; // radians (~86 degrees) on each side of the bulge

interface Ember {
  angle: number;
  drift: number;
  life: number;
  birth: number;
}

/**
 * Themed slash: crescent blade arc revealed through a sweeping angular
 * window so the head races ahead, the tail catches up, and the arc thins
 * from its trailing tip, shedding a few drifting ember motes.
 */
export function renderSlash(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed, direction } = ctx;
  const rng = createRng(mixSeed(seed, 0x51a5));
  const rotation = axisRotation(direction);
  const cosR = Math.cos(rotation);
  const sinR = Math.sin(rotation);
  const center = size / 2;
  const radius = size * rng.range(0.4, 0.43);
  const thickness = Math.max(2, radius * rng.range(0.31, 0.37));
  const dissolveSeed = mixSeed(seed, 0x7a11);

  const emberCount = Math.max(3, Math.min(6, Math.round(size / 10)));
  const embers: Ember[] = [];
  for (let i = 0; i < emberCount; i += 1) {
    embers.push({
      angle: rng.range(-HALF_SPAN * 0.8, HALF_SPAN * 0.8),
      drift: rng.range(0.06, 0.16),
      life: rng.range(0.34, 0.56),
      birth: rng.range(0.12, 0.38),
    });
  }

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
          let tier: number;
          if (q > 0.78 || u >= 0.6) {
            tier = 0;
          } else if (u >= 0.28) {
            tier = 1;
          } else {
            tier = 2;
          }
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }
    }

    for (const ember of embers) {
      if (t <= ember.birth) continue;
      const local = (t - ember.birth) / ember.life;
      if (local >= 1) continue;
      const a = ember.angle + rotation;
      const r = radius * (1 + ember.drift * local);
      const px = Math.floor(center + Math.cos(a) * r);
      const py = Math.floor(center + Math.sin(a) * r);
      if (hash2(px, py, dissolveSeed) < local * 0.8) continue;
      setPixel(canvas, px, py, rampColor(ramp, local < 0.5 ? 1 : 2));
    }

    out.push(canvas);
  }

  return out;
}
