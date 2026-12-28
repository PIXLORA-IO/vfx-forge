import { formatHexColor, parseHexColor } from 'pixel-snap';
import {
  DEFAULT_SEED,
  MAX_FRAMES,
  MAX_RAMP_COLORS,
  MAX_SIZE,
  MIN_FRAMES,
  MIN_RAMP_COLORS,
  MIN_SIZE,
  resolveCustomEffectOptions,
} from './options';
import { assembleGenerated } from './pipeline';
import { postProcessFrames } from './postprocess';
import { TRAINED_PARAM_SPECS, renderTrainedFrames, roundTrainedParams } from './trained-render';
import type { TrainedEffectParams } from './trained-render';
import { computeMaskStats, evaluateLoss, maskFromAlpha, optimizeTrainedParams } from './train-optimizer';
import type { LossContext, MaskStats, TrainingHistoryEntry } from './train-optimizer';
import {
  analyzeReference,
  initialParamCandidates,
  keyUniformBackground,
  learnRamp,
  splitReferenceFrames,
} from './train-reference';
import type {
  TrainedEffectLayout,
  TrainedEffectReference,
  TrainedEffectStructure,
  TrainedParamCandidate,
} from './train-reference';
import type {
  EffectOptions,
  GeneratedEffect,
  PixelGrid,
  RGBA,
  ResolvedEffectOptions,
} from '../types';

export type { TrainedEffectParams } from './trained-render';
export type { TrainingHistoryEntry } from './train-optimizer';
export type { TrainedEffectLayout, TrainedEffectReference, TrainedEffectStructure } from './train-reference';

export const MIN_TRAIN_EPOCHS = 1;
export const MAX_TRAIN_EPOCHS = 32;
export const DEFAULT_TRAIN_EPOCHS = 8;
export const DEFAULT_TRAIN_COLORS = 8;
export const DEFAULT_TRAIN_NAME = 'trained';
/** Alpha cutoff that separates opaque reference pixels from transparent ones. */
export const TRAIN_ALPHA_THRESHOLD = 128;
/** Format version written into every trained model. */
export const TRAINED_MODEL_VERSION = 3;

const MAX_TRAIN_NAME_LENGTH = 48;
const TRAIN_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const STRUCTURES: readonly TrainedEffectStructure[] = ['burst', 'ring', 'plume', 'cone', 'comet', 'slash', 'static'];
const LAYOUTS: readonly TrainedEffectLayout[] = ['single', 'strip', 'grid', 'gutters', 'trimmed', 'explicit'];

/** Options for `trainEffectFromImage`. */
export interface TrainingOptions {
  /** Lowercase slug for the trained effect (a-z, 0-9, single hyphens, at most 48 characters). Defaults to "trained". */
  name?: string;
  /** Explicit square reference cell edge in pixels (sprite-sheet grid). */
  frameSize?: number;
  /** Number of reference frames to read (1-64). Also a layout hint for strips and grids. */
  frames?: number;
  /** Reference sheet grid columns (layout hint). */
  columns?: number;
  /** Reference sheet grid rows (layout hint). */
  rows?: number;
  /** Optimization epochs (1-32). Defaults to 8. */
  epochs?: number;
  /** Maximum number of colors in the learned hot-to-cool ramp (2-64). Defaults to 8. */
  colors?: number;
  /** Alpha cutoff (0-255) that separates opaque reference pixels from transparent ones. Defaults to 128. */
  alphaThreshold?: number;
  /** Seed used while fitting; generating with the same seed reproduces the fitted frames. Defaults to 1. */
  seed?: number;
  /** Key out a uniform opaque background detected from the image border before training. Defaults to true. */
  keyBackground?: boolean;
}

export interface TrainedModelTraining {
  epochs: number;
  seed: number;
  colors: number;
  alphaThreshold: number;
  /** Background color keyed out of the reference as #rrggbb, or null when no key was applied. */
  backgroundKey: string | null;
  /** Loss of the initial guess (history epoch 0). */
  initialLoss: number;
  /** Loss of the final parameters (the last history entry). */
  finalLoss: number;
  /** Fit score 1 / (1 + finalLoss) in (0, 1]; 1 is a pixel-perfect fit. */
  score: number;
  /** Loss after the initial guess (epoch 0) and after every optimizer epoch. */
  history: TrainingHistoryEntry[];
  reference: TrainedEffectReference;
}

/**
 * A self-trained procedural effect, produced by `trainEffectFromImage` from a
 * reference image. Plain JSON: save the model as `training.json` and reload it
 * with `validateTrainedEffectModel` to regenerate the effect with any vfx-forge
 * option (size, frames, seed, palette, scale, outline, GIF, ...).
 */
