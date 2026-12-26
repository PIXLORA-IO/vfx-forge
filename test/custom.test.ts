import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_CUSTOM_FRAMES,
  FIRE_RAMP,
  VERSION,
  clamp,
  createCanvas,
  defineEffect,
  dither,
  easeOutCubic,
  frameTime,
  generateCustomEffect,
  lerp,
  readPngFile,
  renderCustomEffect,
  setPixel,
  smoothstep,
  writeEffectOutput,
} from '../src/index';
import type {
  CustomEffectDefinition,
  EffectOptions,
  FacingDirection,
  PixelGrid,
  RGBA,
  RenderContext,
} from '../src/index';
import {
  frameListsEqual,
  getPixel,
  imagesEqual,
  makeTempDir,
  opaqueColors,
  removeTempDir,
} from './helpers';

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

const WHITE = FIRE_RAMP[0] as RGBA;
const GOLD = FIRE_RAMP[1] as RGBA;

/** Two-pixel comet sliding left to right along row 1. */
const slideEffect = defineEffect({
  name: 'slide-dot',
  defaultFrames: 3,
  render: (ctx) => {
    const frames: PixelGrid[] = [];
    for (let index = 0; index < ctx.frames; index += 1) {
      const canvas = createCanvas(ctx.size, ctx.size);
      const t = frameTime(index, ctx.frames);
      const x = Math.round(t * (ctx.size - 2));
      setPixel(canvas, x, 1, WHITE);
      setPixel(canvas, x + 1, 1, GOLD);
      frames.push(canvas);
    }
    return frames;
  },
});

describe('defineEffect', () => {
  it('returns a frozen, validated definition', () => {
    const render = () => [] as PixelGrid[];
    const definition = defineEffect({ name: 'spark-line', render });
    expect(Object.isFrozen(definition)).toBe(true);
    expect(definition.name).toBe('spark-line');
    expect(definition.render).toBe(render);
    expect(definition.defaultFrames).toBeUndefined();
  });

  it('rejects invalid names', () => {
    for (const name of [
      'Flame',
      'spark line',
      '-spark',
      'spark-',
      'spark--line',
      'spark_line',
      '',
      'a'.repeat(49),
    ]) {
      expectThrow(
        () => defineEffect({ name, render: () => [] }),
        RangeError,
        /Custom effect name must be a lowercase slug/,
      );
    }
    expectThrow(
      () => defineEffect({ name: 'Flame', render: () => [] }),
      RangeError,
      /\(received Flame\)/,
    );
    expectThrow(
      () => defineEffect({ name: 42 as unknown as string, render: () => [] }),
      RangeError,
      /\(received 42\)/,
    );
    // 48 characters is the upper bound.
    expect(defineEffect({ name: 'a'.repeat(48), render: () => [] }).name).toHaveLength(48);
  });

  it('rejects non-object definitions and missing renderers', () => {
    expectThrow(
      () => defineEffect(null as unknown as CustomEffectDefinition),
      TypeError,
      /Effect definition must be an object\./,
    );
    expectThrow(
      () => defineEffect([] as unknown as CustomEffectDefinition),
      TypeError,
      /Effect definition must be an object\./,
    );
    expectThrow(
      () => defineEffect({ name: 'broken' } as unknown as CustomEffectDefinition),
      TypeError,
      /Custom effect "broken" must define a render\(ctx\) function\./,
    );
  });

  it('rejects invalid defaultFrames', () => {
    for (const defaultFrames of [0, 65, 1.5, Number.NaN]) {
      expectThrow(
        () => defineEffect({ name: 'probe', defaultFrames, render: () => [] }),
        RangeError,
        /Custom effect "probe" defaultFrames must be an integer between 1 and 64/,
      );
    }
  });
});

