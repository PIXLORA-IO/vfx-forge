import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { encodeGif, generateEffect, readPngFile, writeEffectOutput } from '../src/index';
import type { GifEncodeOptions, PixelGrid, RGBA } from '../src/index';
import { decodeGif } from './gif-decode';
import type { DecodedGif } from './gif-decode';
import { imagesEqual, makeTempDir, opaqueColors, removeTempDir } from './helpers';

function channelToHex(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function rgbHex(entry: readonly [number, number, number]): string {
  return `#${channelToHex(entry[0])}${channelToHex(entry[1])}${channelToHex(entry[2])}`;
}

function color(r: number, g: number, b: number, a = 255): RGBA {
  return { r, g, b, a };
}

const RED = color(255, 0, 0);
const GREEN = color(0, 255, 0);
const BLUE = color(0, 0, 255);
const CLEAR = color(0, 0, 0, 0);

type Cell = RGBA | null;

/** Builds a PixelGrid from rows of RGBA cells (null = transparent black). */
function grid(rows: Cell[][]): PixelGrid {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  if (width === 0) throw new Error('grid requires at least one column');
  const data = new Uint8ClampedArray(width * height * 4);
  rows.forEach((row, y) => {
    if (row.length !== width) throw new Error('every grid row must have the same width');
    row.forEach((cell, x) => {
      if (cell === null) return;
      const offset = (y * width + x) * 4;
      data[offset] = cell.r;
      data[offset + 1] = cell.g;
      data[offset + 2] = cell.b;
      data[offset + 3] = cell.a;
    });
  });
  return { width, height, data };
}

function expectThrow(
  fn: () => unknown,
  ctor: new (...args: never[]) => Error,
  pattern: RegExp,
): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ctor);
  expect((caught as Error).message).toMatch(pattern);
}

function expectBytesEqual(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.length).toBe(expected.length);
  expect(Buffer.from(actual).equals(Buffer.from(expected))).toBe(true);
}

/**
 * Checks the composited canvas of every decoded frame against the source
 * frames: pixels below the alpha threshold must decode as transparent, the
 * rest must keep their exact RGB with full alpha.
 */
function expectCanvasMatchesFrames(
  decoded: DecodedGif,
  frames: readonly PixelGrid[],
  alphaThreshold = 128,
): void {
  expect(decoded.frames).toHaveLength(frames.length);
  frames.forEach((frame, index) => {
    const decodedFrame = decoded.frames[index]!;
    expect(decodedFrame.width).toBe(frame.width);
    expect(decodedFrame.height).toBe(frame.height);
    for (let offset = 0; offset < frame.data.length; offset += 4) {
      const actual = Array.from(decodedFrame.canvas.subarray(offset, offset + 4));
      const alpha = frame.data[offset + 3] ?? 0;
      if (alpha < alphaThreshold) {
        expect(actual).toEqual([0, 0, 0, 0]);
      } else {
        expect(actual).toEqual([
          frame.data[offset] ?? 0,
          frame.data[offset + 1] ?? 0,
          frame.data[offset + 2] ?? 0,
          255,
        ]);
      }
    }
  });
}

