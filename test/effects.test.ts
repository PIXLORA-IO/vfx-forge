import { describe, expect, it } from 'vitest';
import {
  EFFECT_DESCRIPTORS,
  EFFECT_NAMES,
  ENERGY_RAMP,
  FIRE_RAMP,
  HEAL_RAMP,
  ROCK_RAMP,
  SLASH_RAMP,
  SMOKE_RAMP,
  countOpaque,
  defaultFramesFor,
  isEffectName,
  listEffects,
  renderEffect,
  resolveEffectOptions,
  settingsFromResolved,
} from '../src/index';
import type {
  EffectName,
  EffectOptions,
  FacingDirection,
  RGBA,
  ShockwaveShape,
  SlashDirection,
} from '../src/index';
import { frameListsEqual, opaqueColors } from './helpers';

const EFFECT_CASES: ReadonlyArray<{ effect: EffectName; frames: number; params: string[] }> = [
  { effect: 'explosion', frames: 8, params: [] },
  { effect: 'hit-flash', frames: 4, params: [] },
  { effect: 'shockwave', frames: 6, params: ['shape'] },
  { effect: 'slash', frames: 6, params: ['direction'] },
  { effect: 'lightning', frames: 4, params: ['strikes'] },
  { effect: 'debris', frames: 6, params: [] },
  { effect: 'muzzle-flash', frames: 5, params: ['facing'] },
  { effect: 'beam', frames: 5, params: ['direction'] },
  { effect: 'flame', frames: 8, params: [] },
  { effect: 'spark-burst', frames: 6, params: [] },
  { effect: 'smoke-puff', frames: 7, params: [] },
  { effect: 'heal', frames: 7, params: [] },
];

function rgbaToHex(color: RGBA): string {
  const channel = (value: number): string => value.toString(16).padStart(2, '0');
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
}

function rampHexes(...ramps: ReadonlyArray<ReadonlyArray<RGBA>>): Set<string> {
  const colors = new Set<string>();
  for (const ramp of ramps) {
    for (const color of ramp) colors.add(rgbaToHex(color));
  }
  return colors;
}

function expectThrow(
  fn: () => unknown,
  ctor: new (...args: never[]) => Error,
  pattern: RegExp,
): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ctor);
  expect((caught as Error).message).toMatch(pattern);
}

function allFrameOpaque(frames: ReadonlyArray<{ width: number; height: number; data: Uint8ClampedArray }>): number {
  return frames.reduce((total, frame) => total + countOpaque(frame), 0);
}

describe('effect catalog', () => {
  it('lists all twelve effects in catalog order', () => {
    expect(EFFECT_NAMES).toEqual([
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
    ]);
    expect(Object.isFrozen(EFFECT_DESCRIPTORS)).toBe(true);

    const effects = listEffects();
    expect(effects.map((entry) => entry.name)).toEqual([...EFFECT_NAMES]);
    for (const entry of effects) {
      expect(entry.summary.length).toBeGreaterThan(0);
    }
    for (const expected of EFFECT_CASES) {
      const descriptor = effects.find((entry) => entry.name === expected.effect);
      expect(descriptor).toMatchObject({
        name: expected.effect,
        defaultFrames: expected.frames,
        params: expected.params,
      });
      expect(defaultFramesFor(expected.effect)).toBe(expected.frames);
    }
  });

  it('returns defensive copies from listEffects', () => {
    const first = listEffects();
    const slash = first.find((entry) => entry.name === 'slash');
    slash?.params.push('mutated');
    const second = listEffects();
    expect(second.find((entry) => entry.name === 'slash')?.params).toEqual(['direction']);
    expect(second).not.toBe(first);
  });

  it('guards effect names', () => {
    for (const name of EFFECT_NAMES) {
      expect(isEffectName(name)).toBe(true);
    }
    for (const value of ['', 'Explosion', 'explode', 'nuke', 'hit_flash']) {
      expect(isEffectName(value)).toBe(false);
    }
  });
});