export interface TrainedEffectModel {
  /** Model format version (currently 3). */
  version: 3;
  name: string;
  /** Default square canvas edge in pixels (8-128), taken from the reference cell size. */
  size: number;
  /** Default frame count (1-64), taken from the reference layout. */
  frames: number;
  structure: TrainedEffectStructure;
  /** Learned hot-to-cool ramp as lowercase #rrggbb hex colors (2-64 entries). */
  ramp: string[];
  params: TrainedEffectParams;
  training: TrainedModelTraining;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertSlug(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.length > MAX_TRAIN_NAME_LENGTH ||
    !TRAIN_NAME_PATTERN.test(value)
  ) {
    throw new RangeError(
      `Trained effect name must be a lowercase slug (a-z, 0-9, single hyphens, at most ${MAX_TRAIN_NAME_LENGTH} characters) (received ${String(value)}).`,
    );
  }
  return value;
}

function assertTrainingInteger(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer between ${min} and ${max} (received ${String(value)}).`);
  }
  return value;
}

function assertTrainingMinInteger(value: unknown, label: string, min: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new RangeError(`${label} must be an integer >= ${min} (received ${String(value)}).`);
  }
  return value;
}

interface NormalizedTrainingOptions {
  name: string;
  frameSize?: number;
  frames?: number;
  columns?: number;
  rows?: number;
  epochs: number;
  colors: number;
  alphaThreshold: number;
  seed: number;
  keyBackground: boolean;
}

function normalizeTrainingOptions(options: TrainingOptions): NormalizedTrainingOptions {
  if (!isPlainObject(options)) {
    throw new TypeError('Training options must be an object.');
  }
  const typed: TrainingOptions = options;
  const keyBackground = typed.keyBackground;
  if (keyBackground !== undefined && typeof keyBackground !== 'boolean') {
    throw new TypeError(`keyBackground must be a boolean (received ${String(keyBackground)}).`);
  }
  const normalized: NormalizedTrainingOptions = {
    name: options.name === undefined ? DEFAULT_TRAIN_NAME : assertSlug(options.name),
    epochs:
      options.epochs === undefined
        ? DEFAULT_TRAIN_EPOCHS
        : assertTrainingInteger(options.epochs, 'epochs', MIN_TRAIN_EPOCHS, MAX_TRAIN_EPOCHS),
    colors:
      options.colors === undefined
        ? DEFAULT_TRAIN_COLORS
        : assertTrainingInteger(options.colors, 'colors', MIN_RAMP_COLORS, MAX_RAMP_COLORS),
    alphaThreshold:
      options.alphaThreshold === undefined
        ? TRAIN_ALPHA_THRESHOLD
        : assertTrainingInteger(options.alphaThreshold, 'alphaThreshold', 0, 255),
    seed:
      options.seed === undefined
        ? DEFAULT_SEED
        : assertTrainingInteger(options.seed, 'seed', 0, 0xffffffff),
    keyBackground: keyBackground ?? true,
  };
  if (options.frameSize !== undefined) {
    normalized.frameSize = assertTrainingMinInteger(options.frameSize, 'frameSize', 2);
  }
  if (options.frames !== undefined) {
    normalized.frames = assertTrainingInteger(options.frames, 'frames', MIN_FRAMES, MAX_FRAMES);
  }
  if (options.columns !== undefined) {
    normalized.columns = assertTrainingMinInteger(options.columns, 'columns', 1);
  }
  if (options.rows !== undefined) {
    normalized.rows = assertTrainingMinInteger(options.rows, 'rows', 1);
  }
  return normalized;
}

function assertReferenceImage(image: unknown, label: string): PixelGrid {
  const candidate = image as Partial<PixelGrid> | null | undefined;
  if (
    candidate === null ||
    typeof candidate !== 'object' ||
    typeof candidate.width !== 'number' ||
    typeof candidate.height !== 'number' ||
    !Number.isInteger(candidate.width) ||
    !Number.isInteger(candidate.height) ||
    candidate.width < 1 ||
    candidate.height < 1 ||
    !(candidate.data instanceof Uint8ClampedArray) ||
    candidate.data.length !== candidate.width * candidate.height * 4
  ) {
    throw new TypeError(
      `${label} must be a PixelGrid with integer width/height and a Uint8ClampedArray data buffer of width * height * 4 bytes.`,
    );
  }
  return image as PixelGrid;
}

function countOpaqueAt(image: PixelGrid, alphaThreshold: number): number {
  let count = 0;
  const data = image.data;
  for (let offset = 3; offset < data.length; offset += 4) {
    if ((data[offset] ?? 0) >= alphaThreshold) count += 1;
  }
  return count;
}

function rampColorsFromHex(ramp: readonly string[]): RGBA[] {
  return ramp.map((hex) => {
    const { r, g, b } = parseHexColor(hex);
    return { r, g, b, a: 255 };
  });
}

function freezeModel(model: TrainedEffectModel): TrainedEffectModel {
  const history = Object.freeze(model.training.history.map((entry) => Object.freeze({ ...entry })));
  const training: TrainedModelTraining = Object.freeze({
    ...model.training,
    history: history as TrainingHistoryEntry[],
    reference: Object.freeze({ ...model.training.reference }),
  });
  return Object.freeze({
    ...model,
    ramp: Object.freeze([...model.ramp]) as string[],
    params: Object.freeze({ ...model.params }),
    training,
  }) as TrainedEffectModel;
}

/**
 * Self-trains a procedural effect from a reference image.
 *
 * Unless the image already has transparency, a uniform opaque background
 * (detected from the border ring) is keyed out first. The image is cut into
 * square frames (explicit `frameSize` / `frames` / `columns` / `rows` hints
 * win; otherwise transparent-gutter grids, strips, and single square frames
 * are inferred), the color ramp is learned from the opaque pixels (hot to
 * cool), and a deterministic coordinate-descent loop fits the effect
 * parameters over `epochs` epochs to minimize a shape loss (mask IoU,
 * coverage, centroid, radial histogram, RMS radius). The effect is either a
 * particle emitter (burst, ring, plume, cone, static) or a crescent slash
 * blade swept around a fitted arc. Everything is offline and deterministic:
 * the same image and options always produce the same model.
 */
export function trainEffectFromImage(
  image: PixelGrid,
  options: TrainingOptions = {},
): TrainedEffectModel {
  const source = assertReferenceImage(image, 'Reference image');
  const opts = normalizeTrainingOptions(options);
  if (countOpaqueAt(source, opts.alphaThreshold) === 0) {
    throw new RangeError(`Reference image has no opaque pixels at alpha >= ${opts.alphaThreshold}.`);
  }
  const keyed = opts.keyBackground
    ? keyUniformBackground(source, opts.alphaThreshold)
    : { image: source, backgroundKey: null };

  const split = splitReferenceFrames(keyed.image, {
    frameSize: opts.frameSize,
    frames: opts.frames,
    columns: opts.columns,
    rows: opts.rows,
    alphaThreshold: opts.alphaThreshold,
  });
  const size = (split.frames[0] as PixelGrid).width;
  const frames = split.frames.length;
  const ramp = learnRamp(split.frames, opts.colors, opts.alphaThreshold);
  const rampColors = rampColorsFromHex(ramp);
  const targets: MaskStats[] = split.frames.map((frame) =>
    computeMaskStats(maskFromAlpha(frame, opts.alphaThreshold), size, size),
  );
  const analysis = analyzeReference(targets, size, split.frames, ramp, opts.alphaThreshold);
  const context: LossContext = { size, frames, seed: opts.seed, ramp: rampColors, targets };
  // Multi-start: score every structure's starting guess and refine the best.
  const candidates = initialParamCandidates(analysis);
  let best = candidates[0] as TrainedParamCandidate;
  let bestLoss = evaluateLoss(roundTrainedParams(best.params), context);
  for (let index = 1; index < candidates.length; index += 1) {
    const candidate = candidates[index] as TrainedParamCandidate;
    const loss = evaluateLoss(roundTrainedParams(candidate.params), context);
    if (loss < bestLoss) {
      bestLoss = loss;
      best = candidate;
    }
  }
  const fitted = optimizeTrainedParams(best.params, context, opts.epochs);
  const initialLoss = (fitted.history[0] as TrainingHistoryEntry).loss;
  const finalLoss = fitted.loss;

  return freezeModel({
    version: TRAINED_MODEL_VERSION,
    name: opts.name,
    size,
    frames,
    structure: best.structure,
    ramp,
    params: fitted.params,
    training: {
      epochs: opts.epochs,
      seed: opts.seed,
      colors: opts.colors,
      alphaThreshold: opts.alphaThreshold,
      backgroundKey: keyed.backgroundKey,
      initialLoss,
      finalLoss,
      score: 1 / (1 + finalLoss),
      history: fitted.history,
      reference: split.reference,
    },
  });
}

function assertModelInteger(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`Trained model ${label} must be an integer between ${min} and ${max} (received ${String(value)}).`);
  }
  return value;
}

function assertModelCount(value: unknown, label: string, min = 1): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
    throw new RangeError(`Trained model ${label} must be an integer >= ${min} (received ${String(value)}).`);
  }
  return value;
}

function assertModelNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`Trained model ${label} must be a finite number (received ${String(value)}).`);
  }
  return value;
}

function assertModelLoss(value: unknown, label: string): number {
  const loss = assertModelNumber(value, label);
  if (loss < 0) {
    throw new RangeError(`Trained model ${label} must be >= 0 (received ${loss}).`);
  }
  return loss;
}

function validateModelRamp(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new TypeError('Trained model ramp must be an array of hex colors.');
  }
  if (value.length < MIN_RAMP_COLORS || value.length > MAX_RAMP_COLORS) {
    throw new RangeError(
      `Trained model ramp must contain between ${MIN_RAMP_COLORS} and ${MAX_RAMP_COLORS} colors (received ${value.length}).`,
    );
  }
  return value.map((entry, index) => {
    if (typeof entry !== 'string') {
      throw new TypeError(
        `Trained model ramp color ${index + 1} must be a hex color string (received ${typeof entry}).`,
      );
    }
    try {
      return formatHexColor(parseHexColor(entry));
    } catch {
      throw new Error(
        `Trained model ramp color ${index + 1} must be a hex color like #ff004d (received "${entry}").`,
      );
    }
  });
}

