import { createCanvas, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

interface Debris {
  angle: number;
  speed: number;
}

/**
 * Themed cyclone: a swaying funnel that is narrow at the top and wide at the
 * ground, wrapped in twisted stripes with ragged edges. Debris dots orbit up
 * its wall while a dithered dust ring spreads below; the funnel then burns
 * down and dissolves.
 */
export function renderCyclone(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0xc7c1));
  const cx = size / 2;
  const groundY = size * 0.9;
  const maxHeight = size * 0.8 * rng.range(0.95, 1.04);
  const maxWidth = size * 0.3 * rng.range(0.92, 1.06);
  const swayPhase = rng.range(0, Math.PI * 2);
  const swayFreq = rng.range(2.4, 3.2);
  const stripePhase = rng.range(0, Math.PI * 2);
  const stripeFreq = rng.range(9, 13);
  const twist = rng.range(1.8, 2.6);
  const debrisCount = Math.max(3, Math.min(5, Math.round(size / 10)));
  const debris: Debris[] = [];
  for (let i = 0; i < debrisCount; i += 1) {
    debris.push({ angle: rng.range(0, Math.PI * 2), speed: rng.range(0.7, 1.1) });
  }
  const grainSeed = mixSeed(seed, 0xc7c2);
  const dissolveSeed = mixSeed(seed, 0xc7c3);
  const funnelCenter = (h: number, width: number, t: number): number =>
    cx + Math.sin(h * swayFreq + swayPhase + t * 4.2) * width * 0.28 * h;
  const profileAt = (h: number): number => 0.16 + 0.84 * Math.pow(h, 1.25);
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.62, 0.97, t);

    if (fade > 0.001) {
      const grow = easeOutCubic(Math.min(1, t / 0.25));
      const burnDown = smoothstep(0.62, 0.97, t);
      const height = maxHeight * (0.3 + 0.7 * grow) * (1 - 0.45 * burnDown);
      const width = maxWidth * (0.6 + 0.4 * grow) * (1 - 0.25 * burnDown);

      // Ground dust ring.
      const ringFade = 1 - smoothstep(0.35, 0.8, t);
      if (ringFade > 0.01) {
        const radius = size * (0.08 + 0.26 * easeOutCubic(Math.min(1, t / 0.6))) * (0.8 + 0.2 * fade);
        const half = Math.max(0.6, size * 0.04);
        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const dx = x + 0.5 - cx;
            const dy = (y + 0.5 - groundY) / 0.34;
            const delta = Math.abs(Math.sqrt(dx * dx + dy * dy) - radius);
            if (delta > half) continue;
            if (!dither(x, y)) continue;
            if (hash2(x, y, dissolveSeed) > ringFade * 1.05) continue;
            setPixel(canvas, x, y, rampColor(ramp, delta < half * 0.45 ? 2 : 3));
          }
        }
      }

      const topY = groundY - height;
      const startY = Math.max(0, Math.floor(topY));
      const endY = Math.min(size - 1, Math.floor(groundY));
      for (let y = startY; y <= endY; y += 1) {
        const py = y + 0.5;
        if (py > groundY) continue;
        const h = (py - topY) / height;
        if (h < 0 || h > 1) continue;
        const profile = profileAt(h);
        const halfW = Math.max(0.3, width * profile * (0.9 + 0.1 * Math.sin(h * 5 + t * 10)));
        const centerX = funnelCenter(h, width, t);
        for (let x = 0; x < size; x += 1) {
          const nx = (x + 0.5 - centerX) / halfW;
          const absNx = Math.abs(nx);
          if (absNx > 1) continue;
          const edgeNoise = (hash2(x, y, grainSeed) - 0.5) * 0.18;
          if (absNx + edgeNoise > 1) continue;
          if (hash2(x, y, dissolveSeed) > fade * 1.05) continue;
          if (absNx > 0.86 && !dither(x, y)) continue;

          const depth = Math.sqrt(Math.max(0, 1 - nx * nx));
          const s = Math.sin(
            h * stripeFreq + nx * 2.6 + twist * Math.sin(h * 3.5 + t * 5 + stripePhase) + t * 9,
          );
          const shade = depth * 0.55 + (0.5 + 0.5 * s) * 0.45;
          let tier: number;
          if (shade > 0.82) tier = 0;
          else if (shade > 0.62) tier = 1;
          else if (shade > 0.42) tier = 2;
          else tier = 3;
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }

      // Debris dots orbiting up the funnel wall.
      for (let i = 0; i < debris.length; i += 1) {
        const rock = debris[i] as Debris;
        const hD = (t * (0.7 + 0.12 * i) + i * 0.17) % 1;
        const profile = profileAt(hD);
        const py = groundY - (1 - hD) * height;
        const rad = width * profile * 0.95;
        const centerX = funnelCenter(hD, width, t);
        const ang = rock.angle + t * rock.speed * 5;
        const px = Math.floor(centerX + Math.cos(ang) * rad);
        const pyi = Math.floor(py);
        if (px < 0 || pyi < 0 || px >= size || pyi >= size) continue;
        if (hash2(px, pyi, dissolveSeed) > fade * 1.05) continue;
        setPixel(canvas, px, pyi, rampColor(ramp, Math.cos(ang) >= 0 ? 0 : 2));
      }
    }

    out.push(canvas);
  }

  return out;
}
