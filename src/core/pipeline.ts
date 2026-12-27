import {
  buildMetadata,
  countColors,
  formatHexColor,
  loadPalette,
  medianCut,
  packSheet,
  quantizeImage,
  upscaleNearest,
} from 'pixel-snap';
import type { PackFrameInput, Palette, PixelGrid, SpriteMetadata } from 'pixel-snap';
import { countOpaque } from './draw';
import { resolveEffectOptions, settingsFromResolved } from './options';
import { renderEffectFrames } from './render';
import { VERSION } from '../version';
import type {
  EffectFrameInfo,
  EffectInfo,
  EffectManifest,
  EffectName,
  EffectOptions,
  GeneratedEffect,
  ManifestPalette,
  ResolvedEffectOptions,
} from '../types';

/** Stamps the generator identity into the metadata "meta" block. */
function brandMetadata(metadata: SpriteMetadata): SpriteMetadata {
  const meta = metadata.meta;
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    return metadata;
  }
  return {
    ...metadata,
    meta: { ...(meta as Record<string, unknown>), app: 'vfx-forge', version: VERSION },
  };
}

/** Stacks frames vertically so Median-Cut can build one palette for the whole animation. */
function stackFrames(frames: PixelGrid[]): PixelGrid {
  const first = frames[0] as PixelGrid;
  const width = first.width;
  const height = first.height * frames.length;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index] as PixelGrid;
    data.set(frame.data, index * width * frame.height * 4);
  }
  return { width, height, data };
}

interface LockedFrames {
  frames: PixelGrid[];
  palette: Palette | null;
}

function lockPalette(frames: PixelGrid[], resolved: ResolvedEffectOptions<string>): LockedFrames {
  if (resolved.palette !== null) {
    const palette = loadPalette(resolved.palette);
    const mapped = frames.map((frame) => quantizeImage(frame, { palette, metric: resolved.metric }));
    return { frames: mapped, palette };
  }
  if (resolved.colors !== null) {
    const palette = medianCut(stackFrames(frames), resolved.colors);
    const mapped = frames.map((frame) => quantizeImage(frame, { palette, metric: resolved.metric }));
    return { frames: mapped, palette };
  }
  return { frames, palette: null };
}

/**
 * Renders frames for an effect without palette locking, upscaling, or
 * packing. Render-stage post-processing options (outline, flipX, flipY, and
 * the custom ramp) are applied. Useful when you want to draw the frames
 * yourself.
 */
export function renderEffect(effect: EffectName, options: EffectOptions = {}): PixelGrid[] {
  const resolved = resolveEffectOptions(effect, options);
  return renderEffectFrames(resolved);
}

/**
 * Shared pipeline tail for already-rendered raw frames: palette lock, optional
 * upscale, sheet packing, metadata, diagnostics, and the manifest. Internal —
 * shared by generateEffect and generateCustomEffect.
 */
export function assembleGenerated<E extends string>(
  resolved: ResolvedEffectOptions<E>,
  rawFrames: PixelGrid[],
): GeneratedEffect<E> {
  const locked = lockPalette(rawFrames, resolved);
  const frames =
    resolved.scale > 1 ? locked.frames.map((frame) => upscaleNearest(frame, resolved.scale)) : locked.frames;

  const frameDurationMs = Math.max(1, Math.round(1000 / resolved.fps));
  const packInputs: PackFrameInput[] = frames.map((image) => ({ image, duration: frameDurationMs }));
  const packed = packSheet(packInputs, {
    columns: resolved.columns,
    padding: resolved.padding,
    namePrefix: resolved.effect,
    imageName: 'sheet.png',
  });

  const metadata = brandMetadata(
    buildMetadata(resolved.format, {
      width: packed.width,
      height: packed.height,
      frames: packed.frames,
      imageName: packed.imageName,
      defaultDuration: frameDurationMs,
    }),
  );

  const opaquePixels = frames.map((frame) => countOpaque(frame));
  let peakFrame = 0;
  for (let index = 1; index < opaquePixels.length; index += 1) {
    if ((opaquePixels[index] ?? 0) > (opaquePixels[peakFrame] ?? 0)) peakFrame = index;
  }

  const frameInfos: EffectFrameInfo[] = packed.frames.map((rect, index) => ({
    index,
    name: rect.name,
    opaquePixels: opaquePixels[index] ?? 0,
  }));

  const sheetColors = countColors(packed.image);
  const durationMs = frameDurationMs * frames.length;

  const info: EffectInfo<E> = {
    effect: resolved.effect,
    width: packed.cellWidth,
    height: packed.cellHeight,
    sheetWidth: packed.width,
    sheetHeight: packed.height,
    columns: packed.columns,
    rows: packed.rows,
    count: frames.length,
    frameDurationMs,
    durationMs,
    colors: sheetColors,
    peakFrame,
    opaquePixels,
  };

  const paletteOut: ManifestPalette | null =
    locked.palette === null
      ? null
      : {
          name: locked.palette.name,
          colors: locked.palette.colors.map((color) => formatHexColor(color)),
        };

  const manifest: EffectManifest<E> = {
    generator: { name: 'vfx-forge', version: VERSION },
    effect: resolved.effect,
    settings: settingsFromResolved(resolved),
    palette: paletteOut,
    sheet: {
      file: 'sheet.png',
      width: packed.width,
      height: packed.height,
      cellWidth: packed.cellWidth,
      cellHeight: packed.cellHeight,
      columns: packed.columns,
      rows: packed.rows,
    },
    metadata: { file: 'sheet.json', format: resolved.format },
    frameDurationMs,
    durationMs,
    count: frames.length,
    frames: frameInfos,
  };

  return {
    effect: resolved.effect,
    frames,
    sheet: packed.image,
    metadata,
    manifest,
    info,
  };
}

/**
 * Full vfx-forge pipeline for one built-in effect.
 *
 * Order of operations:
 *   1. Resolve and validate every option (including unused per-effect ones).
 *   2. Render seeded frames with the effect's canonical ramps (or the custom
 *      ramp override), then apply the outline and mirror post-processing.
 *   3. Lock colors to a palette (built-in/file/inline, or one shared Median-Cut palette).
 *   4. Apply the optional integer nearest-neighbor upscale.
 *   5. Pack a uniform sprite sheet with per-frame durations from fps.
 *   6. Build engine metadata (branded with vfx-forge) and the manifest.
 */
export function generateEffect(effect: EffectName, options: EffectOptions = {}): GeneratedEffect {
  const resolved = resolveEffectOptions(effect, options);
  return assembleGenerated(resolved, renderEffectFrames(resolved));
}