describe('renderEffect defaults', () => {
  for (const { effect, frames: defaultFrames } of EFFECT_CASES) {
    describe(effect, () => {
      const frames = renderEffect(effect, { seed: 11 });

      it('renders the default frame count at the default size', () => {
        expect(frames.length).toBe(defaultFrames);
        for (const frame of frames) {
          expect(frame.width).toBe(32);
          expect(frame.height).toBe(32);
          expect(frame.data.length).toBe(32 * 32 * 4);
        }
      });

      it('starts visible, reaches a peak, and fades out', () => {
        const counts = frames.map((frame) => countOpaque(frame));
        const peak = Math.max(...counts);
        expect(counts[0]).toBeGreaterThan(0);
        expect(peak).toBeGreaterThanOrEqual(counts[0] ?? 0);
        expect(counts[counts.length - 1]).toBeLessThanOrEqual(peak * 0.25);
        expect(counts[counts.length - 1]).toBeLessThan(counts[0] ?? 0);
      });

      it('is deterministic per seed and changes with the seed', () => {
        const again = renderEffect(effect, { seed: 11 });
        expect(frameListsEqual(frames, again)).toBe(true);

        const other = renderEffect(effect, { seed: 12 });
        expect(other.length).toBe(frames.length);
        expect(frameListsEqual(frames, other)).toBe(false);
      });

      it('respects custom frame counts and sizes', () => {
        for (const size of [8, 16, 32, 64]) {
          const custom = renderEffect(effect, { seed: 5, size, frames: 5 });
          expect(custom.length).toBe(5);
          for (const frame of custom) {
            expect(frame.width).toBe(size);
            expect(frame.height).toBe(size);
          }
          expect(countOpaque(custom[0]!)).toBeGreaterThan(0);
        }

        const single = renderEffect(effect, { seed: 5, frames: 1 });
        expect(single.length).toBe(1);
        expect(countOpaque(single[0]!)).toBeGreaterThan(0);
      });

      it('renders only pixels from its canonical ramps', () => {
        const allowed = allowedRamps[effect];
        for (const frame of frames) {
          for (const color of opaqueColors(frame)) {
            expect(allowed.has(color)).toBe(true);
          }
        }
      });
    });
  }
});

const allowedRamps: Record<EffectName, Set<string>> = {
  explosion: rampHexes(FIRE_RAMP, SMOKE_RAMP),
  'hit-flash': rampHexes(FIRE_RAMP),
  shockwave: rampHexes(ENERGY_RAMP),
  slash: rampHexes(SLASH_RAMP),
  lightning: rampHexes(ENERGY_RAMP),
  debris: rampHexes(FIRE_RAMP, ROCK_RAMP),
  'muzzle-flash': rampHexes(FIRE_RAMP),
  beam: rampHexes(ENERGY_RAMP),
  flame: rampHexes(FIRE_RAMP),
  'spark-burst': rampHexes(FIRE_RAMP),
  'smoke-puff': rampHexes(SMOKE_RAMP),
  heal: rampHexes(HEAL_RAMP),
};

