import { METADATA_FORMATS, formatHexColor, isMetadataFormat, loadPalette, parseHexColor } from 'pixel-snap';
import {
  BASE_EFFECT_NAMES,
  EFFECT_NAMES,
  FACING_DIRECTIONS,
  SHOCKWAVE_SHAPES,
  SLASH_DIRECTIONS,
  type BaseEffectName,
  type EffectDescriptor,
  type EffectName,
  type EffectOptions,
  type ManifestSettings,
  type Palette,
  type RGBA,
  type ResolvedEffectOptions,
  type ThemedEffectName,
} from '../types';
import { EFFECT_FORMS, EFFECT_THEMES, type EffectFormDescriptor, type EffectThemeDescriptor } from './themed';

export const DEFAULT_SEED = 1;
export const DEFAULT_SIZE = 32;
export const DEFAULT_FPS = 12;
export const MIN_SIZE = 8;
export const MAX_SIZE = 128;
export const MIN_FRAMES = 1;
export const MAX_FRAMES = 64;
export const MAX_STRIKES = 4;
export const MAX_COLORS = 65536;
export const MIN_RAMP_COLORS = 2;
export const MAX_RAMP_COLORS = 64;

interface EffectMeta {
  summary: string;
  defaultFrames: number;
  params: string[];
}

const BASE_EFFECT_META: Record<BaseEffectName, EffectMeta> = {
  explosion: {
    summary: 'Seeded fireball with a white-hot core, cooling smoke, and flying sparks.',
    defaultFrames: 8,
    params: [],
  },
  'hit-flash': {
    summary: 'Instant impact star with four long cardinal spikes and short diagonals.',
    defaultFrames: 4,
    params: [],
  },
  shockwave: {
    summary: 'Expanding energy ring that thins, breaks apart, and dithers away.',
    defaultFrames: 6,
    params: ['shape'],
  },
  slash: {
    summary: 'Crescent blade sweep with a hot leading edge and a thinning tail.',
    defaultFrames: 6,
    params: ['direction'],
  },
  lightning: {
    summary: 'Jagged procedural bolt with a dithered glow halo and branches.',
    defaultFrames: 4,
    params: ['strikes'],
  },
  debris: {
    summary: 'Tumbling rock and ember chunks thrown outward along gravity arcs.',
    defaultFrames: 6,
    params: [],
  },
  'muzzle-flash': {
    summary: 'Directional gun-tip flash with a long forward spike, side prongs, and sparks.',
    defaultFrames: 5,
    params: ['facing'],
  },
  beam: {
    summary: 'Energy beam with a white-hot core, pale halo, and pulsing dithered glow.',
    defaultFrames: 5,
    params: ['direction'],
  },
  flame: {
    summary: 'Anchored flame with swaying tongues and rising embers that burns down.',
    defaultFrames: 8,
    params: [],
  },
  'spark-burst': {
    summary: 'Radial spray of hot streak sparks bursting outward from a central pop.',
    defaultFrames: 6,
    params: [],
  },
  'smoke-puff': {
    summary: 'Billowing smoke cluster that swells, drifts upward, and dissolves.',
    defaultFrames: 7,
    params: [],
  },
  heal: {
    summary: 'Rising plus-shaped sparkles over a soft ground ring that dithers away.',
    defaultFrames: 7,
    params: [],
  },
  fireball: {
    summary: 'Aimed fireball with a white-hot head, swaying flame tail, and trailing sparks.',
    defaultFrames: 6,
    params: ['facing'],
  },
  firewall: {
    summary: 'Row of flame tongues flaring up across the ground with drifting embers.',
    defaultFrames: 7,
    params: [],
  },
  'flame-breath': {
    summary: 'Directional cone of fire blasted from a white-hot mouth that recedes into embers.',
    defaultFrames: 7,
    params: ['facing'],
  },
};

function themedMeta(theme: EffectThemeDescriptor, form: EffectFormDescriptor): EffectMeta {
  return {
    summary: `${theme.label} ${form.name}: ${form.summary}.`,
    defaultFrames: form.defaultFrames,
    params: [...form.params],
  };
}

const EFFECT_META: Record<EffectName, EffectMeta> = (() => {
  const meta = {} as Record<EffectName, EffectMeta>;
  for (const name of BASE_EFFECT_NAMES) {
    meta[name] = BASE_EFFECT_META[name];
  }
  for (const theme of EFFECT_THEMES) {
    for (const form of EFFECT_FORMS) {
      meta[`${theme.name}-${form.name}` as ThemedEffectName] = themedMeta(theme, form);
    }
  }
  return meta;
})();

