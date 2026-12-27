import {
  TRAINED_PARAM_SPECS,
  normalizeParamValue,
  renderTrainedFrames,
  roundTrainedParams,
} from './trained-render';
import type { TrainedEffectParams } from './trained-render';
import type { PixelGrid, RGBA } from '../types';

/** Number of radial histogram bins used by the loss. */
export const RADIAL_BINS = 8;
/** Bin width as a canvas fraction; the last bin also catches everything further out. */
export const RADIAL_BIN_WIDTH = 0.075;

/** Loss weights for one frame; the weighted sum is the frame's loss. */
export const LOSS_WEIGHTS = Object.freeze({
  /** 1 - mask IoU: pixel-level shape agreement (dominant term). */
  mask: 1,
  /** |coverage difference| as a canvas fraction. */
  coverage: 0.5,
  /** Distance between centroids as a canvas fraction. */
  centroid: 0.6,
  /** Half the L1 distance between normalized radial histograms. */
  radial: 0.4,
  /** |RMS radius difference| over a 0.5 canvas-fraction scale. */
  rms: 0.3,
});

/** Epoch step multiplier: each epoch explores finer edits. */
export const EPOCH_STEP_DECAY = 0.72;
/** Never shrink an epoch's step below this fraction of the base step. */
export const EPOCH_STEP_FLOOR = 0.15;
/** Greedy moves allowed per parameter per epoch, in the improving direction. */
export const MAX_LINE_MOVES = 3;
/** Minimum loss improvement for a move to be accepted. */
const MIN_LOSS_IMPROVEMENT = 1e-9;

export interface TrainingHistoryEntry {
  /** 0 is the initial guess before any optimization; 1.. are optimizer epochs. */
  epoch: number;
  loss: number;
}

/**
 * Shape statistics for one frame's binary mask, shared by the reference
 * targets and the rendered candidates so both sides are measured identically.
 */
export interface MaskStats {
  mask: Uint8Array;
  /** Opaque pixel count. */
  area: number;
  /** Centroid in pixels; canvas center when the mask is empty. */
  cx: number;
  cy: number;
  /** Root-mean-square radius around the centroid as a canvas fraction. */
  rms: number;
  /** Normalized radial histogram around the centroid (RADIAL_BINS bins, sums to 1 when non-empty). */
  radial: Float64Array;
}

/** Binarizes a frame: alpha >= threshold becomes opaque. */
export function maskFromAlpha(image: PixelGrid, alphaThreshold = 128): Uint8Array {
  const mask = new Uint8Array(image.width * image.height);
  const data = image.data;
  for (let index = 0, offset = 3; index < mask.length; index += 1, offset += 4) {
    if ((data[offset] ?? 0) >= alphaThreshold) mask[index] = 1;
  }
  return mask;
}

/** Computes area, centroid, RMS radius, and radial histogram for one mask. */
export function computeMaskStats(mask: Uint8Array, width: number, height: number): MaskStats {
  const radial = new Float64Array(RADIAL_BINS);
  let area = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (mask[row + x] === 1) {
        area += 1;
        sumX += x + 0.5;
        sumY += y + 0.5;
      }
    }
  }
  if (area === 0) {
    return { mask, area: 0, cx: width / 2, cy: height / 2, rms: 0, radial };
  }

  const cx = sumX / area;
  const cy = sumY / area;
  let sumSquared = 0;
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (mask[row + x] !== 1) continue;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const distance = Math.hypot(dx, dy);
      sumSquared += distance * distance;
      const bin = Math.min(RADIAL_BINS - 1, Math.floor(distance / width / RADIAL_BIN_WIDTH));
      radial[bin] = (radial[bin] ?? 0) + 1;
    }
  }
  for (let bin = 0; bin < RADIAL_BINS; bin += 1) {
    radial[bin] = (radial[bin] ?? 0) / area;
  }
  return {
    mask,
    area,
    cx,
    cy,
    rms: Math.sqrt(sumSquared / area) / width,
    radial,
  };
}

/**
 * Loss for one frame, comparing rendered stats against the reference target.
 * Zero is a pixel-perfect match; typical values for a loose fit sit below 1.5.
 */
