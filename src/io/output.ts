import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { writePngFile } from 'pixel-snap';
import type { GeneratedEffect } from '../types';
import { encodeGif } from './gif';

export interface WriteEffectOptions {
  /** Also write every final frame to frames/<name>.png. */
  pngs?: boolean;
  /** Also write an animated preview.gif at the effect's fps. */
  gif?: boolean;
}

export interface WrittenEffect {
  outputDir: string;
  sheet: string;
  metadata: string;
  manifest: string;
  framesDir: string | null;
  /** Path to preview.gif when the gif option is enabled, otherwise null. */
  preview: string | null;
}

/** Writes sheet.png, sheet.json, manifest.json and optional frames/ and preview.gif for one effect. */
export function writeEffectOutput(
  effect: GeneratedEffect<string>,
  outputDir: string,
  options: WriteEffectOptions = {},
): WrittenEffect {
  mkdirSync(outputDir, { recursive: true });

  const sheetPath = path.join(outputDir, 'sheet.png');
  writePngFile(sheetPath, effect.sheet);

  const metadataPath = path.join(outputDir, 'sheet.json');
  writeFileSync(metadataPath, `${JSON.stringify(effect.metadata, null, 2)}\n`, 'utf8');

  const manifestPath = path.join(outputDir, 'manifest.json');
  writeFileSync(manifestPath, `${JSON.stringify(effect.manifest, null, 2)}\n`, 'utf8');

  let framesDir: string | null = null;
  if (options.pngs) {
    const dir = path.join(outputDir, 'frames');
    mkdirSync(dir, { recursive: true });
    effect.frames.forEach((frame, index) => {
      const name = effect.manifest.frames[index]?.name ?? `${effect.effect}_${index}`;
      writePngFile(path.join(dir, `${name}.png`), frame);
    });
    framesDir = dir;
  }

  let preview: string | null = null;
  if (options.gif) {
    const previewPath = path.join(outputDir, 'preview.gif');
    writeFileSync(previewPath, encodeGif(effect.frames, { fps: effect.manifest.settings.fps }));
    preview = previewPath;
  }

  return {
    outputDir,
    sheet: sheetPath,
    metadata: metadataPath,
    manifest: manifestPath,
    framesDir,
    preview,
  };
}
