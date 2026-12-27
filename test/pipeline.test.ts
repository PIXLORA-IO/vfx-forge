import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  EFFECT_NAMES,
  VERSION,
  countOpaque,
  generateEffect,
  readPngFile,
  renderEffect,
  writeEffectOutput,
} from '../src/index';
import type { EffectName, PixelGrid } from '../src/index';
import {
  frameListsEqual,
  getPixel,
  imagesEqual,
  makeTempDir,
  opaqueColors,
  removeTempDir,
} from './helpers';

interface AtlasFrame {
  frame: { x: number; y: number; w: number; h: number };
  rotated: boolean;
  trimmed: boolean;
  spriteSourceSize: { x: number; y: number; w: number; h: number };
  sourceSize: { w: number; h: number };
  duration?: number;
  filename?: string;
  pivot?: { x: number; y: number };
}

interface AtlasMetadata {
  frames: Record<string, AtlasFrame>;
  meta: Record<string, unknown>;
}

interface GodotFrame {
  index: number;
  name: string;
  region: { x: number; y: number; width: number; height: number };
  duration: number;
}

interface GodotMetadata {
  texture: string;
  format: string;
  size: { width: number; height: number };
  frames: GodotFrame[];
  animations: Array<{ name: string; frames: number[]; loop: boolean }>;
  meta: Record<string, unknown>;
}

function indexOfMax(values: readonly number[]): number {
  let peak = 0;
  for (let i = 1; i < values.length; i += 1) {
    if ((values[i] ?? 0) > (values[peak] ?? 0)) peak = i;
  }
  return peak;
}

describe('generateEffect defaults', () => {
  const result = generateEffect('explosion');
  const counts = result.frames.map((frame) => countOpaque(frame));
  const sheetColors = opaqueColors(result.sheet);

  it('returns the expected frames, sheet, and manifest', () => {
    expect(result.effect).toBe('explosion');
    expect(result.frames).toHaveLength(8);
    for (const frame of result.frames) {
      expect(frame.width).toBe(32);
      expect(frame.height).toBe(32);
      expect(frame.data.length).toBe(32 * 32 * 4);
    }
    expect(result.sheet.width).toBe(96);
    expect(result.sheet.height).toBe(96);

    expect(result.manifest).toEqual({
      generator: { name: 'vfx-forge', version: VERSION },
      effect: 'explosion',
      settings: {
        seed: 1,
        size: 32,
        frames: 8,
        fps: 12,
        palette: null,
        colors: null,
        metric: 'euclidean',
        scale: 1,
        columns: 3,
        padding: 0,
        format: 'phaser',
        direction: 'horizontal',
        facing: 'right',
        shape: 'ring',
        strikes: 1,
        outline: null,
        flipX: false,
        flipY: false,
        ramp: null,
      },
      palette: null,
      sheet: {
        file: 'sheet.png',
        width: 96,
        height: 96,
        cellWidth: 32,
        cellHeight: 32,
        columns: 3,
        rows: 3,
      },
      metadata: { file: 'sheet.json', format: 'phaser' },
      frameDurationMs: 83,
      durationMs: 664,
      count: 8,
      frames: Array.from({ length: 8 }, (_, index) => ({
        index,
        name: `explosion_${index}`,
        opaquePixels: counts[index] ?? 0,
      })),
    });
  });

  it('reports consistent info diagnostics', () => {
    expect(result.info).toEqual({
      effect: 'explosion',
      width: 32,
      height: 32,
      sheetWidth: 96,
      sheetHeight: 96,
      columns: 3,
      rows: 3,
      count: 8,
      frameDurationMs: 83,
      durationMs: 664,
      colors: sheetColors.length,
      peakFrame: indexOfMax(counts),
      opaquePixels: counts,
    });
    expect(result.info.peakFrame).toBe(counts.indexOf(Math.max(...counts)));
    expect(result.info.colors).toBeLessThanOrEqual(16);
  });

  it('builds a branded Phaser atlas with correct cell rects', () => {
    const expectedFrames: Record<string, AtlasFrame> = {};
    for (let index = 0; index < 8; index += 1) {
      const x = (index % 3) * 32;
      const y = Math.floor(index / 3) * 32;
      expectedFrames[`explosion_${index}`] = {
        frame: { x, y, w: 32, h: 32 },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: 32, h: 32 },
        sourceSize: { w: 32, h: 32 },
      };
    }
    expect(result.metadata).toEqual({
      frames: expectedFrames,
      meta: {
        app: 'vfx-forge',
        version: VERSION,
        image: 'sheet.png',
        format: 'RGBA8888',
        size: { w: 96, h: 96 },
        scale: 1,
      },
    });
  });
});