describe('renderCustomEffect', () => {
  it('passes the resolved context to the renderer and fills documented defaults', () => {
    const seen: RenderContext[] = [];
    const probe = defineEffect({
      name: 'probe',
      defaultFrames: 2,
      render: (ctx) => {
        seen.push(ctx);
        return Array.from({ length: ctx.frames }, () => createCanvas(ctx.size, ctx.size));
      },
    });

    renderCustomEffect(probe, {
      seed: 5,
      size: 16,
      direction: 'diagonal',
      facing: 'left',
      shape: 'ground',
      strikes: 3,
    });
    expect(seen[0]).toEqual({
      size: 16,
      frames: 2,
      seed: 5,
      direction: 'diagonal',
      facing: 'left',
      shape: 'ground',
      strikes: 3,
    });

    renderCustomEffect(probe);
    expect(seen[1]).toEqual({
      size: 32,
      frames: 2,
      seed: 1,
      direction: 'horizontal',
      facing: 'right',
      shape: 'ring',
      strikes: 1,
    });
  });

  it('falls back to eight frames when the definition sets no defaultFrames', () => {
    let seenFrames = 0;
    const flexible = defineEffect({
      name: 'flexible',
      render: (ctx) => {
        seenFrames = ctx.frames;
        return Array.from({ length: ctx.frames }, () => createCanvas(ctx.size, ctx.size));
      },
    });
    expect(DEFAULT_CUSTOM_FRAMES).toBe(8);
    renderCustomEffect(flexible);
    expect(seenFrames).toBe(8);
    renderCustomEffect(flexible, { frames: 2 });
    expect(seenFrames).toBe(2);
  });

  it('renders deterministic raw frames of the requested size and count', () => {
    const frames = renderCustomEffect(slideEffect, { seed: 1, size: 12, frames: 4 });
    expect(frames).toHaveLength(4);
    for (const frame of frames) {
      expect(frame.width).toBe(12);
      expect(frame.height).toBe(12);
    }
    expect(getPixel(frames[0] as PixelGrid, 0, 1)).toEqual({ r: 255, g: 248, b: 220, a: 255 });
    expect(getPixel(frames[3] as PixelGrid, 10, 1)).toEqual({ r: 255, g: 248, b: 220, a: 255 });
    expect(getPixel(frames[3] as PixelGrid, 11, 1)).toEqual({ r: 255, g: 224, b: 102, a: 255 });
    expect(getPixel(frames[0] as PixelGrid, 11, 1).a).toBe(0);

    const again = renderCustomEffect(slideEffect, { seed: 1, size: 12, frames: 4 });
    expect(frameListsEqual(frames, again)).toBe(true);
  });

  it('validates the renderer output', () => {
    const run = (render: (ctx: RenderContext) => PixelGrid[]) =>
      renderCustomEffect(defineEffect({ name: 'bad-render', defaultFrames: 3, render }), { size: 16 });

    expectThrow(
      () => run(() => null as unknown as PixelGrid[]),
      TypeError,
      /Custom effect "bad-render" renderer must return an array of frames\./,
    );
    expectThrow(
      () => run((ctx) => [createCanvas(ctx.size, ctx.size)]),
      RangeError,
      /Custom effect "bad-render" renderer must return 3 frames \(received 1\)\./,
    );
    expectThrow(
      () => run((ctx) => Array.from({ length: ctx.frames }, () => createCanvas(8, 8))),
      RangeError,
      /Custom effect "bad-render" frame 0 must be a 16x16 PixelGrid \(received 8x8\)\./,
    );
    expectThrow(
      () =>
        run((ctx) =>
          Array.from({ length: ctx.frames }, () => ({
            width: ctx.size,
            height: ctx.size,
            data: new Uint8ClampedArray(4),
          })),
        ),
      RangeError,
      /frame 0 must be a 16x16 PixelGrid \(received 16x16 with 4 data bytes\)\./,
    );
    expectThrow(
      () =>
        run((ctx) =>
          Array.from(
            { length: ctx.frames },
            () => ({ width: ctx.size, height: ctx.size, data: new Uint8Array(ctx.size * ctx.size * 4) }) as unknown as PixelGrid,
          ),
        ),
      RangeError,
      /frame 0 must be a 16x16 PixelGrid \(received 16x16 without Uint8ClampedArray data\)\./,
    );
    expectThrow(
      () => run((ctx) => Array.from({ length: ctx.frames }, () => 'nope' as unknown as PixelGrid)),
      RangeError,
      /frame 0 must be a 16x16 PixelGrid \(received string\)\./,
    );
    expectThrow(
      () => run((ctx) => Array.from({ length: ctx.frames }, () => null as unknown as PixelGrid)),
      RangeError,
      /frame 0 must be a 16x16 PixelGrid \(received null\)\./,
    );
  });

  it('validates options exactly like built-in effects', () => {
    expectThrow(
      () => renderCustomEffect(slideEffect, { size: 7 }),
      RangeError,
      /size must be an integer between 8 and 128/,
    );
    expectThrow(
      () => renderCustomEffect(slideEffect, { palette: 'pico8', colors: 4 }),
      Error,
      /Specify either "colors" or "palette", not both\./,
    );
    expectThrow(
      () => renderCustomEffect(slideEffect, null as unknown as EffectOptions),
      TypeError,
      /options must be an object\./,
    );
    expectThrow(
      () => renderCustomEffect(slideEffect, { facing: 'diagonal' as FacingDirection }),
      RangeError,
      /facing must be one of: right, left, up, down/,
    );
  });
});

