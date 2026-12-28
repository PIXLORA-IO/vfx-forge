#!/usr/bin/env node
import { Command, CommanderError } from 'commander';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  BUILTIN_PALETTE_NAMES,
  METADATA_FORMATS,
  formatHexColor,
  isMetadataFormat,
  parseHexColor,
  type MetadataFormat,
} from 'pixel-snap';
import {
  DEFAULT_TRAIN_NAME,
  EFFECT_NAMES,
  FACING_DIRECTIONS,
  MAX_COLORS,
  MAX_FRAMES,
  MAX_RAMP_COLORS,
  MAX_SIZE,
  MAX_STRIKES,
  MAX_TRAIN_EPOCHS,
  MIN_FRAMES,
  MIN_RAMP_COLORS,
  MIN_SIZE,
  MIN_TRAIN_EPOCHS,
  SHOCKWAVE_SHAPES,
  SLASH_DIRECTIONS,
  VERSION,
  generateEffect,
  generateTrainedEffect,
  isEffectName,
  listEffects,
  parseRampColors,
  readPngFile,
  resolveEffectOptions,
  trainEffectFromImage,
  validateTrainedEffectModel,
} from './index';
import type {
  EffectDescriptor,
  EffectName,
  EffectOptions,
  FacingDirection,
  GeneratedEffect,
  ManifestPalette,
  ManifestSettings,
  PixelGrid,
  ShockwaveShape,
  SlashDirection,
  TrainedEffectReference,
  TrainedEffectStructure,
  TrainingOptions,
} from './index';
import { writeEffectOutput } from './io/output';
import type { WrittenEffect } from './io/output';

export interface CliIO {
  writeStdout?: (chunk: string) => void;
  writeStderr?: (chunk: string) => void;
  cwd?: string;
}

export interface FrameOutputSummary {
  index: number;
  name: string;
  opaquePixels: number;
  file: string | null;
}

export interface EffectOutputSummary {
  effect: string;
  outputDir: string;
  sheet: string;
  metadata: string;
  manifest: string;
  framesDir: string | null;
  preview: string | null;
  settings: ManifestSettings;
  palette: ManifestPalette | null;
  layout: {
    width: number;
    height: number;
    columns: number;
    rows: number;
    cellWidth: number;
    cellHeight: number;
  };
  frameDurationMs: number;
  durationMs: number;
  count: number;
  colors: number;
  peakFrame: number;
  frames: FrameOutputSummary[];
}

export interface GenerateSummary {
  ok: true;
  command: 'generate';
  outputs: EffectOutputSummary[];
}

export interface TrainModelSummary {
  /** Path to the saved training.json model. */
  model: string;
  name: string;
  structure: TrainedEffectStructure;
  size: number;
  frames: number;
  ramp: string[];
  epochs: number;
  seed: number;
  colors: number;
  initialLoss: number;
  finalLoss: number;
  score: number;
  backgroundKey: string | null;
  reference: TrainedEffectReference;
}

export interface TrainOutputSummary extends EffectOutputSummary {
  training: TrainModelSummary;
}

export interface TrainSummary {
  ok: true;
  command: 'train';
  outputs: TrainOutputSummary[];
}

export interface ModelOutputSummary extends EffectOutputSummary {
  /** Path to the trained model JSON used for this output. */
  model: string;
  structure: TrainedEffectStructure;
  score: number;
}

export interface ModelGenerateSummary {
  ok: true;
  command: 'generate';
  outputs: ModelOutputSummary[];
}

export interface ListSummary {
  ok: true;
  command: 'list';
  effects: EffectDescriptor[];
}

interface CommandOptions {
  list: boolean;
  output?: string;
  seed?: string;
  size?: string;
  frames?: string;
  fps?: string;
  palette?: string;
  colors?: string;
  metric: string;
  scale: string;
  columns?: string;
  padding: string;
  format: string;
  direction?: string;
  facing?: string;
  shape?: string;
  strikes?: string;
  outline?: string;
  flipX: boolean;
  flipY: boolean;
  ramp?: string;
  pngs: boolean;
  gif: boolean;
  train?: string;
  trainName?: string;
  trainEpochs?: string;
  trainColors?: string;
  trainFrameSize?: string;
  trainFrames?: string;
  trainColumns?: string;
  trainRows?: string;
  model?: string;
  json: boolean;
}