describe('metadata formats', () => {
  it('adds frame durations and a frame tag for aseprite', () => {
    const result = generateEffect('slash', { seed: 3, frames: 4, format: 'aseprite' });
    const metadata = result.metadata as unknown as AtlasMetadata;

    expect(Object.keys(metadata.frames)).toEqual(['slash_0', 'slash_1', 'slash_2', 'slash_3']);
    expect(metadata.frames['slash_0']).toEqual({
      frame: { x: 0, y: 0, w: 32, h: 32 },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: 32, h: 32 },
      sourceSize: { w: 32, h: 32 },
      duration: 83,
    });
    expect(metadata.frames['slash_3']?.frame).toEqual({ x: 32, y: 32, w: 32, h: 32 });
    expect(metadata.meta).toEqual({
      app: 'vfx-forge',
      version: VERSION,
      image: 'sheet.png',
      format: 'RGBA8888',
      size: { w: 64, h: 64 },
      scale: '1',
      frameTags: [{ name: 'animation', from: 0, to: 3, direction: 'forward' }],
    });
  });

  it('adds filenames and pivots for unity', () => {
    const result = generateEffect('hit-flash', { format: 'unity' });
    const metadata = result.metadata as unknown as AtlasMetadata;

    expect(Object.keys(metadata.frames)).toEqual([
      'hit-flash_0',
      'hit-flash_1',
      'hit-flash_2',
      'hit-flash_3',
    ]);
    expect(metadata.frames['hit-flash_1']).toEqual({
      filename: 'hit-flash_1',
      frame: { x: 32, y: 0, w: 32, h: 32 },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: 32, h: 32 },
      sourceSize: { w: 32, h: 32 },
      pivot: { x: 0.5, y: 0.5 },
    });
    expect(metadata.meta).toEqual({
      app: 'vfx-forge',
      version: VERSION,
      image: 'sheet.png',
      format: 'RGBA8888',
      size: { w: 64, h: 64 },
      scale: 1,
    });
  });

  it('builds the Godot atlas with regions, durations, and a default animation', () => {
    const result = generateEffect('explosion', { format: 'godot' });
    const duration = Number((83 / 1000).toFixed(6));
    const regions = [
      [0, 0],
      [32, 0],
      [64, 0],
      [0, 32],
      [32, 32],
      [64, 32],
      [0, 64],
      [32, 64],
    ];
    expect(result.metadata).toEqual({
      texture: 'sheet.png',
      format: 'RGBA8888',
      size: { width: 96, height: 96 },
      frames: regions.map(([x, y], index) => ({
        index,
        name: `explosion_${index}`,
        region: { x, y, width: 32, height: 32 },
        duration,
      })),
      animations: [{ name: 'default', frames: [0, 1, 2, 3, 4, 5, 6, 7], loop: true }],
      meta: { app: 'vfx-forge', version: VERSION },
    });
  });

  it('brands every format with the vfx-forge generator identity', () => {
    for (const format of ['phaser', 'godot', 'aseprite', 'unity'] as const) {
      const result = generateEffect('debris', { seed: 4, frames: 3, format });
      const metadata = result.metadata as { meta: Record<string, unknown> };
      expect(metadata.meta).toMatchObject({ app: 'vfx-forge', version: VERSION });
      expect(result.manifest.metadata).toEqual({ file: 'sheet.json', format });
      expect(result.manifest.settings.format).toBe(format);
    }
  });

  it('rejects an unknown metadata format before rendering', () => {
    expect(() => generateEffect('explosion', { format: 'json' as 'phaser' })).toThrow(
      /Unsupported metadata format "json"/,
    );
  });
});

