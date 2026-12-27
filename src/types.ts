import type {
  DistanceMetric,
  MetadataFormat,
  Palette,
  PaletteColor,
  PixelGrid,
  RGB,
  RGBA,
  SpriteFrameRect,
  SpriteMetadata,
} from 'pixel-snap';

export type {
  DistanceMetric,
  MetadataFormat,
  Palette,
  PaletteColor,
  PixelGrid,
  RGB,
  RGBA,
  SpriteFrameRect,
  SpriteMetadata,
};

export const BASE_EFFECT_NAMES = [
  'explosion',
  'hit-flash',
  'shockwave',
  'slash',
  'lightning',
  'debris',
  'muzzle-flash',
  'beam',
  'flame',
  'spark-burst',
  'smoke-puff',
  'heal',
  'fireball',
  'firewall',
  'flame-breath',
] as const;

export type BaseEffectName = (typeof BASE_EFFECT_NAMES)[number];

export const THEME_NAMES = [
  'fire',
  'ice',
  'water',
  'storm',
  'nature',
  'poison',
  'holy',
  'shadow',
  'arcane',
  'plasma',
  'blood',
  'gold',
  'ghost',
  'lava',
  'earth',
  'wind',
] as const;

export type EffectTheme = (typeof THEME_NAMES)[number];

export const FORM_NAMES = [
  'burst',
  'nova',
  'wave',
  'beam',
  'slash',
  'shards',
  'pillar',
  'geyser',
  'orb',
  'cloud',
  'vortex',
  'rune',
  'motes',
  'flare',
  'chain',
  'trail',
  'cyclone',
  'shatter',
  'rain',
  'shield',
] as const;

export type EffectForm = (typeof FORM_NAMES)[number];

/** Themed effect name in `<theme>-<form>` form, e.g. "ice-nova" or "shadow-vortex". */
export type ThemedEffectName = `${EffectTheme}-${EffectForm}`;

/** Every built-in effect: the 15 classic effects plus all 16 x 20 themed combinations (335 total). */
export type EffectName = BaseEffectName | ThemedEffectName;

/** All built-in effect names: classics first, then themed effects in theme-major catalog order. */
export const EFFECT_NAMES: readonly EffectName[] = Object.freeze([
  ...BASE_EFFECT_NAMES,
  ...THEME_NAMES.flatMap((theme) => FORM_NAMES.map((form) => `${theme}-${form}` as ThemedEffectName)),
]);

export const SLASH_DIRECTIONS = ['horizontal', 'vertical', 'diagonal'] as const;

export type SlashDirection = (typeof SLASH_DIRECTIONS)[number];

export const SHOCKWAVE_SHAPES = ['ring', 'ground'] as const;

export type ShockwaveShape = (typeof SHOCKWAVE_SHAPES)[number];

export const FACING_DIRECTIONS = ['right', 'left', 'up', 'down'] as const;

export type FacingDirection = (typeof FACING_DIRECTIONS)[number];

