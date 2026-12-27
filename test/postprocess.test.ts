import { describe, expect, it } from 'vitest';
import {
  BASE_EFFECT_NAMES,
  EFFECT_NAMES,
  MAX_RAMP_COLORS,
  MIN_RAMP_COLORS,
  ROCK_RAMP,
  SMOKE_RAMP,
  countOpaque,
  createCanvas,
  defineEffect,
  flipHorizontal,
  flipVertical,
  generateCustomEffect,
  generateEffect,
  parseRampColors,
  renderCustomEffect,
  renderEffect,
  resampleRamp,
  resolveEffectOptions,
  resolveRamp,
  setPixel,
  settingsFromResolved,
} from '../src/index';
import type { PixelGrid, RGBA } from '../src/index';
import { frameListsEqual, getPixel, imagesEqual, opaqueColors } from './helpers';

function color(r: number, g: number, b: number, a = 255): RGBA {
  return { r, g, b, a };
}

function channelToHex(value: number): string {
  return value.toString(16).padStart(2, '0');
}

function rgbaToHex(value: RGBA): string {
  return `#${channelToHex(value.r)}${channelToHex(value.g)}${channelToHex(value.b)}`;
}

function rampHexes(ramp: readonly RGBA[]): Set<string> {
  return new Set(ramp.map(rgbaToHex));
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

function makeImage(
  width: number,
  height: number,
  pixel: (x: number, y: number) => RGBA | null,
): PixelGrid {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = pixel(x, y);
      if (value === null) continue;
      const offset = (y * width + x) * 4;
      data[offset] = value.r;
      data[offset + 1] = value.g;
      data[offset + 2] = value.b;
      data[offset + 3] = value.a;
    }
  }
  return { width, height, data };
}

/**
 * Independent 1px, 4-connected outline reference: pixels below alpha 128 become
 * the outline color only when an orthogonal neighbor has alpha >= 128.
 */
function expectedOutline(image: PixelGrid, outline: RGBA): PixelGrid {
  const { width, height } = image;
  const solid = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return (image.data[(y * width + x) * 4 + 3] ?? 0) >= 128;
  };
  const data = new Uint8ClampedArray(image.data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if ((image.data[offset + 3] ?? 0) >= 128) continue;
      if (!(solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) continue;
      data[offset] = outline.r;
      data[offset + 1] = outline.g;
      data[offset + 2] = outline.b;
      data[offset + 3] = 255;
    }
  }
  return { width, height, data };
}

const OUTLINE = color(26, 13, 31);
const OUTLINE_HEX = '#1a0d1f';

/** Fixed 8x8 pattern covering isolated, clustered, border, and semi-transparent pixels. */
const patternEffect = defineEffect({
  name: 'pattern',
  defaultFrames: 1,
  render: (ctx) => {
    const canvas = createCanvas(ctx.size, ctx.size);
    // Isolated pixel: its diagonal neighbors (0,0), (2,0), (0,2), (2,2) stay transparent.
    setPixel(canvas, 1, 1, color(255, 0, 0));
    // Two-pixel vertical bar at x=4, y=2..3.
    setPixel(canvas, 4, 2, color(0, 255, 0));
    setPixel(canvas, 4, 3, color(0, 255, 0));
    // Solid pixel on the left canvas border: outline must not wrap around to x=7.
    setPixel(canvas, 0, 4, color(0, 0, 255));
    // Semi-transparent pixel below the solid threshold, isolated: stays untouched.
    setPixel(canvas, 6, 1, color(240, 240, 240, 100));
    return [canvas];
  },
});

const RAMP_A = color(10, 0, 0);
const RAMP_B = color(20, 0, 0);
const RAMP_C = color(30, 0, 0);
const RAMP_D = color(40, 0, 0);

const CUSTOM_RAMP = ['#ff00ff', '#00ff00'] as const;
const ALT_RAMP = ['#00ffff', '#ffff00'] as const;
const CUSTOM_HEXES = new Set<string>(CUSTOM_RAMP);