describe('packing and padding', () => {
  const result = generateEffect('hit-flash', {
    seed: 9,
    frames: 4,
    columns: 2,
    padding: 2,
    format: 'godot',
  });
  const metadata = result.metadata as unknown as GodotMetadata;

  it('expands the sheet for transparent padding', () => {
    expect(result.manifest.sheet).toEqual({
      file: 'sheet.png',
      width: 66,
      height: 66,
      cellWidth: 32,
      cellHeight: 32,
      columns: 2,
      rows: 2,
    });
    expect(result.info).toMatchObject({
      width: 32,
      height: 32,
      sheetWidth: 66,
      sheetHeight: 66,
      columns: 2,
      rows: 2,
    });
    expect(metadata.frames.map((frame) => frame.region)).toEqual([
      { x: 0, y: 0, width: 32, height: 32 },
      { x: 34, y: 0, width: 32, height: 32 },
      { x: 0, y: 34, width: 32, height: 32 },
      { x: 34, y: 34, width: 32, height: 32 },
    ]);
    expect(result.manifest.frames.map((frame) => frame.name)).toEqual([
      'hit-flash_0',
      'hit-flash_1',
      'hit-flash_2',
      'hit-flash_3',
    ]);
  });

  it('copies frame pixels into their cells and keeps padding transparent', () => {
    metadata.frames.forEach((frame, index) => {
      const source = result.frames[index]!;
      let mismatches = 0;
      for (let y = 0; y < 32; y += 1) {
        for (let x = 0; x < 32; x += 1) {
          const fromSheet = getPixel(result.sheet, frame.region.x + x, frame.region.y + y);
          const fromFrame = getPixel(source, x, y);
          if (
            fromSheet.r !== fromFrame.r ||
            fromSheet.g !== fromFrame.g ||
            fromSheet.b !== fromFrame.b ||
            fromSheet.a !== fromFrame.a
          ) {
            mismatches += 1;
          }
        }
      }
      expect(mismatches).toBe(0);
    });

    let opaqueInPadding = 0;
    for (let y = 0; y < result.sheet.height; y += 1) {
      for (let x = 0; x < result.sheet.width; x += 1) {
        const inPadding = x === 32 || x === 33 || y === 32 || y === 33;
        if (inPadding && getPixel(result.sheet, x, y).a !== 0) opaqueInPadding += 1;
      }
    }
    expect(opaqueInPadding).toBe(0);
  });
});

