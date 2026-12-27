import type { FacingDirection, RGBA, ShockwaveShape, SlashDirection } from '../../types';

export interface RenderContext {
  size: number;
  frames: number;
  seed: number;
  direction: SlashDirection;
  facing: FacingDirection;
  shape: ShockwaveShape;
  strikes: number;
  /** Custom hot-to-cool ramp from options.ramp; undefined uses the effect's canonical ramp. */
  ramp?: readonly RGBA[];
}

/** Normalized frame time: 0 on the first frame, 1 on the last. A single frame sits at 0.5. */
export function frameTime(index: number, frames: number): number {
  return frames <= 1 ? 0.5 : index / (frames - 1);
}

/** Checkerboard dither test for 50% stipple patterns. */
export function dither(x: number, y: number): boolean {
  return ((x + y) & 1) === 0;
}
