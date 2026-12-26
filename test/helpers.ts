import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { PixelGrid, RGBA } from '../src/index';

export function makeTempDir(prefix = 'vfx-forge-test-'): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

export function removeTempDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function getPixel(image: PixelGrid, x: number, y: number): RGBA {
  const offset = (y * image.width + x) * 4;
  return {
    r: image.data[offset] ?? 0,
    g: image.data[offset + 1] ?? 0,
    b: image.data[offset + 2] ?? 0,
    a: image.data[offset + 3] ?? 0,
  };
}

function channelToHex(value: number): string {
  return value.toString(16).padStart(2, '0');
}

/** Unique opaque colors as lowercase "#rrggbb" strings, sorted. */
export function opaqueColors(image: PixelGrid): string[] {
  const colors = new Set<string>();
  for (let i = 0; i < image.data.length; i += 4) {
    if ((image.data[i + 3] ?? 0) === 0) continue;
    const hex = `#${channelToHex(image.data[i] ?? 0)}${channelToHex(image.data[i + 1] ?? 0)}${channelToHex(image.data[i + 2] ?? 0)}`;
    colors.add(hex);
  }
  return [...colors].sort();
}

export function imagesEqual(a: PixelGrid, b: PixelGrid): boolean {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i += 1) {
    if (a.data[i] !== b.data[i]) return false;
  }
  return true;
}

export function frameListsEqual(a: readonly PixelGrid[], b: readonly PixelGrid[]): boolean {
  return a.length === b.length && a.every((frame, index) => imagesEqual(frame, b[index] as PixelGrid));
}
