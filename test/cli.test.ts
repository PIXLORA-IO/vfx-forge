import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runCli } from '../src/cli';
import type { GenerateSummary, ListSummary, ModelGenerateSummary, TrainSummary } from '../src/cli';
import {
  VERSION,
  createCanvas,
  encodeGif,
  fillRect,
  generateEffect,
  generateTrainedEffect,
  listEffects,
  readPngFile,
  renderTrainedEffect,
  trainEffectFromImage,
  validateTrainedEffectModel,
  writePngFile,
} from '../src/index';
import type { EffectManifest, PixelGrid, TrainedEffectModel } from '../src/index';
import { decodeGif } from './gif-decode';
import type { DecodedGif } from './gif-decode';
import { imagesEqual, makeTempDir, opaqueColors, removeTempDir } from './helpers';

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

const tempDirs: string[] = [];

function freshDir(): string {
  const dir = makeTempDir('vfx-forge-cli-');
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) removeTempDir(dir);
});

async function run(args: string[], cwd: string): Promise<CliResult> {
  let stdout = '';
  let stderr = '';
  const code = await runCli(args, {
    cwd,
    writeStdout: (chunk) => {
      stdout += chunk;
    },
    writeStderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { code, stdout, stderr };
}

function parseJson<T>(text: string): T {
  return JSON.parse(text) as T;
}

function readManifest(dir: string): EffectManifest {
  return parseJson<EffectManifest>(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
}

/** Checks every decoded GIF frame against the source frames at the default alpha threshold. */
function expectGifMatchesFrames(decoded: DecodedGif, frames: readonly PixelGrid[]): void {
  expect(decoded.frames).toHaveLength(frames.length);
  frames.forEach((frame, index) => {
    const decodedFrame = decoded.frames[index]!;
    expect(decodedFrame.width).toBe(frame.width);
    expect(decodedFrame.height).toBe(frame.height);
    for (let offset = 0; offset < frame.data.length; offset += 4) {
      const alpha = frame.data[offset + 3] ?? 0;
      const expected =
        alpha < 128
          ? [0, 0, 0, 0]
          : [
              frame.data[offset] ?? 0,
              frame.data[offset + 1] ?? 0,
              frame.data[offset + 2] ?? 0,
              255,
            ];
      expect(Array.from(decodedFrame.canvas.subarray(offset, offset + 4))).toEqual(expected);
    }
  });
}

describe('version and help', () => {
  it('prints the version', async () => {
    const cwd = freshDir();
    for (const flag of ['--version', '-V']) {
      const result = await run([flag], cwd);
      expect(result.code).toBe(0);
      expect(result.stdout).toBe(`${VERSION}\n`);
      expect(result.stderr).toBe('');
    }
  });

  it('prints help with every option and example section', async () => {
    const result = await run(['--help'], freshDir());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    for (const snippet of [
      'Usage: vfx-forge [options] [effects...]',
      '--list',
      '-o, --output <dir>',
      '--seed <n>',
      '--size <n>',
      '--frames <n>',
      '--fps <n>',
      '-p, --palette <name|path>',
      '-c, --colors <n>',
      '--metric <metric>',
      '-s, --scale <n>',
      '--columns <n>',
      '--padding <n>',
      '--format <format>',
      '--direction <direction>',
      '--facing <facing>',
      '--shape <shape>',
      '--strikes <n>',
      '--outline <hex>',
      '--flip-x',
      '--flip-y',
      '--ramp <colors>',
      '--pngs',
      '--gif',
      '--json',
      'Examples:',
      'Per-effect options:',
      'Post-processing options (all effects, including custom renderers):',
      'built-in effects: 15 classics plus 16 themes x 20 forms',
      'ice-nova',
      'fire-beam',
      'fireball',
      'flame-breath',
      'fire-rain',
      'fire-shield',
      '--direction <horizontal|vertical|diagonal>',
      '--shape <ring|ground>',
      '--strikes <1-4>',
    ]) {
      expect(result.stdout).toContain(snippet);
    }
  });
});

describe('--list', () => {
  it('prints one aligned line per effect', async () => {
    const result = await run(['--list'], freshDir());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(335);
    expect(lines.slice(0, 15)).toEqual([
      'explosion       default  8 frames  Seeded fireball with a white-hot core, cooling smoke, and flying sparks.',
      'hit-flash       default  4 frames  Instant impact star with four long cardinal spikes and short diagonals.',
      'shockwave       default  6 frames  Expanding energy ring that thins, breaks apart, and dithers away. [params: shape]',
      'slash           default  6 frames  Crescent blade sweep with a hot leading edge and a thinning tail. [params: direction]',
      'lightning       default  4 frames  Jagged procedural bolt with a dithered glow halo and branches. [params: strikes]',
      'debris          default  6 frames  Tumbling rock and ember chunks thrown outward along gravity arcs.',
      'muzzle-flash    default  5 frames  Directional gun-tip flash with a long forward spike, side prongs, and sparks. [params: facing]',
      'beam            default  5 frames  Energy beam with a white-hot core, pale halo, and pulsing dithered glow. [params: direction]',
      'flame           default  8 frames  Anchored flame with swaying tongues and rising embers that burns down.',
      'spark-burst     default  6 frames  Radial spray of hot streak sparks bursting outward from a central pop.',
      'smoke-puff      default  7 frames  Billowing smoke cluster that swells, drifts upward, and dissolves.',
      'heal            default  7 frames  Rising plus-shaped sparkles over a soft ground ring that dithers away.',
      'fireball        default  6 frames  Aimed fireball with a white-hot head, swaying flame tail, and trailing sparks. [params: facing]',
      'firewall        default  7 frames  Row of flame tongues flaring up across the ground with drifting embers.',
      'flame-breath    default  7 frames  Directional cone of fire blasted from a white-hot mouth that recedes into embers. [params: facing]',
    ]);
    expect(lines[15]).toBe(
      'fire-burst      default  6 frames  Fire burst: radial streaks bursting outward from a central pop.',
    );
    expect(lines[16]).toBe(
      'fire-nova       default  6 frames  Fire nova: expanding energy ring with a shrinking core flash and a dithered echo.',
    );
    expect(lines[17]).toBe(
      'fire-wave       default  6 frames  Fire wave: expanding shockwave that thins, cracks, and dithers away. [params: shape]',
    );
    expect(lines[18]).toBe(
      'fire-beam       default  5 frames  Fire beam: focused beam with a bright core, halo, and pulsing dithered glow. [params: direction]',
    );
    expect(lines[33]).toBe(
      'fire-rain       default  7 frames  Fire rain: streaks of energy raining down from above and bursting on the ground.',
    );
    expect(lines[34]).toBe(
      'fire-shield     default  6 frames  Fire shield: protective dome barrier that shimmers, pulses, and dithers away.',
    );
    expect(lines[89]).toBe(
      'storm-chain     default  4 frames  Storm chain: branching arcs of energy cracking outward from the center. [params: strikes]',
    );
    expect(lines[165]).toBe(
      'shadow-vortex   default  7 frames  Shadow vortex: spiral arms of particles swirling into a glowing eye.',
    );
    expect(lines[250]).toBe(
      'gold-trail      default  5 frames  Gold trail: directional comet head dragging a tapering, sparking trail. [params: direction]',
    );
    expect(lines[332]).toBe(
      'wind-shatter    default  6 frames  Wind shatter: ring that cracks into drifting arc fragments and dithers apart.',
    );
    expect(lines[334]).toBe(
      'wind-shield     default  6 frames  Wind shield: protective dome barrier that shimmers, pulses, and dithers away.',
    );

    const effects = listEffects();
    for (const [index, line] of lines.entries()) {
      const effect = effects[index]!;
      const params = effect.params.length > 0 ? ` [params: ${effect.params.join(', ')}]` : '';
      expect(line).toBe(
        `${effect.name.padEnd(14)}  default ${String(effect.defaultFrames).padStart(2)} frames  ${effect.summary}${params}`,
      );
    }
  });

  it('prints a JSON summary with --json', async () => {
    const result = await run(['--list', '--json'], freshDir());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(parseJson<ListSummary>(result.stdout)).toEqual({
      ok: true,
      command: 'list',
      effects: listEffects(),
    });
  });
});

describe('single effect generation', () => {
  it('writes the default explosion into ./explosion-1/', async () => {
    const cwd = freshDir();
    const result = await run(['explosion'], cwd);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const outDir = path.join(cwd, 'explosion-1');
    const expected = generateEffect('explosion');
    expect(readdirSync(cwd)).toEqual(['explosion-1']);
    expect(readdirSync(outDir).sort()).toEqual(['manifest.json', 'sheet.json', 'sheet.png']);
    expect(readManifest(outDir)).toEqual(expected.manifest);
    expect(parseJson<unknown>(readFileSync(path.join(outDir, 'sheet.json'), 'utf8'))).toEqual(
      expected.metadata,
    );
    expect(imagesEqual(readPngFile(path.join(outDir, 'sheet.png')), expected.sheet)).toBe(true);

    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(
      /^explosion -> explosion-1: 8 frames \(32x32 px, 83 ms\/frame, \d+ colors, no palette lock, sheet 96x96\)$/,
    );
    expect(lines[1]).toBe(`Wrote ${path.join('explosion-1', 'sheet.png')}`);
    expect(lines[2]).toBe(`Wrote ${path.join('explosion-1', 'sheet.json')} (phaser metadata)`);
    expect(lines[3]).toBe(`Wrote ${path.join('explosion-1', 'manifest.json')}`);
  });

  it('applies custom options end to end and matches the library output', async () => {
    const cwd = freshDir();
    const result = await run(
      [
        'slash',
        '-o',
        path.join('out', 'slash'),
        '--seed',
        '7',
        '--size',
        '24',
        '--frames',
        '5',
        '--fps',
        '10',
        '--palette',
        'pico8',
        '--scale',
        '2',
        '--format',
        'godot',
        '--direction',
        'diagonal',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const outDir = path.join(cwd, 'out', 'slash');
    const manifest = readManifest(outDir);
    expect(manifest.effect).toBe('slash');
    expect(manifest.settings).toEqual({
      seed: 7,
      size: 24,
      frames: 5,
      fps: 10,
      palette: 'pico8',
      colors: null,
      metric: 'euclidean',
      scale: 2,
      columns: 3,
      padding: 0,
      format: 'godot',
      direction: 'diagonal',
      facing: 'right',
      shape: 'ring',
      strikes: 1,
      outline: null,
      flipX: false,
      flipY: false,
      ramp: null,
    });
    expect(manifest.palette?.name).toBe('pico8');
    expect(manifest.palette?.colors).toHaveLength(16);
    expect(manifest.frameDurationMs).toBe(100);
    expect(manifest.durationMs).toBe(500);
    expect(manifest.count).toBe(5);
    expect(manifest.sheet).toEqual({
      file: 'sheet.png',
      width: 144,
      height: 96,
      cellWidth: 48,
      cellHeight: 48,
      columns: 3,
      rows: 2,
    });
    expect(manifest.metadata).toEqual({ file: 'sheet.json', format: 'godot' });
    expect(manifest.frames.map((frame) => frame.name)).toEqual([
      'slash_0',
      'slash_1',
      'slash_2',
      'slash_3',
      'slash_4',
    ]);

    const expected = generateEffect('slash', {
      seed: 7,
      size: 24,
      frames: 5,
      fps: 10,
      palette: 'pico8',
      scale: 2,
      format: 'godot',
      direction: 'diagonal',
    });
    expect(manifest).toEqual(expected.manifest);
    expect(parseJson<unknown>(readFileSync(path.join(outDir, 'sheet.json'), 'utf8'))).toEqual(
      expected.metadata,
    );
    expect(imagesEqual(readPngFile(path.join(outDir, 'sheet.png')), expected.sheet)).toBe(true);

    const metadata = expected.metadata as unknown as {
      texture: string;
      format: string;
      frames: Array<{ region: { x: number; y: number; width: number; height: number } }>;
      animations: Array<{ name: string; frames: number[]; loop: boolean }>;
      meta: Record<string, unknown>;
    };
    expect(metadata.texture).toBe('sheet.png');
    expect(metadata.animations).toEqual([{ name: 'default', frames: [0, 1, 2, 3, 4], loop: true }]);
    expect(metadata.meta).toEqual({ app: 'vfx-forge', version: VERSION });
    expect(metadata.frames.map((frame) => frame.region)).toEqual([
      { x: 0, y: 0, width: 48, height: 48 },
      { x: 48, y: 0, width: 48, height: 48 },
      { x: 96, y: 0, width: 48, height: 48 },
      { x: 0, y: 48, width: 48, height: 48 },
      { x: 48, y: 48, width: 48, height: 48 },
    ]);

    expect(result.stdout).toContain(
      `slash -> ${path.join('out', 'slash')}: 5 frames (48x48 px, 100 ms/frame, `,
    );
    expect(result.stdout).toContain('palette pico8 (16 colors)');
    expect(result.stdout).toContain('sheet 144x96');
    expect(result.stdout).toContain(`Wrote ${path.join('out', 'slash', 'sheet.png')}`);
  });

  it('generates themed effects end to end with per-effect options', async () => {
    const cwd = freshDir();
    const result = await run(
      ['ice-nova', '--seed', '5', '--palette', 'pico8', '--pngs', '-o', 'ice', '--json'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const output = parseJson<GenerateSummary>(result.stdout).outputs[0]!;
    expect(output.effect).toBe('ice-nova');
    const expected = generateEffect('ice-nova', { seed: 5, palette: 'pico8' });
    const outDir = path.join(cwd, 'ice');
    expect(output.outputDir).toBe(outDir);
    expect(output.palette?.name).toBe('pico8');
    expect(readManifest(outDir)).toEqual(expected.manifest);
    expect(parseJson<unknown>(readFileSync(path.join(outDir, 'sheet.json'), 'utf8'))).toEqual(
      expected.metadata,
    );
    expect(imagesEqual(readPngFile(output.sheet), expected.sheet)).toBe(true);
    const framesDir = path.join(outDir, 'frames');
    expect(output.framesDir).toBe(framesDir);
    expect(output.frames.map((frame) => frame.name)).toEqual(
      expected.manifest.frames.map((frame) => frame.name),
    );
    expected.frames.forEach((frame, index) => {
      const written = readPngFile(path.join(framesDir, `${output.frames[index]!.name}.png`));
      expect(imagesEqual(written, frame)).toBe(true);
    });

    const beamCwd = freshDir();
    const beamResult = await run(
      ['fire-beam', '--seed', '4', '--direction', 'diagonal', '--strikes', '2', '-o', 'beam', '--json'],
      beamCwd,
    );
    expect(beamResult.code).toBe(0);
    expect(beamResult.stderr).toBe('');
    const beamOutput = parseJson<GenerateSummary>(beamResult.stdout).outputs[0]!;
    expect(beamOutput.effect).toBe('fire-beam');
    expect(beamOutput.settings).toMatchObject({ direction: 'diagonal', strikes: 2 });
    expect(readManifest(beamOutput.outputDir)).toEqual(
      generateEffect('fire-beam', { seed: 4, direction: 'diagonal', strikes: 2 }).manifest,
    );

    const chainCwd = freshDir();
    const chainResult = await run(
      ['storm-chain', '--seed', '6', '--strikes', '3', '--json'],
      chainCwd,
    );
    expect(chainResult.code).toBe(0);
    expect(chainResult.stderr).toBe('');
    const chainOutput = parseJson<GenerateSummary>(chainResult.stdout).outputs[0]!;
    expect(chainOutput.effect).toBe('storm-chain');
    expect(chainOutput.settings.strikes).toBe(3);
    expect(readManifest(chainOutput.outputDir)).toEqual(
      generateEffect('storm-chain', { seed: 6, strikes: 3 }).manifest,
    );
  });

  it('forwards --facing to muzzle-flash and --direction to beam', async () => {
    const cwd = freshDir();
    const result = await run(
      ['muzzle-flash', '--seed', '4', '--facing', 'LEFT', '-o', 'mf', '--json'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const output = parseJson<GenerateSummary>(result.stdout).outputs[0]!;
    expect(output.settings.facing).toBe('left');
    const expected = generateEffect('muzzle-flash', { seed: 4, facing: 'left' });
    expect(readManifest(output.outputDir)).toEqual(expected.manifest);
    expect(imagesEqual(readPngFile(output.sheet), expected.sheet)).toBe(true);

    const beamCwd = freshDir();
    const beamResult = await run(
      ['beam', '--seed', '4', '--direction', 'diagonal', '--json'],
      beamCwd,
    );
    expect(beamResult.code).toBe(0);
    expect(beamResult.stderr).toBe('');
    const beamOutput = parseJson<GenerateSummary>(beamResult.stdout).outputs[0]!;
    expect(beamOutput.settings.direction).toBe('diagonal');
    expect(readManifest(beamOutput.outputDir)).toEqual(
      generateEffect('beam', { seed: 4, direction: 'diagonal' }).manifest,
    );
  });

  it('forwards --colors and --metric to Median-Cut quantization', async () => {
    const cwd = freshDir();
    const result = await run(
      ['shockwave', '--seed', '2', '--colors', '5', '--metric', 'perceptual', '--shape', 'ground'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const manifest = readManifest(path.join(cwd, 'shockwave-2'));
    expect(manifest.settings).toMatchObject({
      seed: 2,
      colors: 5,
      metric: 'perceptual',
      palette: null,
      shape: 'ground',
    });
    expect(manifest.palette?.name).toBe('median-cut');
    expect(manifest.palette?.colors.length).toBeGreaterThan(0);
    expect(manifest.palette?.colors.length).toBeLessThanOrEqual(5);
    expect(manifest).toEqual(
      generateEffect('shockwave', { seed: 2, colors: 5, metric: 'perceptual', shape: 'ground' })
        .manifest,
    );
    expect(result.stdout).toContain('palette median-cut (');
  });

  it('writes per-frame PNGs with --pngs', async () => {
    const cwd = freshDir();
    const result = await run(
      [
        'hit-flash',
        '--seed',
        '4',
        '--size',
        '16',
        '--scale',
        '2',
        '--palette',
        'gameboy',
        '--frames',
        '4',
        '--pngs',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const outDir = path.join(cwd, 'hit-flash-4');
    const framesDir = path.join(outDir, 'frames');
    expect(existsSync(framesDir)).toBe(true);
    expect(readdirSync(framesDir).sort()).toEqual([
      'hit-flash_0.png',
      'hit-flash_1.png',
      'hit-flash_2.png',
      'hit-flash_3.png',
    ]);

    const expected = generateEffect('hit-flash', {
      seed: 4,
      size: 16,
      scale: 2,
      palette: 'gameboy',
      frames: 4,
    });
    expected.frames.forEach((frame, index) => {
      const written = readPngFile(path.join(framesDir, `hit-flash_${index}.png`));
      expect(imagesEqual(written, frame)).toBe(true);
    });
    expect(result.stdout).toContain(
      `Wrote ${path.join('hit-flash-4', 'frames')}${path.sep} (4 frames)`,
    );
  });

  it('prints a JSON summary with --json', async () => {
    const cwd = freshDir();
    const result = await run(
      ['lightning', '--seed', '6', '--strikes', '3', '-o', 'lightning-out', '--json'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const summary = parseJson<GenerateSummary>(result.stdout);
    expect(summary.ok).toBe(true);
    expect(summary.command).toBe('generate');
    expect(summary.outputs).toHaveLength(1);

    const output = summary.outputs[0]!;
    const outDir = path.join(cwd, 'lightning-out');
    expect(output.effect).toBe('lightning');
    expect(output.outputDir).toBe(outDir);
    expect(output.sheet).toBe(path.join(outDir, 'sheet.png'));
    expect(output.metadata).toBe(path.join(outDir, 'sheet.json'));
    expect(output.manifest).toBe(path.join(outDir, 'manifest.json'));
    expect(output.framesDir).toBeNull();
    expect(output.preview).toBeNull();
    expect(output.palette).toBeNull();
    expect(output.settings).toEqual({
      seed: 6,
      size: 32,
      frames: 4,
      fps: 12,
      palette: null,
      colors: null,
      metric: 'euclidean',
      scale: 1,
      columns: 2,
      padding: 0,
      format: 'phaser',
      direction: 'horizontal',
      facing: 'right',
      shape: 'ring',
      strikes: 3,
      outline: null,
      flipX: false,
      flipY: false,
      ramp: null,
    });
    expect(output.layout).toEqual({
      width: 64,
      height: 64,
      columns: 2,
      rows: 2,
      cellWidth: 32,
      cellHeight: 32,
    });
    expect(output.frameDurationMs).toBe(83);
    expect(output.durationMs).toBe(332);
    expect(output.count).toBe(4);

    const expected = generateEffect('lightning', { seed: 6, strikes: 3 });
    expect(output.colors).toBe(expected.info.colors);
    expect(output.peakFrame).toBe(expected.info.peakFrame);
    expect(output.frames).toEqual(
      expected.manifest.frames.map((frame) => ({ ...frame, file: null })),
    );
    expect(readManifest(outDir)).toEqual(expected.manifest);
  });

  it('reports frame file paths in --json when --pngs is set', async () => {
    const cwd = freshDir();
    const result = await run(
      ['debris', '--seed', '2', '--frames', '3', '--pngs', '--json', '-o', 'debris-out'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const output = parseJson<GenerateSummary>(result.stdout).outputs[0]!;
    const framesDir = path.join(cwd, 'debris-out', 'frames');
    expect(output.framesDir).toBe(framesDir);
    expect(output.frames).toHaveLength(3);
    for (const frame of output.frames) {
      expect(frame.file).toBe(path.join(framesDir, `${frame.name}.png`));
      expect(existsSync(frame.file!)).toBe(true);
    }
  });
});

describe('post-processing options', () => {
  it('applies --outline, --flip-x, --flip-y, and --ramp end to end', async () => {
    const cwd = freshDir();
    const result = await run(
      [
        'lightning',
        '--seed',
        '6',
        '--outline',
        '#ABC',
        '--flip-x',
        '--flip-y',
        '--ramp',
        '#ffffff, #ffea80, #FF5C1A, #3a1010',
        '--json',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const output = parseJson<GenerateSummary>(result.stdout).outputs[0]!;
    const outDir = path.join(cwd, 'lightning-6');
    expect(output.outputDir).toBe(outDir);
    expect(output.framesDir).toBeNull();
    expect(output.preview).toBeNull();
    expect(output.settings).toMatchObject({
      outline: '#aabbcc',
      flipX: true,
      flipY: true,
      ramp: ['#ffffff', '#ffea80', '#ff5c1a', '#3a1010'],
    });
    expect(readdirSync(outDir).sort()).toEqual(['manifest.json', 'sheet.json', 'sheet.png']);

    const expected = generateEffect('lightning', {
      seed: 6,
      outline: '#aabbcc',
      flipX: true,
      flipY: true,
      ramp: ['#ffffff', '#ffea80', '#ff5c1a', '#3a1010'],
    });
    expect(readManifest(outDir)).toEqual(expected.manifest);
    expect(imagesEqual(readPngFile(output.sheet), expected.sheet)).toBe(true);

    // Only the custom ramp colors and the outline color survive in the packed sheet.
    const allowed = new Set(['#ffffff', '#ffea80', '#ff5c1a', '#3a1010', '#aabbcc']);
    const sheetColors = opaqueColors(readPngFile(output.sheet));
    expect(sheetColors.length).toBeGreaterThan(0);
    for (const hex of sheetColors) expect(allowed.has(hex)).toBe(true);
  });

  it('mirrors asymmetrical effects and normalizes settings in text mode', async () => {
    const cwd = freshDir();
    const result = await run(
      ['muzzle-flash', '--seed', '4', '--flip-x', '--outline', '#FF004D', '--ramp', '#fff,#000'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const outDir = path.join(cwd, 'muzzle-flash-4');
    const manifest = readManifest(outDir);
    expect(manifest.settings).toMatchObject({
      outline: '#ff004d',
      flipX: true,
      flipY: false,
      ramp: ['#ffffff', '#000000'],
    });
    const expected = generateEffect('muzzle-flash', {
      seed: 4,
      flipX: true,
      outline: '#ff004d',
      ramp: ['#ffffff', '#000000'],
    });
    expect(manifest).toEqual(expected.manifest);
    expect(imagesEqual(readPngFile(path.join(outDir, 'sheet.png')), expected.sheet)).toBe(true);
    expect(result.stdout).toContain(`Wrote ${path.join('muzzle-flash-4', 'sheet.png')}`);

    const verticalCwd = freshDir();
    const vertical = await run(['heal', '--seed', '3', '--flip-y', '--json'], verticalCwd);
    expect(vertical.code).toBe(0);
    expect(vertical.stderr).toBe('');
    const verticalOutput = parseJson<GenerateSummary>(vertical.stdout).outputs[0]!;
    expect(verticalOutput.settings).toMatchObject({ flipX: false, flipY: true, outline: null, ramp: null });
    const verticalExpected = generateEffect('heal', { seed: 3, flipY: true });
    expect(readManifest(verticalOutput.outputDir)).toEqual(verticalExpected.manifest);
    expect(imagesEqual(readPngFile(verticalOutput.sheet), verticalExpected.sheet)).toBe(true);
  });
});

describe('animated GIF preview (--gif)', () => {
  it('writes preview.gif at the effect fps and logs it', async () => {
    const cwd = freshDir();
    const result = await run(['hit-flash', '--seed', '4', '--fps', '10', '--gif'], cwd);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const outDir = path.join(cwd, 'hit-flash-4');
    expect(readdirSync(outDir).sort()).toEqual([
      'manifest.json',
      'preview.gif',
      'sheet.json',
      'sheet.png',
    ]);
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatch(/^hit-flash -> hit-flash-4: 4 frames \(32x32 px, 100 ms\/frame,/);
    expect(lines[4]).toBe(`Wrote ${path.join('hit-flash-4', 'preview.gif')}`);

    const expected = generateEffect('hit-flash', { seed: 4, fps: 10 });
    const bytes = new Uint8Array(readFileSync(path.join(outDir, 'preview.gif')));
    expect(
      Buffer.from(bytes).equals(Buffer.from(encodeGif(expected.frames, { fps: 10 }))),
    ).toBe(true);
    const decoded = decodeGif(bytes);
    expect([decoded.width, decoded.height]).toEqual([32, 32]);
    expect(decoded.loopCount).toBe(0);
    expect(decoded.frames).toHaveLength(expected.frames.length);
    for (const frame of decoded.frames) {
      expect(frame.delayCentiseconds).toBe(10);
      expect(frame.disposal).toBe(2);
      expect(frame.transparentIndex).not.toBeNull();
    }
    expectGifMatchesFrames(decoded, expected.frames);
  });

  it('reports the preview path in --json and combines with --pngs and palette locking', async () => {
    const cwd = freshDir();
    const result = await run(
      [
        'hit-flash',
        '--seed',
        '4',
        '--palette',
        'pico8',
        '--scale',
        '2',
        '--fps',
        '8',
        '--pngs',
        '--gif',
        '--json',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const output = parseJson<GenerateSummary>(result.stdout).outputs[0]!;
    const outDir = path.join(cwd, 'hit-flash-4');
    const framesDir = path.join(outDir, 'frames');
    expect(output.framesDir).toBe(framesDir);
    expect(output.preview).toBe(path.join(outDir, 'preview.gif'));
    expect(readdirSync(outDir).sort()).toEqual([
      'frames',
      'manifest.json',
      'preview.gif',
      'sheet.json',
      'sheet.png',
    ]);

    const expected = generateEffect('hit-flash', { seed: 4, palette: 'pico8', scale: 2, fps: 8 });
    const decoded = decodeGif(new Uint8Array(readFileSync(output.preview as string)));
    expect([decoded.width, decoded.height]).toEqual([64, 64]);
    expect(decoded.frames).toHaveLength(expected.frames.length);
    for (const frame of decoded.frames) expect(frame.delayCentiseconds).toBe(13);
    expectGifMatchesFrames(decoded, expected.frames);

    const allowed = new Set(expected.manifest.palette?.colors ?? []);
    expect(allowed.size).toBe(16);
    for (const frame of expected.frames) {
      for (const hex of opaqueColors(frame)) expect(allowed.has(hex)).toBe(true);
    }
    expected.frames.forEach((frame, index) => {
      const name = expected.manifest.frames[index]!.name;
      const writtenFrame = readPngFile(path.join(framesDir, `${name}.png`));
      expect(imagesEqual(writtenFrame, frame)).toBe(true);
    });
  });

  it('omits the loop extension for single-frame previews and stays off by default', async () => {
    const cwd = freshDir();
    const single = await run(
      ['hit-flash', '--seed', '2', '--frames', '1', '--fps', '6', '--gif', '--json'],
      cwd,
    );
    expect(single.code).toBe(0);
    expect(single.stderr).toBe('');
    const output = parseJson<GenerateSummary>(single.stdout).outputs[0]!;
    const decoded = decodeGif(new Uint8Array(readFileSync(output.preview as string)));
    expect(decoded.frames).toHaveLength(1);
    expect(decoded.loopCount).toBeNull();
    expect(decoded.frames[0]!.delayCentiseconds).toBe(17);
    expectGifMatchesFrames(
      decoded,
      generateEffect('hit-flash', { seed: 2, frames: 1, fps: 6 }).frames,
    );

    const plainCwd = freshDir();
    const plain = await run(['hit-flash', '--seed', '2', '--json'], plainCwd);
    expect(plain.code).toBe(0);
    expect(plain.stderr).toBe('');
    const plainOutput = parseJson<GenerateSummary>(plain.stdout).outputs[0]!;
    expect(plainOutput.preview).toBeNull();
    expect(existsSync(path.join(plainOutput.outputDir, 'preview.gif'))).toBe(false);
    expect(readdirSync(plainOutput.outputDir).sort()).toEqual([
      'manifest.json',
      'sheet.json',
      'sheet.png',
    ]);
  });
});

describe('multiple effects', () => {
  it('requires -o when generating more than one effect', async () => {
    const cwd = freshDir();
    const result = await run(['explosion', 'hit-flash'], cwd);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      'vfx-forge: error: An output directory is required when generating multiple effects (use -o <dir>).\n',
    );
    expect(readdirSync(cwd)).toEqual([]);
  });

  it('writes one subdirectory per effect with --json', async () => {
    const cwd = freshDir();
    const result = await run(
      ['explosion', 'hit-flash', '-o', 'many', '--seed', '3', '--palette', 'pico8', '--json'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const summary = parseJson<GenerateSummary>(result.stdout);
    expect(summary.outputs.map((output) => output.effect)).toEqual(['explosion', 'hit-flash']);
    for (const output of summary.outputs) {
      const expectedDir = path.join(cwd, 'many', `${output.effect}-3`);
      expect(output.outputDir).toBe(expectedDir);
      expect(existsSync(path.join(expectedDir, 'sheet.png'))).toBe(true);
      expect(existsSync(path.join(expectedDir, 'sheet.json'))).toBe(true);
      expect(existsSync(path.join(expectedDir, 'manifest.json'))).toBe(true);
      expect(output.settings.seed).toBe(3);
      expect(output.palette?.name).toBe('pico8');
      expect(output.framesDir).toBeNull();
    }
    expect(readdirSync(path.join(cwd, 'many')).sort()).toEqual(['explosion-3', 'hit-flash-3']);
  });

  it('deduplicates repeated effect names while keeping order', async () => {
    const cwd = freshDir();
    const result = await run(
      ['debris', 'slash', 'debris', '-o', 'dedupe', '--json', '--seed', '2'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const summary = parseJson<GenerateSummary>(result.stdout);
    expect(summary.outputs.map((output) => output.effect)).toEqual(['debris', 'slash']);
    expect(readdirSync(path.join(cwd, 'dedupe')).sort()).toEqual(['debris-2', 'slash-2']);
  });

  it('logs one block per effect in text mode and shares flags', async () => {
    const cwd = freshDir();
    const result = await run(
      [
        'shockwave',
        'slash',
        '-o',
        'bundle',
        '--seed',
        '5',
        '--shape',
        'ground',
        '--direction',
        'vertical',
        '--scale',
        '2',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain(
      `shockwave -> ${path.join('bundle', 'shockwave-5')}: 6 frames (64x64 px, 83 ms/frame,`,
    );
    expect(result.stdout).toContain(
      `slash -> ${path.join('bundle', 'slash-5')}: 6 frames (64x64 px, 83 ms/frame,`,
    );
    expect(readManifest(path.join(cwd, 'bundle', 'shockwave-5')).settings).toMatchObject({
      seed: 5,
      shape: 'ground',
      direction: 'vertical',
      scale: 2,
    });
    expect(readManifest(path.join(cwd, 'bundle', 'slash-5')).settings).toMatchObject({
      seed: 5,
      shape: 'ground',
      direction: 'vertical',
      scale: 2,
    });
  });
});

describe('validation errors', () => {
  const CASES: ReadonlyArray<{ args: string[]; error: string }> = [
    { args: [], error: 'Specify at least one effect to generate, or use --list to see every effect.' },
    {
      args: ['nuke'],
      error:
        'Unknown effect "nuke". Expected one of 335 built-in effects; use --list or listEffects() to list them.',
    },
    { args: ['explosion', '--size', '4'], error: 'Invalid --size "4": expected an integer between 8 and 128.' },
    { args: ['explosion', '--size', '12.5'], error: 'Invalid --size "12.5": expected an integer between 8 and 128.' },
    { args: ['explosion', '--size', 'abc'], error: 'Invalid --size "abc": expected an integer between 8 and 128.' },
    { args: ['explosion', '--frames', '0'], error: 'Invalid --frames "0": expected an integer between 1 and 64.' },
    {
      args: ['explosion', '--seed', '4294967296'],
      error: 'Invalid --seed "4294967296": expected an integer between 0 and 4294967295.',
    },
    { args: ['explosion', '--fps', '0'], error: 'Invalid --fps "0": expected a number > 0.' },
    { args: ['explosion', '--fps', 'fast'], error: 'Invalid --fps "fast": expected a number > 0.' },
    {
      args: ['explosion', '--metric', 'lab'],
      error: 'Invalid --metric "lab": expected euclidean or perceptual.',
    },
    { args: ['explosion', '--scale', '0'], error: 'Invalid --scale "0": expected an integer >= 1.' },
    { args: ['explosion', '--padding', '1.5'], error: 'Invalid --padding "1.5": expected an integer >= 0.' },
    { args: ['explosion', '--columns', '0'], error: 'Invalid --columns "0": expected an integer >= 1.' },
    {
      args: ['explosion', '--columns', '9'],
      error: 'columns (9) cannot exceed the number of frames (8).',
    },
    {
      args: ['explosion', '--colors', '0'],
      error: 'Invalid --colors "0": expected an integer between 1 and 65536.',
    },
    {
      args: ['explosion', '--format', 'json'],
      error: 'Invalid --format "json": expected one of phaser, godot, aseprite, unity.',
    },
    {
      args: ['slash', '--direction', 'sideways'],
      error: 'Invalid --direction "sideways": expected one of horizontal, vertical, diagonal.',
    },
    {
      args: ['muzzle-flash', '--facing', 'diagonal'],
      error: 'Invalid --facing "diagonal": expected one of right, left, up, down.',
    },
    {
      args: ['shockwave', '--shape', 'dome'],
      error: 'Invalid --shape "dome": expected one of ring, ground.',
    },
    {
      args: ['lightning', '--strikes', '5'],
      error: 'Invalid --strikes "5": expected an integer between 1 and 4.',
    },
    {
      args: ['explosion', '--strikes', '9'],
      error: 'Invalid --strikes "9": expected an integer between 1 and 4.',
    },
    {
      args: ['explosion', '--palette', 'pico8', '--colors', '8'],
      error: 'Specify either "colors" or "palette", not both.',
    },
    {
      args: ['explosion', '--palette', ''],
      error: 'Invalid --palette "": expected a palette name or a .hex/.gpl/.pal file path.',
    },
    {
      args: ['explosion', '--palette', 'no-such-palette-xyz'],
      error:
        'Unknown palette "no-such-palette-xyz". Use a built-in palette (pico8, gameboy, endesga32, sweetie16, cga, c64, zxspectrum, slso8, nyx8, steam-lords) or a path to an existing .hex, .gpl, or .pal file.',
    },
    {
      args: ['explosion', '--palette', 'definitely-missing.hex'],
      error:
        'Unknown palette "definitely-missing.hex". Use a built-in palette (pico8, gameboy, endesga32, sweetie16, cga, c64, zxspectrum, slso8, nyx8, steam-lords) or a path to an existing .hex, .gpl, or .pal file.',
    },
    {
      args: ['explosion', '--outline', 'nope'],
      error: 'Invalid --outline "nope": expected a hex color like #1a0d1f.',
    },
    {
      args: ['explosion', '--outline', '#12345'],
      error: 'Invalid --outline "#12345": expected a hex color like #1a0d1f.',
    },
    {
      args: ['explosion', '--ramp', '#ffffff'],
      error: 'Invalid --ramp "#ffffff": ramp must contain at least 2 colors (received 1).',
    },
    {
      args: ['explosion', '--ramp', ''],
      error: 'Invalid --ramp "": ramp must contain at least 2 colors (received 0).',
    },
    {
      args: ['explosion', '--ramp', '#ffffff,zzz'],
      error:
        'Invalid --ramp "#ffffff,zzz": ramp color 2 must be a hex color like #ff004d (received "zzz").',
    },
  ];

  it.each(CASES)('fails cleanly for $args', async ({ args, error }) => {
    const cwd = freshDir();
    const result = await run(args, cwd);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(`vfx-forge: error: ${error}\n`);
    expect(readdirSync(cwd)).toEqual([]);
  });

  it('rejects a --ramp with more than 64 colors', async () => {
    const cwd = freshDir();
    const ramp = Array.from({ length: 65 }, () => '#010203').join(',');
    const result = await run(['explosion', '--ramp', ramp], cwd);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      `vfx-forge: error: Invalid --ramp "${ramp}": ramp must contain at most 64 colors (received 65).\n`,
    );
    expect(readdirSync(cwd)).toEqual([]);
  });
});

describe('output target errors', () => {
  it('rejects an output path that looks like a PNG file', async () => {
    const cwd = freshDir();
    const result = await run(['explosion', '-o', 'sheet.png'], cwd);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('vfx-forge: error: Output must be a directory (received "sheet.png").\n');
    expect(readdirSync(cwd)).toEqual([]);
    expect(existsSync(path.join(cwd, 'sheet.png'))).toBe(false);
  });

  it('rejects an -o path that is an existing file', async () => {
    const cwd = freshDir();
    writeFileSync(path.join(cwd, 'occupied'), 'keep me', 'utf8');
    const result = await run(['explosion', '-o', 'occupied'], cwd);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('vfx-forge: error: Output must be a directory (received "occupied").\n');
    expect(readFileSync(path.join(cwd, 'occupied'), 'utf8')).toBe('keep me');
  });

  it('rejects a default output directory that is an existing file', async () => {
    const cwd = freshDir();
    writeFileSync(path.join(cwd, 'explosion-1'), 'blocker', 'utf8');
    const result = await run(['explosion'], cwd);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      'vfx-forge: error: Output path "explosion-1" exists and is not a directory.\n',
    );
    expect(readdirSync(cwd)).toEqual(['explosion-1']);
  });

  it('checks every per-effect target before writing anything', async () => {
    const cwd = freshDir();
    mkdirSync(path.join(cwd, 'out'), { recursive: true });
    writeFileSync(path.join(cwd, 'out', 'explosion-1'), 'blocker', 'utf8');
    const result = await run(['explosion', 'hit-flash', '-o', 'out'], cwd);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      `vfx-forge: error: Output path "${path.join('out', 'explosion-1')}" exists and is not a directory.\n`,
    );
    expect(readdirSync(path.join(cwd, 'out'))).toEqual(['explosion-1']);
    expect(existsSync(path.join(cwd, 'out', 'hit-flash-1'))).toBe(false);
  });
});

describe('JSON error envelope', () => {
  const CASES: ReadonlyArray<{ args: string[]; error: string }> = [
    {
      args: ['nuke', '--json'],
      error:
        'Unknown effect "nuke". Expected one of 335 built-in effects; use --list or listEffects() to list them.',
    },
    {
      args: ['explosion', '--size', '4', '--json'],
      error: 'Invalid --size "4": expected an integer between 8 and 128.',
    },
    {
      args: ['explosion', 'hit-flash', '--json'],
      error: 'An output directory is required when generating multiple effects (use -o <dir>).',
    },
    {
      args: ['explosion', '--palette', 'pico8', '--colors', '8', '--json'],
      error: 'Specify either "colors" or "palette", not both.',
    },
    {
      args: ['explosion', '--ramp', 'red,blue', '--json'],
      error:
        'Invalid --ramp "red,blue": ramp color 1 must be a hex color like #ff004d (received "red").',
    },
    {
      args: ['explosion', '--outline', 'nope', '--json'],
      error: 'Invalid --outline "nope": expected a hex color like #1a0d1f.',
    },
  ];

  it.each(CASES)('reports errors on stdout for $args', async ({ args, error }) => {
    const cwd = freshDir();
    const result = await run(args, cwd);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe('');
    expect(parseJson<unknown>(result.stdout)).toEqual({ ok: false, error });
    expect(readdirSync(cwd)).toEqual([]);
  });
});

describe('palette files', () => {
  it('resolves a relative .hex palette against the CLI working directory', async () => {
    const cwd = freshDir();
    const palettePath = path.join(cwd, 'duo.hex');
    writeFileSync(palettePath, '#ff0000\n#0000ff\n', 'utf8');

    const result = await run(['hit-flash', '--palette', 'duo.hex', '--json'], cwd);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const output = parseJson<GenerateSummary>(result.stdout).outputs[0]!;
    const outDir = path.join(cwd, 'hit-flash-1');
    expect(output.outputDir).toBe(outDir);
    expect(output.palette).toEqual({ name: 'duo', colors: ['#ff0000', '#0000ff'] });
    expect(output.settings.palette).toBe(palettePath);

    const expected = generateEffect('hit-flash', { palette: palettePath });
    expect(readManifest(outDir)).toEqual(expected.manifest);
    expect(imagesEqual(readPngFile(output.sheet), expected.sheet)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Self-training commands (--train / --model)
// ---------------------------------------------------------------------------

const CLI_FIRE = ['#fff8dc', '#ffe066', '#ffb020', '#f26522', '#b32424', '#5c1a1b'];

/** 144x24 strip of six 24x24 frames rendered from a known emitter model. */
function referenceStripImage(): PixelGrid {
  const model = validateTrainedEffectModel({
    version: 3,
    name: 'cli-probe',
    size: 24,
    frames: 6,
    structure: 'burst',
    ramp: CLI_FIRE,
    params: {
      count: 14,
      originX: 0.5,
      originY: 0.5,
      aim: 0,
      spread: 1,
      speed: 0.55,
      innerRadius: 0,
      ease: 0.75,
      driftX: 0,
      driftY: 0,
      bend: 0,
      sizeStart: 0.09,
      sizeEnd: 0.04,
      core: 0.16,
      streak: 0.35,
      jitter: 0.25,
      stagger: 0.2,
      life: 1.2,
      arcX: 0.5,
      arcY: 0.5,
      arcRadius: 0,
      arcStart: 0,
      arcSpan: 0,
      arcThickness: 0,
      arcSkew: 0.5,
      tail: 0,
      flameWidth: 0,
      flicker: 0,
    },
    training: {
      epochs: 1,
      seed: 1,
      colors: 8,
      alphaThreshold: 128,
      backgroundKey: null,
      initialLoss: 0.5,
      finalLoss: 0.5,
      score: 0.6,
      history: [{ epoch: 0, loss: 0.5 }],
      reference: {
        width: 24,
        height: 24,
        frames: 6,
        columns: 1,
        rows: 6,
        cellSize: 24,
        layout: 'strip',
      },
    },
  });
  const frames = renderTrainedEffect(model);
  const height = (frames[0] as PixelGrid).height;
  const width = frames.reduce((sum, frame) => sum + frame.width, 0);
  const data = new Uint8ClampedArray(width * height * 4);
  let cursor = 0;
  for (const frame of frames) {
    for (let y = 0; y < height; y += 1) {
      const start = y * frame.width * 4;
      data.set(frame.data.subarray(start, start + frame.width * 4), (y * width + cursor) * 4);
    }
    cursor += frame.width;
  }
  return { width, height, data };
}

const CLI_SLASH = ['#e0fbdd', '#a4efc2', '#57c893', '#216344'];

/** 24x24 opaque #010101 square with a green crescent slash rendered on top. */
function slashReferenceImage(): PixelGrid {
  const model = validateTrainedEffectModel({
    version: 3,
    name: 'slash-probe',
    size: 24,
    frames: 1,
    structure: 'slash',
    ramp: CLI_SLASH,
    params: {
      count: 1,
      originX: 0.5,
      originY: 0.5,
      aim: 0,
      spread: 1,
      speed: 0,
      innerRadius: 0,
      ease: 0,
      driftX: 0,
      driftY: 0,
      bend: 0,
      sizeStart: 0.02,
      sizeEnd: 0.02,
      core: 0,
      streak: 0,
      jitter: 0,
      stagger: 0,
      life: 1,
      arcX: 0.35,
      arcY: 0.45,
      arcRadius: 0.4,
      arcStart: 0.2,
      arcSpan: -0.32,
      arcThickness: 0.22,
      arcSkew: 0.35,
      tail: 0,
      flameWidth: 0,
      flicker: 0,
    },
    training: {
      epochs: 1,
      seed: 1,
      colors: 4,
      alphaThreshold: 128,
      backgroundKey: null,
      initialLoss: 0.5,
      finalLoss: 0.5,
      score: 0.6,
      history: [{ epoch: 0, loss: 0.5 }],
      reference: {
        width: 24,
        height: 24,
        frames: 1,
        columns: 1,
        rows: 1,
        cellSize: 24,
        layout: 'single',
      },
    },
  });
  const frame = renderTrainedEffect(model)[0] as PixelGrid;
  const canvas = createCanvas(24, 24);
  fillRect(canvas, 0, 0, 24, 24, { r: 1, g: 1, b: 1, a: 255 });
  for (let offset = 0; offset < frame.data.length; offset += 4) {
    if ((frame.data[offset + 3] ?? 0) >= 128) {
      canvas.data[offset] = frame.data[offset] as number;
      canvas.data[offset + 1] = frame.data[offset + 1] as number;
      canvas.data[offset + 2] = frame.data[offset + 2] as number;
      canvas.data[offset + 3] = 255;
    }
  }
  return canvas;
}

/** Trimmed 4-frame comet strip: each frame cropped to its content and gap-separated. */
function cometTrimmedStripImage(): PixelGrid {
  const model = validateTrainedEffectModel({
    version: 3,
    name: 'comet-probe',
    size: 24,
    frames: 4,
    structure: 'comet',
    ramp: CLI_FIRE,
    params: {
      count: 1,
      originX: 0.25,
      originY: 0.5,
      aim: 0,
      spread: 1,
      speed: 0,
      innerRadius: 0,
      ease: 0,
      driftX: 0,
      driftY: 0,
      bend: 0,
      sizeStart: 0.16,
      sizeEnd: 0.07,
      core: 0,
      streak: 0,
      jitter: 0,
      stagger: 0,
      life: 1,
      arcX: 0.5,
      arcY: 0.5,
      arcRadius: 0,
      arcStart: 0,
      arcSpan: 0,
      arcThickness: 0,
      arcSkew: 0.5,
      tail: 0.7,
      flameWidth: 0.3,
      flicker: 0.5,
    },
    training: {
      epochs: 1,
      seed: 1,
      colors: 6,
      alphaThreshold: 128,
      backgroundKey: null,
      initialLoss: 0.5,
      finalLoss: 0.5,
      score: 0.6,
      history: [{ epoch: 0, loss: 0.5 }],
      reference: {
        width: 24,
        height: 96,
        frames: 4,
        columns: 1,
        rows: 4,
        cellSize: 24,
        layout: 'strip',
      },
    },
  });
  const frames = renderTrainedEffect(model);
  const boxes = frames.map((frame) => {
    let minX = frame.width;
    let minY = frame.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < frame.height; y += 1) {
      for (let x = 0; x < frame.width; x += 1) {
        if ((frame.data[(y * frame.width + x) * 4 + 3] ?? 0) < 128) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return { frame, minX, minY, width: maxX - minX + 1, height: maxY - minY + 1 };
  });
  const gap = 3;
  const stripWidth = boxes.reduce((sum, box) => sum + box.width, 0) + gap * (boxes.length - 1);
  const stripHeight = Math.max(...boxes.map((box) => box.height));
  const strip = createCanvas(stripWidth, stripHeight);
  let cursor = 0;
  for (const box of boxes) {
    const offsetY = Math.floor((stripHeight - box.height) / 2);
    for (let y = 0; y < box.height; y += 1) {
      for (let x = 0; x < box.width; x += 1) {
        const source = ((box.minY + y) * box.frame.width + box.minX + x) * 4;
        const target = ((offsetY + y) * stripWidth + cursor + x) * 4;
        strip.data[target] = box.frame.data[source] as number;
        strip.data[target + 1] = box.frame.data[source + 1] as number;
        strip.data[target + 2] = box.frame.data[source + 2] as number;
        strip.data[target + 3] = box.frame.data[source + 3] as number;
      }
    }
    cursor += box.width + gap;
  }
  return strip;
}

describe('self-training (--train / --model)', () => {
  it('prints the training options in --help', async () => {
    const result = await run(['--help'], freshDir());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    for (const snippet of [
      '--train <image.png>',
      '--train-name <slug>',
      '--train-epochs <n>',
      '--train-colors <n>',
      '--train-frame-size <n>',
      '--train-frames <n>',
      '--train-columns <n>',
      '--train-rows <n>',
      '--model <training.json>',
      'Training options (--train / --model):',
    ]) {
      expect(result.stdout).toContain(snippet);
    }
  });

  it('trains from a reference PNG strip, writes training.json, and matches the library', async () => {
    const cwd = freshDir();
    const referencePath = path.join(cwd, 'flash_strip.png');
    writePngFile(referencePath, referenceStripImage());

    const result = await run(
      ['--train', 'flash_strip.png', '--train-epochs', '4', '--train-colors', '6', '--json'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const summary = parseJson<TrainSummary>(result.stdout);
    expect(summary.ok).toBe(true);
    expect(summary.command).toBe('train');
    expect(summary.outputs).toHaveLength(1);
    const output = summary.outputs[0]!;
    const outDir = path.join(cwd, 'flash-strip-1');
    expect(output.effect).toBe('flash-strip');
    expect(output.outputDir).toBe(outDir);
    expect(output.sheet).toBe(path.join(outDir, 'sheet.png'));
    expect(output.manifest).toBe(path.join(outDir, 'manifest.json'));
    expect(output.training).toMatchObject({
      model: path.join(outDir, 'training.json'),
      name: 'flash-strip',
      size: 24,
      frames: 6,
      epochs: 4,
      seed: 1,
      colors: 6,
      backgroundKey: null,
    });
    expect(output.training.finalLoss).toBeLessThanOrEqual(output.training.initialLoss);
    expect(output.training.score).toBeCloseTo(1 / (1 + output.training.finalLoss), 12);
    expect(output.training.reference).toEqual({
      width: 144,
      height: 24,
      frames: 6,
      columns: 6,
      rows: 1,
      cellSize: 24,
      layout: 'strip',
    });
    expect(readdirSync(outDir).sort()).toEqual([
      'manifest.json',
      'sheet.json',
      'sheet.png',
      'training.json',
    ]);

    const expectedModel = trainEffectFromImage(readPngFile(referencePath), {
      name: 'flash-strip',
      epochs: 4,
      colors: 6,
    });
    expect(output.training.structure).toBe(expectedModel.structure);
    expect(output.training.ramp).toEqual(expectedModel.ramp);
    expect(
      parseJson<TrainedEffectModel>(readFileSync(path.join(outDir, 'training.json'), 'utf8')),
    ).toEqual(expectedModel);
    const expectedEffect = generateTrainedEffect(expectedModel);
    expect(readManifest(outDir)).toEqual(expectedEffect.manifest);
    expect(imagesEqual(readPngFile(output.sheet), expectedEffect.sheet)).toBe(true);
  });

  it('applies generation options, slugifies the file name, and accepts layout hints', async () => {
    const cwd = freshDir();
    writePngFile(path.join(cwd, 'My_Burst.PNG'), referenceStripImage());

    const result = await run(
      [
        '--train',
        'My_Burst.PNG',
        '--train-epochs',
        '2',
        '--train-frame-size',
        '24',
        '--palette',
        'pico8',
        '--gif',
        '--pngs',
        '-o',
        'out',
        '--json',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const output = parseJson<TrainSummary>(result.stdout).outputs[0]!;
    const outDir = path.join(cwd, 'out');
    expect(output.effect).toBe('my-burst');
    expect(output.outputDir).toBe(outDir);
    expect(output.training.model).toBe(path.join(outDir, 'training.json'));
    expect(output.training.reference.layout).toBe('explicit');
    expect(output.settings).toMatchObject({ seed: 1, size: 24, frames: 6, palette: 'pico8' });
    expect(output.preview).toBe(path.join(outDir, 'preview.gif'));
    expect(output.framesDir).toBe(path.join(outDir, 'frames'));
    expect(readdirSync(outDir).sort()).toEqual([
      'frames',
      'manifest.json',
      'preview.gif',
      'sheet.json',
      'sheet.png',
      'training.json',
    ]);
    expect(readdirSync(output.framesDir as string).sort()).toEqual(
      [0, 1, 2, 3, 4, 5].map((index) => `my-burst_${index}.png`),
    );
  });

  it('separates reference layout hints from output options and normalizes --train-name', async () => {
    const cwd = freshDir();
    writePngFile(path.join(cwd, 'ref.png'), referenceStripImage());

    const result = await run(
      [
        '--train',
        'ref.png',
        '--train-frames',
        '6',
        '--train-name',
        'Custom-Trained',
        '--train-epochs',
        '1',
        '--frames',
        '3',
        '--json',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const output = parseJson<TrainSummary>(result.stdout).outputs[0]!;
    expect(output.effect).toBe('custom-trained');
    expect(output.outputDir).toBe(path.join(cwd, 'custom-trained-1'));
    expect(output.count).toBe(3);
    expect(output.settings).toMatchObject({ seed: 1, size: 24, frames: 3 });
    expect(output.training.frames).toBe(6);
    expect(output.training.epochs).toBe(1);
    expect(output.training.reference).toEqual({
      width: 144,
      height: 24,
      frames: 6,
      columns: 6,
      rows: 1,
      cellSize: 24,
      layout: 'grid',
    });
  });

  it('logs training progress and written files in text mode', async () => {
    const cwd = freshDir();
    writePngFile(path.join(cwd, 'reference.png'), referenceStripImage());

    const result = await run(['--train', 'reference.png', '--train-epochs', '1', '-o', 'out'], cwd);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines[0]).toMatch(
      /^trained reference from reference\.png: (?:burst|ring|plume|cone|comet|slash|static) structure, 1 epoch, loss \d+\.\d{4} -> \d+\.\d{4}, score \d+\.\d{4}, \d+ colors, reference 6 frames \(strip\)$/,
    );
    expect(lines).toContain(`Wrote ${path.join('out', 'sheet.png')}`);
    expect(lines).toContain(`Wrote ${path.join('out', 'training.json')}`);
  });

  it('auto-keys an opaque background and trains a slash structure', async () => {
    const cwd = freshDir();
    writePngFile(path.join(cwd, 'slash.png'), slashReferenceImage());

    const jsonResult = await run(['--train', 'slash.png', '--train-epochs', '6', '--json'], cwd);
    expect(jsonResult.code).toBe(0);
    expect(jsonResult.stderr).toBe('');
    const output = parseJson<TrainSummary>(jsonResult.stdout).outputs[0]!;
    expect(output.effect).toBe('slash');
    expect(output.training.structure).toBe('slash');
    expect(output.training.backgroundKey).toBe('#010101');
    expect(output.training.ramp).not.toContain('#010101');
    expect(output.training.score).toBeGreaterThan(0.75);
    expect(output.training.reference).toEqual({
      width: 24,
      height: 24,
      frames: 1,
      columns: 1,
      rows: 1,
      cellSize: 24,
      layout: 'single',
    });
    const saved = parseJson<TrainedEffectModel>(
      readFileSync(path.join(cwd, 'slash-1', 'training.json'), 'utf8'),
    );
    expect(saved.structure).toBe('slash');
    expect(saved.training.backgroundKey).toBe('#010101');

    const textResult = await run(['--train', 'slash.png', '--train-epochs', '1', '-o', 'out'], cwd);
    expect(textResult.code).toBe(0);
    expect(textResult.stderr).toBe('');
    expect(textResult.stdout.split('\n')[0]).toMatch(
      /^trained slash from slash\.png: slash structure, 1 epoch, loss \d+\.\d{4} -> \d+\.\d{4}, score \d+\.\d{4}, \d+ colors, keyed background #010101, reference 1 frame \(single\)$/,
    );
  });

  it('trains a trimmed comet strip and reports the comet structure and trimmed layout', async () => {
    const cwd = freshDir();
    const referencePath = path.join(cwd, 'comet.png');
    writePngFile(referencePath, cometTrimmedStripImage());

    const result = await run(
      ['--train', 'comet.png', '--train-epochs', '4', '--train-colors', '6', '--json'],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const output = parseJson<TrainSummary>(result.stdout).outputs[0]!;
    expect(output.effect).toBe('comet');
    expect(output.training.structure).toBe('comet');
    expect(output.training.size).toBe(20);
    expect(output.training.frames).toBe(4);
    expect(output.training.score).toBeGreaterThan(0.75);
    expect(output.training.reference).toEqual({
      width: 66,
      height: 16,
      frames: 4,
      columns: 4,
      rows: 1,
      cellSize: 20,
      layout: 'trimmed',
    });

    const expectedModel = trainEffectFromImage(readPngFile(referencePath), {
      name: 'comet',
      epochs: 4,
      colors: 6,
    });
    expect(
      parseJson<TrainedEffectModel>(readFileSync(path.join(cwd, 'comet-1', 'training.json'), 'utf8')),
    ).toEqual(expectedModel);
  });

  it('regenerates from a saved training.json with --model and generation options', async () => {
    const cwd = freshDir();
    const referencePath = path.join(cwd, 'ref.png');
    writePngFile(referencePath, referenceStripImage());
    const trained = trainEffectFromImage(readPngFile(referencePath), {
      name: 'saved-burst',
      epochs: 2,
    });
    const modelPath = path.join(cwd, 'model.json');
    writeFileSync(modelPath, `${JSON.stringify(trained, null, 2)}\n`, 'utf8');

    const result = await run(
      [
        '--model',
        'model.json',
        '--size',
        '32',
        '--scale',
        '2',
        '--flip-x',
        '--outline',
        '#1a0d1f',
        '--json',
      ],
      cwd,
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');

    const summary = parseJson<ModelGenerateSummary>(result.stdout);
    expect(summary.ok).toBe(true);
    expect(summary.command).toBe('generate');
    expect(summary.outputs).toHaveLength(1);
    const output = summary.outputs[0]!;
    const outDir = path.join(cwd, 'saved-burst-1');
    expect(output.effect).toBe('saved-burst');
    expect(output.outputDir).toBe(outDir);
    expect(output.model).toBe(modelPath);
    expect(output.structure).toBe(trained.structure);
    expect(output.score).toBe(trained.training.score);
    expect(output.settings).toMatchObject({
      seed: 1,
      size: 32,
      frames: 6,
      scale: 2,
      flipX: true,
      outline: '#1a0d1f',
    });
    expect(readdirSync(outDir).sort()).toEqual(['manifest.json', 'sheet.json', 'sheet.png']);

    const expected = generateTrainedEffect(trained, {
      size: 32,
      scale: 2,
      flipX: true,
      outline: '#1a0d1f',
    });
    expect(readManifest(outDir)).toEqual(expected.manifest);
    expect(imagesEqual(readPngFile(output.sheet), expected.sheet)).toBe(true);
  });

  it('rejects missing inputs and conflicting flags without writing', async () => {
    const cwd = freshDir();
    const cases: ReadonlyArray<{ args: string[]; error: string }> = [
      {
        args: ['--train', 'missing.png'],
        error: 'vfx-forge: error: Reference image not found: "missing.png".\n',
      },
      {
        args: ['--model', 'missing.json'],
        error: 'vfx-forge: error: Trained model file not found: "missing.json".\n',
      },
      {
        args: ['--train', 'missing.png', '--model', 'missing.json'],
        error: 'vfx-forge: error: Specify either --train or --model, not both.\n',
      },
      {
        args: ['explosion', '--train', 'missing.png'],
        error: 'vfx-forge: error: Effect names cannot be combined with --train.\n',
      },
      {
        args: ['explosion', '--model', 'missing.json'],
        error: 'vfx-forge: error: Effect names cannot be combined with --model.\n',
      },
      {
        args: ['explosion', '--train-epochs', '4'],
        error: 'vfx-forge: error: --train-epochs requires --train.\n',
      },
    ];
    for (const testCase of cases) {
      const result = await run(testCase.args, cwd);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(testCase.error);
    }
    expect(readdirSync(cwd)).toEqual([]);
  });

  it('validates training options and model files', async () => {
    const cwd = freshDir();
    const referencePath = path.join(cwd, 'reference.png');
    writePngFile(referencePath, referenceStripImage());
    writeFileSync(path.join(cwd, 'bad.json'), '{"version":2}', 'utf8');
    writeFileSync(path.join(cwd, 'broken.json'), '{not json', 'utf8');
    writeFileSync(path.join(cwd, 'not-a-png.png'), 'hello', 'utf8');
    const model = trainEffectFromImage(readPngFile(referencePath), { epochs: 1 });
    writeFileSync(path.join(cwd, 'model.json'), `${JSON.stringify(model)}\n`, 'utf8');

    const cases: ReadonlyArray<{ args: string[]; error: string }> = [
      {
        args: ['--train', ''],
        error: 'vfx-forge: error: Invalid --train "": expected a path to a reference PNG image.\n',
      },
      {
        args: ['--model', ''],
        error: 'vfx-forge: error: Invalid --model "": expected a path to a trained model JSON file.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-epochs', '0'],
        error: 'vfx-forge: error: Invalid --train-epochs "0": expected an integer between 1 and 32.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-epochs', '33'],
        error: 'vfx-forge: error: Invalid --train-epochs "33": expected an integer between 1 and 32.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-colors', '1'],
        error: 'vfx-forge: error: Invalid --train-colors "1": expected an integer between 2 and 64.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-colors', '65'],
        error: 'vfx-forge: error: Invalid --train-colors "65": expected an integer between 2 and 64.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-frame-size', '1'],
        error: 'vfx-forge: error: Invalid --train-frame-size "1": expected an integer >= 2.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-frames', '0'],
        error: 'vfx-forge: error: Invalid --train-frames "0": expected an integer between 1 and 64.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-columns', '0'],
        error: 'vfx-forge: error: Invalid --train-columns "0": expected an integer >= 1.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-rows', '0'],
        error: 'vfx-forge: error: Invalid --train-rows "0": expected an integer >= 1.\n',
      },
      {
        args: ['--train', 'reference.png', '--train-name', 'Bad Name'],
        error:
          'vfx-forge: error: Invalid --train-name "Bad Name": expected a lowercase slug (a-z, 0-9, single hyphens, at most 48 characters).\n',
      },
      {
        args: ['--model', 'model.json', '--train-name', 'x'],
        error: 'vfx-forge: error: --train-name requires --train.\n',
      },
      {
        args: ['--model', 'bad.json'],
        error: 'vfx-forge: error: Unsupported trained model version 2 (expected 3).\n',
      },
      {
        args: ['--train', '.'],
        error: 'vfx-forge: error: Reference image not found: ".".\n',
      },
    ];
    for (const testCase of cases) {
      const result = await run(testCase.args, cwd);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(testCase.error);
    }

    const brokenJson = await run(['--model', 'broken.json'], cwd);
    expect(brokenJson.code).toBe(1);
    expect(brokenJson.stderr.startsWith('vfx-forge: error: Could not read trained model "broken.json": ')).toBe(true);

    const badPng = await run(['--train', 'not-a-png.png'], cwd);
    expect(badPng.code).toBe(1);
    expect(badPng.stderr.startsWith('vfx-forge: error: Could not read reference image "not-a-png.png": ')).toBe(true);

    expect(readdirSync(cwd).sort()).toEqual([
      'bad.json',
      'broken.json',
      'model.json',
      'not-a-png.png',
      'reference.png',
    ]);
  });

  it('reports training errors through the JSON envelope', async () => {
    const result = await run(['--train', 'missing.png', '--json'], freshDir());
    expect(result.code).toBe(1);
    expect(result.stderr).toBe('');
    expect(parseJson<unknown>(result.stdout)).toEqual({
      ok: false,
      error: 'Reference image not found: "missing.png".',
    });
  });
});