describe('per-effect variants', () => {
  it('slash sweeps in three distinct directions', () => {
    const horizontal = renderEffect('slash', { seed: 4 });
    const vertical = renderEffect('slash', { seed: 4, direction: 'vertical' });
    const diagonal = renderEffect('slash', { seed: 4, direction: 'diagonal' });
    for (const frames of [horizontal, vertical, diagonal]) {
      expect(frames.length).toBe(6);
      expect(allFrameOpaque(frames)).toBeGreaterThan(0);
    }
    expect(frameListsEqual(horizontal, vertical)).toBe(false);
    expect(frameListsEqual(horizontal, diagonal)).toBe(false);
    expect(frameListsEqual(vertical, diagonal)).toBe(false);
    expect(frameListsEqual(vertical, renderEffect('slash', { seed: 4, direction: 'vertical' }))).toBe(true);
  });

  it('shockwave ground shape sits lower than the ring shape', () => {
    const ring = renderEffect('shockwave', { seed: 8 });
    const ground = renderEffect('shockwave', { seed: 8, shape: 'ground' });
    expect(frameListsEqual(ring, ground)).toBe(false);
    expect(allFrameOpaque(ground)).toBeGreaterThan(0);

    const centroidY = (frames: ReturnType<typeof renderEffect>): number => {
      let sum = 0;
      let count = 0;
      for (const frame of frames) {
        for (let y = 0; y < frame.height; y += 1) {
          for (let x = 0; x < frame.width; x += 1) {
            if ((frame.data[(y * frame.width + x) * 4 + 3] ?? 0) === 0) continue;
            sum += y;
            count += 1;
          }
        }
      }
      return count === 0 ? 0 : sum / count;
    };
    expect(centroidY(ground)).toBeGreaterThan(centroidY(ring));
  });

  it('lightning draws more pixels as strikes increase', () => {
    const single = renderEffect('lightning', { seed: 6 });
    const double = renderEffect('lightning', { seed: 6, strikes: 2 });
    const triple = renderEffect('lightning', { seed: 6, strikes: 3 });
    const quad = renderEffect('lightning', { seed: 6, strikes: 4 });
    const variants = [single, double, triple, quad];
    for (const frames of variants) {
      expect(frames.length).toBe(4);
      expect(countOpaque(frames[0]!)).toBeGreaterThan(0);
    }
    for (let i = 0; i < variants.length; i += 1) {
      for (let j = i + 1; j < variants.length; j += 1) {
        expect(frameListsEqual(variants[i]!, variants[j]!)).toBe(false);
      }
    }
    expect(countOpaque(triple[0]!)).toBeGreaterThan(countOpaque(single[0]!));
    expect(countOpaque(quad[0]!)).toBeGreaterThan(countOpaque(single[0]!));
  });

  it('beam shoots in three distinct directions', () => {
    const horizontal = renderEffect('beam', { seed: 4 });
    const vertical = renderEffect('beam', { seed: 4, direction: 'vertical' });
    const diagonal = renderEffect('beam', { seed: 4, direction: 'diagonal' });
    for (const frames of [horizontal, vertical, diagonal]) {
      expect(frames.length).toBe(5);
      expect(allFrameOpaque(frames)).toBeGreaterThan(0);
    }
    expect(frameListsEqual(horizontal, vertical)).toBe(false);
    expect(frameListsEqual(horizontal, diagonal)).toBe(false);
    expect(frameListsEqual(vertical, diagonal)).toBe(false);
    expect(frameListsEqual(vertical, renderEffect('beam', { seed: 4, direction: 'vertical' }))).toBe(true);
  });

  it('muzzle-flash fires toward all four facings', () => {
    const facings: FacingDirection[] = ['right', 'left', 'up', 'down'];
    const variants = facings.map((facing) => renderEffect('muzzle-flash', { seed: 4, facing }));
    for (const frames of variants) {
      expect(frames.length).toBe(5);
      expect(allFrameOpaque(frames)).toBeGreaterThan(0);
    }
    for (let i = 0; i < variants.length; i += 1) {
      for (let j = i + 1; j < variants.length; j += 1) {
        expect(frameListsEqual(variants[i]!, variants[j]!)).toBe(false);
      }
    }
    // The default facing is "right".
    expect(frameListsEqual(variants[0]!, renderEffect('muzzle-flash', { seed: 4 }))).toBe(true);

    const centroid = (frames: ReturnType<typeof renderEffect>): { x: number; y: number } => {
      let sx = 0;
      let sy = 0;
      let count = 0;
      for (const frame of frames) {
        for (let y = 0; y < frame.height; y += 1) {
          for (let x = 0; x < frame.width; x += 1) {
            if ((frame.data[(y * frame.width + x) * 4 + 3] ?? 0) === 0) continue;
            sx += x;
            sy += y;
            count += 1;
          }
        }
      }
      return { x: sx / count, y: sy / count };
    };
    const [right, left, up, down] = variants as [
      ReturnType<typeof renderEffect>,
      ReturnType<typeof renderEffect>,
      ReturnType<typeof renderEffect>,
      ReturnType<typeof renderEffect>,
    ];
    expect(centroid(right).x).toBeGreaterThan(centroid(left).x);
    expect(centroid(down).y).toBeGreaterThan(centroid(up).y);
  });

  it('spark-burst streaks spread outward from the central pop', () => {
    const frames = renderEffect('spark-burst', { seed: 6 });
    const bounds = (frame: (typeof frames)[number]): { width: number; height: number } => {
      let minX = frame.width;
      let maxX = -1;
      let minY = frame.height;
      let maxY = -1;
      for (let y = 0; y < frame.height; y += 1) {
        for (let x = 0; x < frame.width; x += 1) {
          if ((frame.data[(y * frame.width + x) * 4 + 3] ?? 0) === 0) continue;
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
      return { width: maxX - minX + 1, height: maxY - minY + 1 };
    };
    const pop = bounds(frames[0]!);
    const burst = bounds(frames[1]!);
    expect(pop.width).toBeLessThanOrEqual(8);
    expect(burst.width).toBeGreaterThan(pop.width * 2);
    expect(burst.height).toBeGreaterThan(pop.height * 2);
  });

  it('smoke-puff drifts upward while it swells', () => {
    const frames = renderEffect('smoke-puff', { seed: 6 });
    const centroidY = (frame: (typeof frames)[number]): number => {
      let sum = 0;
      let count = 0;
      for (let y = 0; y < frame.height; y += 1) {
        for (let x = 0; x < frame.width; x += 1) {
          if ((frame.data[(y * frame.width + x) * 4 + 3] ?? 0) === 0) continue;
          sum += y;
          count += 1;
        }
      }
      return count === 0 ? 0 : sum / count;
    };
    expect(centroidY(frames[3]!)).toBeLessThan(centroidY(frames[0]!));
  });
});

describe('resolveEffectOptions', () => {
  it('resolves documented defaults', () => {
    expect(resolveEffectOptions('explosion')).toEqual({
      effect: 'explosion',
      seed: 1,
      size: 32,
      frames: 8,
      fps: 12,
      palette: null,
      colors: null,
      metric: 'euclidean',
      scale: 1,
      columns: 3,
      padding: 0,
      format: 'phaser',
      direction: 'horizontal',
      facing: 'right',
      shape: 'ring',
      strikes: 1,
    });
    expect(resolveEffectOptions('hit-flash').frames).toBe(4);
    expect(resolveEffectOptions('slash').frames).toBe(6);
    expect(resolveEffectOptions('muzzle-flash').frames).toBe(5);
    expect(resolveEffectOptions('flame').frames).toBe(8);
  });

  it('computes columns as ceil(sqrt(frames)) unless given', () => {
    expect(resolveEffectOptions('explosion', { frames: 1 }).columns).toBe(1);
    expect(resolveEffectOptions('explosion', { frames: 5 }).columns).toBe(3);
    expect(resolveEffectOptions('explosion', { frames: 9 }).columns).toBe(3);
    expect(resolveEffectOptions('explosion', { frames: 16 }).columns).toBe(4);
    expect(resolveEffectOptions('explosion', { frames: 8, columns: 8 }).columns).toBe(8);
  });

  it('accepts inline palettes and trims string palette names', () => {
    const inline = { name: 'duo', colors: [{ r: 255, g: 0, b: 0 }, { r: 0, g: 0, b: 255 }] };
    const resolvedInline = resolveEffectOptions('explosion', { palette: inline });
    expect(resolvedInline.palette).toEqual(inline);

    const resolvedNamed = resolveEffectOptions('explosion', { palette: '  pico8  ' });
    expect(resolvedNamed.palette).toBe('pico8');
  });

  it('builds JSON-friendly manifest settings', () => {
    const named = settingsFromResolved(resolveEffectOptions('slash', { palette: 'pico8', direction: 'diagonal' }));
    expect(named).toEqual({
      seed: 1,
      size: 32,
      frames: 6,
      fps: 12,
      palette: 'pico8',
      colors: null,
      metric: 'euclidean',
      scale: 1,
      columns: 3,
      padding: 0,
      format: 'phaser',
      direction: 'diagonal',
      facing: 'right',
      shape: 'ring',
      strikes: 1,
    });

    const inline = settingsFromResolved(
      resolveEffectOptions('explosion', { colors: 8, metric: 'perceptual' }),
    );
    expect(inline.palette).toBeNull();
    expect(inline.colors).toBe(8);
    expect(inline.metric).toBe('perceptual');

    const namedInline = settingsFromResolved(
      resolveEffectOptions('explosion', { palette: { name: 'duo', colors: [{ r: 1, g: 2, b: 3 }] } }),
    );
    expect(namedInline.palette).toBe('duo');
  });

  it('validates every option, including unused per-effect ones', () => {
    expectThrow(
      () => renderEffect('nuke' as EffectName),
      RangeError,
      /Unknown effect "nuke"\. Expected one of: explosion, hit-flash, shockwave, slash, lightning, debris, muzzle-flash, beam, flame, spark-burst, smoke-puff, heal\./,
    );
    expectThrow(
      () => renderEffect('explosion', null as unknown as EffectOptions),
      TypeError,
      /options must be an object\./,
    );
    expectThrow(
      () => renderEffect('explosion', [] as unknown as EffectOptions),
      TypeError,
      /options must be an object\./,
    );

    for (const size of [7, 129, 12.5, Number.NaN]) {
      expectThrow(
        () => renderEffect('explosion', { size }),
        RangeError,
        /size must be an integer between 8 and 128/,
      );
    }
    for (const frames of [0, 65, 2.5]) {
      expectThrow(
        () => renderEffect('explosion', { frames }),
        RangeError,
        /frames must be an integer between 1 and 64/,
      );
    }
    for (const seed of [-1, 1.5, 0x1_0000_0000]) {
      expectThrow(
        () => renderEffect('explosion', { seed }),
        RangeError,
        /seed must be an integer between 0 and 4294967295/,
      );
    }
    for (const fps of [0, -4, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectThrow(
        () => renderEffect('explosion', { fps }),
        RangeError,
        /fps must be a positive number/,
      );
    }
    expectThrow(
      () => renderEffect('explosion', { metric: 'lab' as 'euclidean' }),
      RangeError,
      /metric must be "euclidean" or "perceptual"/,
    );
    expectThrow(
      () => renderEffect('explosion', { palette: 'pico8', colors: 8 }),
      Error,
      /Specify either "colors" or "palette", not both\./,
    );
    expectThrow(
      () => renderEffect('explosion', { palette: '   ' }),
      Error,
      /Palette source must not be empty\./,
    );
    expectThrow(
      () => renderEffect('explosion', { palette: 'nope' }),
      Error,
      /Unknown palette "nope"/,
    );
    expectThrow(
      () => renderEffect('explosion', { palette: 123 as unknown as string }),
      TypeError,
      /palette must be a palette name/,
    );
    for (const colors of [0, 65537, 2.5]) {
      expectThrow(
        () => renderEffect('explosion', { colors }),
        RangeError,
        /colors must be an integer between 1 and 65536/,
      );
    }
    for (const scale of [0, 1.5]) {
      expectThrow(
        () => renderEffect('explosion', { scale }),
        RangeError,
        /scale must be an integer >= 1/,
      );
    }
    for (const padding of [-1, 1.5]) {
      expectThrow(
        () => renderEffect('explosion', { padding }),
        RangeError,
        /padding must be an integer >= 0/,
      );
    }
    expectThrow(
      () => renderEffect('explosion', { columns: 0 }),
      RangeError,
      /columns must be an integer >= 1/,
    );
    expectThrow(
      () => renderEffect('explosion', { columns: 9 }),
      RangeError,
      /columns \(9\) cannot exceed the number of frames \(8\)/,
    );
    expectThrow(
      () => renderEffect('explosion', { format: 'json' as 'phaser' }),
      RangeError,
      /Unsupported metadata format "json"/,
    );
    expectThrow(
      () => renderEffect('explosion', { direction: 'left' as SlashDirection }),
      RangeError,
      /direction must be one of: horizontal, vertical, diagonal/,
    );
    expectThrow(
      () => renderEffect('explosion', { facing: 'diagonal' as FacingDirection }),
      RangeError,
      /facing must be one of: right, left, up, down/,
    );
    expectThrow(
      () => renderEffect('explosion', { shape: 'dome' as ShockwaveShape }),
      RangeError,
      /shape must be one of: ring, ground/,
    );
    for (const strikes of [0, 5, 1.5]) {
      expectThrow(
        () => renderEffect('explosion', { strikes }),
        RangeError,
        /strikes must be an integer between 1 and 4/,
      );
    }

    // Unused per-effect options are still validated for effects that ignore them.
    expectThrow(
      () => renderEffect('slash', { strikes: 9 }),
      RangeError,
      /strikes must be an integer between 1 and 4/,
    );
    expectThrow(
      () => renderEffect('slash', { shape: 'dome' as ShockwaveShape }),
      RangeError,
      /shape must be one of: ring, ground/,
    );
    expectThrow(
      () => renderEffect('lightning', { direction: 'left' as SlashDirection }),
      RangeError,
      /direction must be one of: horizontal, vertical, diagonal/,
    );
    expectThrow(
      () => renderEffect('flame', { facing: 'sideways' as FacingDirection }),
      RangeError,
      /facing must be one of: right, left, up, down/,
    );
  });

  it('validates palette names even when only rendering raw frames', () => {
    expectThrow(
      () => renderEffect('hit-flash', { palette: 'does-not-exist' }),
      Error,
      /Unknown palette "does-not-exist"/,
    );
    // A valid palette passes validation but renderEffect stays in raw canonical colors.
    const raw = renderEffect('hit-flash', { seed: 3, frames: 3 });
    const withPalette = renderEffect('hit-flash', { seed: 3, frames: 3, palette: 'pico8' });
    expect(frameListsEqual(raw, withPalette)).toBe(true);
  });
});
