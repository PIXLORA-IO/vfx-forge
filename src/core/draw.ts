import type { PixelGrid, RGBA } from '../types';

export type Point = readonly [number, number];

/** Creates an empty (fully transparent) RGBA canvas. */
export function createCanvas(width: number, height: number): PixelGrid {
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
}

/** Writes one opaque pixel; out-of-bounds coordinates are ignored. */
export function setPixel(image: PixelGrid, x: number, y: number, color: RGBA): void {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
  const offset = (y * image.width + x) * 4;
  image.data[offset] = color.r;
  image.data[offset + 1] = color.g;
  image.data[offset + 2] = color.b;
  image.data[offset + 3] = color.a;
}

/** Fills an axis-aligned rectangle, clipping it to the canvas. */
export function fillRect(
  image: PixelGrid,
  x: number,
  y: number,
  width: number,
  height: number,
  color: RGBA,
): void {
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      setPixel(image, column, row, color);
    }
  }
}

/** Bresenham line as integer pixel coordinates (both endpoints included). */
export function linePixels(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  const pixels: Array<[number, number]> = [];
  let x = Math.round(x0);
  let y = Math.round(y0);
  const endX = Math.round(x1);
  const endY = Math.round(y1);
  const dx = Math.abs(endX - x);
  const dy = -Math.abs(endY - y);
  const stepX = x < endX ? 1 : -1;
  const stepY = y < endY ? 1 : -1;
  let error = dx + dy;

  for (;;) {
    pixels.push([x, y]);
    if (x === endX && y === endY) break;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += stepX;
    }
    if (doubled <= dx) {
      error += dx;
      y += stepY;
    }
  }
  return pixels;
}

export function drawLine(
  image: PixelGrid,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: RGBA,
): void {
  for (const [x, y] of linePixels(x0, y0, x1, y1)) {
    setPixel(image, x, y, color);
  }
}

/** Filled disk. Coordinates and radius are continuous; pixel centers sit at +0.5. */
export function drawCircle(
  image: PixelGrid,
  cx: number,
  cy: number,
  radius: number,
  color: RGBA,
): void {
  if (radius <= 0) return;
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(image.width - 1, Math.ceil(cx + radius));
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(image.height - 1, Math.ceil(cy + radius));
  const rr = radius * radius;
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= rr) setPixel(image, x, y, color);
    }
  }
}

/** Even-odd point-in-polygon test for continuous coordinates. */
export function pointInPolygon(px: number, py: number, points: ReadonlyArray<Point>): boolean {
  let inside = false;
  const count = points.length;
  for (let i = 0, j = count - 1; i < count; j = i, i += 1) {
    const a = points[i] as Point;
    const b = points[j] as Point;
    const intersects =
      a[1] > py !== b[1] > py &&
      px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0];
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Fills a simple polygon at pixel centers, clipped to the canvas. */
export function fillPolygon(
  image: PixelGrid,
  points: ReadonlyArray<Point>,
  color: RGBA,
): void {
  if (points.length < 3) return;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const startX = Math.max(0, Math.floor(minX));
  const endX = Math.min(image.width - 1, Math.ceil(maxX));
  const startY = Math.max(0, Math.floor(minY));
  const endY = Math.min(image.height - 1, Math.ceil(maxY));
  for (let y = startY; y <= endY; y += 1) {
    for (let x = startX; x <= endX; x += 1) {
      if (pointInPolygon(x + 0.5, y + 0.5, points)) setPixel(image, x, y, color);
    }
  }
}

/** Counts pixels with non-zero alpha. */
export function countOpaque(image: PixelGrid): number {
  let count = 0;
  const data = image.data;
  for (let i = 3; i < data.length; i += 4) {
    if ((data[i] ?? 0) > 0) count += 1;
  }
  return count;
}
