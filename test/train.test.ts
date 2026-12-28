import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_TRAIN_COLORS,
  DEFAULT_TRAIN_EPOCHS,
  DEFAULT_TRAIN_NAME,
  MAX_TRAIN_EPOCHS,
  MIN_TRAIN_EPOCHS,
  TRAIN_ALPHA_THRESHOLD,
  TRAINED_MODEL_VERSION,
  VERSION,
  createCanvas,
  drawCircle,
  fillRect,
  flipHorizontal,
  flipVertical,
  generateTrainedEffect,
  readPngFile,
  renderTrainedEffect,
  trainEffectFromImage,
  validateTrainedEffectModel,
  writeEffectOutput,
} from '../src/index';
import type {
  EffectOptions,
  PixelGrid,
  RGBA,
  TrainedEffectModel,
  TrainedEffectParams,
  TrainedEffectStructure,
  TrainingOptions,
} from '../src/index';
import {
  frameListsEqual,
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

const tempDirs: string[] = [];

function freshDir(): string {
  const dir = makeTempDir('vfx-forge-train-');
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) removeTempDir(dir);
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SIZE = 24;
const FIRE = ['#fff8dc', '#ffe066', '#ffb020', '#f26522', '#b32424', '#5c1a1b'];

const RING_PARAMS: Partial<TrainedEffectParams> = {
  count: 30,
  spread: 1,
  speed: 0.36,
  innerRadius: 0.14,
  ease: 0.85,
  sizeStart: 0.06,
  sizeEnd: 0.05,
  core: 0,
  streak: 0,
  jitter: 0.02,
  stagger: 0,
  life: 1.4,
};

function baseParams(overrides: Partial<TrainedEffectParams> = {}): TrainedEffectParams {
  return {
    count: 14,
    originX: 0.5,
    originY: 0.5,
    aim: 0,
    spread: 1,
    speed: 0.55,
    innerRadius: 0,
    ease: 0.75,
    driftX: 0,
    driftY: 0,
    bend: 0,
    sizeStart: 0.09,
    sizeEnd: 0.04,
    core: 0.16,
    streak: 0.35,
    jitter: 0.25,
    stagger: 0.2,
    life: 1.2,
    arcX: 0.5,
    arcY: 0.5,
    arcRadius: 0,
    arcStart: 0,
    arcSpan: 0,
    arcThickness: 0,
    arcSkew: 0.5,
    tail: 0,
    flameWidth: 0,
    flicker: 0,
    ...overrides,
  };
}

function plainModel(
  params: Partial<TrainedEffectParams> = {},
  overrides: { structure?: TrainedEffectStructure; frames?: number; name?: string } = {},
): Record<string, unknown> {
  const frames = overrides.frames ?? 6;
  return {
    version: TRAINED_MODEL_VERSION,
    name: overrides.name ?? 'probe',
    size: SIZE,
    frames,
    structure: overrides.structure ?? 'burst',
    ramp: [...FIRE],
    params: baseParams(params),
    training: {
      epochs: 1,
      seed: 1,
      colors: 8,
      alphaThreshold: 128,
      backgroundKey: null,
      initialLoss: 0.5,
      finalLoss: 0.5,
      score: 0.6,
      history: [{ epoch: 0, loss: 0.5 }],
      reference: {
        width: SIZE,
        height: SIZE,
        frames,
        columns: 1,
        rows: frames,
        cellSize: SIZE,
        layout: frames === 1 ? 'single' : 'strip',
      },
    },
  };
}

function sourceModel(
  params: Partial<TrainedEffectParams> = {},
  overrides: { structure?: TrainedEffectStructure; frames?: number; name?: string } = {},
): TrainedEffectModel {
  return validateTrainedEffectModel(plainModel(params, overrides));
}

function packGrid(frames: readonly PixelGrid[], columns: number): PixelGrid {
  const first = frames[0] as PixelGrid;
  const rows = Math.ceil(frames.length / columns);
  const width = columns * first.width;
  const height = rows * first.height;
  const data = new Uint8ClampedArray(width * height * 4);
  frames.forEach((frame, index) => {
    const offsetX = (index % columns) * frame.width;
    const offsetY = Math.floor(index / columns) * frame.height;
    for (let y = 0; y < frame.height; y += 1) {
      const start = y * frame.width * 4;
      data.set(
        frame.data.subarray(start, start + frame.width * 4),
        ((offsetY + y) * width + offsetX) * 4,
      );
    }
  });
  return { width, height, data };
}

function packStrip(frames: readonly PixelGrid[]): PixelGrid {
  return packGrid(frames, frames.length);
}

function referenceStrip(model: TrainedEffectModel, options: EffectOptions = {}): PixelGrid {
  return packStrip(renderTrainedEffect(model, options));
}

function maskIoU(a: PixelGrid, b: PixelGrid): number {
  let intersection = 0;
  let union = 0;
  for (let offset = 3; offset < a.data.length; offset += 4) {
    const inA = (a.data[offset] ?? 0) >= 128;
    const inB = (b.data[offset] ?? 0) >= 128;
    if (inA && inB) intersection += 1;
    if (inA || inB) union += 1;
  }
  return union === 0 ? 1 : intersection / union;
}

function meanIoU(a: readonly PixelGrid[], b: readonly PixelGrid[]): number {
  expect(b).toHaveLength(a.length);
  let total = 0;
  a.forEach((frame, index) => {
    total += maskIoU(frame, b[index] as PixelGrid);
  });
  return total / a.length;
}

function luminance(hex: string): number {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

// ---------------------------------------------------------------------------
// trainEffectFromImage
// ---------------------------------------------------------------------------

describe('trainEffectFromImage', () => {
  it('learns a model that reproduces a burst reference strip', () => {
    const source = sourceModel();
    const frames = renderTrainedEffect(source);
    expect(frames).toHaveLength(6);
    const strip = packStrip(frames);
    expect([strip.width, strip.height]).toEqual([144, 24]);

    const model = trainEffectFromImage(strip, { name: 'trained-burst', epochs: 8 });

    expect(model.version).toBe(TRAINED_MODEL_VERSION);
    expect(model.name).toBe('trained-burst');
    expect(model.size).toBe(24);
    expect(model.frames).toBe(6);
    expect(model.structure).toBe('burst');
    expect(model.ramp).toEqual(FIRE);
    expect(model.training.reference).toEqual({
      width: 144,
      height: 24,
      frames: 6,
      columns: 6,
      rows: 1,
      cellSize: 24,
      layout: 'strip',
    });
    expect(model.training.epochs).toBe(8);
    expect(model.training.seed).toBe(1);
    expect(model.training.colors).toBe(8);
    expect(model.training.alphaThreshold).toBe(TRAIN_ALPHA_THRESHOLD);
    expect(model.training.backgroundKey).toBeNull();

    const { history, initialLoss, finalLoss, score } = model.training;
    expect(history).toHaveLength(9);
    history.forEach((entry, index) => expect(entry.epoch).toBe(index));
    expect(history[0]?.loss).toBe(initialLoss);
    expect(history[history.length - 1]?.loss).toBe(finalLoss);
    for (let index = 1; index < history.length; index += 1) {
      expect(history[index]?.loss).toBeLessThanOrEqual(history[index - 1]?.loss);
    }
    expect(finalLoss).toBeLessThan(initialLoss);
    expect(finalLoss).toBeLessThan(0.25);
    expect(score).toBeCloseTo(1 / (1 + finalLoss), 12);
    expect(score).toBeGreaterThan(0.75);
    expect(Number.isInteger(model.params.count)).toBe(true);

    const fitted = renderTrainedEffect(model);
    expect(fitted).toHaveLength(6);
    expect(fitted[0]?.width).toBe(24);
    expect(meanIoU(frames, fitted)).toBeGreaterThan(0.7);

    // The saved JSON form round-trips through the validator unchanged.
    expect(validateTrainedEffectModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('uses documented defaults and is deterministic', () => {
    const strip = referenceStrip(sourceModel());
    const first = trainEffectFromImage(strip);
    const second = trainEffectFromImage(strip);
    expect(first).toEqual(second);
    expect(first.name).toBe(DEFAULT_TRAIN_NAME);
    expect(first.training.epochs).toBe(DEFAULT_TRAIN_EPOCHS);
    expect(first.training.colors).toBe(DEFAULT_TRAIN_COLORS);
    expect(first.training.seed).toBe(1);
    expect(first.training.history).toHaveLength(DEFAULT_TRAIN_EPOCHS + 1);
    expect(DEFAULT_TRAIN_EPOCHS).toBeGreaterThanOrEqual(MIN_TRAIN_EPOCHS);
    expect(DEFAULT_TRAIN_EPOCHS).toBeLessThanOrEqual(MAX_TRAIN_EPOCHS);
  });

  it('picks the best structure through multi-start and fits a ring reference', () => {
    const source = sourceModel(RING_PARAMS, { structure: 'ring' });
    const frames = renderTrainedEffect(source);
    const strip = packStrip(frames);

    const model = trainEffectFromImage(strip, { name: 'ring-fit', epochs: 8 });
    expect(model.structure).toBe('ring');
    expect(model.training.score).toBeGreaterThan(0.8);
    expect(model.training.finalLoss).toBeLessThan(0.25);
    expect(meanIoU(frames, renderTrainedEffect(model))).toBeGreaterThan(0.75);
  });

  it('returns deeply frozen models', () => {
    const model = trainEffectFromImage(referenceStrip(sourceModel()), { epochs: 1 });
    expect(Object.isFrozen(model)).toBe(true);
    expect(Object.isFrozen(model.params)).toBe(true);
    expect(Object.isFrozen(model.ramp)).toBe(true);
    expect(Object.isFrozen(model.training)).toBe(true);
    expect(Object.isFrozen(model.training.history)).toBe(true);
    expect(Object.isFrozen(model.training.history[0])).toBe(true);
    expect(Object.isFrozen(model.training.reference)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Background keying
// ---------------------------------------------------------------------------

describe('automatic background keying', () => {
  it('keys out a uniform opaque background and learns only the effect colors', () => {
    const canvas = createCanvas(16, 16);
    fillRect(canvas, 0, 0, 16, 16, { r: 1, g: 1, b: 1, a: 255 });
    fillRect(canvas, 5, 5, 6, 6, { r: 60, g: 200, b: 120, a: 255 });

    const model = trainEffectFromImage(canvas, { epochs: 1 });
    expect(model.training.backgroundKey).toBe('#010101');
    expect(model.ramp).toEqual(['#3cc878', '#3cc878']);
    expect(model.size).toBe(16);
    expect(model.frames).toBe(1);
    expect(model.training.reference.layout).toBe('single');
  });

  it('keeps the background when keyBackground is disabled', () => {
    const canvas = createCanvas(16, 16);
    fillRect(canvas, 0, 0, 16, 16, { r: 1, g: 1, b: 1, a: 255 });
    fillRect(canvas, 5, 5, 6, 6, { r: 60, g: 200, b: 120, a: 255 });

    const model = trainEffectFromImage(canvas, { epochs: 1, keyBackground: false });
    expect(model.training.backgroundKey).toBeNull();
    expect(model.ramp).toEqual(['#3cc878', '#010101']);
  });

  it('leaves images with a non-uniform border untouched', () => {
    const canvas = createCanvas(8, 8);
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const offset = (y * 8 + x) * 4;
        const red = (x + y) % 2 === 0;
        canvas.data[offset] = red ? 255 : 0;
        canvas.data[offset + 1] = 0;
        canvas.data[offset + 2] = red ? 0 : 255;
        canvas.data[offset + 3] = 255;
      }
    }

    const model = trainEffectFromImage(canvas, { epochs: 1 });
    expect(model.training.backgroundKey).toBeNull();
    expect(model.ramp).toEqual(['#ff0000', '#0000ff']);
  });

  it('does not key out an image that is one solid color', () => {
    const canvas = createCanvas(8, 8);
    fillRect(canvas, 0, 0, 8, 8, { r: 171, g: 205, b: 239, a: 255 });

    const model = trainEffectFromImage(canvas, { epochs: 1 });
    expect(model.training.backgroundKey).toBeNull();
    expect(model.ramp).toEqual(['#abcdef', '#abcdef']);
  });
});

// ---------------------------------------------------------------------------
// Slash blade training
// ---------------------------------------------------------------------------

const SLASH_PARAMS: Partial<TrainedEffectParams> = {
  arcX: 0.35,
  arcY: 0.45,
  arcRadius: 0.4,
  arcStart: 0.2,
  arcSpan: -0.32,
  arcThickness: 0.22,
  arcSkew: 0.35,
};

function onOpaqueBackground(frame: PixelGrid, color: RGBA): PixelGrid {
  const canvas = createCanvas(frame.width, frame.height);
  fillRect(canvas, 0, 0, frame.width, frame.height, color);
  for (let offset = 0; offset < frame.data.length; offset += 4) {
    if ((frame.data[offset + 3] ?? 0) >= 128) {
      canvas.data[offset] = frame.data[offset] ?? 0;
      canvas.data[offset + 1] = frame.data[offset + 1] ?? 0;
      canvas.data[offset + 2] = frame.data[offset + 2] ?? 0;
      canvas.data[offset + 3] = 255;
    }
  }
  return canvas;
}

describe('slash blade training', () => {
  it('fits a single-frame crescent slash reference', () => {
    const source = sourceModel(SLASH_PARAMS, { structure: 'slash', frames: 1 });
    const reference = renderTrainedEffect(source)[0] as PixelGrid;
    const model = trainEffectFromImage(reference, { name: 'slash-fit', epochs: 8 });

    expect(model.training.backgroundKey).toBeNull();
    expect(model.structure).toBe('slash');
    expect(model.size).toBe(SIZE);
    expect(model.frames).toBe(1);
    expect(model.training.reference.layout).toBe('single');
    expect(model.training.score).toBeGreaterThan(0.75);
    expect(model.training.finalLoss).toBeLessThan(model.training.initialLoss);
    expect(model.params.arcRadius).toBeGreaterThan(0);
    expect(model.params.arcThickness).toBeGreaterThan(0);
    expect(model.params.arcSpan).not.toBe(0);
    const fitted = renderTrainedEffect(model)[0] as PixelGrid;
    expect(maskIoU(reference, fitted)).toBeGreaterThan(0.65);

    // The saved JSON form round-trips through the validator unchanged.
    expect(validateTrainedEffectModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('keys an opaque background before fitting the slash blade', () => {
    const source = sourceModel(SLASH_PARAMS, { structure: 'slash', frames: 1 });
    const reference = onOpaqueBackground(renderTrainedEffect(source)[0] as PixelGrid, {
      r: 1,
      g: 1,
      b: 1,
      a: 255,
    });
    const model = trainEffectFromImage(reference, { name: 'slash-keyed', epochs: 8 });

    expect(model.training.backgroundKey).toBe('#010101');
    expect(model.structure).toBe('slash');
    expect(model.ramp).not.toContain('#010101');
    expect(model.training.score).toBeGreaterThan(0.75);
    const fitted = renderTrainedEffect(model)[0] as PixelGrid;
    expect(maskIoU(renderTrainedEffect(source)[0] as PixelGrid, fitted)).toBeGreaterThan(0.65);

    const reloaded = validateTrainedEffectModel(JSON.parse(JSON.stringify(model)));
    expect(reloaded).toEqual(model);
    expect(reloaded.training.backgroundKey).toBe('#010101');
  });

  it('animates the blade by sweeping, fading, and ending empty', () => {
    const model = validateTrainedEffectModel(
      plainModel(SLASH_PARAMS, { structure: 'slash', frames: 6 }),
    );
    const frames = renderTrainedEffect(model);
    expect(frames).toHaveLength(6);
    const areas = frames.map((frame) => {
      let count = 0;
      for (let offset = 3; offset < frame.data.length; offset += 4) {
        if ((frame.data[offset] ?? 0) >= 128) count += 1;
      }
      return count;
    });
    expect(areas[0]).toBeGreaterThan(0);
    expect(areas[areas.length - 1]).toBe(0);
    expect(areas[2]).toBeGreaterThan(areas[0] as number);
    expect(areas[4]).toBeLessThan(areas[2] as number);
    expect(frameListsEqual(frames, renderTrainedEffect(model, { seed: 99 }))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Comet flame training
// ---------------------------------------------------------------------------

const COMET_PARAMS: Partial<TrainedEffectParams> = {
  count: 1,
  originX: 0.25,
  originY: 0.5,
  aim: 0,
  speed: 0,
  ease: 0,
  sizeStart: 0.16,
  sizeEnd: 0.07,
  core: 0,
  streak: 0,
  jitter: 0,
  stagger: 0,
  life: 1,
  tail: 0.7,
  flameWidth: 0.3,
  flicker: 0.5,
};

function opaqueArea(frame: PixelGrid): number {
  let count = 0;
  for (let offset = 3; offset < frame.data.length; offset += 4) {
    if ((frame.data[offset] ?? 0) >= 128) count += 1;
  }
  return count;
}

describe('comet flame training', () => {
  it('fits a directional comet reference strip', () => {
    const source = sourceModel(COMET_PARAMS, { structure: 'comet', frames: 6 });
    const frames = renderTrainedEffect(source);
    const strip = packStrip(frames);
    const model = trainEffectFromImage(strip, { name: 'comet-fit', epochs: 8 });

    expect(model.structure).toBe('comet');
    expect(model.size).toBe(SIZE);
    expect(model.frames).toBe(6);
    expect(model.training.reference.layout).toBe('strip');
    expect(model.training.score).toBeGreaterThan(0.75);
    expect(model.training.finalLoss).toBeLessThan(model.training.initialLoss);
    expect(model.params.tail).toBeGreaterThan(0.3);
    expect(model.params.flameWidth).toBeGreaterThan(0.1);
    expect(meanIoU(frames, renderTrainedEffect(model))).toBeGreaterThan(0.75);

    // The saved JSON form round-trips through the validator unchanged.
    expect(validateTrainedEffectModel(JSON.parse(JSON.stringify(model)))).toEqual(model);
  });

  it('animates the comet by shrinking, keeping the seed out of it, and using the ramp', () => {
    const model = validateTrainedEffectModel(
      plainModel(COMET_PARAMS, { structure: 'comet', frames: 6 }),
    );
    const frames = renderTrainedEffect(model);
    const areas = frames.map(opaqueArea);
    expect(areas[0]).toBeGreaterThan(0);
    for (let index = 1; index < areas.length; index += 1) {
      expect(areas[index]).toBeLessThan(areas[index - 1] as number);
    }
    for (const frame of frames) {
      for (const hex of opaqueColors(frame)) expect(model.ramp).toContain(hex);
    }
    expect(opaqueColors(frames[0] as PixelGrid)).toContain(model.ramp[0]);
    expect(opaqueColors(frames[0] as PixelGrid)).toContain(model.ramp[model.ramp.length - 1]);
    expect(frameListsEqual(frames, renderTrainedEffect(model, { seed: 99 }))).toBe(true);
  });

  it('lets an active slash blade take priority over comet parameters', () => {
    const slashOnly = validateTrainedEffectModel(
      plainModel(SLASH_PARAMS, { structure: 'slash', frames: 6 }),
    );
    const both = validateTrainedEffectModel(
      plainModel({ ...SLASH_PARAMS, ...COMET_PARAMS }, { structure: 'slash', frames: 6 }),
    );
    expect(frameListsEqual(renderTrainedEffect(slashOnly), renderTrainedEffect(both))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Layout inference
// ---------------------------------------------------------------------------

describe('reference layout inference', () => {
  it('treats a square image as a single frame', () => {
    const canvas = createCanvas(16, 16);
    drawCircle(canvas, 8, 8, 5.5, { r: 242, g: 101, b: 34, a: 255 });
    drawCircle(canvas, 8, 8, 2.6, { r: 255, g: 248, b: 220, a: 255 });

    const model = trainEffectFromImage(canvas, { epochs: 6 });
    expect(model.size).toBe(16);
    expect(model.frames).toBe(1);
    expect(model.training.reference).toEqual({
      width: 16,
      height: 16,
      frames: 1,
      columns: 1,
      rows: 1,
      cellSize: 16,
      layout: 'single',
    });
    expect(model.ramp).toEqual(['#fff8dc', '#f26522']);
    expect(model.training.score).toBeGreaterThan(0.5);
    expect(model.training.history).toHaveLength(7);
  });

  it('infers a 2x2 grid from frames, columns, or rows hints', () => {
    const frames = renderTrainedEffect(sourceModel({}, { frames: 4 }));
    const grid = packGrid(frames, 2);
    expect([grid.width, grid.height]).toEqual([48, 48]);

    const expected = {
      width: 48,
      height: 48,
      frames: 4,
      columns: 2,
      rows: 2,
      cellSize: 24,
      layout: 'grid',
    };
    const byFrames = trainEffectFromImage(grid, { frames: 4, epochs: 1 });
    expect(byFrames.training.reference).toEqual(expected);
    expect(byFrames.frames).toBe(4);
    expect(byFrames.size).toBe(24);

    const byColumns = trainEffectFromImage(grid, { columns: 2, epochs: 1 });
    expect(byColumns.training.reference).toEqual(expected);

    const byRows = trainEffectFromImage(grid, { rows: 2, epochs: 1 });
    expect(byRows.training.reference).toEqual(expected);
  });

  it('reads strips with explicit and inferred layouts', () => {
    const strip = referenceStrip(sourceModel());
    const full = trainEffectFromImage(strip, { frameSize: 24, epochs: 1 });
    expect(full.training.reference).toEqual({
      width: 144,
      height: 24,
      frames: 6,
      columns: 6,
      rows: 1,
      cellSize: 24,
      layout: 'explicit',
    });

    const partial = trainEffectFromImage(strip, { frameSize: 24, frames: 3, epochs: 1 });
    expect(partial.training.reference).toEqual({
      width: 144,
      height: 24,
      frames: 3,
      columns: 6,
      rows: 1,
      cellSize: 24,
      layout: 'explicit',
    });
    expect(partial.frames).toBe(3);

    const byFrames = trainEffectFromImage(strip, { frames: 6, epochs: 1 });
    expect(byFrames.training.reference).toEqual({
      width: 144,
      height: 24,
      frames: 6,
      columns: 6,
      rows: 1,
      cellSize: 24,
      layout: 'grid',
    });

    const column = packGrid(renderTrainedEffect(sourceModel()), 1);
    expect([column.width, column.height]).toEqual([24, 144]);
    const vertical = trainEffectFromImage(column, { epochs: 1 });
    expect(vertical.training.reference).toEqual({
      width: 24,
      height: 144,
      frames: 6,
      columns: 1,
      rows: 6,
      cellSize: 24,
      layout: 'strip',
    });
  });

  it('splits a gutter-separated sheet into frames', () => {
    const canvas = createCanvas(24, 24);
    const block: RGBA = { r: 255, g: 176, b: 32, a: 255 };
    fillRect(canvas, 2, 2, 8, 8, block);
    fillRect(canvas, 14, 2, 8, 8, block);
    fillRect(canvas, 2, 14, 8, 8, block);
    fillRect(canvas, 14, 14, 8, 8, block);

    const model = trainEffectFromImage(canvas, { epochs: 1 });
    expect(model.training.reference).toEqual({
      width: 24,
      height: 24,
      frames: 4,
      columns: 2,
      rows: 2,
      cellSize: 8,
      layout: 'gutters',
    });
    expect(model.size).toBe(8);
    expect(model.frames).toBe(4);
    expect(model.ramp).toEqual(['#ffb020', '#ffb020']);
  });

  it('splits a trimmed transparent strip into centered frames', () => {
    // Three trimmed frames of different sizes separated by 2px gaps; the 1px
    // gap inside the first frame (a detached spark) must stay part of it.
    const canvas = createCanvas(23, 10);
    const block: RGBA = { r: 255, g: 176, b: 32, a: 255 };
    fillRect(canvas, 0, 1, 8, 8, block);
    fillRect(canvas, 9, 4, 2, 2, block);
    fillRect(canvas, 13, 3, 5, 4, block);
    fillRect(canvas, 20, 4, 3, 2, block);

    const model = trainEffectFromImage(canvas, { epochs: 1 });
    expect(model.training.reference).toEqual({
      width: 23,
      height: 10,
      frames: 3,
      columns: 3,
      rows: 1,
      cellSize: 11,
      layout: 'trimmed',
    });
    expect(model.size).toBe(11);
    expect(model.frames).toBe(3);
    expect(model.ramp).toEqual(['#ffb020', '#ffb020']);
  });

  it('rejects ambiguous images and impossible hints', () => {
    const ambiguous = createCanvas(30, 20);
    fillRect(ambiguous, 0, 0, 4, 4, { r: 255, g: 0, b: 0, a: 255 });
    expectThrow(
      () => trainEffectFromImage(ambiguous, { epochs: 1 }),
      RangeError,
      /Could not infer a frame layout from the 30x20 reference image\. Pass frameSize, frames, columns, or rows to describe the sprite grid\./,
    );

    const square = createCanvas(40, 40);
    fillRect(square, 0, 0, 4, 4, { r: 255, g: 0, b: 0, a: 255 });
    expectThrow(
      () => trainEffectFromImage(square, { frames: 5, epochs: 1 }),
      RangeError,
      /Could not fit 5 square frames into the 40x40 reference image\. Pass frameSize, columns, or rows to describe the layout\./,
    );

    const strip = referenceStrip(sourceModel());
    expectThrow(
      () => trainEffectFromImage(strip, { frameSize: 32, epochs: 1 }),
      RangeError,
      /frameSize \(32\) cannot exceed the reference image dimensions \(144x24\)\./,
    );
    expectThrow(
      () => trainEffectFromImage(strip, { frameSize: 24, columns: 7, epochs: 1 }),
      RangeError,
      /A 7x1 grid of 24px frames does not fit the 144x24 reference image \(at most 6x1 cells\)\./,
    );

    const grid = packGrid(renderTrainedEffect(sourceModel({}, { frames: 4 })), 2);
    expectThrow(
      () => trainEffectFromImage(grid, { columns: 5, epochs: 1 }),
      RangeError,
      /columns \(5\) must divide the reference image width \(48\) evenly\./,
    );
    expectThrow(
      () => trainEffectFromImage(grid, { columns: 2, rows: 3, epochs: 1 }),
      RangeError,
      /Grid cells must be square \(a 2x3 grid over 48x48 gives 24x16 cells\)\./,
    );
    expectThrow(
      () => trainEffectFromImage(grid, { frameSize: 24, frames: 5, epochs: 1 }),
      RangeError,
      /5 frames do not fit a 2x2 grid \(4 cells\)\./,
    );
  });
});

// ---------------------------------------------------------------------------
// Ramp learning
// ---------------------------------------------------------------------------

describe('learned color ramp', () => {
  it('keeps exact colors ordered hot to cool when they fit', () => {
    const canvas = createCanvas(8, 8);
    canvas.data.set([255, 0, 0, 255], 0);
    canvas.data.set([0, 255, 0, 255], 4);
    canvas.data.set([0, 0, 255, 255], 8);
    canvas.data.set([18, 52, 86, 100], 12); // alpha 100 is below the default threshold

    const model = trainEffectFromImage(canvas, { epochs: 1 });
    expect(model.ramp).toEqual(['#00ff00', '#ff0000', '#0000ff']);
  });

  it('duplicates a single color so the ramp always has two entries', () => {
    const canvas = createCanvas(8, 8);
    fillRect(canvas, 2, 2, 4, 4, { r: 171, g: 205, b: 239, a: 255 });

    const model = trainEffectFromImage(canvas, { epochs: 1 });
    expect(model.ramp).toEqual(['#abcdef', '#abcdef']);
  });

  it('quantizes references with more colors than allowed', () => {
    const canvas = createCanvas(16, 16);
    for (let y = 0; y < 16; y += 1) {
      for (let x = 0; x < 16; x += 1) {
        const offset = (y * 16 + x) * 4;
        canvas.data[offset] = x * 16;
        canvas.data[offset + 1] = y * 16;
        canvas.data[offset + 2] = (x + y) * 8;
        canvas.data[offset + 3] = 255;
      }
    }

    const model = trainEffectFromImage(canvas, { colors: 4, epochs: 1 });
    expect(model.training.colors).toBe(4);
    expect(model.ramp.length).toBeGreaterThanOrEqual(2);
    expect(model.ramp.length).toBeLessThanOrEqual(4);
    for (const hex of model.ramp) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    for (let index = 1; index < model.ramp.length; index += 1) {
      expect(luminance(model.ramp[index] as string)).toBeLessThanOrEqual(
        luminance(model.ramp[index - 1] as string),
      );
    }
  });

  it('honours the alpha threshold when reading opaque pixels', () => {
    const canvas = createCanvas(8, 8);
    canvas.data.set([255, 0, 0, 200], 0);

    const model = trainEffectFromImage(canvas, { alphaThreshold: 128, epochs: 1 });
    expect(model.training.alphaThreshold).toBe(128);
    expect(model.ramp).toEqual(['#ff0000', '#ff0000']);

    expectThrow(
      () => trainEffectFromImage(canvas, { alphaThreshold: 220, epochs: 1 }),
      RangeError,
      /Reference image has no opaque pixels at alpha >= 220\./,
    );
  });

  it('rejects images without opaque pixels', () => {
    const canvas = createCanvas(8, 8);
    expectThrow(
      () => trainEffectFromImage(canvas, { epochs: 1 }),
      RangeError,
      /Reference image has no opaque pixels at alpha >= 128\./,
    );
  });
});

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

describe('training input validation', () => {
  it('rejects malformed reference images and options objects', () => {
    const strip = referenceStrip(sourceModel());
    expectThrow(
      () => trainEffectFromImage(null as unknown as PixelGrid),
      TypeError,
      /Reference image must be a PixelGrid/,
    );
    expectThrow(
      () => trainEffectFromImage({ width: 4, height: 4, data: new Uint8ClampedArray(3) }),
      TypeError,
      /Reference image must be a PixelGrid/,
    );
    expectThrow(
      () => trainEffectFromImage(strip, null as unknown as TrainingOptions),
      TypeError,
      /Training options must be an object\./,
    );
    expectThrow(
      () => trainEffectFromImage(strip, [] as unknown as TrainingOptions),
      TypeError,
      /Training options must be an object\./,
    );
  });

  it('rejects a non-boolean keyBackground', () => {
    expectThrow(
      () => trainEffectFromImage(stripFixture(), { keyBackground: 'yes' as unknown as boolean }),
      TypeError,
      /^keyBackground must be a boolean \(received yes\)\.$/,
    );
  });

  const CASES: ReadonlyArray<{ options: TrainingOptions; error: RegExp }> = [
    { options: { epochs: 0 }, error: /^epochs must be an integer between 1 and 32 \(received 0\)\.$/ },
    { options: { epochs: 33 }, error: /^epochs must be an integer between 1 and 32 \(received 33\)\.$/ },
    { options: { epochs: 1.5 }, error: /^epochs must be an integer between 1 and 32 \(received 1\.5\)\.$/ },
    { options: { colors: 1 }, error: /^colors must be an integer between 2 and 64 \(received 1\)\.$/ },
    { options: { colors: 65 }, error: /^colors must be an integer between 2 and 64 \(received 65\)\.$/ },
    {
      options: { alphaThreshold: -1 },
      error: /^alphaThreshold must be an integer between 0 and 255 \(received -1\)\.$/,
    },
    {
      options: { alphaThreshold: 256 },
      error: /^alphaThreshold must be an integer between 0 and 255 \(received 256\)\.$/,
    },
    {
      options: { seed: -1 },
      error: /^seed must be an integer between 0 and 4294967295 \(received -1\)\.$/,
    },
    {
      options: { seed: 4294967296 },
      error: /^seed must be an integer between 0 and 4294967295 \(received 4294967296\)\.$/,
    },
    { options: { frameSize: 1 }, error: /^frameSize must be an integer >= 2 \(received 1\)\.$/ },
    { options: { frames: 0 }, error: /^frames must be an integer between 1 and 64 \(received 0\)\.$/ },
    { options: { frames: 65 }, error: /^frames must be an integer between 1 and 64 \(received 65\)\.$/ },
    { options: { columns: 0 }, error: /^columns must be an integer >= 1 \(received 0\)\.$/ },
    { options: { rows: 0 }, error: /^rows must be an integer >= 1 \(received 0\)\.$/ },
    { options: { name: 'Bad Name' }, error: /Trained effect name must be a lowercase slug/ },
    { options: { name: 'a'.repeat(49) }, error: /Trained effect name must be a lowercase slug/ },
  ];

  it.each(CASES)('rejects invalid options $options', ({ options, error }) => {
    const strip = stripFixture();
    expectThrow(() => trainEffectFromImage(strip, options), RangeError, error);
  });
});

let cachedStrip: PixelGrid | null = null;

function stripFixture(): PixelGrid {
  if (cachedStrip === null) cachedStrip = referenceStrip(sourceModel());
  return cachedStrip;
}

// ---------------------------------------------------------------------------
// validateTrainedEffectModel
// ---------------------------------------------------------------------------

function withField(field: string, value: unknown): Record<string, unknown> {
  return { ...plainModel(), [field]: value };
}

function withTraining(patch: Record<string, unknown>): Record<string, unknown> {
  const model = plainModel();
  return {
    ...model,
    training: { ...(model.training as Record<string, unknown>), ...patch },
  };
}

function withReference(patch: Record<string, unknown>): Record<string, unknown> {
  const model = plainModel();
  const training = model.training as Record<string, unknown>;
  return {
    ...model,
    training: {
      ...training,
      reference: { ...(training.reference as Record<string, unknown>), ...patch },
    },
  };
}

function withParams(patch: Record<string, unknown>): Record<string, unknown> {
  const model = plainModel();
  return { ...model, params: { ...(model.params as Record<string, unknown>), ...patch } };
}

describe('validateTrainedEffectModel', () => {
  it('returns a frozen normalized deep copy', () => {
    const plain = withParams({ speed: 0.123456 });
    plain.ramp = ['#FFF8DC', '#5C1A1B'];
    const validated = validateTrainedEffectModel(plain);

    expect(validated.ramp).toEqual(['#fff8dc', '#5c1a1b']);
    expect(validated.params.speed).toBe(0.1235);
    expect(validated.ramp).not.toBe(plain.ramp);
    expect(Object.isFrozen(validated)).toBe(true);
    expect(Object.isFrozen(validated.params)).toBe(true);
    expect(Object.isFrozen(validated.ramp)).toBe(true);
    expect(Object.isFrozen(validated.training)).toBe(true);
    expect(Object.isFrozen(validated.training.history)).toBe(true);
    expect(Object.isFrozen(validated.training.history[0])).toBe(true);
    expect(Object.isFrozen(validated.training.reference)).toBe(true);

    (plain.ramp as string[])[0] = '#000000';
    expect(validated.ramp[0]).toBe('#fff8dc');
  });

  it('rejects malformed top-level fields and ramps', () => {
    expectThrow(() => validateTrainedEffectModel(null), TypeError, /^Trained model must be an object\.$/);
    expectThrow(() => validateTrainedEffectModel([]), TypeError, /^Trained model must be an object\.$/);
    expectThrow(
      () => validateTrainedEffectModel(withField('version', 2)),
      RangeError,
      /^Unsupported trained model version 2 \(expected 3\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('name', 'Bad Name')),
      RangeError,
      /Trained effect name must be a lowercase slug/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('size', 7)),
      RangeError,
      /^Trained model size must be an integer between 8 and 128 \(received 7\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('size', 129)),
      RangeError,
      /^Trained model size must be an integer between 8 and 128 \(received 129\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('frames', 0)),
      RangeError,
      /^Trained model frames must be an integer between 1 and 64 \(received 0\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('structure', 'vortex')),
      RangeError,
      /^Trained model structure must be one of: burst, ring, plume, cone, comet, slash, static \(received vortex\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('ramp', 'fire')),
      TypeError,
      /^Trained model ramp must be an array of hex colors\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('ramp', ['#ffffff'])),
      RangeError,
      /^Trained model ramp must contain between 2 and 64 colors \(received 1\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('ramp', ['#ffffff', 42])),
      TypeError,
      /^Trained model ramp color 2 must be a hex color string \(received number\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('ramp', ['#ffffff', 'zzz'])),
      Error,
      /^Trained model ramp color 2 must be a hex color like #ff004d \(received "zzz"\)\.$/,
    );
  });

  it('rejects malformed params', () => {
    const missing = { ...(plainModel().params as Record<string, unknown>) };
    delete missing.count;
    expectThrow(
      () => validateTrainedEffectModel(withField('params', [])),
      TypeError,
      /^Trained model params must be an object\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withField('params', missing)),
      RangeError,
      /^Trained model param "count" must be a finite number \(received undefined\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ count: 0 })),
      RangeError,
      /^Trained model param "count" must be between 1 and 48 \(received 0\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ count: 12.5 })),
      RangeError,
      /^Trained model param "count" must be an integer \(received 12\.5\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ speed: 2 })),
      RangeError,
      /^Trained model param "speed" must be between 0 and 1\.4 \(received 2\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ life: 0.1 })),
      RangeError,
      /^Trained model param "life" must be between 0\.2 and 2 \(received 0\.1\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ streak: 'loud' })),
      RangeError,
      /^Trained model param "streak" must be a finite number \(received loud\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ arcRadius: 2 })),
      RangeError,
      /^Trained model param "arcRadius" must be between 0 and 1\.6 \(received 2\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ arcSpan: 1 })),
      RangeError,
      /^Trained model param "arcSpan" must be between -0\.8 and 0\.8 \(received 1\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ arcStart: -0.5 })),
      RangeError,
      /^Trained model param "arcStart" must be between 0 and 1 \(received -0\.5\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ tail: 2 })),
      RangeError,
      /^Trained model param "tail" must be between 0 and 1\.6 \(received 2\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ flameWidth: 0.8 })),
      RangeError,
      /^Trained model param "flameWidth" must be between 0 and 0\.6 \(received 0\.8\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withParams({ flicker: -1 })),
      RangeError,
      /^Trained model param "flicker" must be between 0 and 1 \(received -1\)\.$/,
    );
  });

  it('rejects malformed training blocks', () => {
    expectThrow(
      () => validateTrainedEffectModel(withField('training', null)),
      TypeError,
      /^Trained model training must be an object\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ score: 1.5 })),
      RangeError,
      /^Trained model training\.score must be between 0 and 1 \(received 1\.5\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ history: [] })),
      TypeError,
      /^Trained model training\.history must be a non-empty array of \{epoch, loss\} entries\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ history: ['bad'] })),
      TypeError,
      /^Trained model training\.history\[0\] must be an object with epoch and loss\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ history: [{ epoch: 0, loss: -1 }] })),
      RangeError,
      /^Trained model training\.history\[0\]\.loss must be >= 0 \(received -1\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ epochs: 0 })),
      RangeError,
      /^Trained model training\.epochs must be an integer between 1 and 32 \(received 0\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ finalLoss: Number.NaN })),
      RangeError,
      /^Trained model training\.finalLoss must be a finite number \(received NaN\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ backgroundKey: 42 })),
      TypeError,
      /^Trained model training\.backgroundKey must be a hex color string or null \(received 42\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withTraining({ backgroundKey: 'zzz' })),
      Error,
      /^Trained model training\.backgroundKey must be a hex color like #010101 \(received "zzz"\)\.$/,
    );
    expect(
      validateTrainedEffectModel(withTraining({ backgroundKey: '#ABC' })).training.backgroundKey,
    ).toBe('#aabbcc');
    expectThrow(
      () => validateTrainedEffectModel(withReference({ frames: 5 })),
      RangeError,
      /^Trained model training\.reference\.frames \(5\) must match frames \(6\)\.$/,
    );
    expectThrow(
      () => validateTrainedEffectModel(withReference({ layout: 'weird' })),
      RangeError,
      /^Trained model training\.reference\.layout must be one of: single, strip, grid, gutters, trimmed, explicit \(received weird\)\.$/,
    );
  });
});