describe('encodeGif structure', () => {
  it('writes a GIF89a header, global color table, and per-frame graphics control', () => {
    const frames = [
      grid([
        [RED, GREEN],
        [CLEAR, BLUE],
      ]),
      grid([
        [CLEAR, RED],
        [GREEN, CLEAR],
      ]),
    ];
    const bytes = encodeGif(frames);
    expect(String.fromCharCode(...bytes.subarray(0, 6))).toBe('GIF89a');
    // Logical screen descriptor: 2x2, GCT flag + 2-bit table size, background, aspect.
    expect(Array.from(bytes.subarray(6, 13))).toEqual([2, 0, 2, 0, 0x91, 3, 0]);
    expect(bytes[bytes.length - 1]).toBe(0x3b);

    const decoded = decodeGif(bytes);
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect(decoded.aspectRatio).toBe(0);
    expect(decoded.backgroundIndex).toBe(3);
    expect(decoded.globalPalette.map(rgbHex)).toEqual([
      '#ff0000',
      '#00ff00',
      '#0000ff',
      '#000000',
    ]);
    expect(decoded.loopCount).toBe(0);
    expect(decoded.frames).toHaveLength(2);
    for (const frame of decoded.frames) {
      expect(frame.left).toBe(0);
      expect(frame.top).toBe(0);
      expect(frame.width).toBe(2);
      expect(frame.height).toBe(2);
      expect(frame.delayCentiseconds).toBe(8);
      expect(frame.disposal).toBe(2);
      expect(frame.transparentIndex).toBe(3);
      expect(frame.userInput).toBe(false);
      expect(frame.minCodeSize).toBe(2);
    }
    expect(decoded.frames[0]!.indices).toEqual([0, 1, 3, 2]);
    expect(decoded.frames[1]!.indices).toEqual([3, 0, 1, 3]);
    expectCanvasMatchesFrames(decoded, frames);
  });

  it('writes the NETSCAPE2.0 loop count only for animations', () => {
    const still = grid([[RED]]);
    expect(decodeGif(encodeGif([still])).loopCount).toBeNull();
    const animation = [still, grid([[GREEN]])];
    expect(decodeGif(encodeGif(animation)).loopCount).toBe(0);
    expect(decodeGif(encodeGif(animation, { loop: 3 })).loopCount).toBe(3);
    expect(decodeGif(encodeGif(animation, { loop: 65535 })).loopCount).toBe(65535);
    expect(decodeGif(encodeGif([still], { loop: 4 })).loopCount).toBeNull();
  });

  it('derives frame delays in centiseconds from fps', () => {
    const cases: Array<[number, number]> = [
      [12, 8],
      [10, 10],
      [8, 13],
      [30, 3],
      [100, 1],
      [1000, 1],
      [0.25, 400],
      [0.0001, 65535],
    ];
    for (const [fps, delay] of cases) {
      const decoded = decodeGif(encodeGif([grid([[RED]])], { fps }));
      expect(decoded.frames[0]!.delayCentiseconds).toBe(delay);
    }
    // Default fps is 12.
    expect(decodeGif(encodeGif([grid([[RED]])])).frames[0]!.delayCentiseconds).toBe(8);
  });
});

