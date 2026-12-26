import { parseHexColor } from 'pixel-snap';
import type { RGBA } from '../types';

function rgba(hex: string): RGBA {
  const { r, g, b } = parseHexColor(hex);
  return { r, g, b, a: 255 };
}

/**
 * Canonical effect ramps, ordered hot/bright to cool/dark. Effects render with
 * these colors; palette locking maps them onto the target palette afterwards.
 */

/** Fire core to charred edge: white-hot, yellow, orange, red, brick, dark red. */
export const FIRE_RAMP: readonly RGBA[] = Object.freeze([
  '#fff8dc',
  '#ffe066',
  '#ffb020',
  '#f26522',
  '#b32424',
  '#5c1a1b',
].map(rgba));

/** Cooling smoke: light to dark. */
export const SMOKE_RAMP: readonly RGBA[] = Object.freeze([
  '#c9d1de',
  '#8b95a8',
  '#586174',
  '#343b4a',
].map(rgba));

/** Electric energy: white core, pale cyan, sky blue, deep blue, navy. */
export const ENERGY_RAMP: readonly RGBA[] = Object.freeze([
  '#ffffff',
  '#c8f4ff',
  '#5bc8ff',
  '#2f7fe0',
  '#1f3f8f',
].map(rgba));

/** Blade arc: white, pale cyan, sky blue, steel blue. */
export const SLASH_RAMP: readonly RGBA[] = Object.freeze([
  '#ffffff',
  '#d7f4ff',
  '#8fd0ff',
  '#4f7fd0',
].map(rgba));

/** Rock and rubble: light tan to dark charcoal. */
export const ROCK_RAMP: readonly RGBA[] = Object.freeze([
  '#c2a78e',
  '#8a7462',
  '#5a4a42',
  '#372e30',
].map(rgba));

/** Healing magic: pale mint, soft green, bright green, leaf, deep pine. */
export const HEAL_RAMP: readonly RGBA[] = Object.freeze([
  '#f2fff5',
  '#aef2bd',
  '#57d67b',
  '#279a58',
  '#155c3b',
].map(rgba));