describe('palette locking', () => {
  it('locks every frame to a built-in palette', () => {
    const result = generateEffect('explosion', { seed: 7, palette: 'pico8' });
    expect(result.manifest.settings.palette).toBe('pico8');
    expect(result.manifest.settings.colors).toBeNull();
    expect(result.manifest.palette?.name).toBe('pico8');
    expect(result.manifest.palette?.colors).toHaveLength(16);
    expect(result.manifest.palette?.colors[0]).toBe('#000000');

    const allowed = new Set(result.manifest.palette?.colors ?? []);
    expect(countOpaque(result.frames[0]!)).toBeGreaterThan(0);
    for (const frame of result.frames) {
      for (const color of opaqueColors(frame)) {
        expect(allowed.has(color)).toBe(true);
      }
    }
    expect(result.info.opaquePixels).toEqual(result.frames.map((frame) => countOpaque(frame)));
    const sheetColors = opaqueColors(result.sheet);
    expect(result.info.colors).toBe(sheetColors.length);
    expect(result.info.colors).toBeLessThanOrEqual(16);
    for (const color of sheetColors) {
      expect(allowed.has(color)).toBe(true);
    }
  });

  it('quantizes all frames to one shared Median-Cut palette', () => {
    const result = generateEffect('shockwave', { seed: 2, colors: 6 });
    expect(result.manifest.settings.colors).toBe(6);
    expect(result.manifest.settings.palette).toBeNull();
    expect(result.manifest.palette?.name).toBe('median-cut');
    const paletteColors = result.manifest.palette?.colors ?? [];
    expect(paletteColors.length).toBeGreaterThan(0);
    expect(paletteColors.length).toBeLessThanOrEqual(6);

    const allowed = new Set(paletteColors);
    const union = new Set<string>();
    expect(countOpaque(result.frames[0]!)).toBeGreaterThan(0);
    for (const frame of result.frames) {
      for (const color of opaqueColors(frame)) {
        expect(allowed.has(color)).toBe(true);
        union.add(color);
      }
    }
    expect(union.size).toBeGreaterThan(0);
    expect(union.size).toBeLessThanOrEqual(6);
    for (const color of opaqueColors(result.sheet)) {
      expect(allowed.has(color)).toBe(true);
    }
    expect(result.info.colors).toBe(opaqueColors(result.sheet).length);
  });

  it('accepts an inline palette object', () => {
    const inline = {
      name: 'duo',
      colors: [
        { r: 255, g: 0, b: 0 },
        { r: 0, g: 0, b: 255 },
      ],
    };
    const result = generateEffect('hit-flash', { seed: 3, palette: inline });
    expect(result.manifest.settings.palette).toBe('duo');
    expect(result.manifest.palette).toEqual({ name: 'duo', colors: ['#ff0000', '#0000ff'] });

    const allowed = new Set(['#ff0000', '#0000ff']);
    expect(countOpaque(result.frames[0]!)).toBeGreaterThan(0);
    for (const frame of result.frames) {
      for (const color of opaqueColors(frame)) {
        expect(allowed.has(color)).toBe(true);
      }
    }
  });

  it('supports the perceptual metric', () => {
    const result = generateEffect('hit-flash', { seed: 3, palette: 'gameboy', metric: 'perceptual' });
    expect(result.manifest.settings.metric).toBe('perceptual');
    expect(result.manifest.palette).toEqual({
      name: 'gameboy',
      colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
    });
    const allowed = new Set(result.manifest.palette?.colors ?? []);
    expect(countOpaque(result.frames[0]!)).toBeGreaterThan(0);
    for (const frame of result.frames) {
      for (const color of opaqueColors(frame)) {
        expect(allowed.has(color)).toBe(true);
      }
    }
  });

  it('keeps canonical colors when no palette option is given', () => {
    const result = generateEffect('hit-flash', { seed: 2 });
    expect(result.manifest.palette).toBeNull();
    expect(result.manifest.settings.palette).toBeNull();
    expect(result.manifest.settings.colors).toBeNull();
    expect(result.info.colors).toBe(opaqueColors(result.sheet).length);
  });
});

function expectNearestScaled(scaled: PixelGrid, source: PixelGrid, factor: number): void {
  expect(scaled.width).toBe(source.width * factor);
  expect(scaled.height).toBe(source.height * factor);
  let mismatches = 0;
  for (let y = 0; y < scaled.height; y += 1) {
    for (let x = 0; x < scaled.width; x += 1) {
      const actual = getPixel(scaled, x, y);
      const expected = getPixel(source, Math.floor(x / factor), Math.floor(y / factor));
      if (
        actual.r !== expected.r ||
        actual.g !== expected.g ||
        actual.b !== expected.b ||
        actual.a !== expected.a
      ) {
        mismatches += 1;
      }
    }
  }
  expect(mismatches).toBe(0);
}

describe('scale', () => {
  it('applies an integer nearest-neighbor upscale after rendering', () => {
    const raw = renderEffect('slash', { seed: 4, frames: 4, size: 16 });
    const result = generateEffect('slash', { seed: 4, frames: 4, size: 16, scale: 3 });
    expect(result.manifest.settings.scale).toBe(3);
    expect(result.info).toMatchObject({
      width: 48,
      height: 48,
      sheetWidth: 96,
      sheetHeight: 96,
      columns: 2,
      rows: 2,
    });
    expect(result.frames).toHaveLength(4);
    result.frames.forEach((frame, index) => {
      expectNearestScaled(frame, raw[index]!, 3);
    });
  });

  it('upscales after palette locking so quantized pixels stay exact', () => {
    const unscaled = generateEffect('hit-flash', { seed: 5, palette: 'gameboy' });
    const scaled = generateEffect('hit-flash', { seed: 5, palette: 'gameboy', scale: 2 });
    scaled.frames.forEach((frame, index) => {
      expectNearestScaled(frame, unscaled.frames[index]!, 2);
    });
    expect(scaled.manifest.palette).toEqual(unscaled.manifest.palette);
  });
});