export interface EffectOptions {
  /** Seed for the deterministic RNG. Same seed + options always produce identical pixels. Defaults to 1. */
  seed?: number;
  /** Square canvas edge in pixels (8-128). Defaults to 32. */
  size?: number;
  /** Number of animation frames (1-64). Defaults to the effect's default frame count. */
  frames?: number;
  /** Playback rate used for frame durations (1000 / fps ms). Defaults to 12. */
  fps?: number;
  /** Built-in palette name, path to a .hex/.gpl/.pal file, or an inline Palette. Mutually exclusive with colors. */
  palette?: string | Palette;
  /** Quantize all frames to one shared Median-Cut palette of N colors. Mutually exclusive with palette. */
  colors?: number;
  /** Palette distance metric. Defaults to "euclidean". */
  metric?: DistanceMetric;
  /** Integer nearest-neighbor upscale applied after palette locking. Defaults to 1. */
  scale?: number;
  /** Columns on the packed sheet. Defaults to ceil(sqrt(frames)). */
  columns?: number;
  /** Transparent padding between packed cells. Defaults to 0. */
  padding?: number;
  /** Engine metadata format. Defaults to "phaser". */
  format?: MetadataFormat;
  /** Slash, beam, trail, and themed slash/beam/trail orientation (also passed to custom renderers). Defaults to "horizontal". */
  direction?: SlashDirection;
  /** Muzzle-flash, fireball, and flame-breath only: firing direction (also passed to custom renderers). Defaults to "right". */
  facing?: FacingDirection;
  /** Shockwave and themed wave only: circle ring or squashed ground ellipse (also passed to custom renderers). Defaults to "ring". */
  shape?: ShockwaveShape;
  /** Lightning and themed chain only: number of bolts, 1-4 (also passed to custom renderers). Defaults to 1. */
  strikes?: number;
  /** Add a 1px outline in this hex color around opaque pixels (4-connected) before palette locking. */
  outline?: string;
  /** Mirror every frame horizontally after rendering. Defaults to false. */
  flipX?: boolean;
  /** Mirror every frame vertically after rendering. Defaults to false. */
  flipY?: boolean;
  /**
   * Custom hot-to-cool color ramp replacing the effect's primary ramp: a
   * comma-separated hex color string (e.g. "#ffffff,#ffea80,#ff5c1a,#3a1010")
   * or an array of hex colors. Also passed to custom renderers as `ctx.ramp`.
   */
  ramp?: string | readonly string[];
}

/** @typeParam E - Effect name: built-in `EffectName`, or a custom effect slug. */
export interface ResolvedEffectOptions<E extends string = EffectName> {
  effect: E;
  seed: number;
  size: number;
  frames: number;
  fps: number;
  palette: string | Palette | null;
  colors: number | null;
  metric: DistanceMetric;
  scale: number;
  columns: number;
  padding: number;
  format: MetadataFormat;
  direction: SlashDirection;
  facing: FacingDirection;
  shape: ShockwaveShape;
  strikes: number;
  outline: RGBA | null;
  flipX: boolean;
  flipY: boolean;
  ramp: readonly RGBA[] | null;
}

/** JSON-friendly settings block recorded in the manifest. */
export interface ManifestSettings {
  seed: number;
  size: number;
  frames: number;
  fps: number;
  palette: string | null;
  colors: number | null;
  metric: DistanceMetric;
  scale: number;
  columns: number;
  padding: number;
  format: MetadataFormat;
  direction: SlashDirection;
  facing: FacingDirection;
  shape: ShockwaveShape;
  strikes: number;
  outline: string | null;
  flipX: boolean;
  flipY: boolean;
  ramp: string[] | null;
}

export interface EffectDescriptor {
  name: EffectName;
  summary: string;
  defaultFrames: number;
  /** Effect-specific options understood by this effect. */
  params: string[];
}

export interface EffectFrameInfo {
  index: number;
  name: string;
  opaquePixels: number;
}

export interface EffectInfo<E extends string = EffectName> {
  effect: E;
  width: number;
  height: number;
  sheetWidth: number;
  sheetHeight: number;
  columns: number;
  rows: number;
  count: number;
  frameDurationMs: number;
  durationMs: number;
  colors: number;
  peakFrame: number;
  opaquePixels: number[];
}

export interface ManifestPalette {
  name: string;
  colors: string[];
}

export interface EffectManifest<E extends string = EffectName> {
  generator: { name: 'vfx-forge'; version: string };
  effect: E;
  settings: ManifestSettings;
  palette: ManifestPalette | null;
  sheet: {
    file: string;
    width: number;
    height: number;
    cellWidth: number;
    cellHeight: number;
    columns: number;
    rows: number;
  };
  metadata: { file: string; format: MetadataFormat };
  frameDurationMs: number;
  durationMs: number;
  count: number;
  frames: EffectFrameInfo[];
}

export interface GeneratedEffect<E extends string = EffectName> {
  effect: E;
  /** Final frames: rendered, palette-locked, and scaled. */
  frames: PixelGrid[];
  /** Packed sprite sheet. */
  sheet: PixelGrid;
  /** Engine metadata (Phaser, Godot, Aseprite, or Unity) branded with vfx-forge. */
  metadata: SpriteMetadata;
  /** Diagnostics and resolved settings. */
  manifest: EffectManifest<E>;
  info: EffectInfo<E>;
}
