import { MAX_FRAMES, MIN_FRAMES, resolveCustomEffectOptions } from './options';
import { assembleGenerated } from './pipeline';
import { postProcessFrames } from './postprocess';
import type { RenderContext } from './effects/util';
import type { EffectOptions, GeneratedEffect, PixelGrid, ResolvedEffectOptions } from '../types';

/** Frame count used by custom effects when neither the definition nor options specify one. */
export const DEFAULT_CUSTOM_FRAMES = 8;

const MAX_CUSTOM_NAME_LENGTH = 48;
const CUSTOM_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CustomEffectDefinition<E extends string = string> {
  /** Lowercase slug (a-z, 0-9, single hyphens, at most 48 characters) naming frames and manifests. */
  name: E;
  /** Default frame count when options.frames is omitted (1-64). Defaults to 8. */
  defaultFrames?: number;
  /**
   * Pure, deterministic renderer. Return exactly `ctx.frames` canvases of
   * `ctx.size` x `ctx.size` (see `createCanvas`); the same context must always
   * produce identical pixels. Build frames from the canonical ramps so palette
   * locking behaves like the built-in effects.
   */
  render: (ctx: RenderContext) => PixelGrid[];
}

function validateDefinition(definition: CustomEffectDefinition<string>): void {
  if (definition === null || typeof definition !== 'object' || Array.isArray(definition)) {
    throw new TypeError('Effect definition must be an object.');
  }
  const { name, defaultFrames, render } = definition;
  if (
    typeof name !== 'string' ||
    name.length > MAX_CUSTOM_NAME_LENGTH ||
    !CUSTOM_NAME_PATTERN.test(name)
  ) {
    throw new RangeError(
      `Custom effect name must be a lowercase slug (a-z, 0-9, single hyphens, at most ${MAX_CUSTOM_NAME_LENGTH} characters) (received ${String(name)}).`,
    );
  }
  if (typeof render !== 'function') {
    throw new TypeError(`Custom effect "${name}" must define a render(ctx) function.`);
  }
  if (
    defaultFrames !== undefined &&
    (typeof defaultFrames !== 'number' ||
      !Number.isInteger(defaultFrames) ||
      defaultFrames < MIN_FRAMES ||
      defaultFrames > MAX_FRAMES)
  ) {
    throw new RangeError(
      `Custom effect "${name}" defaultFrames must be an integer between ${MIN_FRAMES} and ${MAX_FRAMES} (received ${String(defaultFrames)}).`,
    );
  }
}

function describeFrame(frame: unknown, size: number): string {
  if (frame !== null && typeof frame === 'object') {
    const candidate = frame as { width?: unknown; height?: unknown; data?: unknown };
    if (typeof candidate.width === 'number' && typeof candidate.height === 'number') {
      if (candidate.width === size && candidate.height === size) {
        return candidate.data instanceof Uint8ClampedArray
          ? `${size}x${size} with ${candidate.data.length} data bytes`
          : `${size}x${size} without Uint8ClampedArray data`;
      }
      return `${candidate.width}x${candidate.height}`;
    }
  }
  return frame === null ? 'null' : typeof frame;
}

function validateRenderedFrames(
  name: string,
  rendered: unknown,
  frames: number,
  size: number,
): asserts rendered is PixelGrid[] {
  if (!Array.isArray(rendered)) {
    throw new TypeError(`Custom effect "${name}" renderer must return an array of frames.`);
  }
  if (rendered.length !== frames) {
    throw new RangeError(
      `Custom effect "${name}" renderer must return ${frames} frames (received ${rendered.length}).`,
    );
  }
  for (let index = 0; index < rendered.length; index += 1) {
    const frame = rendered[index] as Partial<PixelGrid> | null | undefined;
    if (
      frame === null ||
      typeof frame !== 'object' ||
      frame.width !== size ||
      frame.height !== size ||
      !(frame.data instanceof Uint8ClampedArray) ||
      frame.data.length !== size * size * 4
    ) {
      throw new RangeError(
        `Custom effect "${name}" frame ${index} must be a ${size}x${size} PixelGrid (received ${describeFrame(frame, size)}).`,
      );
    }
  }
}

function resolveDefinitionOptions<E extends string>(
  definition: CustomEffectDefinition<E>,
  options: EffectOptions,
): ResolvedEffectOptions<E> {
  validateDefinition(definition as CustomEffectDefinition<string>);
  return resolveCustomEffectOptions(
    definition.name,
    definition.defaultFrames ?? DEFAULT_CUSTOM_FRAMES,
    options,
  );
}

function renderWith<E extends string>(
  definition: CustomEffectDefinition<E>,
  resolved: ResolvedEffectOptions<E>,
): PixelGrid[] {
  const rendered = definition.render({
    size: resolved.size,
    frames: resolved.frames,
    seed: resolved.seed,
    direction: resolved.direction,
    facing: resolved.facing,
    shape: resolved.shape,
    strikes: resolved.strikes,
    ramp: resolved.ramp ?? undefined,
  });
  validateRenderedFrames(resolved.effect, rendered, resolved.frames, resolved.size);
  return postProcessFrames(rendered, resolved);
}

/** Validates and freezes a custom effect definition so it can be reused safely. */
export function defineEffect<E extends string>(
  definition: CustomEffectDefinition<E>,
): Readonly<CustomEffectDefinition<E>> {
  validateDefinition(definition as CustomEffectDefinition<string>);
  return Object.freeze({ ...definition });
}

/**
 * Renders raw custom-effect frames in their own colors without palette
 * locking, upscaling, or packing — the custom counterpart of `renderEffect`.
 * Render-stage post-processing options (outline, flipX, flipY) are applied.
 */
export function renderCustomEffect<E extends string>(
  definition: CustomEffectDefinition<E>,
  options: EffectOptions = {},
): PixelGrid[] {
  const resolved = resolveDefinitionOptions(definition, options);
  return renderWith(definition, resolved);
}

/**
 * Runs a custom effect through the full vfx-forge pipeline: option resolution,
 * seeded rendering, palette locking, optional upscale, packing, branded
 * metadata, diagnostics, and the manifest.
 */
export function generateCustomEffect<E extends string>(
  definition: CustomEffectDefinition<E>,
  options: EffectOptions = {},
): GeneratedEffect<E> {
  const resolved = resolveDefinitionOptions(definition, options);
  const rawFrames = renderWith(definition, resolved);
  return assembleGenerated(resolved, rawFrames);
}
