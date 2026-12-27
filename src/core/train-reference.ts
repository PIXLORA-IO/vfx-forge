import { formatHexColor, medianCut, parseHexColor } from 'pixel-snap';
import { createCanvas } from './draw';
import { clamp } from './math';
import { MAX_FRAMES, MAX_SIZE, MIN_SIZE } from './options';
import type { MaskStats } from './train-optimizer';
import type { TrainedEffectParams } from './trained-render';
import type { PixelGrid, RGB } from '../types';

/** How the reference frames were cut out of the source image. */
export type TrainedEffectLayout = 'single' | 'strip' | 'grid' | 'gutters' | 'explicit';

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
export type TrainedEffectStructure = 'burst' | 'ring' | 'plume' | 'cone' | 'static';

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

/**
 * Cuts a reference image into square frames at the shared working size
 * (clamped to 8-128). Explicit hints win; otherwise gutters, strips, and
 * square images are inferred conservatively and anything ambiguous is an
 * error that asks for hints.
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
    const frames = gutters.boxes.map((box) => {
      const canvas = createCanvas(commonSide, commonSide);
      const crop = cropRegion(image, box.x, box.y, box.width, box.height);
      blit(crop, canvas, Math.floor((commonSide - box.width) / 2), Math.floor((commonSide - box.height) / 2));
      return commonSide === baseSize ? canvas : resampleNearestSquare(canvas, baseSize);
    });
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
}

/** Measures the reference masks over time and guesses the effect's motion family. */
export function analyzeReference(targets: readonly MaskStats[], size: number): ReferenceAnalysis {
  const frames = targets.length;
  const cellArea = size * size;
  const nonEmpty: number[] = [];
  for (let index = 0; index < frames; index += 1) {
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
  const timeOf = (index: number): number => (frames <= 1 ? 0.5 : index / (frames - 1));

  const originX = first === null ? 0.5 : first.cx / size;
  const originY = first === null ? 0.5 : first.cy / size;
  const motionX = first === null || last === null ? 0 : (last.cx - first.cx) / size;
  const motionY = first === null || last === null ? 0 : (last.cy - first.cy) / size;
  const firstCoverage = first === null ? 0 : first.area / cellArea;
  const lastNonEmptyTime = lastIndex === undefined ? 0 : timeOf(lastIndex);
  const nextAfterLastTime =
    lastIndex === undefined ? 1 : lastIndex + 1 < frames ? timeOf(lastIndex + 1) : 1;

  let structure: TrainedEffectStructure = 'static';
  if (nonEmpty.length >= 2) {
    const travel = Math.hypot(motionX, motionY);
    if (travel >= 0.22) {
      structure = 'cone';
    } else if (motionY <= -0.08 && Math.abs(motionX) < 0.15) {
      structure = 'plume';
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
  }

  return {
    structure,
    frames,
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
  };
}

/** A starting guess for one motion structure, scored by the loss before fitting. */
export interface TrainedParamCandidate {
  structure: TrainedEffectStructure;
  params: TrainedEffectParams;
}

/**
 * Builds starting parameters for every motion structure the emitter can
 * express (static, ring, plume, cone, burst) from the reference analysis,
 * with the classified structure first. These are educated guesses only: the
 * trainer renders every candidate, keeps the lowest-loss one, and the
 * optimizer refines it, so a misclassified reference still lands on a good
 * starting point.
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

  const candidates: Record<TrainedEffectStructure, TrainedParamCandidate> = {
    burst: candidateBurst,
    ring: candidateRing,
    plume: candidatePlume,
    cone: candidateCone,
    static: candidateStatic,
  };
  const order: TrainedEffectStructure[] = ['burst', 'ring', 'plume', 'cone', 'static'];
  return [
    candidates[analysis.structure],
    ...order
      .filter((structure) => structure !== analysis.structure)
      .map((structure) => candidates[structure]),
  ];
}
