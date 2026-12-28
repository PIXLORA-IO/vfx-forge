import { formatHexColor, medianCut, parseHexColor } from 'pixel-snap';
import { createCanvas } from './draw';
import { clamp } from './math';
import { MAX_FRAMES, MAX_SIZE, MIN_SIZE } from './options';
import type { MaskStats } from './train-optimizer';
import type { TrainedEffectParams } from './trained-render';
import type { PixelGrid, RGB } from '../types';

/** How the reference frames were cut out of the source image. */
export type TrainedEffectLayout = 'single' | 'strip' | 'grid' | 'gutters' | 'trimmed' | 'explicit';

/** What the reference looks like over time, recorded in the model for diagnostics. */
export interface TrainedEffectReference {
  /** Source image size in pixels. */
  width: number;
  height: number;
  /** Number of reference frames extracted. */
  frames: number;
  /** Frame grid columns used to read the source image. */
  columns: number;
  /** Frame grid rows used to read the source image. */
  rows: number;
  /** Square source cell edge in pixels (before clamping to the working size). */
  cellSize: number;
  layout: TrainedEffectLayout;
}

/** Motion family guessed from the reference; it seeds the initial parameters. */
export type TrainedEffectStructure = 'burst' | 'ring' | 'plume' | 'cone' | 'comet' | 'slash' | 'static';

/** Slash blade parameters inferred from the reference mask. */
export interface ArcGuess {
  arcX: number;
  arcY: number;
  arcRadius: number;
  arcStart: number;
  arcSpan: number;
  arcThickness: number;
  arcSkew: number;
}

/** Directional flame parameters inferred from the widest reference frame. */
export interface CometGuess {
  originX: number;
  originY: number;
  /** Tail direction in turns (0 right, 0.25 down). */
  aim: number;
  /** Head radius at the first frame and at the last frame as canvas fractions. */
  sizeStart: number;
  sizeEnd: number;
  /** Tail length beyond the head and maximum flame half-width as canvas fractions. */
  tail: number;
  flameWidth: number;
  flicker: number;
}

/** Euclidean RGB distance within which a pixel matches the keyed background color. */
export const BACKGROUND_KEY_TOLERANCE = 24;
/** Share of the border ring that must match the dominant opaque color before keying. */
const BACKGROUND_BORDER_SHARE = 0.85;
/** Images with more transparent pixels than this keep their own alpha channel. */
const BACKGROUND_TRANSPARENT_SHARE = 0.02;
/** Empty cells separating trimmed frames; narrower gaps stay inside one frame (detached sparks). */
const TRIMMED_STRIP_SPLIT_GAP = 2;
/** Minimum long-to-short aspect ratio before a transparent strip is cut on its long axis. */
const TRIMMED_STRIP_MIN_ASPECT = 1.5;
const TAU = Math.PI * 2;
const ARC_FIT_BINS = 12;
const ARC_FIT_MIN_SPAN = 0.05;
const ARC_FIT_MAX_SPAN = 0.45;

export interface ReferenceHints {
  frameSize?: number;
  frames?: number;
  columns?: number;
  rows?: number;
  alphaThreshold: number;
}

export interface SplitReference {
  /** Square frames resampled to the working size, in playback order. */
  frames: PixelGrid[];
  reference: TrainedEffectReference;
}

/** Result of auto-keying a uniform opaque background out of a reference image. */
export interface KeyedReference {
  /** The original image, or a transparent-background copy when a key was applied. */
  image: PixelGrid;
  /** Keyed background color as #rrggbb, or null when no key was applied. */
  backgroundKey: string | null;
}

