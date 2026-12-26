import type { RGBA, SlashDirection } from '../../../types';

/** Clamps a tier index into the ramp; overlarge indices use the deepest tier. */
export function rampColor(ramp: readonly RGBA[], index: number): RGBA {
  const floored = Math.floor(index);
  const tier = floored < 0 ? 0 : floored > ramp.length - 1 ? ramp.length - 1 : floored;
  return ramp[tier] as RGBA;
}

/** Axis rotation for beams, trails, and slashes: horizontal, vertical, or diagonal. */
export function axisRotation(direction: SlashDirection): number {
  return direction === 'horizontal' ? 0 : direction === 'vertical' ? Math.PI / 2 : Math.PI / 4;
}
