import { describe, expect, it } from 'vitest';
import {
  countOpaque,
  createCanvas,
  drawCircle,
  drawLine,
  fillPolygon,
  fillRect,
  linePixels,
  pointInPolygon,
  setPixel,
} from '../src/index';
import type { RGBA } from '../src/index';
import { getPixel } from './helpers';

const RED: RGBA = { r: 255, g: 0, b: 0, a: 255 };
const BLUE: RGBA = { r: 0, g: 0, b: 255, a: 255 };

describe('createCanvas and setPixel', () => {
  it('creates a fully transparent canvas', () => {
    const canvas = createCanvas(5, 3);
    expect(canvas.width).toBe(5);
    expect(canvas.height).toBe(3);
    expect(canvas.data.length).toBe(5 * 3 * 4);
    expect(countOpaque(canvas)).toBe(0);
  });

  it('writes opaque pixels and ignores out-of-bounds coordinates', () => {
    const canvas = createCanvas(4, 4);
    setPixel(canvas, 1, 2, RED);
    expect(getPixel(canvas, 1, 2)).toEqual(RED);
    expect(countOpaque(canvas)).toBe(1);

    setPixel(canvas, -1, 0, BLUE);
    setPixel(canvas, 0, -1, BLUE);
    setPixel(canvas, 4, 0, BLUE);
    setPixel(canvas, 0, 4, BLUE);
    expect(countOpaque(canvas)).toBe(1);
    expect(getPixel(canvas, 0, 0)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });
});

describe('fillRect', () => {
  it('fills the requested area', () => {
    const canvas = createCanvas(4, 4);
    fillRect(canvas, 1, 1, 2, 3, RED);
    expect(countOpaque(canvas)).toBe(6);
    expect(getPixel(canvas, 1, 1)).toEqual(RED);
    expect(getPixel(canvas, 2, 3)).toEqual(RED);
    expect(getPixel(canvas, 0, 1)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(getPixel(canvas, 1, 0)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });

  it('clips to the canvas bounds', () => {
    const canvas = createCanvas(4, 4);
    fillRect(canvas, 2, 2, 10, 10, BLUE);
    expect(countOpaque(canvas)).toBe(4);
    expect(getPixel(canvas, 3, 3)).toEqual(BLUE);

    const clipped = createCanvas(4, 4);
    fillRect(clipped, -2, -2, 3, 3, RED);
    expect(countOpaque(clipped)).toBe(1);
    expect(getPixel(clipped, 0, 0)).toEqual(RED);
  });
});

describe('linePixels and drawLine', () => {
  it('includes both endpoints and walks one pixel per step', () => {
    const horizontal = linePixels(0, 0, 3, 0);
    expect(horizontal).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);

    const single = linePixels(2, 2, 2, 2);
    expect(single).toEqual([[2, 2]]);

    for (const [x0, y0, x1, y1] of [
      [0, 0, 6, 3],
      [7, 1, 2, 9],
      [4, 8, 4, 2],
      [9, 9, 0, 0],
    ] as const) {
      const pixels = linePixels(x0, y0, x1, y1);
      expect(pixels[0]).toEqual([x0, y0]);
      expect(pixels[pixels.length - 1]).toEqual([x1, y1]);
      for (let i = 1; i < pixels.length; i += 1) {
        const [px, py] = pixels[i - 1] as [number, number];
        const [cx, cy] = pixels[i] as [number, number];
        expect(Math.max(Math.abs(cx - px), Math.abs(cy - py))).toBe(1);
      }
    }
  });

  it('rounds fractional endpoints', () => {
    expect(linePixels(0.4, 0.4, 2.6, 0.4)).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
  });

  it('draws clipped lines onto a canvas', () => {
    const canvas = createCanvas(4, 3);
    drawLine(canvas, -2, 1, 2, 1, RED);
    expect(countOpaque(canvas)).toBe(3);
    expect(getPixel(canvas, 0, 1)).toEqual(RED);
    expect(getPixel(canvas, 2, 1)).toEqual(RED);
    expect(getPixel(canvas, 3, 1)).toEqual({ r: 0, g: 0, b: 0, a: 0 });

    const diagonal = createCanvas(4, 4);
    drawLine(diagonal, 0, 0, 3, 3, BLUE);
    expect(countOpaque(diagonal)).toBe(4);
    expect(getPixel(diagonal, 2, 2)).toEqual(BLUE);
  });
});

describe('drawCircle', () => {
  it('draws nothing for a non-positive radius', () => {
    const canvas = createCanvas(4, 4);
    drawCircle(canvas, 2, 2, 0, RED);
    drawCircle(canvas, 2, 2, -3, RED);
    expect(countOpaque(canvas)).toBe(0);
  });

  it('fills pixels whose centers lie within the radius', () => {
    const canvas = createCanvas(4, 4);
    drawCircle(canvas, 2, 2, 1, RED);
    expect(countOpaque(canvas)).toBe(4);
    expect(getPixel(canvas, 1, 1)).toEqual(RED);
    expect(getPixel(canvas, 2, 2)).toEqual(RED);
    expect(getPixel(canvas, 0, 0)).toEqual({ r: 0, g: 0, b: 0, a: 0 });

    const bigger = createCanvas(9, 9);
    drawCircle(bigger, 4.5, 4.5, 3, BLUE);
    for (let y = 0; y < 9; y += 1) {
      for (let x = 0; x < 9; x += 1) {
        const pixel = getPixel(bigger, x, y);
        const distance = Math.hypot(x + 0.5 - 4.5, y + 0.5 - 4.5);
        expect(pixel.a > 0).toBe(distance <= 3);
      }
    }
    expect(countOpaque(bigger)).toBeGreaterThan(4);
  });

  it('clips circles that extend past the canvas', () => {
    const canvas = createCanvas(5, 5);
    drawCircle(canvas, 0, 0, 2, RED);
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < 5; x += 1) {
        const pixel = getPixel(canvas, x, y);
        const distance = Math.hypot(x + 0.5, y + 0.5);
        expect(pixel.a > 0).toBe(distance <= 2);
      }
    }
  });
});