function validateModelParams(value: unknown): TrainedEffectParams {
  if (!isPlainObject(value)) {
    throw new TypeError('Trained model params must be an object.');
  }
  const params = {} as TrainedEffectParams;
  for (const spec of TRAINED_PARAM_SPECS) {
    const raw = value[spec.key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new RangeError(
        `Trained model param "${spec.key}" must be a finite number (received ${String(raw)}).`,
      );
    }
    if (raw < spec.min || raw > spec.max) {
      throw new RangeError(
        `Trained model param "${spec.key}" must be between ${spec.min} and ${spec.max} (received ${raw}).`,
      );
    }
    if (spec.integer && !Number.isInteger(raw)) {
      throw new RangeError(`Trained model param "${spec.key}" must be an integer (received ${raw}).`);
    }
    params[spec.key] = spec.integer ? raw : Math.round(raw * 10000) / 10000;
  }
  return params;
}

function validateModelReference(value: unknown, frames: number): TrainedEffectReference {
  if (!isPlainObject(value)) {
    throw new TypeError('Trained model training.reference must be an object.');
  }
  const referenceFrames = assertModelInteger(
    value.frames,
    'training.reference.frames',
    MIN_FRAMES,
    MAX_FRAMES,
  );
  if (referenceFrames !== frames) {
    throw new RangeError(
      `Trained model training.reference.frames (${referenceFrames}) must match frames (${frames}).`,
    );
  }
  const layout = value.layout;
  if (typeof layout !== 'string' || !(LAYOUTS as readonly string[]).includes(layout)) {
    throw new RangeError(
      `Trained model training.reference.layout must be one of: ${LAYOUTS.join(', ')} (received ${String(layout)}).`,
    );
  }
  return {
    width: assertModelCount(value.width, 'training.reference.width'),
    height: assertModelCount(value.height, 'training.reference.height'),
    frames: referenceFrames,
    columns: assertModelCount(value.columns, 'training.reference.columns'),
    rows: assertModelCount(value.rows, 'training.reference.rows'),
    cellSize: assertModelCount(value.cellSize, 'training.reference.cellSize'),
    layout: layout as TrainedEffectLayout,
  };
}