interface RunContext {
  cwd: string;
  log: (message: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function displayPath(target: string, cwd: string): string {
  const relative = path.relative(cwd, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return relative || '.';
  }
  return relative;
}

function isDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Option parsing and validation
// ---------------------------------------------------------------------------

function rangeDescription(min: number, max: number): string {
  return max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `between ${min} and ${max}`;
}

function parseIntegerOption(
  raw: string,
  flag: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const trimmed = raw.trim();
  const value = /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(
      `Invalid ${flag} "${raw}": expected an integer ${rangeDescription(min, max)}.`,
    );
  }
  return value;
}

function parseFpsOption(raw: string): number {
  const trimmed = raw.trim();
  const value = /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid --fps "${raw}": expected a number > 0.`);
  }
  return value;
}

function parseMetricOption(raw: string): 'euclidean' | 'perceptual' {
  const value = raw.trim().toLowerCase();
  if (value !== 'euclidean' && value !== 'perceptual') {
    throw new Error(`Invalid --metric "${raw}": expected euclidean or perceptual.`);
  }
  return value;
}

function parseFormatOption(raw: string): MetadataFormat {
  const value = raw.trim().toLowerCase();
  if (!isMetadataFormat(value)) {
    throw new Error(
      `Invalid --format "${raw}": expected one of ${METADATA_FORMATS.join(', ')}.`,
    );
  }
  return value;
}

function parseDirectionOption(raw: string): SlashDirection {
  const value = raw.trim().toLowerCase();
  if (!(SLASH_DIRECTIONS as readonly string[]).includes(value)) {
    throw new Error(
      `Invalid --direction "${raw}": expected one of ${SLASH_DIRECTIONS.join(', ')}.`,
    );
  }
  return value as SlashDirection;
}

function parseShapeOption(raw: string): ShockwaveShape {
  const value = raw.trim().toLowerCase();
  if (!(SHOCKWAVE_SHAPES as readonly string[]).includes(value)) {
    throw new Error(`Invalid --shape "${raw}": expected one of ${SHOCKWAVE_SHAPES.join(', ')}.`);
  }
  return value as ShockwaveShape;
}

function parseFacingOption(raw: string): FacingDirection {
  const value = raw.trim().toLowerCase();
  if (!(FACING_DIRECTIONS as readonly string[]).includes(value)) {
    throw new Error(`Invalid --facing "${raw}": expected one of ${FACING_DIRECTIONS.join(', ')}.`);
  }
  return value as FacingDirection;
}

function parseOutlineOption(raw: string): string {
  try {
    return formatHexColor(parseHexColor(raw));
  } catch {
    throw new Error(`Invalid --outline "${raw}": expected a hex color like #1a0d1f.`);
  }
}

function parseRampOption(raw: string): string[] {
  try {
    return parseRampColors(raw).map((color) => formatHexColor(color));
  } catch (error) {
    throw new Error(`Invalid --ramp "${raw}": ${errorMessage(error)}`);
  }
}

function parseEffectName(raw: string): EffectName {
  const value = raw.trim().toLowerCase();
  if (!isEffectName(value)) {
    throw new Error(
      `Unknown effect "${raw}". Expected one of ${EFFECT_NAMES.length} built-in effects; use --list or listEffects() to list them.`,
    );
  }
  return value;
}

function resolvePaletteOption(raw: string, cwd: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Invalid --palette "": expected a palette name or a .hex/.gpl/.pal file path.');
  }
  if ((BUILTIN_PALETTE_NAMES as readonly string[]).includes(trimmed.toLowerCase())) {
    return trimmed;
  }
  const candidate = path.resolve(cwd, trimmed);
  if (existsSync(candidate) && statSync(candidate).isFile()) {
    return candidate;
  }
  return trimmed;
}

function resolveOutputDirectory(rawOutput: string, cwd: string): string {
  const absolute = path.resolve(cwd, rawOutput);
  if (existsSync(absolute) ? !isDirectory(absolute) : /\.png$/i.test(rawOutput.trim())) {
    throw new Error(`Output must be a directory (received "${rawOutput}").`);
  }
  return absolute;
}

function assertDirectoryTarget(directory: string, cwd: string): void {
  if (existsSync(directory) && !isDirectory(directory)) {
    throw new Error(`Output path "${displayPath(directory, cwd)}" exists and is not a directory.`);
  }
}