describe('pointInPolygon and fillPolygon', () => {
  const square = [
    [1, 1],
    [5, 1],
    [5, 5],
    [1, 5],
  ] as const;

  it('tests points against a simple polygon', () => {
    expect(pointInPolygon(3, 3, square)).toBe(true);
    expect(pointInPolygon(1.5, 4.5, square)).toBe(true);
    expect(pointInPolygon(0.5, 3, square)).toBe(false);
    expect(pointInPolygon(6, 3, square)).toBe(false);
    expect(pointInPolygon(3, 5.5, square)).toBe(false);
  });

  it('handles concave polygons', () => {
    const lShape = [
      [0, 0],
      [4, 0],
      [4, 2],
      [2, 2],
      [2, 4],
      [0, 4],
    ] as const;
    expect(pointInPolygon(1, 1, lShape)).toBe(true);
    expect(pointInPolygon(3, 1, lShape)).toBe(true);
    expect(pointInPolygon(1, 3, lShape)).toBe(true);
    expect(pointInPolygon(3, 3, lShape)).toBe(false);
  });

  it('fills a polygon at pixel centers and clips to the canvas', () => {
    const canvas = createCanvas(6, 6);
    fillPolygon(
      canvas,
      [
        [0, 0],
        [6, 0],
        [0, 6],
      ],
      RED,
    );
    expect(getPixel(canvas, 0, 0)).toEqual(RED);
    expect(getPixel(canvas, 4, 0)).toEqual(RED);
    expect(getPixel(canvas, 0, 4)).toEqual(RED);
    expect(getPixel(canvas, 5, 5)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(getPixel(canvas, 4, 3)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    // Pixels strictly inside the triangle: centers satisfy (x + 0.5) + (y + 0.5) < 6.
    expect(countOpaque(canvas)).toBe(15);

    const clipped = createCanvas(4, 4);
    fillPolygon(
      clipped,
      [
        [-4, -4],
        [8, -4],
        [8, 8],
        [-4, 8],
      ],
      BLUE,
    );
    expect(countOpaque(clipped)).toBe(16);

    const tooSmall = createCanvas(4, 4);
    fillPolygon(
      tooSmall,
      [
        [0, 0],
        [3, 3],
      ],
      RED,
    );
    expect(countOpaque(tooSmall)).toBe(0);
  });
});

describe('countOpaque', () => {
  it('counts only pixels with non-zero alpha', () => {
    const canvas = createCanvas(3, 3);
    setPixel(canvas, 0, 0, { r: 10, g: 20, b: 30, a: 0 });
    setPixel(canvas, 1, 0, { r: 10, g: 20, b: 30, a: 128 });
    setPixel(canvas, 2, 0, RED);
    expect(countOpaque(canvas)).toBe(2);
  });
});