function rgbDistance(data: Uint8ClampedArray, offset: number, r: number, g: number, b: number): number {
  const dr = (data[offset] ?? 0) - r;
  const dg = (data[offset + 1] ?? 0) - g;
  const db = (data[offset + 2] ?? 0) - b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Detects a uniform opaque background from the 1px border ring of the image
 * and keys it out (sets those pixels fully transparent). Only applies when
 * the image is effectively opaque (almost no transparent pixels), at least
 * 85% of the border matches the dominant border color within
 * BACKGROUND_KEY_TOLERANCE, and some opaque pixels survive the key. Returns
 * the original image and a null key otherwise.
 */
export function keyUniformBackground(image: PixelGrid, alphaThreshold: number): KeyedReference {
  const unchanged: KeyedReference = { image, backgroundKey: null };
  const { width, height, data } = image;
  const total = width * height;
  let transparent = 0;
  for (let offset = 3; offset < data.length; offset += 4) {
    if ((data[offset] ?? 0) < alphaThreshold) transparent += 1;
  }
  if (transparent > total * BACKGROUND_TRANSPARENT_SHARE) return unchanged;

  const borderOffsets: number[] = [];
  for (let x = 0; x < width; x += 1) {
    borderOffsets.push(x * 4);
    if (height > 1) borderOffsets.push(((height - 1) * width + x) * 4);
  }
  for (let y = 1; y < height - 1; y += 1) {
    borderOffsets.push(y * width * 4);
    if (width > 1) borderOffsets.push((y * width + width - 1) * 4);
  }

  const counts = new Map<number, number>();
  for (const offset of borderOffsets) {
    if ((data[offset + 3] ?? 0) < alphaThreshold) continue;
    const key =
      ((data[offset] ?? 0) << 16) | ((data[offset + 1] ?? 0) << 8) | (data[offset + 2] ?? 0);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let dominantKey = -1;
  let dominantCount = 0;
  for (const [key, count] of counts) {
    if (count > dominantCount || (count === dominantCount && (dominantKey < 0 || key < dominantKey))) {
      dominantKey = key;
      dominantCount = count;
    }
  }
  if (dominantKey < 0) return unchanged;
  const background = {
    r: (dominantKey >> 16) & 0xff,
    g: (dominantKey >> 8) & 0xff,
    b: dominantKey & 0xff,
  };

  let matching = 0;
  for (const offset of borderOffsets) {
    if ((data[offset + 3] ?? 0) < alphaThreshold) continue;
    if (rgbDistance(data, offset, background.r, background.g, background.b) <= BACKGROUND_KEY_TOLERANCE) {
      matching += 1;
    }
  }
  if (matching / borderOffsets.length < BACKGROUND_BORDER_SHARE) return unchanged;

  const keyed = new Uint8ClampedArray(data);
  let remaining = 0;
  for (let offset = 0; offset < keyed.length; offset += 4) {
    if ((keyed[offset + 3] ?? 0) < alphaThreshold) continue;
    if (rgbDistance(keyed, offset, background.r, background.g, background.b) <= BACKGROUND_KEY_TOLERANCE) {
      keyed[offset] = 0;
      keyed[offset + 1] = 0;
      keyed[offset + 2] = 0;
      keyed[offset + 3] = 0;
    } else {
      remaining += 1;
    }
  }
  if (remaining === 0) return unchanged;
  return {
    image: { width, height, data: keyed },
    backgroundKey: formatHexColor(background),
  };
}

function cropRegion(image: PixelGrid, x: number, y: number, width: number, height: number): PixelGrid {
  const output = createCanvas(width, height);
  const source = image.data;
  const target = output.data;
  for (let row = 0; row < height; row += 1) {
    const sourceStart = ((y + row) * image.width + x) * 4;
    target.set(source.subarray(sourceStart, sourceStart + width * 4), row * width * 4);
  }
  return output;
}

function blit(source: PixelGrid, target: PixelGrid, offsetX: number, offsetY: number): void {
  const targetWidth = target.width;
  const targetHeight = target.height;
  for (let y = 0; y < source.height; y += 1) {
    const ty = y + offsetY;
    if (ty < 0 || ty >= targetHeight) continue;
    for (let x = 0; x < source.width; x += 1) {
      const tx = x + offsetX;
      if (tx < 0 || tx >= targetWidth) continue;
      const s = (y * source.width + x) * 4;
      const d = (ty * targetWidth + tx) * 4;
      target.data[d] = source.data[s] as number;
      target.data[d + 1] = source.data[s + 1] as number;
      target.data[d + 2] = source.data[s + 2] as number;
      target.data[d + 3] = source.data[s + 3] as number;
    }
  }
}

/** Nearest-neighbor resample of any rectangular image to a `size` x `size` square (pixel-center sampling). */
function resampleNearestSquare(image: PixelGrid, size: number): PixelGrid {
  if (image.width === size && image.height === size) {
    return { width: size, height: size, data: new Uint8ClampedArray(image.data) };
  }
  const output = createCanvas(size, size);
  const { width, height, data } = image;
  const target = output.data;
  for (let y = 0; y < size; y += 1) {
    const sourceY = Math.min(height - 1, Math.floor(((y + 0.5) * height) / size));
    for (let x = 0; x < size; x += 1) {
      const sourceX = Math.min(width - 1, Math.floor(((x + 0.5) * width) / size));
      const s = (sourceY * width + sourceX) * 4;
      const d = (y * size + x) * 4;
      target[d] = data[s] as number;
      target[d + 1] = data[s + 1] as number;
      target[d + 2] = data[s + 2] as number;
      target[d + 3] = data[s + 3] as number;
    }
  }
  return output;
}

function extractGridCells(
  image: PixelGrid,
  columns: number,
  count: number,
  cellSize: number,
  baseSize: number,
): PixelGrid[] {
  const frames: PixelGrid[] = [];
  for (let index = 0; index < count; index += 1) {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const cell = cropRegion(image, column * cellSize, row * cellSize, cellSize, cellSize);
    frames.push(cellSize === baseSize ? cell : resampleNearestSquare(cell, baseSize));
  }
  return frames;
}

interface GridCandidate {
  columns: number;
  rows: number;
  cellSize: number;
}

/**
 * Candidate square grids that hold `frames` cells (exact factor pairs plus a
 * padded ceil(sqrt(frames)) grid, matching vfx-forge's own sheet packing).
 * The largest cell wins, so a strip of big frames is never mistaken for a
 * finer grid.
 */
function gridCandidates(width: number, height: number, frames: number): GridCandidate[] {
  const found: GridCandidate[] = [];
  const tryCandidate = (columns: number, rows: number): void => {
    if (columns < 1 || rows < 1 || columns * rows < frames) return;
    if (width % columns !== 0 || height % rows !== 0) return;
    const cellWidth = width / columns;
    const cellHeight = height / rows;
    if (cellWidth !== cellHeight) return;
    if (found.some((candidate) => candidate.columns === columns && candidate.rows === rows)) return;
    found.push({ columns, rows, cellSize: cellWidth });
  };
  for (let columns = 1; columns <= frames; columns += 1) {
    if (frames % columns === 0) tryCandidate(columns, frames / columns);
  }
  const side = Math.ceil(Math.sqrt(frames));
  tryCandidate(side, side);
  found.sort((a, b) => b.cellSize - a.cellSize || a.columns - b.columns);
  return found;
}

function runs(used: Uint8Array): Array<[number, number]> {
  const output: Array<[number, number]> = [];
  let start = -1;
  for (let index = 0; index < used.length; index += 1) {
    if (used[index] === 1) {
      if (start < 0) start = index;
    } else if (start >= 0) {
      output.push([start, index]);
      start = -1;
    }
  }
  if (start >= 0) output.push([start, used.length]);
  return output;
}

interface GutterBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface GutterGrid {
  boxes: GutterBox[];
  columns: number;
  rows: number;
}

/**
 * Finds a packed grid separated by fully transparent gutters. Only accepts
 * regular grids: at least two row bands, every band holding the same number
 * of column runs. That keeps single multi-piece VFX frames from being split
 * into bogus frames.
 */
function splitByGutters(image: PixelGrid, alphaThreshold: number): GutterGrid | null {
  const { width, height, data } = image;
  const isOpaque = (x: number, y: number): boolean =>
    (data[(y * width + x) * 4 + 3] ?? 0) >= alphaThreshold;

  const rowUsed = new Uint8Array(height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isOpaque(x, y)) {
        rowUsed[y] = 1;
        break;
      }
    }
  }
  const bands = runs(rowUsed);
  if (bands.length < 2) return null;

  const bandColumns: Array<Array<[number, number]>> = [];
  for (const [rowStart, rowEnd] of bands) {
    const columnUsed = new Uint8Array(width);
    for (let y = rowStart; y < rowEnd; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (isOpaque(x, y)) columnUsed[x] = 1;
      }
    }
    const columnRuns = runs(columnUsed);
    if (columnRuns.length === 0) return null;
    bandColumns.push(columnRuns);
  }

  const columns = (bandColumns[0] as Array<[number, number]>).length;
  if (bandColumns.some((columnRuns) => columnRuns.length !== columns)) return null;

  const boxes: GutterBox[] = [];
  for (let band = 0; band < bands.length; band += 1) {
    const [rowStart, rowEnd] = bands[band] as [number, number];
    for (const [columnStart, columnEnd] of bandColumns[band] as Array<[number, number]>) {
      boxes.push({
        x: columnStart,
        y: rowStart,
        width: columnEnd - columnStart,
        height: rowEnd - rowStart,
      });
    }
  }
  if (boxes.length < 2) return null;
  return { boxes, columns, rows: bands.length };
}