describe('encodeGif pixels and color table', () => {
  it('supports non-square dimensions and single-pixel frames', () => {
    const frames = [
      grid([
        [RED, GREEN, BLUE],
        [BLUE, RED, GREEN],
        [GREEN, BLUE, RED],
        [RED, RED, GREEN],
        [CLEAR, BLUE, CLEAR],
      ]),
      grid([
        [BLUE, BLUE, BLUE],
        [GREEN, GREEN, GREEN],
        [RED, RED, RED],
        [CLEAR, CLEAR, CLEAR],
        [GREEN, RED, BLUE],
      ]),
    ];
    const decoded = decodeGif(encodeGif(frames, { fps: 6 }));
    expect([decoded.width, decoded.height]).toEqual([3, 5]);
    expect(decoded.frames[0]!.indices).toHaveLength(15);
    expect(decoded.frames[0]!.delayCentiseconds).toBe(17);
    expectCanvasMatchesFrames(decoded, frames);

    const single = decodeGif(encodeGif([grid([[RED]])]));
    expect([single.width, single.height]).toEqual([1, 1]);
    expect(single.globalPalette).toEqual([
      [255, 0, 0],
      [0, 0, 0],
    ]);
    expect(single.frames[0]!.transparentIndex).toBeNull();
    expect(single.frames[0]!.disposal).toBe(1);
    expect(single.frames[0]!.indices).toEqual([0]);
    expect(single.backgroundIndex).toBe(0);
  });

  it('handles fully transparent frames without any opaque colors', () => {
    const frames = [grid([[CLEAR, CLEAR]]), grid([[null, CLEAR]])];
    const decoded = decodeGif(encodeGif(frames));
    expect(decoded.globalPalette).toEqual([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    expect(decoded.frames[0]!.transparentIndex).toBe(0);
    expect(decoded.frames[0]!.disposal).toBe(2);
    expect(decoded.frames[0]!.indices).toEqual([0, 0]);
    expect(decoded.backgroundIndex).toBe(0);
    expectCanvasMatchesFrames(decoded, frames);
  });

  it('sizes the color table to the smallest power of two that fits', () => {
    const frame = grid([[RED, GREEN]]);
    const bytes = encodeGif([frame]);
    // 2 colors fit a 2-entry table: GCT flag set, size bits 0.
    expect(bytes[10]).toBe(0x80);
    const decoded = decodeGif(bytes);
    expect(decoded.globalPalette).toEqual([
      [255, 0, 0],
      [0, 255, 0],
    ]);
    expect(decoded.frames[0]!.minCodeSize).toBe(2);
    expectCanvasMatchesFrames(decoded, [frame]);
  });

  it('stores a full 256-color palette exactly when every color fits', () => {
    const cells: RGBA[] = [];
    for (let index = 0; index < 256; index += 1) {
      cells.push(color(index, (index * 3) & 255, (index * 7) & 255));
    }
    const frame = grid([cells]);
    const decoded = decodeGif(encodeGif([frame]));
    expect(decoded.globalPalette).toHaveLength(256);
    expect(decoded.frames[0]!.minCodeSize).toBe(8);
    expect(decoded.frames[0]!.indices).toEqual(cells.map((_, index) => index));
    expect(decoded.frames[0]!.transparentIndex).toBeNull();
    expect(decoded.frames[0]!.disposal).toBe(1);
    expectCanvasMatchesFrames(decoded, [frame]);
  });

  it('keeps all 255 opaque colors plus one transparency slot', () => {
    const cells: Cell[] = [CLEAR];
    for (let index = 1; index < 256; index += 1) {
      cells.push(color(index, 255 - index, index));
    }
    const frame = grid([cells]);
    const decoded = decodeGif(encodeGif([frame]));
    expect(decoded.globalPalette).toHaveLength(256);
    expect(decoded.frames[0]!.transparentIndex).toBe(255);
    expect(decoded.frames[0]!.disposal).toBe(2);
    expect(decoded.frames[0]!.indices[0]).toBe(255);
    expect(decoded.frames[0]!.indices.slice(1)).toEqual(cells.slice(1).map((_, index) => index));
    expectCanvasMatchesFrames(decoded, [frame]);
  });

  it('quantizes with one shared Median-Cut palette past 256 colors and stays deterministic', () => {
    const cells: Cell[] = [];
    for (let index = 0; index < 512; index += 1) {
      cells.push(color(index & 0xff, index < 256 ? 0 : 120, 200));
    }
    const frame = grid([cells]);
    const snapshot = new Uint8ClampedArray(frame.data);
    const bytes = encodeGif([frame]);
    const decoded = decodeGif(bytes);
    expect(decoded.globalPalette.length).toBeLessThanOrEqual(256);
    expect(decoded.frames[0]!.transparentIndex).toBeNull();
    expect(decoded.frames[0]!.disposal).toBe(1);

    const allowed = new Set(decoded.globalPalette.map(rgbHex));
    const canvas = decoded.frames[0]!.canvas;
    for (let offset = 0; offset < canvas.length; offset += 4) {
      expect(canvas[offset + 3]).toBe(255);
      expect(allowed.has(rgbHex([canvas[offset]!, canvas[offset + 1]!, canvas[offset + 2]!]))).toBe(
        true,
      );
    }
    // Deterministic bytes and untouched source frames.
    expectBytesEqual(encodeGif([frame]), bytes);
    expect(Array.from(frame.data)).toEqual(Array.from(snapshot));
  });

  it('quantizes when 256 opaque colors plus transparency exceed the table limit', () => {
    const cells: Cell[] = [CLEAR];
    for (let index = 0; index < 256; index += 1) {
      cells.push(color(index, index, index));
    }
    const frame = grid([cells]);
    const decoded = decodeGif(encodeGif([frame]));
    const transparentIndex = decoded.frames[0]!.transparentIndex;
    expect(transparentIndex).not.toBeNull();
    expect(decoded.globalPalette).toHaveLength(256);
    expect(decoded.frames[0]!.disposal).toBe(2);
    expect(decoded.frames[0]!.indices[0]).toBe(transparentIndex);
    for (const index of decoded.frames[0]!.indices.slice(1)) {
      expect(index).not.toBe(transparentIndex);
      expect(index).toBeLessThan(transparentIndex as number);
    }
    expect(decoded.frames[0]!.canvas[3]).toBe(0);
    for (let offset = 4; offset < decoded.frames[0]!.canvas.length; offset += 4) {
      expect(decoded.frames[0]!.canvas[offset + 3]).toBe(255);
    }
  });

  it('handles full LZW tables (code size 12 and table resets) without losing pixels', () => {
    const palette: RGBA[] = [];
    for (let index = 0; index < 16; index += 1) {
      palette.push(color((index * 16) & 255, 255 - ((index * 16) & 255), (index * 37 + 80) & 255));
    }
    const noise = (seed: number): PixelGrid => {
      const width = 160;
      const height = 160;
      const data = new Uint8ClampedArray(width * height * 4);
      let state = seed >>> 0;
      for (let pixel = 0; pixel < width * height; pixel += 1) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        const entry = palette[(state >>> 24) & 15] as RGBA;
        const offset = pixel * 4;
        data[offset] = entry.r;
        data[offset + 1] = entry.g;
        data[offset + 2] = entry.b;
        data[offset + 3] = 255;
      }
      return { width, height, data };
    };
    const frames = [noise(1), noise(2)];
    const bytes = encodeGif(frames, { fps: 15 });
    const decoded = decodeGif(bytes);
    expect(decoded.tableResets).toBeGreaterThan(0);
    expect(decoded.globalPalette).toHaveLength(16);
    expect(decoded.frames[0]!.minCodeSize).toBe(4);
    expect(decoded.frames[0]!.indices).toHaveLength(160 * 160);
    expectCanvasMatchesFrames(decoded, frames);
    expectBytesEqual(encodeGif(frames, { fps: 15 }), bytes);
  }, 30_000);
});

describe('encodeGif transparency and alpha threshold', () => {
  it('treats alpha >= 128 as opaque and keeps semi-transparent pixels out of the palette', () => {
    const frame = grid([
      [color(10, 20, 30, 127), color(200, 100, 50, 128)],
      [color(0, 0, 255, 60), color(1, 2, 3, 255)],
    ]);
    const decoded = decodeGif(encodeGif([frame]));
    expect(decoded.globalPalette.slice(0, 2).map(rgbHex)).toEqual(['#c86432', '#010203']);
    expect(decoded.frames[0]!.transparentIndex).toBe(2);
    expect(decoded.frames[0]!.disposal).toBe(2);
    expect(decoded.frames[0]!.indices).toEqual([2, 0, 2, 1]);
    expectCanvasMatchesFrames(decoded, [frame]);
  });

  it('honors a custom alphaThreshold', () => {
    const frame = grid([[color(10, 20, 30, 100), color(200, 100, 50, 200)]]);

    const strict = decodeGif(encodeGif([frame], { alphaThreshold: 255 }));
    expect(strict.frames[0]!.transparentIndex).toBe(0);
    expect(strict.globalPalette).toEqual([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    expect(strict.frames[0]!.indices).toEqual([0, 0]);
    expectCanvasMatchesFrames(strict, [frame], 255);

    const none = decodeGif(encodeGif([frame], { alphaThreshold: 0 }));
    expect(none.frames[0]!.transparentIndex).toBeNull();
    expect(none.frames[0]!.disposal).toBe(1);
    expect(none.globalPalette.map(rgbHex)).toEqual(['#0a141e', '#c86432']);
    expectCanvasMatchesFrames(none, [frame], 0);

    const mixed = decodeGif(encodeGif([frame], { alphaThreshold: 101 }));
    expect(mixed.frames[0]!.transparentIndex).toBe(1);
    expect(mixed.frames[0]!.disposal).toBe(2);
    expect(mixed.globalPalette.map(rgbHex)).toEqual(['#c86432', '#000000']);
    expect(mixed.frames[0]!.indices).toEqual([1, 0]);
    expectCanvasMatchesFrames(mixed, [frame], 101);
  });
});

describe('encodeGif validation', () => {
  const one = grid([[RED]]);

  it('rejects empty frame lists and malformed frames', () => {
    expectThrow(() => encodeGif([]), RangeError, /encodeGif requires at least one frame\./);
    expectThrow(
      () => encodeGif([null as unknown as PixelGrid]),
      TypeError,
      /frame 0 must be a PixelGrid\./,
    );
    expectThrow(
      () => encodeGif([one, 'nope' as unknown as PixelGrid]),
      TypeError,
      /frame 1 must be a PixelGrid\./,
    );
    expectThrow(
      () => encodeGif([one, grid([[RED, GREEN]])]),
      RangeError,
      /frame 1 is 2x1, expected 1x1; every GIF frame must have the same dimensions\./,
    );
    const shortData: PixelGrid = { width: 1, height: 1, data: new Uint8ClampedArray(3) };
    expectThrow(
      () => encodeGif([shortData]),
      RangeError,
      /frame 0 data length must be width \* height \* 4 = 4 \(received 3\)\./,
    );
  });

  it('rejects invalid frame dimensions', () => {
    expectThrow(
      () => encodeGif([{ width: 0, height: 1, data: new Uint8ClampedArray(0) }]),
      RangeError,
      /frame width must be an integer between 1 and 65535 \(received 0\)\./,
    );
    expectThrow(
      () => encodeGif([{ width: 65536, height: 1, data: new Uint8ClampedArray(0) }]),
      RangeError,
      /frame width must be an integer between 1 and 65535 \(received 65536\)\./,
    );
    expectThrow(
      () => encodeGif([{ width: 2, height: Number.NaN, data: new Uint8ClampedArray(0) }]),
      RangeError,
      /frame height must be an integer between 1 and 65535 \(received NaN\)\./,
    );
    expectThrow(
      () => encodeGif([{ width: 1, height: 2.5, data: new Uint8ClampedArray(0) }]),
      RangeError,
      /frame height must be an integer between 1 and 65535 \(received 2\.5\)\./,
    );
  });

  it('rejects invalid options', () => {
    expectThrow(
      () => encodeGif([one], null as unknown as GifEncodeOptions),
      TypeError,
      /options must be an object\./,
    );
    expectThrow(
      () => encodeGif([one], [] as unknown as GifEncodeOptions),
      TypeError,
      /options must be an object\./,
    );
    for (const fps of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectThrow(() => encodeGif([one], { fps }), RangeError, /fps must be a positive number/);
    }
    for (const loop of [-1, 1.5, 65536, Number.NaN]) {
      expectThrow(
        () => encodeGif([one], { loop }),
        RangeError,
        /loop must be an integer between 0 and 65535/,
      );
    }
    for (const alphaThreshold of [-1, 256, 12.5, Number.NaN]) {
      expectThrow(
        () => encodeGif([one], { alphaThreshold }),
        RangeError,
        /alphaThreshold must be an integer between 0 and 255/,
      );
    }
  });
});

describe('writeEffectOutput preview.gif', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) removeTempDir(dir);
  });

  function temp(): string {
    const dir = makeTempDir('vfx-forge-gif-');
    tempDirs.push(dir);
    return dir;
  }

  it('writes preview.gif at the effect fps when gif is enabled', () => {
    const dir = temp();
    const result = generateEffect('hit-flash', { seed: 4, fps: 10 });
    const written = writeEffectOutput(result, dir, { gif: true });
    expect(written.preview).toBe(path.join(dir, 'preview.gif'));
    expect(written.framesDir).toBeNull();
    expect(readdirSync(dir).sort()).toEqual([
      'manifest.json',
      'preview.gif',
      'sheet.json',
      'sheet.png',
    ]);

    const bytes = new Uint8Array(readFileSync(written.preview as string));
    expectBytesEqual(bytes, encodeGif(result.frames, { fps: 10 }));
    const decoded = decodeGif(bytes);
    expect([decoded.width, decoded.height]).toEqual([32, 32]);
    expect(decoded.frames).toHaveLength(result.frames.length);
    for (const frame of decoded.frames) {
      expect(frame.delayCentiseconds).toBe(10);
      expect(frame.disposal).toBe(2);
    }
    expectCanvasMatchesFrames(decoded, result.frames);
  });

  it('leaves preview.gif out and reports preview as null by default', () => {
    const dir = temp();
    const result = generateEffect('hit-flash', { seed: 4 });
    const written = writeEffectOutput(result, dir);
    expect(written.preview).toBeNull();
    expect(written.framesDir).toBeNull();
    expect(readdirSync(dir).sort()).toEqual(['manifest.json', 'sheet.json', 'sheet.png']);
    expect(existsSync(path.join(dir, 'preview.gif'))).toBe(false);
  });

  it('combines preview.gif with frames/, palette locking, and scale', () => {
    const dir = temp();
    const result = generateEffect('hit-flash', {
      seed: 4,
      palette: 'pico8',
      scale: 2,
      fps: 8,
    });
    const written = writeEffectOutput(result, dir, { pngs: true, gif: true });
    expect(readdirSync(dir).sort()).toEqual([
      'frames',
      'manifest.json',
      'preview.gif',
      'sheet.json',
      'sheet.png',
    ]);
    expect(written.framesDir).toBe(path.join(dir, 'frames'));
    expect(written.preview).toBe(path.join(dir, 'preview.gif'));

    const decoded = decodeGif(new Uint8Array(readFileSync(written.preview as string)));
    expect([decoded.width, decoded.height]).toEqual([64, 64]);
    expect(decoded.frames).toHaveLength(result.frames.length);
    for (const frame of decoded.frames) expect(frame.delayCentiseconds).toBe(13);
    expectCanvasMatchesFrames(decoded, result.frames);

    const allowed = new Set(result.manifest.palette?.colors ?? []);
    expect(allowed.size).toBe(16);
    for (const frame of result.frames) {
      for (const hex of opaqueColors(frame)) expect(allowed.has(hex)).toBe(true);
    }
    result.frames.forEach((frame, index) => {
      const name = result.manifest.frames[index]!.name;
      const writtenFrame = readPngFile(path.join(written.framesDir as string, `${name}.png`));
      expect(imagesEqual(writtenFrame, frame)).toBe(true);
    });
  });

  it('omits the loop extension for a single-frame preview', () => {
    const dir = temp();
    const result = generateEffect('hit-flash', { seed: 2, frames: 1, fps: 6 });
    const written = writeEffectOutput(result, dir, { gif: true });
    const decoded = decodeGif(new Uint8Array(readFileSync(written.preview as string)));
    expect(decoded.frames).toHaveLength(1);
    expect(decoded.loopCount).toBeNull();
    expect(decoded.frames[0]!.delayCentiseconds).toBe(17);
    expectCanvasMatchesFrames(decoded, result.frames);
  });
});