// ---------------------------------------------------------------------------
// Self-training commands (--train / --model)
// ---------------------------------------------------------------------------

function parseTrainNameOption(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) || value.length > 48) {
    throw new Error(
      `Invalid --train-name "${raw}": expected a lowercase slug (a-z, 0-9, single hyphens, at most 48 characters).`,
    );
  }
  return value;
}

function slugFromFileName(filePath: string): string {
  const base = path.basename(filePath, path.extname(filePath));
  const slug = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return slug || DEFAULT_TRAIN_NAME;
}

function resolveReferenceImagePath(raw: string, cwd: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Invalid --train "": expected a path to a reference PNG image.');
  }
  const target = path.resolve(cwd, trimmed);
  if (!existsSync(target) || !statSync(target).isFile()) {
    throw new Error(`Reference image not found: "${trimmed}".`);
  }
  return target;
}

function resolveModelPath(raw: string, cwd: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Invalid --model "": expected a path to a trained model JSON file.');
  }
  const target = path.resolve(cwd, trimmed);
  if (!existsSync(target) || !statSync(target).isFile()) {
    throw new Error(`Trained model file not found: "${trimmed}".`);
  }
  return target;
}

function trainOnlyOptions(opts: CommandOptions): ReadonlyArray<[string, string | undefined]> {
  return [
    ['--train-name', opts.trainName],
    ['--train-epochs', opts.trainEpochs],
    ['--train-colors', opts.trainColors],
    ['--train-frame-size', opts.trainFrameSize],
    ['--train-frames', opts.trainFrames],
    ['--train-columns', opts.trainColumns],
    ['--train-rows', opts.trainRows],
  ];
}

function assertNoTrainOnlyOptions(opts: CommandOptions): void {
  for (const [flag, value] of trainOnlyOptions(opts)) {
    if (value !== undefined) {
      throw new Error(`${flag} requires --train.`);
    }
  }
}

function buildTrainingOptions(opts: CommandOptions, imagePath: string): TrainingOptions {
  const options: TrainingOptions = {
    name: opts.trainName === undefined ? slugFromFileName(imagePath) : parseTrainNameOption(opts.trainName),
  };
  if (opts.trainEpochs !== undefined) {
    options.epochs = parseIntegerOption(opts.trainEpochs, '--train-epochs', MIN_TRAIN_EPOCHS, MAX_TRAIN_EPOCHS);
  }
  if (opts.trainColors !== undefined) {
    options.colors = parseIntegerOption(opts.trainColors, '--train-colors', MIN_RAMP_COLORS, MAX_RAMP_COLORS);
  }
  if (opts.trainFrameSize !== undefined) {
    options.frameSize = parseIntegerOption(opts.trainFrameSize, '--train-frame-size', 2);
  }
  if (opts.trainFrames !== undefined) {
    options.frames = parseIntegerOption(opts.trainFrames, '--train-frames', MIN_FRAMES, MAX_FRAMES);
  }
  if (opts.trainColumns !== undefined) {
    options.columns = parseIntegerOption(opts.trainColumns, '--train-columns', 1);
  }
  if (opts.trainRows !== undefined) {
    options.rows = parseIntegerOption(opts.trainRows, '--train-rows', 1);
  }
  return options;
}

// ---------------------------------------------------------------------------
// Generate command
// ---------------------------------------------------------------------------

function buildEffectOptions(opts: CommandOptions, cwd: string): EffectOptions {
  const options: EffectOptions = {
    metric: parseMetricOption(opts.metric),
    scale: parseIntegerOption(opts.scale, '--scale', 1),
    padding: parseIntegerOption(opts.padding, '--padding', 0),
    format: parseFormatOption(opts.format),
  };
  if (opts.flipX) options.flipX = true;
  if (opts.flipY) options.flipY = true;
  if (opts.outline !== undefined) options.outline = parseOutlineOption(opts.outline);
  if (opts.ramp !== undefined) options.ramp = parseRampOption(opts.ramp);
  if (opts.seed !== undefined) options.seed = parseIntegerOption(opts.seed, '--seed', 0, 0xffffffff);
  if (opts.size !== undefined) options.size = parseIntegerOption(opts.size, '--size', MIN_SIZE, MAX_SIZE);
  if (opts.frames !== undefined) {
    options.frames = parseIntegerOption(opts.frames, '--frames', MIN_FRAMES, MAX_FRAMES);
  }
  if (opts.fps !== undefined) options.fps = parseFpsOption(opts.fps);
  if (opts.colors !== undefined) options.colors = parseIntegerOption(opts.colors, '--colors', 1, MAX_COLORS);
  if (opts.palette !== undefined) options.palette = resolvePaletteOption(opts.palette, cwd);
  if (opts.columns !== undefined) options.columns = parseIntegerOption(opts.columns, '--columns', 1);
  if (opts.direction !== undefined) options.direction = parseDirectionOption(opts.direction);
  if (opts.facing !== undefined) options.facing = parseFacingOption(opts.facing);
  if (opts.shape !== undefined) options.shape = parseShapeOption(opts.shape);
  if (opts.strikes !== undefined) options.strikes = parseIntegerOption(opts.strikes, '--strikes', 1, MAX_STRIKES);
  return options;
}