/** Merges runs separated by fewer than `minGap` empty cells. */
function mergeRuns(found: Array<[number, number]>, minGap: number): Array<[number, number]> {
  const merged: Array<[number, number]> = [];
  for (const [start, end] of found) {
    const last = merged[merged.length - 1];
    if (last !== undefined && start - last[1] < minGap) {
      last[1] = end;
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

interface TrimmedStrip {
  boxes: GutterBox[];
  /** True when the frames sit side by side (horizontal strip). */
  horizontal: boolean;
}

/**
 * Splits a transparent sprite strip whose frames are trimmed to their own
 * content: frames are separated by at least TRIMMED_STRIP_SPLIT_GAP empty
 * columns/rows, while narrower gaps (such as 1px between a flame and its
 * detached sparks) stay inside one frame. Only cuts along the long axis and
 * only when the image is clearly strip-shaped, so a lone irregular effect is
 * never shredded into bogus frames.
 */
function splitByTrimmedStrip(image: PixelGrid, alphaThreshold: number): TrimmedStrip | null {
  const { width, height, data } = image;
  const horizontal = width >= height;
  const longSide = horizontal ? width : height;
  const shortSide = horizontal ? height : width;
  if (longSide < shortSide * TRIMMED_STRIP_MIN_ASPECT) return null;
  const isOpaque = (x: number, y: number): boolean =>
    (data[(y * width + x) * 4 + 3] ?? 0) >= alphaThreshold;

  const used = new Uint8Array(longSide);
  for (let along = 0; along < longSide; along += 1) {
    for (let across = 0; across < shortSide; across += 1) {
      const x = horizontal ? along : across;
      const y = horizontal ? across : along;
      if (isOpaque(x, y)) {
        used[along] = 1;
        break;
      }
    }
  }
  const groups = mergeRuns(runs(used), TRIMMED_STRIP_SPLIT_GAP);
  if (groups.length < 2) return null;

  const boxes: GutterBox[] = [];
  for (const [start, end] of groups) {
    let minAcross = shortSide;
    let maxAcross = -1;
    for (let along = start; along < end; along += 1) {
      for (let across = 0; across < shortSide; across += 1) {
        const x = horizontal ? along : across;
        const y = horizontal ? across : along;
        if (!isOpaque(x, y)) continue;
        if (across < minAcross) minAcross = across;
        if (across > maxAcross) maxAcross = across;
      }
    }
    if (maxAcross < 0) continue;
    boxes.push(
      horizontal
        ? { x: start, y: minAcross, width: end - start, height: maxAcross - minAcross + 1 }
        : { x: minAcross, y: start, width: maxAcross - minAcross + 1, height: end - start },
    );
  }
  return boxes.length >= 2 ? { boxes, horizontal } : null;
}

/** Crops each box and centers it in a square canvas of side `side`, resampled to `baseSize`. */
function centerBoxes(
  image: PixelGrid,
  boxes: readonly GutterBox[],
  side: number,
  baseSize: number,
): PixelGrid[] {
  return boxes.map((box) => {
    const canvas = createCanvas(side, side);
    const crop = cropRegion(image, box.x, box.y, box.width, box.height);
    blit(crop, canvas, Math.floor((side - box.width) / 2), Math.floor((side - box.height) / 2));
    return side === baseSize ? canvas : resampleNearestSquare(canvas, baseSize);
  });
}

/**
 * Cuts a reference image into square frames at the shared working size
 * (clamped to 8-128). Explicit hints win; otherwise gutters, strips, trimmed
 * strips, and square images are inferred conservatively and anything
 * ambiguous is an error that asks for hints.
 */
export function splitReferenceFrames(image: PixelGrid, hints: ReferenceHints): SplitReference {
  const { width, height } = image;
  const { frameSize, frames: framesHint, columns: columnsHint, rows: rowsHint, alphaThreshold } = hints;
  const make = (
    frames: PixelGrid[],
    columns: number,
    rows: number,
    cellSize: number,
    layout: TrainedEffectLayout,
  ): SplitReference => ({
    frames,
    reference: { width, height, frames: frames.length, columns, rows, cellSize, layout },
  });

  if (frameSize !== undefined) {
    if (frameSize > width || frameSize > height) {
      throw new RangeError(
        `frameSize (${frameSize}) cannot exceed the reference image dimensions (${width}x${height}).`,
      );
    }
    const capacityColumns = Math.floor(width / frameSize);
    const capacityRows = Math.floor(height / frameSize);
    const columns = columnsHint ?? capacityColumns;
    const rows = rowsHint ?? capacityRows;
    if (columns > capacityColumns || rows > capacityRows) {
      throw new RangeError(
        `A ${columns}x${rows} grid of ${frameSize}px frames does not fit the ${width}x${height} reference image (at most ${capacityColumns}x${capacityRows} cells).`,
      );
    }
    const count = framesHint ?? columns * rows;
    if (count > columns * rows) {
      throw new RangeError(
        `${count} frames do not fit a ${columns}x${rows} grid (${columns * rows} cells).`,
      );
    }
    const baseSize = clamp(frameSize, MIN_SIZE, MAX_SIZE);
    return make(
      extractGridCells(image, columns, count, frameSize, baseSize),
      columns,
      Math.ceil(count / columns),
      frameSize,
      'explicit',
    );
  }

  if (columnsHint !== undefined || rowsHint !== undefined) {
    let columns = columnsHint;
    let rows = rowsHint;
    if (columns !== undefined && rows === undefined) {
      if (width % columns !== 0) {
        throw new RangeError(
          `columns (${columns}) must divide the reference image width (${width}) evenly.`,
        );
      }
      const cell = width / columns;
      if (height % cell !== 0) {
        throw new RangeError(
          `A ${columns}-column grid gives ${cell}px cells, which do not fit the reference image height (${height}) evenly.`,
        );
      }
      rows = height / cell;
    } else if (rows !== undefined && columns === undefined) {
      if (height % rows !== 0) {
        throw new RangeError(
          `rows (${rows}) must divide the reference image height (${height}) evenly.`,
        );
      }
      const cell = height / rows;
      if (width % cell !== 0) {
        throw new RangeError(
          `A ${rows}-row grid gives ${cell}px cells, which do not fit the reference image width (${width}) evenly.`,
        );
      }
      columns = width / cell;
    } else if (columns !== undefined && rows !== undefined) {
      if (width % columns !== 0 || height % rows !== 0) {
        throw new RangeError(
          `A ${columns}x${rows} grid does not divide the ${width}x${height} reference image evenly.`,
        );
      }
      const cellWidth = width / columns;
      const cellHeight = height / rows;
      if (cellWidth !== cellHeight) {
        throw new RangeError(
          `Grid cells must be square (a ${columns}x${rows} grid over ${width}x${height} gives ${cellWidth}x${cellHeight} cells).`,
        );
      }
    }
    const gridColumns = columns as number;
    const gridRows = rows as number;
    const cellSize = width / gridColumns;
    const capacity = gridColumns * gridRows;
    const count = framesHint ?? capacity;
    if (count > capacity) {
      throw new RangeError(`${count} frames do not fit a ${gridColumns}x${gridRows} grid (${capacity} cells).`);
    }
    const baseSize = clamp(cellSize, MIN_SIZE, MAX_SIZE);
    return make(
      extractGridCells(image, gridColumns, count, cellSize, baseSize),
      gridColumns,
      Math.ceil(count / gridColumns),
      cellSize,
      'grid',
    );
  }

  if (framesHint !== undefined) {
    const best = gridCandidates(width, height, framesHint)[0];
    if (best === undefined) {
      throw new RangeError(
        `Could not fit ${framesHint} square frames into the ${width}x${height} reference image. Pass frameSize, columns, or rows to describe the layout.`,
      );
    }
    const baseSize = clamp(best.cellSize, MIN_SIZE, MAX_SIZE);
    return make(
      extractGridCells(image, best.columns, framesHint, best.cellSize, baseSize),
      best.columns,
      Math.ceil(framesHint / best.columns),
      best.cellSize,
      'grid',
    );
  }

  // No layout hints: infer conservatively from the image itself.
  const gutters = splitByGutters(image, alphaThreshold);
  if (gutters !== null) {
    if (gutters.boxes.length > MAX_FRAMES) {
      throw new RangeError(
        `Reference layout has ${gutters.boxes.length} frames; at most ${MAX_FRAMES} frames are supported.`,
      );
    }
    const commonSide = Math.max(
      ...gutters.boxes.map((box) => Math.max(box.width, box.height)),
    );
    const baseSize = clamp(commonSide, MIN_SIZE, MAX_SIZE);
    const frames = centerBoxes(image, gutters.boxes, commonSide, baseSize);
    return make(frames, gutters.columns, gutters.rows, commonSide, 'gutters');
  }

  if (width === height) {
    const baseSize = clamp(width, MIN_SIZE, MAX_SIZE);
    return make(
      [width === baseSize ? { width, height, data: new Uint8ClampedArray(image.data) } : resampleNearestSquare(image, baseSize)],
      1,
      1,
      width,
      'single',
    );
  }
  if (width % height === 0 && width > height) {
    const count = width / height;
    if (count > MAX_FRAMES) {
      throw new RangeError(`Reference strip has ${count} frames; at most ${MAX_FRAMES} frames are supported.`);
    }
    const baseSize = clamp(height, MIN_SIZE, MAX_SIZE);
    return make(extractGridCells(image, count, count, height, baseSize), count, 1, height, 'strip');
  }
  if (height % width === 0 && height > width) {
    const count = height / width;
    if (count > MAX_FRAMES) {
      throw new RangeError(`Reference strip has ${count} frames; at most ${MAX_FRAMES} frames are supported.`);
    }
    const baseSize = clamp(width, MIN_SIZE, MAX_SIZE);
    return make(extractGridCells(image, 1, count, width, baseSize), 1, count, width, 'strip');
  }
  const trimmed = splitByTrimmedStrip(image, alphaThreshold);
  if (trimmed !== null) {
    if (trimmed.boxes.length > MAX_FRAMES) {
      throw new RangeError(
        `Reference layout has ${trimmed.boxes.length} frames; at most ${MAX_FRAMES} frames are supported.`,
      );
    }
    const commonSide = Math.max(...trimmed.boxes.map((box) => Math.max(box.width, box.height)));
    const baseSize = clamp(commonSide, MIN_SIZE, MAX_SIZE);
    const frames = centerBoxes(image, trimmed.boxes, commonSide, baseSize);
    return make(
      frames,
      trimmed.horizontal ? frames.length : 1,
      trimmed.horizontal ? 1 : frames.length,
      commonSide,
      'trimmed',
    );
  }
  throw new RangeError(
    `Could not infer a frame layout from the ${width}x${height} reference image. Pass frameSize, frames, columns, or rows to describe the sprite grid.`,
  );
}

function stackFrames(frames: readonly PixelGrid[]): PixelGrid {
  const first = frames[0] as PixelGrid;
  const data = new Uint8ClampedArray(first.width * first.height * frames.length * 4);
  frames.forEach((frame, index) => {
    data.set(frame.data, index * frame.width * frame.height * 4);
  });
  return { width: first.width, height: first.height * frames.length, data };
}

/**
 * Learns the effect's color ramp from the opaque pixels of the reference
 * frames: exact colors when they fit in `maxColors`, otherwise a shared
 * Median-Cut palette. The result is ordered hot to cool (luminance
 * descending) and always holds at least two entries.
 */
export function learnRamp(frames: readonly PixelGrid[], maxColors: number, alphaThreshold: number): string[] {
  const seen = new Set<number>();
  for (const frame of frames) {
    const data = frame.data;
    for (let offset = 0; offset < data.length; offset += 4) {
      if ((data[offset + 3] ?? 0) < alphaThreshold) continue;
      seen.add(
        ((data[offset] ?? 0) << 16) | ((data[offset + 1] ?? 0) << 8) | (data[offset + 2] ?? 0),
      );
    }
  }

  let colors: RGB[];
  if (seen.size <= maxColors) {
    colors = [...seen].map((key) => ({
      r: (key >> 16) & 0xff,
      g: (key >> 8) & 0xff,
      b: key & 0xff,
    }));
  } else {
    colors = medianCut(stackFrames(frames), maxColors).colors.map(({ r, g, b }) => ({ r, g, b }));
  }

  const unique = [...new Set(colors.map((color) => formatHexColor(color)))];
  const entries = unique.map((hex) => {
    const { r, g, b } = parseHexColor(hex);
    return { hex, luminance: 0.299 * r + 0.587 * g + 0.114 * b };
  });
  entries.sort((a, b) => b.luminance - a.luminance || (a.hex < b.hex ? -1 : a.hex > b.hex ? 1 : 0));
  const ramp = entries.map((entry) => entry.hex);
  if (ramp.length === 1) ramp.push(ramp[0] as string);
  return ramp;
}

function wrapTurns(value: number): number {
  return value - Math.round(value);
}

function normalizedTurn(value: number): number {
  const wrapped = value - Math.floor(value);
  return wrapped === 1 ? 0 : wrapped;
}

function circleFrom3(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
): [number, number, number] | null {
  const denominator = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(denominator) < 1e-6) return null;
  const aa = a[0] * a[0] + a[1] * a[1];
  const bb = b[0] * b[0] + b[1] * b[1];
  const cc = c[0] * c[0] + c[1] * c[1];
  const cx = (aa * (b[1] - c[1]) + bb * (c[1] - a[1]) + cc * (a[1] - b[1])) / denominator;
  const cy = (aa * (c[0] - b[0]) + bb * (a[0] - c[0]) + cc * (b[0] - a[0])) / denominator;
  return [cx, cy, Math.hypot(a[0] - cx, a[1] - cy)];
}

/** Radial extent of the mask in equal sweep bins along the blade (-1..1 turns). */
function radialSpreads(
  points: ReadonlyArray<readonly [number, number]>,
  cx: number,
  cy: number,
  start: number,
  span: number,
): Float64Array {
  const minimums = new Float64Array(ARC_FIT_BINS).fill(Number.POSITIVE_INFINITY);
  const maximums = new Float64Array(ARC_FIT_BINS).fill(Number.NEGATIVE_INFINITY);
  for (const [x, y] of points) {
    const angle = Math.atan2(y - cy, x - cx) / TAU;
    const s = wrapTurns(angle - start) / span;
    if (s < 0 || s > 1) continue;
    const bin = Math.min(ARC_FIT_BINS - 1, Math.floor(s * ARC_FIT_BINS));
    const r = Math.hypot(x - cx, y - cy);
    if (r < (minimums[bin] as number)) minimums[bin] = r;
    if (r > (maximums[bin] as number)) maximums[bin] = r;
  }
  const spreads = new Float64Array(ARC_FIT_BINS).fill(Number.NaN);
  for (let bin = 0; bin < ARC_FIT_BINS; bin += 1) {
    const min = minimums[bin] as number;
    const max = maximums[bin] as number;
    if (Number.isFinite(min) && Number.isFinite(max)) spreads[bin] = max - min;
  }
  return spreads;
}

function meanSpread(spreads: Float64Array, from: number, to: number): number {
  let total = 0;
  let count = 0;
  for (let bin = from; bin < to; bin += 1) {
    const value = spreads[bin] as number;
    if (Number.isFinite(value)) {
      total += value;
      count += 1;
    }
  }
  return count === 0 ? 0 : total / count;
}

/**
 * Fits a crescent slash guess to the widest frame's mask: a circle through
 * the two tip clusters (PCA extremes) and the bulge point, then thickness,
 * skew, and sweep direction from radial blade extents. The blade starts at
 * its thicker (head) end so the animation sweeps head first. Returns null
 * when the mask does not look like a bent blade.
 */
function fitArcGuess(targets: readonly MaskStats[], size: number): ArcGuess | null {
  let widest: MaskStats | null = null;
  for (const target of targets) {
    if (target.area > 0 && (widest === null || target.area > widest.area)) widest = target;
  }
  if (widest === null || widest.area < 8) return null;

  const points: Array<[number, number]> = [];
  for (let y = 0; y < size; y += 1) {
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      if (widest.mask[row + x] === 1) points.push([x + 0.5, y + 0.5]);
    }
  }
  if (points.length < 8) return null;

  let mx = 0;
  let my = 0;
  for (const [x, y] of points) {
    mx += x;
    my += y;
  }
  mx /= points.length;
  my /= points.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of points) {
    const dx = x - mx;
    const dy = y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const axis = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ax = Math.cos(axis);
  const ay = Math.sin(axis);
  let minT = Number.POSITIVE_INFINITY;
  let maxT = Number.NEGATIVE_INFINITY;
  const projections = points.map(([x, y]) => {
    const t = (x - mx) * ax + (y - my) * ay;
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
    return t;
  });
  const extent = maxT - minT;
  if (extent < size * 0.15) return null;

  const tipWindow = extent * 0.05;
  let x1 = 0;
  let y1 = 0;
  let n1 = 0;
  let x2 = 0;
  let y2 = 0;
  let n2 = 0;
  points.forEach(([x, y], index) => {
    const t = projections[index] as number;
    if (t <= minT + tipWindow) {
      x1 += x;
      y1 += y;
      n1 += 1;
    }
    if (t >= maxT - tipWindow) {
      x2 += x;
      y2 += y;
      n2 += 1;
    }
  });
  if (n1 === 0 || n2 === 0) return null;
  const p1: [number, number] = [x1 / n1, y1 / n1];
  const p2: [number, number] = [x2 / n2, y2 / n2];

  const chordX = p2[0] - p1[0];
  const chordY = p2[1] - p1[1];
  const chord = Math.hypot(chordX, chordY);
  if (chord < 2) return null;
  const nx = -chordY / chord;
  const ny = chordX / chord;
  let bulge = 0;
  let q: [number, number] = p1;
  for (const [x, y] of points) {
    const d = (x - p1[0]) * nx + (y - p1[1]) * ny;
    if (Math.abs(d) > Math.abs(bulge)) {
      bulge = d;
      q = [x, y];
    }
  }
  if (Math.abs(bulge) < chord * 0.1) return null;

  const circle = circleFrom3(p1, q, p2);
  if (circle === null) return null;
  const [cx, cy, radiusPx] = circle;
  if (!Number.isFinite(radiusPx) || radiusPx < size * 0.08 || radiusPx > size * 2) return null;
  const centerX = cx / size;
  const centerY = cy / size;
  if (centerX < -1 || centerX > 2 || centerY < -1 || centerY > 2) return null;

  const a1 = Math.atan2(p1[1] - cy, p1[0] - cx) / TAU;
  const a2 = Math.atan2(p2[1] - cy, p2[0] - cx) / TAU;
  const aq = Math.atan2(q[1] - cy, q[0] - cx) / TAU;
  const span = wrapTurns(a2 - a1);
  const relQ = wrapTurns(aq - a1);
  if (Math.abs(span) < ARC_FIT_MIN_SPAN || Math.abs(span) > ARC_FIT_MAX_SPAN) return null;
  const onSweep = span > 0 ? relQ >= -1e-6 && relQ <= span + 1e-6 : relQ <= 1e-6 && relQ >= span - 1e-6;
  if (!onSweep) return null;

  let start = normalizedTurn(a1);
  let spanTurn = span;
  let spreads = radialSpreads(points, cx, cy, start, spanTurn);
  if (meanSpread(spreads, ARC_FIT_BINS - 3, ARC_FIT_BINS) > meanSpread(spreads, 0, 3)) {
    start = normalizedTurn(a2);
    spanTurn = -span;
    spreads = radialSpreads(points, cx, cy, start, spanTurn);
  }
  let peakSpread = 0;
  let peakBin = ARC_FIT_BINS / 2;
  for (let bin = 0; bin < ARC_FIT_BINS; bin += 1) {
    const value = spreads[bin] as number;
    if (Number.isFinite(value) && value > peakSpread) {
      peakSpread = value;
      peakBin = bin;
    }
  }
  if (peakSpread <= 0) return null;
  const peakPosition = (peakBin + 0.5) / ARC_FIT_BINS;
  const exponent = clamp(Math.log(0.5) / Math.log(peakPosition), 0.5, 2);
  return {
    arcX: clamp(centerX, -1, 2),
    arcY: clamp(centerY, -1, 2),
    arcRadius: clamp(radiusPx / size, 0.08, 1.6),
    arcStart: start,
    arcSpan: clamp(spanTurn, -0.8, 0.8),
    arcThickness: clamp(peakSpread / size, 0.02, 0.95),
    arcSkew: clamp(0.5 + Math.log2(exponent) / 2, 0, 1),
  };
}

export interface ReferenceAnalysis {
  structure: TrainedEffectStructure;
  frames: number;
  /** Number of frames with at least one opaque pixel. */
  nonEmptyFrames: number;
  /** Normalized centroid of the first non-empty frame (the emitter-origin guess). */
  originX: number;
  originY: number;
  /** Net centroid motion from the first to the last non-empty frame, canvas fractions. */
  motionX: number;
  motionY: number;
  /** Largest opaque coverage over all frames (0-1). */
  peakCoverage: number;
  /** Coverage of the first non-empty frame (0-1). */
  firstCoverage: number;
  /** Smallest and largest RMS radius over non-empty frames (canvas fractions). */
  minRms: number;
  maxRms: number;
  /** Frame time (0-1) of the last non-empty frame. */
  lastNonEmptyTime: number;
  /** Frame time of the frame right after that one (1 when the last frame is non-empty). */
  nextAfterLastTime: number;
  /** Slash blade guess fitted from the widest frame's mask, or null when it has no arc shape. */
  arc: ArcGuess | null;
  /** Comet flame guess fitted from the widest frame's hot pixels and mask, or null when it is not directional. */
  comet: CometGuess | null;
}

/**
 * Fits a directional flame guess to the widest frame: the head sits at the
 * centroid of the frame's hottest ramp pixels (ramp[0]), the tail runs along
 * the mask's principal axis away from the head, its length and width come
 * from the mask extents along and across that axis, and the time shrink from
 * the RMS-radius trend across frames. Returns null when the hot pixels are
 * missing or centered, or when the mask is not elongated.
 */
function fitCometGuess(
  frames: readonly PixelGrid[],
  targets: readonly MaskStats[],
  size: number,
  ramp: readonly string[],
  alphaThreshold: number,
): CometGuess | null {
  if (ramp.length < 2 || ramp[0] === ramp[ramp.length - 1]) return null;
  let widestIndex = -1;
  let widest: MaskStats | null = null;
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index] as MaskStats;
    if (target.area > 0 && (widest === null || target.area > widest.area)) {
      widest = target;
      widestIndex = index;
    }
  }
  if (widest === null || widest.area < 8) return null;
  const frame = frames[widestIndex];
  if (frame === undefined) return null;

  const points: Array<[number, number]> = [];
  for (let y = 0; y < size; y += 1) {
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      if (widest.mask[row + x] === 1) points.push([x + 0.5, y + 0.5]);
    }
  }
  if (points.length < 8) return null;

  let mx = 0;
  let my = 0;
  for (const [x, y] of points) {
    mx += x;
    my += y;
  }
  mx /= points.length;
  my /= points.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of points) {
    const dx = x - mx;
    const dy = y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const axis = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ax = Math.cos(axis);
  const ay = Math.sin(axis);
  let minT = Number.POSITIVE_INFINITY;
  let maxT = Number.NEGATIVE_INFINITY;
  let minP = Number.POSITIVE_INFINITY;
  let maxP = Number.NEGATIVE_INFINITY;
  for (const [x, y] of points) {
    const dx = x - mx;
    const dy = y - my;
    const t = dx * ax + dy * ay;
    const p = -dx * ay + dy * ax;
    if (t < minT) minT = t;
    if (t > maxT) maxT = t;
    if (p < minP) minP = p;
    if (p > maxP) maxP = p;
  }
  const extent = maxT - minT;
  const crossExtent = maxP - minP;
  if (extent < size * 0.15 || extent < crossExtent * 1.2) return null;

  // Hottest ramp pixels anchor the head (the hot core sits off-center on a comet).
  const hot = parseHexColor(ramp[0] as string);
  let hotCount = 0;
  let hotX = 0;
  let hotY = 0;
  const data = frame.data;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      if ((data[offset + 3] ?? 0) < alphaThreshold) continue;
      if (
        (data[offset] ?? 0) !== hot.r ||
        (data[offset + 1] ?? 0) !== hot.g ||
        (data[offset + 2] ?? 0) !== hot.b
      ) {
        continue;
      }
      hotCount += 1;
      hotX += x + 0.5;
      hotY += y + 0.5;
    }
  }
  if (hotCount < 4 || hotCount > widest.area * 0.6) return null;
  const hx = hotX / hotCount;
  const hy = hotY / hotCount;
  const tHot = (hx - mx) * ax + (hy - my) * ay;
  const mid = (minT + maxT) / 2;
  if (Math.abs(tHot - mid) < extent * 0.12) return null;
  const direction = mid >= tHot ? 1 : -1;
  const tailPx = ((direction > 0 ? maxT : minT) - tHot) * direction;
  if (tailPx < size * 0.1) return null;

  let first: MaskStats | null = null;
  let last: MaskStats | null = null;
  for (const target of targets) {
    if (target.area === 0) continue;
    if (first === null) first = target;
    last = target;
  }
  const shrink =
    first !== null && last !== null && first.rms > 0 ? last.rms / first.rms : 1;
  const headFrac = Math.sqrt(hotCount / Math.PI) / size;
  const sizeStart = clamp(headFrac * 1.15, 0.02, 0.35);
  const sizeEnd = clamp(sizeStart * clamp(shrink, 0.2, 2), 0, 0.4);

  return {
    originX: clamp(hx / size, 0, 1),
    originY: clamp(hy / size, 0, 1),
    aim: normalizedTurn(Math.atan2(ay * direction, ax * direction) / TAU),
    sizeStart,
    sizeEnd,
    tail: clamp(tailPx / size, 0.05, 1.6),
    flameWidth: clamp(crossExtent / 2 / size, 0.03, 0.6),
    flicker: 0.6,
  };
}