function validateModelBackgroundKey(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new TypeError(
      `Trained model training.backgroundKey must be a hex color string or null (received ${String(value)}).`,
    );
  }
  try {
    return formatHexColor(parseHexColor(value));
  } catch {
    throw new Error(
      `Trained model training.backgroundKey must be a hex color like #010101 (received "${value}").`,
    );
  }
}

function validateModelTraining(value: unknown, frames: number): TrainedModelTraining {
  if (!isPlainObject(value)) {
    throw new TypeError('Trained model training must be an object.');
  }
  const score = assertModelNumber(value.score, 'training.score');
  if (score < 0 || score > 1) {
    throw new RangeError(`Trained model training.score must be between 0 and 1 (received ${score}).`);
  }
  if (!Array.isArray(value.history) || value.history.length === 0) {
    throw new TypeError('Trained model training.history must be a non-empty array of {epoch, loss} entries.');
  }
  const history: TrainingHistoryEntry[] = value.history.map((entry, index) => {
    if (!isPlainObject(entry)) {
      throw new TypeError(
        `Trained model training.history[${index}] must be an object with epoch and loss.`,
      );
    }
    return {
      epoch: assertModelInteger(entry.epoch, `training.history[${index}].epoch`, 0, MAX_TRAIN_EPOCHS),
      loss: assertModelLoss(entry.loss, `training.history[${index}].loss`),
    };
  });
  return {
    epochs: assertModelInteger(value.epochs, 'training.epochs', MIN_TRAIN_EPOCHS, MAX_TRAIN_EPOCHS),
    seed: assertModelInteger(value.seed, 'training.seed', 0, 0xffffffff),
    colors: assertModelInteger(value.colors, 'training.colors', MIN_RAMP_COLORS, MAX_RAMP_COLORS),
    alphaThreshold: assertModelInteger(value.alphaThreshold, 'training.alphaThreshold', 0, 255),
    backgroundKey: validateModelBackgroundKey(value.backgroundKey),
    initialLoss: assertModelLoss(value.initialLoss, 'training.initialLoss'),
    finalLoss: assertModelLoss(value.finalLoss, 'training.finalLoss'),
    score,
    history,
    reference: validateModelReference(value.reference, frames),
  };
}