function buildEffectOutputSummary(
  effect: string,
  outputDir: string,
  result: GeneratedEffect<string>,
  written: WrittenEffect,
): EffectOutputSummary {
  const frameSummaries: FrameOutputSummary[] = result.manifest.frames.map((frame) => ({
    index: frame.index,
    name: frame.name,
    opaquePixels: frame.opaquePixels,
    file: written.framesDir === null ? null : path.join(written.framesDir, `${frame.name}.png`),
  }));
  return {
    effect,
    outputDir,
    sheet: written.sheet,
    metadata: written.metadata,
    manifest: written.manifest,
    framesDir: written.framesDir,
    preview: written.preview,
    settings: result.manifest.settings,
    palette: result.manifest.palette,
    layout: {
      width: result.info.sheetWidth,
      height: result.info.sheetHeight,
      columns: result.info.columns,
      rows: result.info.rows,
      cellWidth: result.info.width,
      cellHeight: result.info.height,
    },
    frameDurationMs: result.info.frameDurationMs,
    durationMs: result.info.durationMs,
    count: result.info.count,
    colors: result.info.colors,
    peakFrame: result.info.peakFrame,
    frames: frameSummaries,
  };
}

function logEffectOutput(
  ctx: RunContext,
  effect: string,
  outputDir: string,
  result: GeneratedEffect<string>,
  written: WrittenEffect,
): void {
  const paletteLabel =
    result.manifest.palette === null
      ? 'no palette lock'
      : `palette ${result.manifest.palette.name} (${result.manifest.palette.colors.length} colors)`;
  ctx.log(
    `${effect} -> ${displayPath(outputDir, ctx.cwd)}: ${result.info.count} frame${result.info.count === 1 ? '' : 's'} ` +
      `(${result.info.width}x${result.info.height} px, ${result.manifest.frameDurationMs} ms/frame, ` +
      `${result.info.colors} colors, ${paletteLabel}, sheet ${result.info.sheetWidth}x${result.info.sheetHeight})`,
  );
  ctx.log(`Wrote ${displayPath(written.sheet, ctx.cwd)}`);
  ctx.log(`Wrote ${displayPath(written.metadata, ctx.cwd)} (${result.manifest.metadata.format} metadata)`);
  ctx.log(`Wrote ${displayPath(written.manifest, ctx.cwd)}`);
  if (written.framesDir !== null) {
    ctx.log(
      `Wrote ${displayPath(written.framesDir, ctx.cwd)}${path.sep} (${result.info.count} frame${result.info.count === 1 ? '' : 's'})`,
    );
  }
  if (written.preview !== null) {
    ctx.log(`Wrote ${displayPath(written.preview, ctx.cwd)}`);
  }
}