export function frameLoss(
  target: MaskStats,
  rendered: MaskStats,
  width: number,
  height: number,
): number {
  let intersection = 0;
  let union = 0;
  const targetMask = target.mask;
  const renderedMask = rendered.mask;
  for (let index = 0; index < targetMask.length; index += 1) {
    const a = targetMask[index] === 1;
    const b = renderedMask[index] === 1;
    if (a && b) intersection += 1;
    if (a || b) union += 1;
  }
  const iou = union === 0 ? 1 : intersection / union;
  const maskLoss = 1 - iou;
  const coverageDiff = Math.abs(target.area - rendered.area) / (width * height);
  const centroidDiff = Math.hypot((target.cx - rendered.cx) / width, (target.cy - rendered.cy) / height);
  let radialDiff = 0;
  for (let bin = 0; bin < RADIAL_BINS; bin += 1) {
    radialDiff += Math.abs((target.radial[bin] ?? 0) - (rendered.radial[bin] ?? 0));
  }
  radialDiff *= 0.5;
  const rmsDiff = Math.min(1, Math.abs(target.rms - rendered.rms) / 0.5);
  const weights = LOSS_WEIGHTS;
  return (
    weights.mask * maskLoss +
    weights.coverage * coverageDiff +
    weights.centroid * centroidDiff +
    weights.radial * radialDiff +
    weights.rms * rmsDiff
  );
}

export interface LossContext {
  size: number;
  frames: number;
  seed: number;
  ramp: readonly RGBA[];
  /** Reference target stats, one per frame, in playback order. */
  targets: readonly MaskStats[];
}

/** Renders the candidate frames and returns the mean per-frame loss. */
export function evaluateLoss(params: TrainedEffectParams, ctx: LossContext): number {
  const frames = renderTrainedFrames(params, {
    size: ctx.size,
    frames: ctx.frames,
    seed: ctx.seed,
    ramp: ctx.ramp,
  });
  let total = 0;
  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index] as PixelGrid;
    const target = ctx.targets[index] as MaskStats;
    const rendered = computeMaskStats(maskFromAlpha(frame, 128), ctx.size, ctx.size);
    total += frameLoss(target, rendered, ctx.size, ctx.size);
  }
  return frames.length === 0 ? 0 : total / frames.length;
}

export interface OptimizeResult {
  params: TrainedEffectParams;
  loss: number;
  history: TrainingHistoryEntry[];
}

function candidateStep(spec: (typeof TRAINED_PARAM_SPECS)[number], factor: number): number {
  if (spec.integer) return Math.max(1, Math.round(spec.step * factor));
  return spec.step * factor;
}

/**
 * Deterministic coordinate-descent training loop. Each epoch walks every
 * parameter once, trying a step down and a step up (clamped or wrapped into
 * range) and greedily extending in the improving direction, while the step
 * size decays across epochs. Parameters are rounded to 4 decimals at the end
 * of every epoch and the reported loss is always measured on those rounded
 * values, so `history[history.length - 1].loss === loss` and regenerating
 * from the returned params reproduces the exact training frames.
 */
export function optimizeTrainedParams(
  initial: TrainedEffectParams,
  ctx: LossContext,
  epochs: number,
): OptimizeResult {
  let params = roundTrainedParams(initial);
  let current = evaluateLoss(params, ctx);
  const history: TrainingHistoryEntry[] = [{ epoch: 0, loss: current }];

  for (let epoch = 1; epoch <= epochs; epoch += 1) {
    const factor = Math.max(EPOCH_STEP_FLOOR, Math.pow(EPOCH_STEP_DECAY, epoch - 1));
    for (const spec of TRAINED_PARAM_SPECS) {
      const step = candidateStep(spec, factor);
      let direction = 0;
      for (let move = 0; move < MAX_LINE_MOVES; move += 1) {
        const base = params[spec.key];
        const trials: Array<{ value: number; direction: number }> = [];
        if (direction <= 0) {
          trials.push({ value: normalizeParamValue(spec, base - step), direction: -1 });
        }
        if (direction >= 0) {
          trials.push({ value: normalizeParamValue(spec, base + step), direction: 1 });
        }
        let bestValue = base;
        let bestLoss = current;
        let bestDirection = 0;
        for (const trial of trials) {
          if (trial.value === base) continue;
          const candidate = { ...params, [spec.key]: trial.value };
          const loss = evaluateLoss(candidate, ctx);
          if (loss < bestLoss - MIN_LOSS_IMPROVEMENT) {
            bestLoss = loss;
            bestValue = trial.value;
            bestDirection = trial.direction;
          }
        }
        if (bestDirection === 0) break;
        params = { ...params, [spec.key]: bestValue };
        current = bestLoss;
        direction = bestDirection;
      }
    }
    params = roundTrainedParams(params);
    current = evaluateLoss(params, ctx);
    history.push({ epoch, loss: current });
  }

  return { params: Object.freeze(params), loss: current, history };
}
