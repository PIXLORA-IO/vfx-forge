import { createCanvas, setPixel } from '../draw';
import { easeOutCubic, smoothstep } from '../math';
import { FIRE_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { FacingDirection, PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

interface Ember {
  angle: number;
  speed: number;
  life: number;
  birth: number;
}

const FACING_ANGLES: Record<FacingDirection, number> = {
  right: 0,
  down: Math.PI / 2,
  left: Math.PI,
  up: -Math.PI / 2,
};

/**
 * Directional gun-tip flash: a white-hot core with a long forward spike, two
 * angled side prongs, a short rear stub, and forward sparks. It punches out
 * along the facing axis, peaks, then dithers away.
 */
export function renderMuzzleFlash(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed, facing } = ctx;
  const fire = resolveRamp(ctx.ramp, FIRE_RAMP);
  const rng = createRng(mixSeed(seed, 0x3a2f));
  const facingAngle = FACING_ANGLES[facing];
  const dirX = Math.cos(facingAngle);
  const dirY = Math.sin(facingAngle);
  const center = size / 2;
  // Anchor the flash near the gun tip, shifted opposite to the firing direction.
  const originX = center - dirX * size * 0.2;
  const originY = center - dirY * size * 0.2;

  const mainJitter = rng.range(0.9, 1.08);
  const coreJitter = rng.range(0.9, 1.1);
  const prongAngle = rng.range(0.58, 0.78);
  const prongRatio = rng.range(0.5, 0.66);
  const rearRatio = rng.range(0.14, 0.2);

  const emberCount = Math.max(2, Math.min(5, Math.round(size / 10)));
  const embers: Ember[] = [];
  for (let i = 0; i < emberCount; i += 1) {
    embers.push({
      angle: rng.range(-0.42, 0.42),
      speed: size * rng.range(0.42, 0.66),
      life: rng.range(0.48, 0.72),
      birth: rng.range(0.08, 0.2),
    });
  }

  const dissolveSeed = mixSeed(seed, 0xfa5e);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const grow = easeOutCubic(Math.min(1, t / 0.22));
    const fade = 1 - smoothstep(0.22, 0.95, t);

    if (fade > 0) {
      const coreRadius = Math.max(0.8, size * (0.03 + 0.05 * grow) * (0.45 + 0.55 * fade) * coreJitter);
      const mainLength = size * (0.14 + 0.42 * grow) * fade * mainJitter;
      const prongLength = mainLength * prongRatio;
      const rearLength = mainLength * rearRatio;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - originX;
          const dy = y + 0.5 - originY;
          const d = Math.sqrt(dx * dx + dy * dy);
          const a = Math.atan2(dy, dx) - facingAngle;
          const forward = Math.pow(Math.max(0, Math.cos(a)), 40);
          const prongA = Math.pow(Math.max(0, Math.cos(a - prongAngle)), 56);
          const prongB = Math.pow(Math.max(0, Math.cos(a + prongAngle)), 56);
          const rear = Math.pow(Math.max(0, Math.cos(a - Math.PI)), 56);
          const reach = coreRadius + mainLength * forward + prongLength * (prongA + prongB) + rearLength * rear;
          if (d > reach) continue;
          if (fade < 0.98 && hash2(x, y, dissolveSeed) > fade * 1.05) continue;

          const q = reach > 0 ? d / reach : 0;
          let color: RGBA;
          if (d <= coreRadius * 0.85) {
            color = fire[0] as RGBA;
          } else if (q < 0.38) {
            color = fire[1] as RGBA;
          } else if (q < 0.72) {
            color = fire[2] as RGBA;
          } else {
            color = fire[3] as RGBA;
          }
          setPixel(canvas, x, y, color);
        }
      }
    }

    for (const ember of embers) {
      if (t <= ember.birth) continue;
      const local = (t - ember.birth) / ember.life;
      if (local >= 1) continue;
      const dist = ember.speed * easeOutCubic(local);
      const angle = facingAngle + ember.angle;
      const px = Math.floor(originX + Math.cos(angle) * dist);
      const py = Math.floor(originY + Math.sin(angle) * dist);
      const color = local < 0.45 ? (fire[1] as RGBA) : (fire[3] as RGBA);
      setPixel(canvas, px, py, color);
      if (size >= 40 && local < 0.5) {
        // Short streak trailing back toward the muzzle.
        setPixel(canvas, px - Math.round(dirX), py - Math.round(dirY), fire[2] as RGBA);
      }
    }

    out.push(canvas);
  }

  return out;
}
