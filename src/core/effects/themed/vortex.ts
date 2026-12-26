import { createCanvas, drawCircle, linePixels, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Particle {
  armAngle: number;
  frac: number;
  jitter: number;
}

/**
 * Themed vortex: several spiral arms of particles swirl around a glowing eye
 * while the whole spiral expands and dissolves. Inner particles burn hotter
 * than the outer rim.
 */
export function renderVortex(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x70e7));
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.42 * rng.range(0.95, 1.05);
  const armCount = size >= 24 ? 4 : 3;
  const perArm = Math.max(5, Math.ceil(Math.max(15, Math.round(size * 0.6)) / armCount));
  const twist = rng.range(2.2, 3.0);
  const spin = rng.range(1.7, 2.5) * (rng.next() < 0.5 ? 1 : -1);
  const particles: Particle[] = [];
  for (let arm = 0; arm < armCount; arm += 1) {
    const armAngle = (arm / armCount) * Math.PI * 2 + rng.range(-0.25, 0.25);
    for (let j = 0; j < perArm; j += 1) {
      particles.push({
        armAngle,
        frac: (j + 1) / perArm,
        jitter: rng.range(-0.09, 0.09),
      });
    }
  }
  const fadeSeed = mixSeed(seed, 0xfade);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.6, 0.97, t);

    if (fade > 0.001) {
      const appear = 0.45 + 0.55 * smoothstep(0, 0.12, t);
      const expansion = 0.3 + 0.7 * easeOutCubic(t);
      const dir = Math.sign(spin) || 1;

      for (const particle of particles) {
        const rad = maxR * particle.frac * expansion * appear + 0.4;
        const angle =
          particle.armAngle +
          dir * (particle.frac * twist + t * Math.abs(spin) * 2) +
          particle.jitter;
        const headX = cx + Math.cos(angle) * rad;
        const headY = cy + Math.sin(angle) * rad;
        const tailAngle = angle - dir * 0.3;
        const tailX = cx + Math.cos(tailAngle) * rad * 0.8;
        const tailY = cy + Math.sin(tailAngle) * rad * 0.8;
        const pixels = linePixels(
          Math.round(tailX),
          Math.round(tailY),
          Math.round(headX),
          Math.round(headY),
        );
        const last = pixels.length - 1;
        for (let p = 0; p <= last; p += 1) {
          const [px, py] = pixels[p] as [number, number];
          if (fade < 0.999 && hash2(px, py, fadeSeed) > fade * 1.05) continue;
          const along = last === 0 ? 1 : p / last;
          let tier: number;
          if (along >= 0.7) tier = particle.frac < 0.5 ? 0 : 1;
          else if (along >= 0.35) tier = particle.frac < 0.5 ? 1 : 2;
          else tier = 3;
          setPixel(canvas, px, py, rampColor(ramp, tier));
        }
      }

      // Glowing eye at the center of the swirl.
      const eyeR = Math.max(
        0.8,
        size * 0.065 * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, t * 1.2))) * (0.6 + 0.4 * fade),
      );
      drawCircle(canvas, cx, cy, eyeR, rampColor(ramp, 1));
      drawCircle(canvas, cx, cy, Math.max(0.45, eyeR * 0.55), rampColor(ramp, 0));
    }

    out.push(canvas);
  }

  return out;
}