/** Measures the reference masks over time and guesses the effect's motion family. */
export function analyzeReference(
  targets: readonly MaskStats[],
  size: number,
  frames: readonly PixelGrid[],
  ramp: readonly string[],
  alphaThreshold: number,
): ReferenceAnalysis {
  const framesCount = targets.length;
  const cellArea = size * size;
  const nonEmpty: number[] = [];
  for (let index = 0; index < framesCount; index += 1) {
    if ((targets[index] as MaskStats).area > 0) nonEmpty.push(index);
  }

  let peakCoverage = 0;
  let minRms = Number.POSITIVE_INFINITY;
  let maxRms = 0;
  for (const index of nonEmpty) {
    const stats = targets[index] as MaskStats;
    peakCoverage = Math.max(peakCoverage, stats.area / cellArea);
    minRms = Math.min(minRms, stats.rms);
    maxRms = Math.max(maxRms, stats.rms);
  }
  if (nonEmpty.length === 0) minRms = 0;

  const firstIndex = nonEmpty[0];
  const lastIndex = nonEmpty[nonEmpty.length - 1];
  const first = firstIndex === undefined ? null : (targets[firstIndex] as MaskStats);
  const last = lastIndex === undefined ? null : (targets[lastIndex] as MaskStats);
  const timeOf = (index: number): number => (framesCount <= 1 ? 0.5 : index / (framesCount - 1));

  const originX = first === null ? 0.5 : first.cx / size;
  const originY = first === null ? 0.5 : first.cy / size;
  const motionX = first === null || last === null ? 0 : (last.cx - first.cx) / size;
  const motionY = first === null || last === null ? 0 : (last.cy - first.cy) / size;
  const firstCoverage = first === null ? 0 : first.area / cellArea;
  const lastNonEmptyTime = lastIndex === undefined ? 0 : timeOf(lastIndex);
  const nextAfterLastTime =
    lastIndex === undefined ? 1 : lastIndex + 1 < framesCount ? timeOf(lastIndex + 1) : 1;

  const arc = fitArcGuess(targets, size);
  const comet = fitCometGuess(frames, targets, size, ramp, alphaThreshold);
  let structure: TrainedEffectStructure = 'static';
  if (nonEmpty.length >= 2) {
    const travel = Math.hypot(motionX, motionY);
    if (travel >= 0.22) {
      structure = 'cone';
    } else if (motionY <= -0.08 && Math.abs(motionX) < 0.15) {
      structure = 'plume';
    } else if (comet !== null) {
      structure = 'comet';
    } else {
      // A thin ring is hollow at its widest and already hollow on its first
      // frame; a burst starts solid (core) and fills, even if it breaks up later.
      let widest = nonEmpty[0] as number;
      for (const index of nonEmpty) {
        if ((targets[index] as MaskStats).rms > (targets[widest] as MaskStats).rms) widest = index;
      }
      const hollow = (stats: MaskStats): number =>
        stats.rms > 0.05 ? stats.area / cellArea / (Math.PI * stats.rms * stats.rms) : 2;
      const wideFill = hollow(targets[widest] as MaskStats);
      const firstFill = hollow(first as MaskStats);
      structure = wideFill < 0.85 && firstFill < 1.0 ? 'ring' : 'burst';
    }
  } else if (arc !== null) {
    structure = 'slash';
  }

  return {
    structure,
    frames: framesCount,
    nonEmptyFrames: nonEmpty.length,
    originX,
    originY,
    motionX,
    motionY,
    peakCoverage,
    firstCoverage,
    minRms,
    maxRms,
    lastNonEmptyTime,
    nextAfterLastTime,
    arc,
    comet,
  };
}

