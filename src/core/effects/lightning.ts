import { createCanvas, linePixels, setPixel } from '../draw';
import { ENERGY_RAMP, resolveRamp } from '../ramps';
import { createRng, hash2, mixSeed } from '../rng';
import type { PixelGrid, RGBA } from '../../types';
import { frameTime, type RenderContext } from './util';

type Vec2 = [number, number];

/** Midpoint-displacement polyline between two points. */
function buildBolt(start: Vec2, end: Vec2, displacement: number, rng: ReturnType<typeof createRng>, iterations: number): Vec2[] {
  let points: Vec2[] = [start, end];
  let offset = displacement;
  for (let step = 0; step < iterations && offset > 0.6; step += 1) {
    const next: Vec2[] = [points[0] as Vec2];
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i] as Vec2;
      const b = points[i + 1] as Vec2;
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const length = Math.hypot(dx, dy) || 1;
      const jitter = rng.range(-1, 1) * offset;
      next.push([mx + (-dy / length) * jitter, my + (dx / length) * jitter]);
      next.push(b);
    }
    points = next;
    offset *= 0.52;
  }
  return points;
}

function rasterize(points: Vec2[], size: number, into: Set<number>): void {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i] as Vec2;
    const b = points[i + 1] as Vec2;
    for (const [x, y] of linePixels(Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1]))) {
      if (x >= 0 && y >= 0 && x < size && y < size) into.add(y * size + x);
    }
  }
}

const NEIGHBOR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

function addHalo(source: Set<number>, size: number, into: Set<number>): void {
  for (const key of source) {
    const x = key % size;
    const y = Math.floor(key / size);
    for (const [ox, oy] of NEIGHBOR_OFFSETS) {
      const nx = x + ox;
      const ny = y + oy;
      if (nx >= 0 && ny >= 0 && nx < size && ny < size) into.add(ny * size + nx);
    }
  }
}

/**
 * Jagged lightning bolt built with midpoint displacement, with branch bolts,
 * a one-pixel bright core, a one-pixel halo and a checker-dithered outer glow.
 * Every full frame re-rolls the path for a flicker; the final frame leaves a
 * sparse dither ghost of the last bolt.
 */
export function renderLightning(ctx: RenderContext): PixelGrid[] {
  const { size, frames, seed, strikes } = ctx;
  const energy = resolveRamp(ctx.ramp, ENERGY_RAMP);
  const out: PixelGrid[] = [];
  let previousCore = new Set<number>();

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t >= 1) {
      // Dying frame: sparse dither ghost of the final full bolt.
      const ghostSeed = mixSeed(seed, 0x9057);
      for (const key of previousCore) {
        const gx = key % size;
        const gy = Math.floor(key / size);
        if (hash2(gx, gy, ghostSeed) >= 0.42) continue;
        const color = hash2(gx, gy, ghostSeed + 1) < 0.3 ? (energy[1] as RGBA) : (energy[2] as RGBA);
        setPixel(canvas, gx, gy, color);
      }
      out.push(canvas);
      continue;
    }

    const frameRng = createRng(mixSeed(seed, index * 7919 + 17));
    const mainCore = new Set<number>();
    const branchCore = new Set<number>();

    for (let strike = 0; strike < strikes; strike += 1) {
      const laneOffset = strikes === 1 ? 0 : (strike - (strikes - 1) / 2) * (size * 0.2);
      const laneCenter = size / 2 + laneOffset;
      const x0 = laneCenter + frameRng.range(-1, 1) * size * 0.05;
      const y0 = size * frameRng.range(0.04, 0.1);
      const x1 = laneCenter + frameRng.range(-1, 1) * size * 0.08;
      const y1 = size * frameRng.range(0.9, 0.96);
      const spread = 1 / Math.sqrt(strikes);
      const bolt = buildBolt([x0, y0], [x1, y1], size * 0.13 * spread, frameRng, 5);
      rasterize(bolt, size, mainCore);

      const branchCount = size >= 20 && strikes === 1 ? 2 : 1;
      for (let branch = 0; branch < branchCount; branch += 1) {
        const anchorIndex = Math.floor(frameRng.range(0.25, 0.72) * (bolt.length - 1));
        const anchor = bolt[anchorIndex] as Vec2;
        const mainAngle = Math.atan2(y1 - y0, x1 - x0);
        const branchAngle = mainAngle + (branch === 0 ? 1 : -1) * frameRng.range(0.55, 0.95);
        const branchLength = size * frameRng.range(0.16, 0.28) * spread;
        const endX = Math.min(size * 0.97, Math.max(size * 0.03, anchor[0] + Math.cos(branchAngle) * branchLength));
        const endY = Math.min(size * 0.97, Math.max(size * 0.03, anchor[1] + Math.sin(branchAngle) * branchLength));
        const branchBolt = buildBolt(anchor, [endX, endY], size * 0.06 * spread, frameRng, 4);
        rasterize(branchBolt, size, branchCore);
      }
    }

    const allCore = new Set<number>([...mainCore, ...branchCore]);
    const haloMain = new Set<number>();
    addHalo(mainCore, size, haloMain);
    addHalo(branchCore, size, haloMain);
    for (const key of allCore) haloMain.delete(key);

    const haloOuter = new Set<number>();
    addHalo(haloMain, size, haloOuter);
    for (const key of allCore) haloOuter.delete(key);
    for (const key of haloMain) haloOuter.delete(key);

    const skipOuterGlow = index % 2 === 1;
    if (!skipOuterGlow) {
      for (const key of haloOuter) {
        const x = key % size;
        const y = Math.floor(key / size);
        if (((x + y) & 1) !== 0) continue;
        if (hash2(x, y, mixSeed(seed, 0x01a5)) < 0.35) continue;
        const color = hash2(x, y, mixSeed(seed, 0x01a6)) < 0.3 ? (energy[3] as RGBA) : (energy[2] as RGBA);
        setPixel(canvas, x, y, color);
      }
    }
    for (const key of haloMain) {
      setPixel(canvas, key % size, Math.floor(key / size), energy[1] as RGBA);
    }
    for (const key of branchCore) {
      setPixel(canvas, key % size, Math.floor(key / size), energy[1] as RGBA);
    }
    for (const key of mainCore) {
      setPixel(canvas, key % size, Math.floor(key / size), energy[0] as RGBA);
    }

    previousCore = allCore;
    out.push(canvas);
  }

  return out;
}
