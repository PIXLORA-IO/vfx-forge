import type { FacingDirection, ShockwaveShape, SlashDirection } from '../../types';

export interface RenderContext {
  size: number;
  frames: number;
  seed: number;
  direction: SlashDirection;
  facing: FacingDirection;
  shape: ShockwaveShape;
  strikes: number;
}

/** Normalized frame time: 0 on the first frame, 1 on the last. A single frame sits at 0.5. */
export function frameTime(index: number, frames: number): number {
  return frames <= 1 ? 0.5 : index / (frames - 1);
}

/** Checkerboard dither test for 50% stipple patterns. */
export function dither(x: number, y: number): boolean {
  return ((x + y) & 1) === 0;
}