/**
 * Validates a trained model (for example parsed from a saved
 * `training.json`) and returns a frozen, normalized copy. Ramp colors are
 * lowercased, parameters are checked against the render bounds, and
 * `version` must be 3.
 */
export function validateTrainedEffectModel(input: unknown): TrainedEffectModel {
  if (!isPlainObject(input)) {
    throw new TypeError('Trained model must be an object.');
  }
  if (input.version !== TRAINED_MODEL_VERSION) {
    throw new RangeError(
      `Unsupported trained model version ${String(input.version)} (expected ${TRAINED_MODEL_VERSION}).`,
    );
  }
  const name = assertSlug(input.name);
  const size = assertModelInteger(input.size, 'size', MIN_SIZE, MAX_SIZE);
  const frames = assertModelInteger(input.frames, 'frames', MIN_FRAMES, MAX_FRAMES);
  if (typeof input.structure !== 'string' || !(STRUCTURES as readonly string[]).includes(input.structure)) {
    throw new RangeError(
      `Trained model structure must be one of: ${STRUCTURES.join(', ')} (received ${String(input.structure)}).`,
    );
  }
  return freezeModel({
    version: TRAINED_MODEL_VERSION,
    name,
    size,
    frames,
    structure: input.structure as TrainedEffectStructure,
    ramp: validateModelRamp(input.ramp),
    params: validateModelParams(input.params),
    training: validateModelTraining(input.training, frames),
  });
}

interface ResolvedTrained {
  resolved: ResolvedEffectOptions<string>;
  model: TrainedEffectModel;
}

function resolveTrained(model: TrainedEffectModel, options: EffectOptions): ResolvedTrained {
  const validated = validateTrainedEffectModel(model);
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object.');
  }
  const merged: EffectOptions = { ...options, size: options.size ?? validated.size };
  return {
    resolved: resolveCustomEffectOptions(validated.name, validated.frames, merged),
    model: validated,
  };
}

function renderTrainedRaw(model: TrainedEffectModel, resolved: ResolvedEffectOptions<string>): PixelGrid[] {
  const ramp = resolved.ramp ?? rampColorsFromHex(model.ramp);
  return renderTrainedFrames(model.params, {
    size: resolved.size,
    frames: resolved.frames,
    seed: resolved.seed,
    ramp,
  });
}

/**
 * Renders raw frames of a trained model without palette locking, upscaling,
 * or packing — the trained counterpart of `renderCustomEffect` and
 * `renderEffect`. Uses the learned ramp unless `options.ramp` overrides it,
 * and defaults `size` to the model's working size.
 */
export function renderTrainedEffect(
  model: TrainedEffectModel,
  options: EffectOptions = {},
): PixelGrid[] {
  const { resolved, model: validated } = resolveTrained(model, options);
  return postProcessFrames(renderTrainedRaw(validated, resolved), resolved);
}

/**
 * Runs a trained model through the full vfx-forge pipeline: option
 * resolution (defaults: model size and frame count, learned ramp), seeded
 * rendering, post-processing (outline, flips, custom ramp), palette locking,
 * optional upscale, packing, branded metadata, diagnostics, and the manifest.
 */
export function generateTrainedEffect(
  model: TrainedEffectModel,
  options: EffectOptions = {},
): GeneratedEffect<string> {
  const { resolved, model: validated } = resolveTrained(model, options);
  const rawFrames = postProcessFrames(renderTrainedRaw(validated, resolved), resolved);
  return assembleGenerated(resolved, rawFrames);
}