function runGenerate(rawEffects: string[], opts: CommandOptions, ctx: RunContext): GenerateSummary {
  assertNoTrainOnlyOptions(opts);
  const effects: EffectName[] = [];
  for (const raw of rawEffects) {
    const name = parseEffectName(raw);
    if (!effects.includes(name)) effects.push(name);
  }
  if (effects.length === 0) {
    throw new Error('Specify at least one effect to generate, or use --list to see every effect.');
  }

  const options = buildEffectOptions(opts, ctx.cwd);
  // Full validation (including palette sources and unused per-effect options) runs before any writes.
  const seed = resolveEffectOptions(effects[0] as EffectName, options).seed;

  const jobs: Array<{ effect: EffectName; outputDir: string }> = [];
  if (effects.length === 1) {
    const effect = effects[0] as EffectName;
    const outputDir =
      opts.output === undefined
        ? path.join(ctx.cwd, `${effect}-${seed}`)
        : resolveOutputDirectory(opts.output, ctx.cwd);
    assertDirectoryTarget(outputDir, ctx.cwd);
    jobs.push({ effect, outputDir });
  } else {
    if (opts.output === undefined) {
      throw new Error('An output directory is required when generating multiple effects (use -o <dir>).');
    }
    const outputRoot = resolveOutputDirectory(opts.output, ctx.cwd);
    assertDirectoryTarget(outputRoot, ctx.cwd);
    for (const effect of effects) {
      const outputDir = path.join(outputRoot, `${effect}-${seed}`);
      assertDirectoryTarget(outputDir, ctx.cwd);
      jobs.push({ effect, outputDir });
    }
  }

  const outputs: EffectOutputSummary[] = [];
  for (const job of jobs) {
    const result = generateEffect(job.effect, options);
    const written = writeEffectOutput(result, job.outputDir, {
      pngs: Boolean(opts.pngs),
      gif: Boolean(opts.gif),
    });

    logEffectOutput(ctx, job.effect, job.outputDir, result, written);
    outputs.push(buildEffectOutputSummary(job.effect, job.outputDir, result, written));
  }

  return { ok: true, command: 'generate', outputs };
}

function runTrain(opts: CommandOptions, ctx: RunContext): TrainSummary {
  const imagePath = resolveReferenceImagePath(opts.train as string, ctx.cwd);
  const trainingOptions = buildTrainingOptions(opts, imagePath);
  const effectOptions = buildEffectOptions(opts, ctx.cwd);
  let image: PixelGrid;
  try {
    image = readPngFile(imagePath);
  } catch (error) {
    throw new Error(`Could not read reference image "${opts.train as string}": ${errorMessage(error)}`);
  }
  const model = trainEffectFromImage(image, trainingOptions);
  const result = generateTrainedEffect(model, effectOptions);
  const outputDir =
    opts.output === undefined
      ? path.join(ctx.cwd, `${model.name}-${result.manifest.settings.seed}`)
      : resolveOutputDirectory(opts.output, ctx.cwd);
  assertDirectoryTarget(outputDir, ctx.cwd);
  const written = writeEffectOutput(result, outputDir, {
    pngs: Boolean(opts.pngs),
    gif: Boolean(opts.gif),
  });
  const modelPath = path.join(outputDir, 'training.json');
  writeFileSync(modelPath, `${JSON.stringify(model, null, 2)}\n`, 'utf8');

  const reference = model.training.reference;
  const keyLabel =
    model.training.backgroundKey === null
      ? ''
      : `keyed background ${model.training.backgroundKey}, `;
  ctx.log(
    `trained ${model.name} from ${displayPath(imagePath, ctx.cwd)}: ${model.structure} structure, ` +
      `${model.training.epochs} epoch${model.training.epochs === 1 ? '' : 's'}, ` +
      `loss ${model.training.initialLoss.toFixed(4)} -> ${model.training.finalLoss.toFixed(4)}, ` +
      `score ${model.training.score.toFixed(4)}, ${model.ramp.length} colors, ` +
      `${keyLabel}reference ${reference.frames} frame${reference.frames === 1 ? '' : 's'} (${reference.layout})`,
  );
  logEffectOutput(ctx, model.name, outputDir, result, written);
  ctx.log(`Wrote ${displayPath(modelPath, ctx.cwd)}`);

  const summary: TrainOutputSummary = {
    ...buildEffectOutputSummary(model.name, outputDir, result, written),
    training: {
      model: modelPath,
      name: model.name,
      structure: model.structure,
      size: model.size,
      frames: model.frames,
      ramp: [...model.ramp],
      epochs: model.training.epochs,
      seed: model.training.seed,
      colors: model.training.colors,
      initialLoss: model.training.initialLoss,
      finalLoss: model.training.finalLoss,
      score: model.training.score,
      backgroundKey: model.training.backgroundKey,
      reference: { ...reference },
    },
  };
  return { ok: true, command: 'train', outputs: [summary] };
}