/** A starting guess for one motion structure, scored by the loss before fitting. */
export interface TrainedParamCandidate {
  structure: TrainedEffectStructure;
  params: TrainedEffectParams;
}

/**
 * Builds starting parameters for every motion structure the trainer can
 * express (burst, ring, plume, cone, comet, slash, static) from the reference
 * analysis, with the classified structure first. These are educated guesses
 * only: the trainer renders every candidate, keeps the lowest-loss one, and
 * the optimizer refines it, so a misclassified reference still lands on a
 * good starting point.
 */
export function initialParamCandidates(analysis: ReferenceAnalysis): TrainedParamCandidate[] {
  const peak = Math.max(analysis.peakCoverage, 0.005);
  const tailLife = clamp(
    (analysis.lastNonEmptyTime + analysis.nextAfterLastTime) / 2,
    0.2,
    1,
  );
  const base: TrainedEffectParams = {
    count: 12,
    originX: clamp(analysis.originX, 0, 1),
    originY: clamp(analysis.originY, 0, 1),
    aim: 0,
    spread: 1,
    speed: 0.5,
    innerRadius: 0,
    ease: 0.6,
    driftX: 0,
    driftY: 0,
    bend: 0,
    sizeStart: 0.08,
    sizeEnd: 0.03,
    core: 0,
    streak: 0,
    jitter: 0.2,
    stagger: 0,
    life: tailLife,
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
  };

  // Static: a compact blob plus a fading core disc.
  const staticSize = clamp(Math.sqrt(peak / (12 * Math.PI)), 0.02, 0.35);
  const candidateStatic: TrainedParamCandidate = {
    structure: 'static',
    params: {
      ...base,
      count: 12,
      spread: 1,
      speed: 0.05,
      ease: 0,
      sizeStart: staticSize,
      sizeEnd: staticSize,
      core: clamp(Math.sqrt(peak / Math.PI) * 1.35, 0.05, 0.5),
      jitter: 0,
      life: tailLife,
    },
  };

  // Ring: particles hold a radius band around the origin. The ring radius is
  // the widest RMS radius; its thickness follows from the peak coverage
  // spread over 2*pi*r, which in turn gives a particle size and a count that
  // covers the ring.
  const ringRadius = Math.max(analysis.maxRms, 0.03);
  const ringThickness = peak / (2 * Math.PI * ringRadius);
  const ringSize = clamp(ringThickness / 2, 0.015, 0.25);
  const ringCount = clamp(Math.round((Math.PI * ringRadius) / ringSize), 8, 48);
  const ringInner = clamp(analysis.minRms - ringSize, 0, 0.5);
  const candidateRing: TrainedParamCandidate = {
    structure: 'ring',
    params: {
      ...base,
      count: ringCount,
      spread: 1,
      speed: clamp(analysis.maxRms - ringInner, 0.05, 1.3),
      innerRadius: ringInner,
      ease: 0.85,
      sizeStart: ringSize,
      sizeEnd: clamp(ringSize * 0.8, 0.015, 0.2),
      core: 0,
      streak: 0,
      jitter: 0.1,
      life: tailLife,
    },
  };

  // Plume: a rising column from the bottom origin.
  const plumeCount = clamp(Math.round(10 + 14 * peak), 6, 36);
  const plumeSize = clamp(Math.sqrt(peak / (plumeCount * Math.PI)) * 1.2, 0.03, 0.3);
  const candidatePlume: TrainedParamCandidate = {
    structure: 'plume',
    params: {
      ...base,
      count: plumeCount,
      aim: 0.75,
      spread: 0.22,
      speed: clamp(-analysis.motionY + analysis.maxRms, 0.1, 1.2),
      ease: 0.45,
      driftY: -0.05,
      sizeStart: plumeSize,
      sizeEnd: plumeSize * 0.35,
      streak: 0.05,
      jitter: 0.35,
      stagger: 0.45,
      life: tailLife,
    },
  };

  // Cone: a fast streak volley aimed along the centroid's net motion.
  const coneTravel = Math.hypot(analysis.motionX, analysis.motionY);
  const coneTurns = Math.atan2(analysis.motionY, analysis.motionX) / (Math.PI * 2);
  const coneCount = 6;
  const coneSize = clamp(Math.sqrt(peak / (coneCount * Math.PI)), 0.03, 0.3);
  const candidateCone: TrainedParamCandidate = {
    structure: 'cone',
    params: {
      ...base,
      count: coneCount,
      aim: ((coneTurns % 1) + 1) % 1,
      spread: 0.08,
      speed: clamp(coneTravel / 0.85 + 0.1, 0.15, 1.3),
      ease: 0.35,
      sizeStart: coneSize,
      sizeEnd: coneSize * 0.6,
      streak: 0.8,
      jitter: 0.05,
      stagger: 0.1,
      life: tailLife,
    },
  };

  // Burst: an omnidirectional spray that fills the frame and fades out.
  const burstCount = clamp(Math.round(8 + 20 * peak), 4, 40);
  const burstSize = clamp(Math.sqrt(peak / (burstCount * Math.PI)) * 1.15, 0.03, 0.3);
  const candidateBurst: TrainedParamCandidate = {
    structure: 'burst',
    params: {
      ...base,
      count: burstCount,
      spread: 1,
      speed: clamp(analysis.maxRms / 0.7, 0.05, 1.3),
      ease: 0.7,
      sizeStart: burstSize,
      sizeEnd: clamp(burstSize * 0.5, 0.02, 0.25),
      core: clamp(Math.sqrt(analysis.firstCoverage / Math.PI) * 0.8, 0, 0.35),
      streak: 0.15,
      jitter: 0.25,
      life: tailLife,
    },
  };

  // Comet: a directional flame whose head sits on the hottest pixels of the
  // widest frame and whose tail runs away from the head. Like the slash it
  // draws pure geometry, so the emitter stays parked when the guess is
  // missing (tail/flameWidth 0 keeps the comet branch off).
  const comet = analysis.comet;
  const candidateComet: TrainedParamCandidate = {
    structure: 'comet',
    params: {
      ...base,
      ...(comet ?? {}),
      count: 1,
      originX: comet?.originX ?? 0.5,
      originY: comet?.originY ?? 0.5,
      aim: comet?.aim ?? 0,
      speed: 0,
      ease: 0,
      sizeStart: comet?.sizeStart ?? 0.02,
      sizeEnd: comet?.sizeEnd ?? 0.02,
      core: 0,
      streak: 0,
      jitter: 0,
      stagger: 0,
      life: tailLife,
      tail: comet?.tail ?? 0,
      flameWidth: comet?.flameWidth ?? 0,
      flicker: comet?.flicker ?? 0,
    },
  };

  // Slash: a crescent blade swept around a circle fitted through the tips
  // and bulge of the widest frame. The arc branch draws only the blade, so
  // the emitter fields stay neutral (a single parked particle keeps the
  // candidate harmless if the arc guess is missing).
  const arc = analysis.arc;
  const candidateSlash: TrainedParamCandidate = {
    structure: 'slash',
    params: {
      ...base,
      ...(arc ?? {}),
      count: 1,
      originX: 0.5,
      originY: 0.5,
      speed: 0,
      ease: 0,
      sizeStart: 0.02,
      sizeEnd: 0.02,
      core: 0,
      streak: 0,
      jitter: 0,
      stagger: 0,
      life: tailLife,
    },
  };

  const candidates: Record<TrainedEffectStructure, TrainedParamCandidate> = {
    burst: candidateBurst,
    ring: candidateRing,
    plume: candidatePlume,
    cone: candidateCone,
    comet: candidateComet,
    slash: candidateSlash,
    static: candidateStatic,
  };
  const order: TrainedEffectStructure[] = ['burst', 'ring', 'plume', 'cone', 'comet', 'slash', 'static'];
  return [
    candidates[analysis.structure],
    ...order
      .filter((structure) => structure !== analysis.structure)
      .map((structure) => candidates[structure]),
  ];
}