describe('frame timing and grids', () => {
  it('derives frame durations from fps with a 1 ms floor', () => {
    const fps10 = generateEffect('hit-flash', { fps: 10 });
    expect(fps10.manifest.settings.fps).toBe(10);
    expect(fps10.info.frameDurationMs).toBe(100);
    expect(fps10.info.durationMs).toBe(400);
    expect(fps10.manifest.frameDurationMs).toBe(100);
    expect(fps10.manifest.durationMs).toBe(400);

    const fps30 = generateEffect('hit-flash', { fps: 30 });
    expect(fps30.info.frameDurationMs).toBe(33);
    expect(fps30.info.durationMs).toBe(132);

    const fast = generateEffect('hit-flash', { fps: 5000 });
    expect(fast.info.frameDurationMs).toBe(1);
    expect(fast.info.durationMs).toBe(4);
    expect(fast.manifest.settings.fps).toBe(5000);

    const slow = generateEffect('hit-flash', { fps: 0.25 });
    expect(slow.info.frameDurationMs).toBe(4000);
    expect(slow.info.durationMs).toBe(16000);
  });

  it('packs non-square grids and pads frame names by total frames', () => {
    const five = generateEffect('slash', { frames: 5 });
    expect(five.info).toMatchObject({
      columns: 3,
      rows: 2,
      sheetWidth: 96,
      sheetHeight: 64,
    });
    expect(five.manifest.frames.map((frame) => frame.name)).toEqual([
      'slash_0',
      'slash_1',
      'slash_2',
      'slash_3',
      'slash_4',
    ]);

    const sixteen = generateEffect('slash', { frames: 16 });
    expect(sixteen.info).toMatchObject({
      columns: 4,
      rows: 4,
      sheetWidth: 128,
      sheetHeight: 128,
    });
    expect(sixteen.manifest.frames.map((frame) => frame.name)).toEqual(
      Array.from({ length: 16 }, (_, index) => `slash_${String(index).padStart(2, '0')}`),
    );
  });

  it('handles a single frame', () => {
    const one = generateEffect('debris', { frames: 1 });
    expect(one.frames).toHaveLength(1);
    expect(one.info).toEqual({
      effect: 'debris',
      width: 32,
      height: 32,
      sheetWidth: 32,
      sheetHeight: 32,
      columns: 1,
      rows: 1,
      count: 1,
      frameDurationMs: 83,
      durationMs: 83,
      colors: opaqueColors(one.sheet).length,
      peakFrame: 0,
      opaquePixels: [countOpaque(one.frames[0]!)],
    });
    expect(one.manifest.frames).toEqual([
      { index: 0, name: 'debris_0', opaquePixels: countOpaque(one.frames[0]!) },
    ]);
  });

  it('respects an explicit columns override', () => {
    const wide = generateEffect('explosion', { frames: 8, columns: 8 });
    expect(wide.info).toMatchObject({
      columns: 8,
      rows: 1,
      sheetWidth: 256,
      sheetHeight: 32,
    });
    expect(wide.manifest.settings.columns).toBe(8);
  });
});

describe('determinism and raw equivalence', () => {
  it('produces identical output for the same seed and different output for another seed', () => {
    const first = generateEffect('debris', { seed: 21, palette: 'sweetie16' });
    const second = generateEffect('debris', { seed: 21, palette: 'sweetie16' });
    expect(imagesEqual(first.sheet, second.sheet)).toBe(true);
    expect(frameListsEqual(first.frames, second.frames)).toBe(true);
    expect(first.manifest).toEqual(second.manifest);
    expect(first.metadata).toEqual(second.metadata);
    expect(first.info).toEqual(second.info);

    const other = generateEffect('debris', { seed: 22, palette: 'sweetie16' });
    expect(other.frames).toHaveLength(first.frames.length);
    expect(imagesEqual(first.sheet, other.sheet)).toBe(false);
    expect(frameListsEqual(first.frames, other.frames)).toBe(false);
  });

  it('keeps raw frames identical to renderEffect without palette or scale', () => {
    expect(EFFECT_NAMES).toHaveLength(335);
    for (const effect of EFFECT_NAMES) {
      const generated = generateEffect(effect, { seed: 13 });
      const raw = renderEffect(effect, { seed: 13 });
      expect(frameListsEqual(generated.frames, raw)).toBe(true);
      expect(generated.manifest.settings.palette).toBeNull();
      expect(generated.manifest.settings.scale).toBe(1);
    }
  }, 120_000);

  it('propagates option validation errors before rendering', () => {
    expect(() => generateEffect('nuke' as EffectName)).toThrow(RangeError);
    expect(() => generateEffect('explosion', { palette: 'pico8', colors: 8 })).toThrow(
      /Specify either "colors" or "palette", not both\./,
    );
    expect(() => generateEffect('explosion', { palette: 'nope' })).toThrow(
      /Unknown palette "nope"/,
    );
    expect(() => generateEffect('explosion', { columns: 9 })).toThrow(
      /columns \(9\) cannot exceed the number of frames \(8\)/,
    );
  });
});