export const EFFECT_DESCRIPTORS: readonly EffectDescriptor[] = Object.freeze(
  EFFECT_NAMES.map((name) => ({
    name,
    summary: EFFECT_META[name].summary,
    defaultFrames: EFFECT_META[name].defaultFrames,
    params: [...EFFECT_META[name].params],
  })),
);

/** Returns a copy of the effect catalog (name, summary, default frames, params). */
export function listEffects(): EffectDescriptor[] {
  return EFFECT_DESCRIPTORS.map((descriptor) => ({
    ...descriptor,
    params: [...descriptor.params],
  }));
}

const EFFECT_NAME_SET: ReadonlySet<string> = new Set<string>(EFFECT_NAMES);

export function isEffectName(value: string): value is EffectName {
  return EFFECT_NAME_SET.has(value);
}

export function defaultFramesFor(effect: EffectName): number {
  return EFFECT_META[effect].defaultFrames;
}

function assertInteger(
  value: number,
  name: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    const range = max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `between ${min} and ${max}`;
    throw new RangeError(`${name} must be an integer ${range} (received ${String(value)}).`);
  }
  return value;
}

/**
 * Parses a custom hot-to-cool color ramp from a comma-separated hex color
 * string (e.g. "#ffffff,#ffea80,#ff5c1a,#3a1010") or an array of hex colors.
 * Every entry must be a 3, 4, 6, or 8 digit hex color; alpha is ignored and
 * the returned colors are opaque.
 */
export function parseRampColors(input: string | readonly string[]): RGBA[] {
  let entries: readonly unknown[];
  if (typeof input === 'string') {
    const parts = input.split(',').map((entry) => entry.trim());
    entries = parts.length === 1 && parts[0] === '' ? [] : parts;
  } else if (Array.isArray(input)) {
    entries = input as readonly unknown[];
  } else {
    throw new TypeError(
      'ramp must be a comma-separated hex color string or an array of hex color strings.',
    );
  }

  if (entries.length < MIN_RAMP_COLORS || entries.length > MAX_RAMP_COLORS) {
    const bound = entries.length < MIN_RAMP_COLORS ? `at least ${MIN_RAMP_COLORS}` : `at most ${MAX_RAMP_COLORS}`;
    throw new RangeError(`ramp must contain ${bound} colors (received ${entries.length}).`);
  }

  return entries.map((entry, index) => {
    if (typeof entry !== 'string') {
      throw new TypeError(
        `ramp color ${index + 1} must be a hex color string (received ${typeof entry}).`,
      );
    }
    try {
      const { r, g, b } = parseHexColor(entry);
      return { r, g, b, a: 255 };
    } catch {
      throw new Error(`ramp color ${index + 1} must be a hex color like #ff004d (received "${entry}").`);
    }
  });
}

/**
 * Validates and normalizes every effect option up front — including options
 * the selected effect does not use — so typos never pass silently. Palette
 * sources are resolved here too, so an unknown palette name or missing file
 * fails before any pixels are rendered.
 */
export function resolveEffectOptions(
  effect: EffectName,
  options: EffectOptions = {},
): ResolvedEffectOptions {
  if (!isEffectName(effect as string)) {
    throw new RangeError(
      `Unknown effect "${String(effect)}". Expected one of ${EFFECT_NAMES.length} built-in effects; use --list or listEffects() to list them.`,
    );
  }
  return resolveOptionsFor(effect, EFFECT_META[effect].defaultFrames, options);
}

/**
 * Option resolution for custom effects: identical validation and defaults to
 * built-in effects, with the definition supplying the name and default frames.
 */
export function resolveCustomEffectOptions<E extends string>(
  name: E,
  defaultFrames: number,
  options: EffectOptions = {},
): ResolvedEffectOptions<E> {
  return resolveOptionsFor(name, defaultFrames, options);
}

