import { createCanvas, linePixels, setPixel } from '../../draw';
import { createRng, hash2, mixSeed } from '../../rng';
import type { PixelGrid, RGBA } from '../../../types';
import { frameTime, type RenderContext } from '../util';
import { rampColor } from './shared';

type Vec2 = [number, number];

/** Midpoint-displacement polyline between two points. */
function buildBolt(
  start: Vec2,
  end: Vec2,
  displacement: number,
  rng: ReturnType<typeof createRng>,
  iterations: number,
): Vec2[] {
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
 * Themed chain: jagged arcs crack outward from the center in every direction,
 * with forked branches, a bright core, a pale halo and a checker-dithered
 * outer glow. Every full frame re-rolls the paths for a flicker; the final
 * frame leaves a sparse dither ghost of the last arcs.
 */
export function renderChain(ctx: RenderContext, ramp: readonly RGBA[]): PixelGrid[] {
  const { size, frames, seed, strikes } = ctx;
  const center = size / 2;
  const out: PixelGrid[] = [];
  let previousCore = new Set<number>();

  for (let index = 0; index < frames; index += 1) {
    const t = frameTime(index, frames);
    const canvas = createCanvas(size, size);

    if (t >= 1) {
      // Dying frame: sparse dither ghost of the final arcs.
      const ghostSeed = mixSeed(seed, 0x9057);
      for (const key of previousCore) {
        const gx = key % size;
        const gy = Math.floor(key / size);
        if (hash2(gx, gy, ghostSeed) >= 0.42) continue;
        const tier = hash2(gx, gy, ghostSeed + 1) < 0.3 ? 1 : 2;
        setPixel(canvas, gx, gy, rampColor(ramp, tier));
      }
      out.push(canvas);
      continue;
    }

    const frameRng = createRng(mixSeed(seed, index * 7919 + 17));
    const mainCore = new Set<number>();
    const branchCore = new Set<number>();

    for (let strike = 0; strike < strikes; strike += 1) {
      const base = -Math.PI / 2 + frameRng.range(-0.45, 0.45);
      const angle = base + strike * ((Math.PI * 2) / strikes) + frameRng.range(-0.16, 0.16);
      const length = size * frameRng.range(0.4, 0.5) * (strikes === 1 ? 1 : 0.92);
      const sx = center + frameRng.range(-1, 1) * size * 0.03;
      const sy = center + frameRng.range(-1, 1) * size * 0.03;
      const ex = Math.min(size * 0.97, Math.max(size * 0.03, sx + Math.cos(angle) * length));
      const ey = Math.min(size * 0.97, Math.max(size * 0.03, sy + Math.sin(angle) * length));
      const spread = 1 / Math.sqrt(strikes);
      const bolt = buildBolt([sx, sy], [ex, ey], size * 0.11 * spread, frameRng, 5);
      rasterize(bolt, size, mainCore);

      const branchCount = size >= 20 && strikes === 1 ? 2 : 1;
      for (let branch = 0; branch < branchCount; branch += 1) {
        const anchorIndex = Math.floor(frameRng.range(0.35, 0.8) * (bolt.length - 1));
        const anchor = bolt[anchorIndex] as Vec2;
        const branchAngle = angle + (branch === 0 ? 1 : -1) * frameRng.range(0.5, 0.9);
        const branchLength = size * frameRng.range(0.14, 0.24) * spread;
        const bx = Math.min(size * 0.97, Math.max(size * 0.03, anchor[0] + Math.cos(branchAngle) * branchLength));
        const by = Math.min(size * 0.97, Math.max(size * 0.03, anchor[1] + Math.sin(branchAngle) * branchLength));
        const branchBolt = buildBolt(anchor, [bx, by], size * 0.05 * spread, frameRng, 4);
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
        const tier = hash2(x, y, mixSeed(seed, 0x01a6)) < 0.3 ? 3 : 2;
        setPixel(canvas, x, y, rampColor(ramp, tier));
      }
    }
    for (const key of haloMain) {
      setPixel(canvas, key % size, Math.floor(key / size), rampColor(ramp, 1));
    }
    for (const key of branchCore) {
      setPixel(canvas, key % size, Math.floor(key / size), rampColor(ramp, 1));
    }
    for (const key of mainCore) {
      setPixel(canvas, key % size, Math.floor(key / size), rampColor(ramp, 0));
    }

    previousCore = allCore;
    out.push(canvas);
  }

  return out;
}