describe('generateCustomEffect', () => {
  it('runs the full pipeline under the custom name', () => {
    const result = generateCustomEffect(slideEffect, { seed: 4, palette: 'gameboy', scale: 2 });
    expect(result.effect).toBe('slide-dot');
    expect(result.manifest.effect).toBe('slide-dot');
    expect(result.info.effect).toBe('slide-dot');
    expect(result.frames).toHaveLength(3);
    for (const frame of result.frames) {
      expect(frame.width).toBe(64);
      expect(frame.height).toBe(64);
    }
    expect(result.manifest.frames.map((frame) => frame.name)).toEqual([
      'slide-dot_0',
      'slide-dot_1',
      'slide-dot_2',
    ]);
    expect(result.info).toMatchObject({
      width: 64,
      height: 64,
      sheetWidth: 128,
      sheetHeight: 128,
      columns: 2,
      rows: 2,
    });
    expect(result.manifest.palette).toEqual({
      name: 'gameboy',
      colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
    });
    expect(result.manifest.settings).toMatchObject({ seed: 4, palette: 'gameboy', scale: 2, frames: 3 });
    const allowed = new Set(result.manifest.palette?.colors ?? []);
    for (const frame of result.frames) {
      for (const color of opaqueColors(frame)) expect(allowed.has(color)).toBe(true);
    }
    expect((result.metadata as { meta: Record<string, unknown> }).meta).toMatchObject({
      app: 'vfx-forge',
      version: VERSION,
    });
    const atlas = result.metadata as unknown as { frames: Record<string, unknown> };
    expect(Object.keys(atlas.frames)).toEqual(['slide-dot_0', 'slide-dot_1', 'slide-dot_2']);
  });

  it('matches renderCustomEffect when no palette or scale is applied', () => {
    const raw = renderCustomEffect(slideEffect, { seed: 4 });
    const generated = generateCustomEffect(slideEffect, { seed: 4 });
    expect(frameListsEqual(generated.frames, raw)).toBe(true);
    expect(generated.manifest.settings.palette).toBeNull();
    expect(generated.manifest.settings.scale).toBe(1);
    expect(generated.manifest.palette).toBeNull();
    expect(generated.frames).toHaveLength(3);
  });

  it('supports shared options such as frames, columns, colors, and format', () => {
    const result = generateCustomEffect(slideEffect, {
      seed: 2,
      frames: 5,
      columns: 5,
      colors: 2,
      format: 'godot',
    });
    expect(result.frames).toHaveLength(5);
    expect(result.manifest.frames.map((frame) => frame.name)).toEqual([
      'slide-dot_0',
      'slide-dot_1',
      'slide-dot_2',
      'slide-dot_3',
      'slide-dot_4',
    ]);
    expect(result.manifest.sheet).toMatchObject({ width: 160, height: 32, columns: 5, rows: 1 });
    expect(result.manifest.palette?.name).toBe('median-cut');
    expect(result.manifest.palette?.colors.length).toBeGreaterThan(0);
    expect(result.manifest.palette?.colors.length).toBeLessThanOrEqual(2);
    expect(result.manifest.settings.format).toBe('godot');
    expect(result.manifest.metadata).toEqual({ file: 'sheet.json', format: 'godot' });
  });

  it('is deterministic and reusable across calls', () => {
    const first = generateCustomEffect(slideEffect, { seed: 9, palette: 'pico8' });
    const second = generateCustomEffect(slideEffect, { seed: 9, palette: 'pico8' });
    expect(imagesEqual(first.sheet, second.sheet)).toBe(true);
    expect(first.manifest).toEqual(second.manifest);
    expect(first.metadata).toEqual(second.metadata);
    expect(Object.isFrozen(slideEffect)).toBe(true);
  });

  it('accepts plain definition objects and validates them on use', () => {
    const plain: CustomEffectDefinition<'plain-dot'> = {
      name: 'plain-dot',
      defaultFrames: 2,
      render: (ctx) => Array.from({ length: ctx.frames }, () => createCanvas(ctx.size, ctx.size)),
    };
    const result = generateCustomEffect(plain);
    expect(result.effect).toBe('plain-dot');
    expect(result.frames).toHaveLength(2);
    expectThrow(
      () => generateCustomEffect({ name: 'Bad Name', render: plain.render }),
      RangeError,
      /Custom effect name must be a lowercase slug/,
    );
  });

  it('propagates renderer output errors from the full pipeline', () => {
    const broken = defineEffect({
      name: 'broken-count',
      defaultFrames: 2,
      render: (ctx) => [createCanvas(ctx.size, ctx.size)],
    });
    expectThrow(
      () => generateCustomEffect(broken, { palette: 'pico8' }),
      RangeError,
      /Custom effect "broken-count" renderer must return 2 frames \(received 1\)\./,
    );
  });
});