describe('flipHorizontal and flipVertical', () => {
  const gradient = makeImage(3, 2, (x, y) =>
    x === 1 && y === 0 ? null : color(x * 60, y * 120, (x + y) * 15),
  );

  it('mirrors pixels horizontally and vertically while preserving dimensions', () => {
    const flippedX = flipHorizontal(gradient);
    expect([flippedX.width, flippedX.height]).toEqual([3, 2]);
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        expect(getPixel(flippedX, x, y)).toEqual(getPixel(gradient, 2 - x, y));
      }
    }
    const flippedY = flipVertical(gradient);
    expect([flippedY.width, flippedY.height]).toEqual([3, 2]);
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        expect(getPixel(flippedY, x, y)).toEqual(getPixel(gradient, x, 1 - y));
      }
    }
  });

  it('is an involution and leaves the source grid untouched', () => {
    const snapshot = Array.from(gradient.data);
    const flippedX = flipHorizontal(gradient);
    const flippedY = flipVertical(gradient);
    expect(Array.from(gradient.data)).toEqual(snapshot);
    expect(flippedX).not.toBe(gradient);
    expect(flippedX.data).not.toBe(gradient.data);
    expect(imagesEqual(flipHorizontal(flippedX), gradient)).toBe(true);
    expect(imagesEqual(flipVertical(flippedY), gradient)).toBe(true);

    // Both axes combine into a 180-degree rotation regardless of order.
    const xy = flipVertical(flipHorizontal(gradient));
    const yx = flipHorizontal(flipVertical(gradient));
    expect(imagesEqual(xy, yx)).toBe(true);
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        expect(getPixel(xy, x, y)).toEqual(getPixel(gradient, 2 - x, 1 - y));
      }
    }
  });

  it('handles single rows, single columns, and 1x1 grids', () => {
    const row = makeImage(5, 1, (x) => color(x * 40, 10, 20));
    for (let x = 0; x < 5; x += 1) {
      expect(getPixel(flipHorizontal(row), x, 0)).toEqual(getPixel(row, 4 - x, 0));
    }
    const column = makeImage(1, 5, (_x, y) => color(10, y * 40, 20));
    for (let y = 0; y < 5; y += 1) {
      expect(getPixel(flipVertical(column), 0, y)).toEqual(getPixel(column, 0, 4 - y));
    }
    const single = makeImage(1, 1, () => color(9, 8, 7));
    expect(imagesEqual(flipHorizontal(single), single)).toBe(true);
    expect(imagesEqual(flipVertical(single), single)).toBe(true);
  });
});