// ---------------------------------------------------------------------------
// Rendering and generation
// ---------------------------------------------------------------------------

describe('renderTrainedEffect and generateTrainedEffect', () => {
  it('renders with the learned ramp and model defaults', () => {
    const model = validateTrainedEffectModel(plainModel());
    const frames = renderTrainedEffect(model);
    expect(frames).toHaveLength(model.frames);
    let opaqueTotal = 0;
    for (const frame of frames) {
      expect([frame.width, frame.height]).toEqual([model.size, model.size]);
      const colors = opaqueColors(frame);
      opaqueTotal += colors.length;
      for (const hex of colors) expect(model.ramp).toContain(hex);
    }
    expect(opaqueTotal).toBeGreaterThan(0);
  });

  it('is deterministic per seed and honours render options', () => {
    const model = validateTrainedEffectModel(plainModel());
    const base = renderTrainedEffect(model, { seed: 5 });
    expect(frameListsEqual(base, renderTrainedEffect(model, { seed: 5 }))).toBe(true);
    expect(frameListsEqual(base, renderTrainedEffect(model, { seed: 6 }))).toBe(false);

    const resized = renderTrainedEffect(model, { size: 32, frames: 4 });
    expect(resized).toHaveLength(4);
    for (const frame of resized) expect([frame.width, frame.height]).toEqual([32, 32]);

    const flippedX = renderTrainedEffect(model, { seed: 5, flipX: true });
    const flippedY = renderTrainedEffect(model, { seed: 5, flipY: true });
    base.forEach((frame, index) => {
      expect(
        imagesEqual(flippedX[index] as PixelGrid, flipHorizontal(frame)),
      ).toBe(true);
      expect(
        imagesEqual(flippedY[index] as PixelGrid, flipVertical(frame)),
      ).toBe(true);
    });

    const recolored = renderTrainedEffect(model, { ramp: ['#ffffff', '#000000'] });
    for (const frame of recolored) {
      for (const hex of opaqueColors(frame)) expect(['#ffffff', '#000000']).toContain(hex);
    }

    const outlined = renderTrainedEffect(model, { outline: '#00ff00' });
    expect(opaqueColors(outlined[0] as PixelGrid)).toContain('#00ff00');
    expect(opaqueColors(base[0] as PixelGrid)).not.toContain('#00ff00');
  });

  it('validates the model and options before rendering', () => {
    const model = validateTrainedEffectModel(plainModel());
    expectThrow(
      () => renderTrainedEffect(model, null as unknown as EffectOptions),
      TypeError,
      /^options must be an object\.$/,
    );
    expectThrow(
      () => renderTrainedEffect({ ...model, version: 2 } as unknown as TrainedEffectModel),
      RangeError,
      /^Unsupported trained model version 2 \(expected 3\)\.$/,
    );
    expectThrow(
      () => generateTrainedEffect(null as unknown as TrainedEffectModel),
      TypeError,
      /^Trained model must be an object\.$/,
    );
  });

  it('generates through the full pipeline with trained defaults and custom options', () => {
    const model = validateTrainedEffectModel(plainModel({}, { name: 'trained-burst' }));
    const generated = generateTrainedEffect(model);
    expect(generated.effect).toBe('trained-burst');
    expect(generated.frames).toHaveLength(6);
    expect(frameListsEqual(generated.frames, renderTrainedEffect(model))).toBe(true);
    expect(generated.manifest.effect).toBe('trained-burst');
    expect(generated.manifest.settings).toMatchObject({
      seed: 1,
      size: 24,
      frames: 6,
      palette: null,
      colors: null,
      scale: 1,
      ramp: null,
      outline: null,
      flipX: false,
      flipY: false,
    });
    expect(generated.manifest.sheet).toEqual({
      file: 'sheet.png',
      width: 72,
      height: 48,
      cellWidth: 24,
      cellHeight: 24,
      columns: 3,
      rows: 2,
    });
    expect(generated.manifest.frames.map((frame) => frame.name)).toEqual(
      [0, 1, 2, 3, 4, 5].map((index) => `trained-burst_${index}`),
    );
    expect(generated.manifest.metadata).toEqual({ file: 'sheet.json', format: 'phaser' });
    expect((generated.metadata as unknown as { meta: unknown }).meta).toMatchObject({
      app: 'vfx-forge',
      version: VERSION,
    });

    const scaled = generateTrainedEffect(model, {
      size: 32,
      palette: 'pico8',
      scale: 2,
      fps: 10,
      format: 'godot',
    });
    expect(scaled.manifest.settings).toMatchObject({
      size: 32,
      frames: 6,
      palette: 'pico8',
      scale: 2,
      fps: 10,
      format: 'godot',
    });
    expect(scaled.frames).toHaveLength(6);
    for (const frame of scaled.frames) expect([frame.width, frame.height]).toEqual([64, 64]);
    expect(scaled.manifest.palette?.name).toBe('pico8');
    expect(scaled.manifest.palette?.colors).toHaveLength(16);
    expect(scaled.manifest.frameDurationMs).toBe(100);
  });

  it('round-trips a saved training.json model through the full pipeline', () => {
    const dir = freshDir();
    const trained = trainEffectFromImage(referenceStrip(sourceModel()), {
      name: 'saved-effect',
      epochs: 2,
    });
    const modelPath = path.join(dir, 'training.json');
    writeFileSync(modelPath, `${JSON.stringify(trained, null, 2)}\n`, 'utf8');
    const reloaded = validateTrainedEffectModel(JSON.parse(readFileSync(modelPath, 'utf8')));
    expect(reloaded).toEqual(trained);

    const options: EffectOptions = {
      seed: 9,
      palette: 'pico8',
      scale: 2,
      outline: '#1a0d1f',
      flipX: true,
    };
    const regenerated = generateTrainedEffect(reloaded, options);
    const direct = generateTrainedEffect(trained, options);
    expect(regenerated.manifest).toEqual(direct.manifest);
    expect(imagesEqual(regenerated.sheet, direct.sheet)).toBe(true);

    const outDir = path.join(dir, 'out');
    const written = writeEffectOutput(regenerated, outDir, { pngs: true });
    expect(readdirSync(outDir).sort()).toEqual([
      'frames',
      'manifest.json',
      'sheet.json',
      'sheet.png',
    ]);
    expect(imagesEqual(readPngFile(written.sheet), regenerated.sheet)).toBe(true);
    expect(JSON.parse(readFileSync(written.manifest, 'utf8'))).toEqual(regenerated.manifest);
    expect(JSON.parse(readFileSync(written.metadata, 'utf8'))).toEqual(regenerated.metadata);
    expect(readdirSync(written.framesDir as string).sort()).toEqual(
      [0, 1, 2, 3, 4, 5].map((index) => `saved-effect_${index}.png`),
    );
  });
});