function runModel(opts: CommandOptions, ctx: RunContext): ModelGenerateSummary {
  const modelPath = resolveModelPath(opts.model as string, ctx.cwd);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(modelPath, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read trained model "${opts.model as string}": ${errorMessage(error)}`);
  }
  const model = validateTrainedEffectModel(parsed);
  const effectOptions = buildEffectOptions(opts, ctx.cwd);
  const result = generateTrainedEffect(model, effectOptions);
  const outputDir =
    opts.output === undefined
      ? path.join(ctx.cwd, `${model.name}-${result.manifest.settings.seed}`)
      : resolveOutputDirectory(opts.output, ctx.cwd);
  assertDirectoryTarget(outputDir, ctx.cwd);
  const written = writeEffectOutput(result, outputDir, {
    pngs: Boolean(opts.pngs),
    gif: Boolean(opts.gif),
  });
  logEffectOutput(ctx, model.name, outputDir, result, written);
  return {
    ok: true,
    command: 'generate',
    outputs: [
      {
        ...buildEffectOutputSummary(model.name, outputDir, result, written),
        model: modelPath,
        structure: model.structure,
        score: model.training.score,
      },
    ],
  };
}

function runTrained(
  rawEffects: string[],
  opts: CommandOptions,
  ctx: RunContext,
): TrainSummary | ModelGenerateSummary {
  if (opts.train !== undefined && opts.model !== undefined) {
    throw new Error('Specify either --train or --model, not both.');
  }
  const flag = opts.train !== undefined ? '--train' : '--model';
  if (rawEffects.length > 0) {
    throw new Error(`Effect names cannot be combined with ${flag}.`);
  }
  if (opts.model !== undefined) {
    assertNoTrainOnlyOptions(opts);
    return runModel(opts, ctx);
  }
  return runTrain(opts, ctx);
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

/**
 * Runs the CLI programmatically. Returns the process exit code (0 success,
 * 1 failure) and writes all output through the provided streams.
 */
export async function runCli(argv: string[], io: CliIO = {}): Promise<number> {
  const writeOut = io.writeStdout ?? ((chunk: string) => { process.stdout.write(chunk); });
  const writeErr = io.writeStderr ?? ((chunk: string) => { process.stderr.write(chunk); });
  const cwd = io.cwd ?? process.cwd();
  let jsonRequested = argv.includes('--json');

  const program = new Command();
  program
    .name('vfx-forge')
    .description(
      'Bake seeded, palette-locked pixel-art VFX sprite sheets for games — 335 built-in effects: 15 classics plus 16 themes x 20 forms (fire, ice, storm, shadow, and more) — in one offline pass.',
    )
    .version(VERSION, '-V, --version', 'output the version number')
    .argument('[effects...]', 'effect name(s) to generate, e.g. explosion ice-nova fire-beam')
    .option('--list', 'list every built-in effect with its default frames and params', false)
    .option('-o, --output <dir>', 'output directory (required for multiple effects)')
    .option('--seed <n>', 'seed for the deterministic RNG (default 1)')
    .option('--size <n>', `square canvas edge in pixels, ${MIN_SIZE}-${MAX_SIZE} (default 32)`)
    .option('--frames <n>', `number of animation frames, ${MIN_FRAMES}-${MAX_FRAMES} (default per effect)`)
    .option('--fps <n>', 'frame rate used for frame durations, 1000 / fps ms (default 12)')
    .option('-p, --palette <name|path>', 'lock colors to a built-in palette name or a .hex/.gpl/.pal file')
    .option('-c, --colors <n>', 'quantize all frames to one shared Median-Cut palette of N colors')
    .option('--metric <metric>', 'palette distance metric: euclidean or perceptual', 'euclidean')
    .option('-s, --scale <n>', 'integer nearest-neighbor upscale applied after palette locking', '1')
    .option('--columns <n>', 'number of columns on the output sheet (default ceil(sqrt(frames)))')
    .option('--padding <n>', 'transparent padding between packed cells', '0')
    .option('--format <format>', 'metadata format: phaser, godot, aseprite, or unity', 'phaser')
    .option('--direction <direction>', 'slash, beam, and trail (plus themed variants): horizontal, vertical, or diagonal')
    .option('--facing <facing>', 'muzzle-flash, fireball, and flame-breath only: right, left, up, or down')
    .option('--shape <shape>', 'shockwave and themed wave: ring or ground')
    .option('--strikes <n>', `lightning and themed chain: parallel bolts per frame, 1-${MAX_STRIKES}`)
    .option('--outline <hex>', 'add a 1px outline in this hex color around opaque pixels (4-connected)')
    .option('--flip-x', 'mirror every frame horizontally', false)
    .option('--flip-y', 'mirror every frame vertically', false)
    .option(
      '--ramp <colors>',
      `custom hot-to-cool color ramp as comma-separated hex colors, ${MIN_RAMP_COLORS}-${MAX_RAMP_COLORS} colors, e.g. "#ffffff,#ffea80,#ff5c1a,#3a1010"`,
    )
    .option('--pngs', 'also write each final frame to frames/<name>.png', false)
    .option('--gif', 'also write an animated preview.gif at the effect fps', false)
    .option(
      '--train <image.png>',
      'self-train an effect from a reference PNG (single frame, strip, grid, gutter, or trimmed strip layout); a uniform opaque background is keyed out, and training.json is written next to the output',
    )
    .option('--train-name <slug>', 'slug for the trained effect (default: derived from the image file name)')
    .option('--train-epochs <n>', `optimization epochs for --train, ${MIN_TRAIN_EPOCHS}-${MAX_TRAIN_EPOCHS} (default 8)`)
    .option(
      '--train-colors <n>',
      `maximum colors in the learned ramp for --train, ${MIN_RAMP_COLORS}-${MAX_RAMP_COLORS} (default 8)`,
    )
    .option('--train-frame-size <n>', 'explicit square reference cell edge in pixels for --train')
    .option('--train-frames <n>', `number of reference frames to read for --train, ${MIN_FRAMES}-${MAX_FRAMES}`)
    .option('--train-columns <n>', 'reference sheet grid columns for --train')
    .option('--train-rows <n>', 'reference sheet grid rows for --train')
    .option('--model <training.json>', 'generate an effect from a saved self-trained model JSON')
    .option('--json', 'print a machine-readable JSON summary to stdout', false)
    .configureOutput({ writeOut, writeErr })
    .addHelpText(
      'after',
      `
Examples:
  # Default 8-frame explosion with canonical colors, written to ./explosion-1/
  $ vfx-forge explosion

  # Palette-locked, 2x upscaled, Godot metadata into ./out/
  $ vfx-forge explosion --seed 7 --size 32 --fps 12 --palette pico8 --scale 2 --format godot -o ./out

  # Per-effect params: diagonal slash, ground shockwave, double lightning
  $ vfx-forge slash --direction diagonal --palette sweetie16 --pngs
  $ vfx-forge shockwave --shape ground --colors 8 --json
  $ vfx-forge lightning --strikes 2 --size 40 -o ./out
  $ vfx-forge muzzle-flash --facing left --palette pico8
  $ vfx-forge beam --direction vertical --scale 2

  # Fire effects: aimed fireball, ground firewall, and directional flame breath
  $ vfx-forge fireball --facing left --palette pico8 --pngs
  $ vfx-forge firewall --size 48 --colors 8
  $ vfx-forge flame-breath --facing down --scale 2

  # Several effects at once -> ./vfx-out/<effect>-<seed>/
  $ vfx-forge explosion hit-flash debris -o ./vfx-out --palette pico8
  $ vfx-forge flame smoke-puff spark-burst heal -o ./vfx-out --palette pico8

  # Themed effects: any <theme>-<form> pair, e.g. ice-nova or shadow-vortex
  $ vfx-forge ice-nova --palette pico8 --pngs
  $ vfx-forge fire-beam --direction diagonal --scale 2
  $ vfx-forge storm-chain --strikes 3 -o ./out
  $ vfx-forge gold-trail --direction vertical --palette sweetie16
  $ vfx-forge fire-rain --palette pico8
  $ vfx-forge fire-shield --size 48 --pngs

  # Post-processing: outlined, mirrored, custom ramp, and an animated GIF preview
  $ vfx-forge explosion --outline "#1a0d1f" --gif
  $ vfx-forge fireball --facing left --flip-x --ramp "#ffffff,#ffea80,#ff5c1a,#3a1010"
  $ vfx-forge slash --flip-y --palette pico8 --gif --pngs

  # Self-train an effect from your own reference PNG, then regenerate it from the saved model
  $ vfx-forge --train ./reference.png --train-epochs 12 --palette pico8 --gif
  $ vfx-forge --train ./sheet.png --train-frames 8 --train-name fire-burst -o ./trained
  $ vfx-forge --model ./trained/fire-burst-1/training.json --size 48 --scale 2 --gif

  # List the built-in effects
  $ vfx-forge --list

Per-effect options:
  --direction <horizontal|vertical|diagonal>   slash, beam, trail, and themed variants (default horizontal)
  --facing <right|left|up|down>                muzzle-flash, fireball, and flame-breath aim direction (default right)
  --shape <ring|ground>                        shockwave and themed wave ring or ground ellipse (default ring)
  --strikes <1-4>                              lightning and themed chain bolts drawn per frame (default 1)

Post-processing options (all effects, including custom renderers):
  --outline <hex>                1px outline around opaque pixels (4-connected), added before palette locking
  --flip-x / --flip-y             mirror every frame horizontally / vertically
  --ramp <colors>                 custom hot-to-cool ramp, ${MIN_RAMP_COLORS}-${MAX_RAMP_COLORS} comma-separated hex colors; replaces the effect's primary ramp
  --gif                           also write preview.gif animated at the effect fps

Training options (--train / --model):
  --train <image.png>             self-train an effect from a reference PNG and write training.json beside the output
  --train-name <slug>             name of the trained effect (default: derived from the image file name)
  --train-epochs <1-32>           optimization epochs (default 8)
  --train-colors <2-64>           maximum colors in the learned hot-to-cool ramp (default 8)
  --train-frame-size <n>          explicit square reference cell edge in pixels
  --train-frames <1-64>           number of reference frames to read
  --train-columns <n>             reference sheet grid columns
  --train-rows <n>                reference sheet grid rows
  --model <training.json>         generate the effect from a saved trained model JSON

Training writes training.json beside sheet.png and manifest.json, and every generation option
(--size, --frames, --seed, --palette, --colors, --scale, --outline, --flip-x, --flip-y, --ramp, --gif, --pngs)
applies to trained effects too.

Without -o, a single effect writes to ./<effect>-<seed>/ in the current directory.`,
    )
    .exitOverride()
    .action((rawEffects: string[], opts: CommandOptions) => {
      jsonRequested = Boolean(opts.json);
      if (opts.list) {
        const summary: ListSummary = { ok: true, command: 'list', effects: listEffects() };
        if (opts.json) {
          writeOut(`${JSON.stringify(summary, null, 2)}\n`);
          return;
        }
        const nameWidth = Math.max(...summary.effects.map((effect) => effect.name.length));
        for (const effect of summary.effects) {
          const params = effect.params.length > 0 ? ` [params: ${effect.params.join(', ')}]` : '';
          writeOut(
            `${effect.name.padEnd(nameWidth)}  default ${String(effect.defaultFrames).padStart(2)} frames  ${effect.summary}${params}\n`,
          );
        }
        return;
      }
      const log = (message: string): void => {
        if (!opts.json) writeOut(`${message}\n`);
      };
      const summary =
        opts.train !== undefined || opts.model !== undefined
          ? runTrained(rawEffects, opts, { cwd, log })
          : runGenerate(rawEffects, opts, { cwd, log });
      if (opts.json) {
        writeOut(`${JSON.stringify(summary, null, 2)}\n`);
      }
    });

  try {
    await program.parseAsync(argv, { from: 'user' });
  } catch (error) {
    if (error instanceof CommanderError) {
      if (error.exitCode === 0) return 0;
      // Commander already printed the diagnostic through writeErr.
      return error.exitCode || 1;
    }
    const message = errorMessage(error);
    if (jsonRequested) {
      writeOut(`${JSON.stringify({ ok: false, error: message }, null, 2)}\n`);
    } else {
      writeErr(`vfx-forge: error: ${message}\n`);
    }
    return 1;
  }

  return 0;
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  let resolved = entry;
  try {
    resolved = realpathSync(entry);
  } catch {
    // Keep the original path when it cannot be resolved.
  }
  const entryName = path.basename(resolved).toLowerCase();
  // Matches \`node dist/cli.js\`, \`npx vfx-forge\`, and npm bin symlinks (which
  // resolve to cli.js on POSIX and remain named vfx-forge when copied).
  return /^(?:cli\.(?:js|cjs|mjs|ts)|vfx-forge(?:\.(?:js|cjs|mjs))?)$/.test(entryName);
}

if (isDirectRun()) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`vfx-forge: fatal: ${errorMessage(error)}\n`);
      process.exitCode = 1;
    });
}