describe('outline post-processing (--outline)', () => {
  it('adds a 1px 4-connected outline around solid pixels without expanding the canvas', () => {
    const raw = renderCustomEffect(patternEffect, { size: 8 });
    const outlined = renderCustomEffect(patternEffect, { size: 8, outline: OUTLINE_HEX });
    expect(outlined).toHaveLength(1);
    const frame = outlined[0]!;
    expect([frame.width, frame.height]).toEqual([8, 8]);
    expect(imagesEqual(frame, expectedOutline(raw[0]!, OUTLINE))).toBe(true);

    // Solid pixels keep their exact colors; isolated semi-transparent pixels stay untouched.
    expect(getPixel(frame, 1, 1)).toEqual(color(255, 0, 0));
    expect(getPixel(frame, 4, 2)).toEqual(color(0, 255, 0));
    expect(getPixel(frame, 4, 3)).toEqual(color(0, 255, 0));
    expect(getPixel(frame, 0, 4)).toEqual(color(0, 0, 255));
    expect(getPixel(frame, 6, 1)).toEqual(color(240, 240, 240, 100));

    // 4-connected neighbors of solid pixels become the outline color.
    for (const [x, y] of [
      [0, 1],
      [2, 1],
      [1, 0],
      [1, 2],
      [3, 2],
      [5, 2],
      [4, 1],
      [4, 4],
      [3, 3],
      [5, 3],
      [1, 4],
      [0, 3],
      [0, 5],
    ] as const) {
      expect(getPixel(frame, x, y)).toEqual(OUTLINE);
    }
    // Diagonal-only neighbors, gaps, and the opposite border stay transparent.
    for (const [x, y] of [
      [0, 0],
      [2, 2],
      [2, 0],
      [0, 2],
      [3, 4],
      [5, 4],
      [7, 4],
      [0, 7],
      [4, 0],
      [3, 0],
      [1, 6],
    ] as const) {
      expect(getPixel(frame, x, y).a).toBe(0);
    }
  });

  it('matches the independent outline definition on built-in effects', () => {
    const options = { seed: 3, size: 16, frames: 3 };
    const raw = renderEffect('explosion', options);
    const outlined = renderEffect('explosion', { ...options, outline: OUTLINE_HEX });
    expect(outlined).toHaveLength(raw.length);
    outlined.forEach((frame, index) => {
      expect(imagesEqual(frame, expectedOutline(raw[index]!, OUTLINE))).toBe(true);
    });
    const rawOpaque = raw.reduce((sum, frame) => sum + countOpaque(frame), 0);
    const outlinedOpaque = outlined.reduce((sum, frame) => sum + countOpaque(frame), 0);
    expect(outlinedOpaque).toBeGreaterThan(rawOpaque);
  });

  it('adds the outline before palette locking and upscaling', () => {
    const locked = generateEffect('hit-flash', {
      seed: 4,
      palette: 'pico8',
      outline: '#ff0000',
      scale: 2,
    });
    expect(locked.manifest.settings.outline).toBe('#ff0000');
    const allowed = new Set(locked.manifest.palette?.colors ?? []);
    expect(allowed.has('#ff0000')).toBe(false);
    for (const frame of locked.frames) {
      expect(frame.width).toBe(64);
      for (const hex of opaqueColors(frame)) expect(allowed.has(hex)).toBe(true);
    }
    const raw = renderEffect('hit-flash', { seed: 4, outline: '#ff0000' });
    const outlinedOpaque = raw.reduce((sum, frame) => sum + countOpaque(frame), 0);
    const lockedOpaque = locked.frames.reduce((sum, frame) => sum + countOpaque(frame), 0);
    expect(lockedOpaque).toBe(outlinedOpaque * 4);

    const quantized = generateEffect('hit-flash', { seed: 4, colors: 2, outline: OUTLINE_HEX });
    expect(quantized.manifest.palette?.name).toBe('median-cut');
    expect(quantized.manifest.palette?.colors.length).toBeLessThanOrEqual(2);
    const twoColors = new Set(quantized.manifest.palette?.colors ?? []);
    for (const frame of quantized.frames) {
      for (const hex of opaqueColors(frame)) expect(twoColors.has(hex)).toBe(true);
    }
  });

  it('normalizes outline colors in resolved options and manifest settings', () => {
    expect(resolveEffectOptions('explosion', { outline: '#ABC' }).outline).toEqual({
      r: 170,
      g: 187,
      b: 204,
      a: 255,
    });
    expect(generateEffect('hit-flash', { seed: 2, outline: '#ABC' }).manifest.settings.outline).toBe(
      '#aabbcc',
    );
    expect(
      generateEffect('hit-flash', { seed: 2, outline: '#1A0D1FFF' }).manifest.settings.outline,
    ).toBe('#1a0d1f');
    expect(generateEffect('hit-flash', { seed: 2 }).manifest.settings.outline).toBeNull();
  });
});