function resolveOptionsFor<E extends string>(
  effect: E,
  defaultFrames: number,
  options: EffectOptions,
): ResolvedEffectOptions<E> {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object.');
  }

  const seed = assertInteger(options.seed ?? DEFAULT_SEED, 'seed', 0, 0xffffffff);
  const size = assertInteger(options.size ?? DEFAULT_SIZE, 'size', MIN_SIZE, MAX_SIZE);
  const frames = assertInteger(options.frames ?? defaultFrames, 'frames', MIN_FRAMES, MAX_FRAMES);

  const fps = options.fps ?? DEFAULT_FPS;
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps <= 0) {
    throw new RangeError(`fps must be a positive number (received ${String(options.fps)}).`);
  }

  const metric = options.metric ?? 'euclidean';
  if (metric !== 'euclidean' && metric !== 'perceptual') {
    throw new RangeError(
      `metric must be "euclidean" or "perceptual" (received ${String(options.metric)}).`,
    );
  }

  if (options.palette !== undefined && options.colors !== undefined) {
    throw new Error('Specify either "colors" or "palette", not both.');
  }

  let palette: string | Palette | null = null;
  let colors: number | null = null;
  if (options.colors !== undefined) {
    colors = assertInteger(options.colors, 'colors', 1, MAX_COLORS);
  }
  if (options.palette !== undefined) {
    if (typeof options.palette === 'string') {
      if (options.palette.trim().length === 0) {
        throw new Error('Palette source must not be empty.');
      }
      loadPalette(options.palette);
      palette = options.palette.trim();
    } else if (options.palette !== null && typeof options.palette === 'object') {
      loadPalette(options.palette);
      palette = options.palette;
    } else {
      throw new TypeError(
        'palette must be a palette name, a .hex/.gpl/.pal file path, or an inline Palette object.',
      );
    }
  }

  const scale = assertInteger(options.scale ?? 1, 'scale', 1);
  const padding = assertInteger(options.padding ?? 0, 'padding', 0);
  const columns =
    options.columns === undefined
      ? Math.ceil(Math.sqrt(frames))
      : assertInteger(options.columns, 'columns', 1);
  if (columns > frames) {
    throw new RangeError(`columns (${columns}) cannot exceed the number of frames (${frames}).`);
  }

  const format = options.format ?? 'phaser';
  if (!isMetadataFormat(format)) {
    throw new RangeError(
      `Unsupported metadata format "${String(format)}". Expected one of: ${METADATA_FORMATS.join(', ')}.`,
    );
  }

  const direction = options.direction ?? 'horizontal';
  if (!(SLASH_DIRECTIONS as readonly string[]).includes(direction)) {
    throw new RangeError(
      `direction must be one of: ${SLASH_DIRECTIONS.join(', ')} (received ${String(options.direction)}).`,
    );
  }

  const facing = options.facing ?? 'right';
  if (!(FACING_DIRECTIONS as readonly string[]).includes(facing)) {
    throw new RangeError(
      `facing must be one of: ${FACING_DIRECTIONS.join(', ')} (received ${String(options.facing)}).`,
    );
  }

  const shape = options.shape ?? 'ring';
  if (!(SHOCKWAVE_SHAPES as readonly string[]).includes(shape)) {
    throw new RangeError(
      `shape must be one of: ${SHOCKWAVE_SHAPES.join(', ')} (received ${String(options.shape)}).`,
    );
  }

  const strikes = assertInteger(options.strikes ?? 1, 'strikes', 1, MAX_STRIKES);

  let outline: RGBA | null = null;
  if (options.outline !== undefined) {
    if (typeof options.outline !== 'string') {
      throw new TypeError(`outline must be a hex color string (received ${typeof options.outline}).`);
    }
    try {
      const { r, g, b } = parseHexColor(options.outline);
      outline = { r, g, b, a: 255 };
    } catch {
      throw new Error(`outline must be a hex color like #1a0d1f (received "${options.outline}").`);
    }
  }

  const flipX = options.flipX ?? false;
  if (typeof flipX !== 'boolean') {
    throw new TypeError(`flipX must be a boolean (received ${typeof options.flipX}).`);
  }
  const flipY = options.flipY ?? false;
  if (typeof flipY !== 'boolean') {
    throw new TypeError(`flipY must be a boolean (received ${typeof options.flipY}).`);
  }

  const ramp = options.ramp === undefined ? null : Object.freeze(parseRampColors(options.ramp));

  return {
    effect,
    seed,
    size,
    frames,
    fps,
    palette,
    colors,
    metric,
    scale,
    columns,
    padding,
    format,
    direction,
    facing,
    shape,
    strikes,
    outline,
    flipX,
    flipY,
    ramp,
  };
}

/** Converts resolved options into the JSON-friendly settings block for manifests. */
export function settingsFromResolved(resolved: ResolvedEffectOptions<string>): ManifestSettings {
  return {
    seed: resolved.seed,
    size: resolved.size,
    frames: resolved.frames,
    fps: resolved.fps,
    palette:
      resolved.palette === null
        ? null
        : typeof resolved.palette === 'string'
          ? resolved.palette
          : resolved.palette.name,
    colors: resolved.colors,
    metric: resolved.metric,
    scale: resolved.scale,
    columns: resolved.columns,
    padding: resolved.padding,
    format: resolved.format,
    direction: resolved.direction,
    facing: resolved.facing,
    shape: resolved.shape,
    strikes: resolved.strikes,
    outline: resolved.outline === null ? null : formatHexColor(resolved.outline),
    flipX: resolved.flipX,
    flipY: resolved.flipY,
    ramp: resolved.ramp === null ? null : resolved.ramp.map((color) => formatHexColor(color)),
  };
}
