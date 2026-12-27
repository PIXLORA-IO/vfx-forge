export * from './types';
export { VERSION } from './version';

export {
  DEFAULT_FPS,
  DEFAULT_SEED,
  DEFAULT_SIZE,
  EFFECT_DESCRIPTORS,
  MAX_COLORS,
  MAX_FRAMES,
  MAX_RAMP_COLORS,
  MAX_SIZE,
  MAX_STRIKES,
  MIN_FRAMES,
  MIN_RAMP_COLORS,
  MIN_SIZE,
  defaultFramesFor,
  isEffectName,
  listEffects,
  parseRampColors,
  resolveEffectOptions,
  settingsFromResolved,
} from './core/options';

export { createRng, hash2, mixSeed } from './core/rng';
export type { Rng } from './core/rng';

export { clamp, easeOutCubic, lerp, smoothstep } from './core/math';

export {
  countOpaque,
  createCanvas,
  drawCircle,
  drawLine,
  fillPolygon,
  fillRect,
  linePixels,
  pointInPolygon,
  setPixel,
} from './core/draw';
export type { Point } from './core/draw';

export { dither, frameTime } from './core/effects/util';
export type { RenderContext } from './core/effects/util';

export {
  ARCANE_RAMP,
  BLOOD_RAMP,
  ENERGY_RAMP,
  FIRE_RAMP,
  GHOST_RAMP,
  GOLD_RAMP,
  HEAL_RAMP,
  HOLY_RAMP,
  ICE_RAMP,
  LAVA_RAMP,
  PLASMA_RAMP,
  POISON_RAMP,
  ROCK_RAMP,
  SHADOW_RAMP,
  SLASH_RAMP,
  SMOKE_RAMP,
  THEME_RAMPS,
  WATER_RAMP,
  WIND_RAMP,
  resampleRamp,
  resolveRamp,
} from './core/ramps';

export { flipHorizontal, flipVertical } from './core/postprocess';

export { EFFECT_FORMS, EFFECT_THEMES } from './core/themed';
export type { EffectFormDescriptor, EffectThemeDescriptor } from './core/themed';

export { generateEffect, renderEffect } from './core/pipeline';
export {
  DEFAULT_CUSTOM_FRAMES,
  defineEffect,
  generateCustomEffect,
  renderCustomEffect,
} from './core/custom';
export type { CustomEffectDefinition } from './core/custom';
export {
  DEFAULT_TRAIN_COLORS,
  DEFAULT_TRAIN_EPOCHS,
  DEFAULT_TRAIN_NAME,
  MAX_TRAIN_EPOCHS,
  MIN_TRAIN_EPOCHS,
  TRAINED_MODEL_VERSION,
  TRAIN_ALPHA_THRESHOLD,
  generateTrainedEffect,
  renderTrainedEffect,
  trainEffectFromImage,
  validateTrainedEffectModel,
} from './core/train';
export type {
  TrainedEffectLayout,
  TrainedEffectModel,
  TrainedEffectParams,
  TrainedEffectReference,
  TrainedEffectStructure,
  TrainedModelTraining,
  TrainingHistoryEntry,
  TrainingOptions,
} from './core/train';
export { writeEffectOutput } from './io/output';
export type { WriteEffectOptions, WrittenEffect } from './io/output';
export { encodeGif } from './io/gif';
export type { GifEncodeOptions } from './io/gif';

export { readPngFile, writePngFile } from 'pixel-snap';
