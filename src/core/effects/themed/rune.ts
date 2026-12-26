import { createCanvas, drawCircle, linePixels, setPixel } from '../../draw';
import { easeOutCubic, smoothstep } from '../../math';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { dither, frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

/**
 * Themed rune: a ground sigil blooms from a glowing center glyph — an outer
 * ring with rotating ticks, a counter-rotating dotted ring, and a dithered
 * inner ring — then cracks into angular gaps and dissolves.
 */
export function renderRune(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed } = ctx;
  const rng = createRng(mixSeed(seed, 0x7a0e));
  const cx = size / 2;
  const cy = size * 0.68;
  const squash = 0.42;
  const maxR = size * 0.36 * rng.range(0.95, 1.05);
  const angleSeed = mixSeed(seed, 0xa19e);
  const fadeSeed = mixSeed(seed, 0xfade);
  const bins = Math.max(12, Math.round(size * 0.75));
  const tickCount = rng.int(10, 14);
  const tickPhase = rng.range(0, Math.PI * 2);
  const spinDir = rng.next() < 0.5 ? 1 : -1;
  const spinSpeed = rng.range(1.4, 2.2);
  const tickJitter: number[] = [];
  for (let i = 0; i < tickCount; i += 1) tickJitter.push(rng.range(-0.06, 0.06));
  const runeCount = rng.int(4, 6);
  const runeAngles: number[] = [];
  for (let i = 0; i < runeCount; i += 1) {
    runeAngles.push((i / runeCount) * Math.PI * 2 + rng.range(-0.2, 0.2));
  }
  const out: PixelGrid[] = [];

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);
    const fade = 1 - smoothstep(0.62, 0.97, t);

    if (fade > 0.001) {
      const grow = easeOutCubic(Math.min(1, t / 0.25));
      const ringR = maxR * (0.42 + 0.58 * grow);
      const half = Math.max(0.8, size * 0.045 * (0.75 + 0.25 * grow));
      const breakup = smoothstep(0.55, 0.92, t) * 0.85;
      const innerR = ringR * 0.68;
      const innerHalf = half * 0.7;

      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const dx = x + 0.5 - cx;
          const dy = (y + 0.5 - cy) / squash;
          const d = Math.sqrt(dx * dx + dy * dy);

          let tier = -1;
          const deltaOuter = Math.abs(d - ringR);
          if (deltaOuter <= half) {
            const a = Math.atan2(dy, dx);
            const bin = Math.floor(((a + Math.PI) / (Math.PI * 2)) * bins);
            const gap = hash2(bin, 5, angleSeed);
            if (gap >= breakup * (0.5 + 0.5 * hash2(bin, 9, angleSeed))) {
              const q = 1 - deltaOuter / half;
              tier = q > 0.55 ? 0 : q > 0.2 ? 1 : 2;
            }
          } else if (Math.abs(d - innerR) <= innerHalf && dither(x, y)) {
            tier = 2;
          }
          if (tier < 0) continue;
          if (fade < 0.999 && hash2(x, y, fadeSeed) > fade * 1.05) continue;
          setPixel(canvas, x, y, rampColor(ramp, tier));
        }
      }

      // Center glyph anchors the sigil even on tiny canvases.
      const glyphR = Math.max(0.8, size * 0.05 * (0.8 + 0.2 * grow));
      drawCircle(canvas, cx, cy, glyphR, rampColor(ramp, 1));
      if (glyphR * 0.55 > 0.3) {
        drawCircle(canvas, cx, cy, glyphR * 0.55, rampColor(ramp, 0));
      }

      // Rotating ticks around the outer ring.
      if (fade > 0.05) {
        const rotation = tickPhase + spinDir * spinSpeed * t;
        const tickColor = rampColor(ramp, 1);
        const tipColor = rampColor(ramp, 0);
        for (let i = 0; i < tickCount; i += 1) {
          const angle = rotation + (i / tickCount) * Math.PI * 2 + (tickJitter[i] ?? 0);
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const pixels = linePixels(
            Math.round(cx + cosA * ringR * 0.82),
            Math.round(cy + sinA * ringR * 0.82 * squash),
            Math.round(cx + cosA * ringR * 1.12),
            Math.round(cy + sinA * ringR * 1.12 * squash),
          );
          for (let p = 0; p < pixels.length; p += 1) {
            const [px, py] = pixels[p] as [number, number];
            if (hash2(px, py, fadeSeed) > fade * 1.05) continue;
            setPixel(canvas, px, py, p === pixels.length - 1 ? tipColor : tickColor);
          }
        }
      }

      // Counter-rotating rune dots riding the ring.
      if (fade > 0.2) {
        const counterRot = -spinDir * spinSpeed * 0.7 * t;
        for (const baseAngle of runeAngles) {
          const angle = baseAngle + counterRot;
          const px = Math.round(cx + Math.cos(angle) * ringR);
          const py = Math.round(cy + Math.sin(angle) * ringR * squash);
          const place = (x: number, y: number, color: RGBA): void => {
            if (x < 0 || y < 0 || x >= size || y >= size) return;
            if (hash2(x, y, fadeSeed) > fade * 1.05) return;
            setPixel(canvas, x, y, color);
          };
          place(px, py, rampColor(ramp, 0));
          place(px - 1, py, rampColor(ramp, 1));
          place(px + 1, py, rampColor(ramp, 1));
          place(px, py - 1, rampColor(ramp, 1));
          place(px, py + 1, rampColor(ramp, 1));
        }
      }
    }

    out.push(canvas);
  }

  return out;
}