describe('writeEffectOutput', () => {
  const tempDirs: string[] = [];

  const freshDir = (): string => {
    const dir = makeTempDir('vfx-forge-pipeline-');
    tempDirs.push(dir);
    return dir;
  };

  afterAll(() => {
    for (const dir of tempDirs) removeTempDir(dir);
  });

  it('writes sheet.png, sheet.json, and manifest.json', () => {
    const dir = path.join(freshDir(), 'nested', 'hit');
    const result = generateEffect('hit-flash', { seed: 2, frames: 4, palette: 'gameboy' });
    const written = writeEffectOutput(result, dir);

    expect(written.outputDir).toBe(dir);
    expect(written.sheet).toBe(path.join(dir, 'sheet.png'));
    expect(written.metadata).toBe(path.join(dir, 'sheet.json'));
    expect(written.manifest).toBe(path.join(dir, 'manifest.json'));
    expect(written.framesDir).toBeNull();
    expect(written.preview).toBeNull();
    expect(readdirSync(dir).sort()).toEqual(['manifest.json', 'sheet.json', 'sheet.png']);

    expect(imagesEqual(readPngFile(written.sheet), result.sheet)).toBe(true);
    expect(JSON.parse(readFileSync(written.metadata, 'utf8'))).toEqual(result.metadata);
    expect(JSON.parse(readFileSync(written.manifest, 'utf8'))).toEqual(result.manifest);
    expect(readFileSync(written.metadata, 'utf8').endsWith('\n')).toBe(true);
    expect(readFileSync(written.manifest, 'utf8').endsWith('\n')).toBe(true);
  });

  it('writes each final frame to frames/<name>.png when pngs is enabled', () => {
    const dir = path.join(freshDir(), 'with-frames');
    const result = generateEffect('debris', { seed: 5, frames: 6, size: 16, scale: 2 });
    const written = writeEffectOutput(result, dir, { pngs: true });

    expect(written.framesDir).toBe(path.join(dir, 'frames'));
    const names = result.manifest.frames.map((frame) => `${frame.name}.png`);
    expect(readdirSync(written.framesDir!).sort()).toEqual([...names].sort());

    result.manifest.frames.forEach((frame, index) => {
      const frameImage = readPngFile(path.join(written.framesDir!, `${frame.name}.png`));
      expect(imagesEqual(frameImage, result.frames[index]!)).toBe(true);
    });
  });

  it('overwrites existing output files and stays clean without pngs', () => {
    const dir = freshDir();
    const first = generateEffect('hit-flash', { seed: 1 });
    const second = generateEffect('hit-flash', { seed: 2 });

    writeEffectOutput(first, dir);
    const rewritten = writeEffectOutput(second, dir);

    expect(JSON.parse(readFileSync(rewritten.manifest, 'utf8'))).toEqual(second.manifest);
    expect(JSON.parse(readFileSync(rewritten.metadata, 'utf8'))).toEqual(second.metadata);
    expect(imagesEqual(readPngFile(rewritten.sheet), second.sheet)).toBe(true);
    expect(readFileSync(rewritten.manifest, 'utf8')).not.toBe('');
    expect(existsSync(path.join(dir, 'frames'))).toBe(false);
  });
});