describe('flip options across all built-in effects', () => {
  it('mirrors every built-in effect exactly like flipHorizontal / flipVertical', () => {
    const failures: string[] = [];
    for (const effect of EFFECT_NAMES) {
      const options = { seed: 5, size: 16, frames: 2 } as const;
      const base = renderEffect(effect, options);
      const flipX = renderEffect(effect, { ...options, flipX: true });
      const flipY = renderEffect(effect, { ...options, flipY: true });
      const flipXY = renderEffect(effect, { ...options, flipX: true, flipY: true });
      if (!frameListsEqual(flipX, base.map(flipHorizontal))) failures.push(`${effect}: flipX`);
      if (!frameListsEqual(flipY, base.map(flipVertical))) failures.push(`${effect}: flipY`);
      if (!frameListsEqual(flipXY, base.map((frame) => flipVertical(flipHorizontal(frame))))) {
        failures.push(`${effect}: flipX + flipY`);
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);

  it('flips asymmetrical effects and combines with the outline in order', () => {
    const base = renderEffect('muzzle-flash', { seed: 4 });
    const mirrored = renderEffect('muzzle-flash', { seed: 4, flipX: true });
    expect(frameListsEqual(base, mirrored)).toBe(false);

    const sample = [...BASE_EFFECT_NAMES, 'ice-nova', 'fire-beam', 'shadow-vortex', 'wind-shield'] as const;
    for (const effect of sample) {
      const options = { seed: 6, size: 16, frames: 2 } as const;
      const raw = renderEffect(effect, options);
      const outlined = renderEffect(effect, { ...options, outline: OUTLINE_HEX });
      const combined = renderEffect(effect, {
        ...options,
        outline: OUTLINE_HEX,
        flipX: true,
        flipY: true,
      });
      expect(frameListsEqual(outlined, raw)).toBe(false);
      const expected = outlined.map((frame) => flipVertical(flipHorizontal(frame)));
      expect(frameListsEqual(combined, expected)).toBe(true);
    }
  });
});

describe('post-processing on custom effects', () => {
  it('applies outline, flipX, and flipY to custom renderer frames in order', () => {
    const rawFrame = renderCustomEffect(patternEffect, { size: 8 })[0]!;
    expect(
      frameListsEqual(renderCustomEffect(patternEffect, { size: 8, flipX: true }), [
        flipHorizontal(rawFrame),
      ]),
    ).toBe(true);
    expect(
      frameListsEqual(renderCustomEffect(patternEffect, { size: 8, flipY: true }), [
        flipVertical(rawFrame),
      ]),
    ).toBe(true);
    const combined = renderCustomEffect(patternEffect, {
      size: 8,
      outline: OUTLINE_HEX,
      flipX: true,
      flipY: true,
    });
    expect(combined).toHaveLength(1);
    const expected = flipVertical(flipHorizontal(expectedOutline(rawFrame, OUTLINE)));
    expect(imagesEqual(combined[0]!, expected)).toBe(true);
  });

  it('applies post-processing in generated custom effects and records settings', () => {
    const withoutPalette = generateCustomEffect(patternEffect, {
      size: 8,
      outline: '#ABC',
      flipX: true,
      flipY: true,
    });
    const rawOutlined = renderCustomEffect(patternEffect, { size: 8, outline: '#abc' });
    const expected = rawOutlined.map((frame) => flipVertical(flipHorizontal(frame)));
    expect(frameListsEqual(withoutPalette.frames, expected)).toBe(true);
    expect(withoutPalette.manifest.settings.outline).toBe('#aabbcc');
    expect(withoutPalette.manifest.settings.flipX).toBe(true);
    expect(withoutPalette.manifest.settings.flipY).toBe(true);
    expect(withoutPalette.manifest.settings.ramp).toBeNull();

    const withPalette = generateCustomEffect(patternEffect, {
      size: 8,
      outline: '#ABC',
      ramp: '#FFFFFF, #000000',
      palette: 'gameboy',
    });
    expect(withPalette.manifest.settings).toMatchObject({
      outline: '#aabbcc',
      flipX: false,
      flipY: false,
      ramp: ['#ffffff', '#000000'],
      palette: 'gameboy',
    });
    expect(withPalette.manifest.palette?.name).toBe('gameboy');
  });

  it('passes the parsed ramp to custom renderers as ctx.ramp', () => {
    const seen: Array<readonly RGBA[] | undefined> = [];
    const probe = defineEffect({
      name: 'ramp-probe',
      defaultFrames: 1,
      render: (ctx) => {
        seen.push(ctx.ramp);
        return [createCanvas(ctx.size, ctx.size)];
      },
    });
    renderCustomEffect(probe);
    expect(seen[0]).toBeUndefined();
    renderCustomEffect(probe, { ramp: '#ffffff, #ff0000' });
    expect(seen[1]).toEqual([
      { r: 255, g: 255, b: 255, a: 255 },
      { r: 255, g: 0, b: 0, a: 255 },
    ]);
    expect(Object.isFrozen(seen[1])).toBe(true);
    const flipped = renderCustomEffect(probe, { flipX: true, ramp: ['#000', '#fff'] });
    expect(flipped).toHaveLength(1);
    expect(seen[2]).toEqual([
      { r: 0, g: 0, b: 0, a: 255 },
      { r: 255, g: 255, b: 255, a: 255 },
    ]);
  });
});

describe('parseRampColors', () => {
  it('parses comma-separated hex strings with whitespace and mixed case', () => {
    expect(MIN_RAMP_COLORS).toBe(2);
    expect(MAX_RAMP_COLORS).toBe(64);
    expect(parseRampColors(' #FFFFFF , #ffea80 ,#FF5C1A, #3a1010 ')).toEqual([
      { r: 255, g: 255, b: 255, a: 255 },
      { r: 255, g: 234, b: 128, a: 255 },
      { r: 255, g: 92, b: 26, a: 255 },
      { r: 58, g: 16, b: 16, a: 255 },
    ]);
  });

  it('accepts arrays and 3, 4, 6, or 8 digit hex colors with alpha ignored', () => {
    expect(parseRampColors(['#f00', '#0f0', '#00f'])).toEqual([
      { r: 255, g: 0, b: 0, a: 255 },
      { r: 0, g: 255, b: 0, a: 255 },
      { r: 0, g: 0, b: 255, a: 255 },
    ]);
    expect(parseRampColors('#f008, #11223344')).toEqual([
      { r: 255, g: 0, b: 0, a: 255 },
      { r: 17, g: 34, b: 51, a: 255 },
    ]);
    expect(parseRampColors(Array.from({ length: MAX_RAMP_COLORS }, () => '#010203'))).toHaveLength(
      MAX_RAMP_COLORS,
    );
    const list = ['#fff', '#000'] as const;
    expect(parseRampColors(list)).toHaveLength(2);
  });

  it('validates count, entry shape, and hex format', () => {
    for (const input of ['', '   ', [] as string[]]) {
      expectThrow(
        () => parseRampColors(input),
        RangeError,
        /ramp must contain at least 2 colors \(received 0\)\./,
      );
    }
    expectThrow(
      () => parseRampColors('#ffffff'),
      RangeError,
      /ramp must contain at least 2 colors \(received 1\)\./,
    );
    expectThrow(
      () => parseRampColors(['#ffffff']),
      RangeError,
      /ramp must contain at least 2 colors \(received 1\)\./,
    );
    const many = Array.from({ length: MAX_RAMP_COLORS + 1 }, () => '#010203');
    expectThrow(
      () => parseRampColors(many),
      RangeError,
      /ramp must contain at most 64 colors \(received 65\)\./,
    );
    expectThrow(
      () => parseRampColors('#ffffff,zzz'),
      Error,
      /ramp color 2 must be a hex color like #ff004d \(received "zzz"\)\./,
    );
    expectThrow(
      () => parseRampColors('#ffffff, #GGGGGG'),
      Error,
      /ramp color 2 must be a hex color like #ff004d \(received "#GGGGGG"\)\./,
    );
    // Bare 3/6-digit hex values without '#' are valid colors ("bad" is #bbaadd).
    expect(parseRampColors('#ffffff,bad')).toEqual([
      { r: 255, g: 255, b: 255, a: 255 },
      { r: 187, g: 170, b: 221, a: 255 },
    ]);
    expectThrow(
      () => parseRampColors('#ffffff,'),
      Error,
      /ramp color 2 must be a hex color like #ff004d \(received ""\)\./,
    );
    expectThrow(
      () => parseRampColors(['#ffffff', 123 as unknown as string]),
      TypeError,
      /ramp color 2 must be a hex color string \(received number\)\./,
    );
    expectThrow(
      () => parseRampColors(42 as unknown as string),
      TypeError,
      /ramp must be a comma-separated hex color string or an array of hex color strings\./,
    );
    expectThrow(
      () => parseRampColors(null as unknown as string),
      TypeError,
      /ramp must be a comma-separated hex color string or an array of hex color strings\./,
    );
  });
});

describe('resampleRamp and resolveRamp', () => {
  it('resamples by nearest-index mapping across any target length', () => {
    const two = Object.freeze([RAMP_A, RAMP_B]);
    const four = Object.freeze([RAMP_A, RAMP_B, RAMP_C, RAMP_D]);
    const three = Object.freeze([RAMP_A, RAMP_B, RAMP_C]);
    expect(resampleRamp(four, 4)).toBe(four);
    expect(resampleRamp(two, 4)).toEqual([RAMP_A, RAMP_A, RAMP_B, RAMP_B]);
    expect(resampleRamp(four, 2)).toEqual([RAMP_A, RAMP_D]);
    expect(resampleRamp(three, 5)).toEqual([RAMP_A, RAMP_B, RAMP_B, RAMP_C, RAMP_C]);
    expect(resampleRamp(three, 1)).toEqual([RAMP_A]);
    expect(resampleRamp(three, 0)).toEqual([]);
    expect(resampleRamp([], 3)).toEqual([]);
    expect(Object.isFrozen(resampleRamp(two, 4))).toBe(true);
    expect(Object.isFrozen(resampleRamp(three, 0))).toBe(true);
  });

  it('returns the base ramp unchanged when no override is set', () => {
    const base = Object.freeze([RAMP_A, RAMP_B, RAMP_C, RAMP_D]);
    expect(resolveRamp(undefined, base)).toBe(base);
    expect(resolveRamp([RAMP_C, RAMP_D], base)).toEqual([RAMP_C, RAMP_C, RAMP_D, RAMP_D]);
    expect(resolveRamp(base, [RAMP_A, RAMP_B])).toEqual([RAMP_A, RAMP_D]);
  });
});

describe('custom ramp rendering (--ramp)', () => {
  it('replaces the primary ramp of all 15 classic effects', () => {
    const failures: string[] = [];
    for (const effect of BASE_EFFECT_NAMES) {
      const allowed = new Set(CUSTOM_HEXES);
      if (effect === 'explosion') for (const hex of rampHexes(SMOKE_RAMP)) allowed.add(hex);
      if (effect === 'debris') for (const hex of rampHexes(ROCK_RAMP)) allowed.add(hex);
      const options = { seed: 7, size: 16, frames: 3, ramp: [...CUSTOM_RAMP] } as const;
      const frames = renderEffect(effect, options);
      for (const frame of frames) {
        for (const hex of opaqueColors(frame)) {
          if (!allowed.has(hex)) failures.push(`${effect}: color ${hex} is not from the custom ramp`);
        }
      }
      const again = renderEffect(effect, options);
      if (!frameListsEqual(frames, again)) failures.push(`${effect}: custom ramp is not deterministic`);

      let differs = false;
      for (let seed = 1; seed <= 12 && !differs; seed += 1) {
        const custom = renderEffect(effect, { seed, size: 16, frames: 3, ramp: [...CUSTOM_RAMP] });
        const base = renderEffect(effect, { seed, size: 16, frames: 3 });
        if (!frameListsEqual(custom, base)) differs = true;
      }
      if (!differs) failures.push(`${effect}: custom ramp never changes the output`);
    }
    expect(failures).toEqual([]);
  });

  it('replaces the theme ramp of all 320 themed effects', () => {
    const failures: string[] = [];
    for (const effect of EFFECT_NAMES.slice(BASE_EFFECT_NAMES.length)) {
      const options = { seed: 5, size: 16, frames: 2, ramp: [...CUSTOM_RAMP] } as const;
      const frames = renderEffect(effect, options);
      for (const frame of frames) {
        for (const hex of opaqueColors(frame)) {
          if (!CUSTOM_HEXES.has(hex)) {
            failures.push(`${effect}: color ${hex} escapes the custom ramp`);
            break;
          }
        }
      }
      const alt = renderEffect(effect, { ...options, ramp: [...ALT_RAMP] });
      if (frameListsEqual(frames, alt)) failures.push(`${effect}: custom ramp does not affect output`);
      const again = renderEffect(effect, options);
      if (!frameListsEqual(frames, again)) failures.push(`${effect}: custom ramp is not deterministic`);
    }
    expect(failures).toEqual([]);
  }, 120_000);

  it('works with longer custom ramps and palette-locked outputs', () => {
    const example = '#ffffff,#ffea80,#ff5c1a,#3a1010';
    const explosion = renderEffect('explosion', { seed: 4, size: 16, frames: 3, ramp: example });
    const allowed = new Set([
      '#ffffff',
      '#ffea80',
      '#ff5c1a',
      '#3a1010',
      ...rampHexes(SMOKE_RAMP),
    ]);
    for (const frame of explosion) {
      for (const hex of opaqueColors(frame)) expect(allowed.has(hex)).toBe(true);
    }
    const base = renderEffect('explosion', { seed: 4, size: 16, frames: 3 });
    expect(frameListsEqual(explosion, base)).toBe(false);

    const locked = generateEffect('fire-burst', { seed: 4, ramp: example, palette: 'pico8' });
    expect(locked.manifest.settings.ramp).toEqual(['#ffffff', '#ffea80', '#ff5c1a', '#3a1010']);
    expect(locked.manifest.palette?.name).toBe('pico8');
    const paletteColors = new Set(locked.manifest.palette?.colors ?? []);
    for (const frame of locked.frames) {
      for (const hex of opaqueColors(frame)) expect(paletteColors.has(hex)).toBe(true);
    }

    const quantized = generateEffect('hit-flash', {
      seed: 4,
      ramp: ['#fff000', '#000fff'],
      colors: 2,
    });
    expect(quantized.manifest.palette?.name).toBe('median-cut');
    expect(quantized.manifest.palette?.colors.length).toBeLessThanOrEqual(2);
    expect(quantized.manifest.settings.ramp).toEqual(['#fff000', '#000fff']);
  });

  it('normalizes ramp and post-processing settings in manifests', () => {
    const result = generateEffect('hit-flash', {
      seed: 3,
      ramp: '#FFF, #000',
      outline: '#ABC',
      flipX: true,
    });
    expect(result.manifest.settings).toMatchObject({
      outline: '#aabbcc',
      flipX: true,
      flipY: false,
      ramp: ['#ffffff', '#000000'],
    });
    const resolved = resolveEffectOptions('explosion', { ramp: ['#FFF', '#000'] });
    expect(resolved.ramp).toEqual([
      { r: 255, g: 255, b: 255, a: 255 },
      { r: 0, g: 0, b: 0, a: 255 },
    ]);
    expect(Object.isFrozen(resolved.ramp)).toBe(true);
    expect(settingsFromResolved(resolveEffectOptions('explosion')).ramp).toBeNull();
  });
});

describe('post-processing option validation', () => {
  it('rejects invalid outline, flip, and ramp values', () => {
    expectThrow(
      () => renderEffect('explosion', { outline: 123 as unknown as string }),
      TypeError,
      /outline must be a hex color string \(received number\)\./,
    );
    expectThrow(
      () => renderEffect('explosion', { outline: 'red' }),
      Error,
      /outline must be a hex color like #1a0d1f \(received "red"\)\./,
    );
    expectThrow(
      () => renderEffect('explosion', { outline: '#12345' }),
      Error,
      /outline must be a hex color like #1a0d1f/,
    );
    expectThrow(
      () => renderEffect('explosion', { flipX: 'yes' as unknown as boolean }),
      TypeError,
      /flipX must be a boolean \(received string\)\./,
    );
    expectThrow(
      () => renderEffect('explosion', { flipY: 1 as unknown as boolean }),
      TypeError,
      /flipY must be a boolean \(received number\)\./,
    );
    expectThrow(
      () => renderEffect('explosion', { ramp: '#ffffff' }),
      RangeError,
      /ramp must contain at least 2 colors \(received 1\)\./,
    );
    expectThrow(
      () => renderEffect('explosion', { ramp: '#ffffff,xyz' }),
      Error,
      /ramp color 2 must be a hex color like #ff004d \(received "xyz"\)\./,
    );
    expectThrow(
      () => renderEffect('explosion', { ramp: 5 as unknown as string }),
      TypeError,
      /ramp must be a comma-separated hex color string or an array of hex color strings\./,
    );
  });
});