describe('writeEffectOutput with custom effects', () => {
  const tempDirs: string[] = [];

  afterAll(() => {
    for (const dir of tempDirs) removeTempDir(dir);
  });

  it('writes sheet.png, sheet.json, manifest.json, and named frames', () => {
    const dir = makeTempDir('vfx-forge-custom-');
    tempDirs.push(dir);
    const result = generateCustomEffect(slideEffect, { seed: 3, palette: 'pico8', scale: 2 });
    const written = writeEffectOutput(result, dir, { pngs: true });

    expect(readdirSync(dir).sort()).toEqual(['frames', 'manifest.json', 'sheet.json', 'sheet.png']);
    expect(imagesEqual(readPngFile(written.sheet), result.sheet)).toBe(true);
    expect(JSON.parse(readFileSync(written.manifest, 'utf8'))).toEqual(result.manifest);
    expect(JSON.parse(readFileSync(written.metadata, 'utf8'))).toEqual(result.metadata);
    expect(readdirSync(written.framesDir as string).sort()).toEqual([
      'slide-dot_0.png',
      'slide-dot_1.png',
      'slide-dot_2.png',
    ]);
    result.frames.forEach((frame, index) => {
      const framePng = readPngFile(path.join(written.framesDir as string, `slide-dot_${index}.png`));
      expect(imagesEqual(framePng, frame)).toBe(true);
    });
  });
});

describe('authoring helpers', () => {
  it('normalizes frame time from 0 to 1 with a 0.5 midpoint for single frames', () => {
    expect(frameTime(0, 5)).toBe(0);
    expect(frameTime(2, 5)).toBe(0.5);
    expect(frameTime(4, 5)).toBe(1);
    expect(frameTime(0, 1)).toBe(0.5);
  });

  it('alternates checkerboard dither', () => {
    expect(dither(0, 0)).toBe(true);
    expect(dither(1, 0)).toBe(false);
    expect(dither(0, 1)).toBe(false);
    expect(dither(1, 1)).toBe(true);
  });

  it('exports math helpers used by built-in renderers', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(2, 0, 3)).toBe(2);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(2, 2, 3)).toBe(1);
    expect(smoothstep(2, 2, 1)).toBe(0);
    expect(smoothstep(0, 1, 0.25)).toBeLessThan(0.5);
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(0.5)).toBe(0.875);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(2)).toBe(1);
  });
});
