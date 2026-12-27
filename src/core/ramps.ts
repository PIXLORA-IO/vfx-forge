import { parseHexColor } from 'pixel-snap';
import type { EffectTheme, RGBA } from '../types';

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

/** Icy frost: white, pale cyan, light ice blue, sky blue, deep blue, navy. */
export const ICE_RAMP: readonly RGBA[] = Object.freeze([
  '#ffffff',
  '#dcf7ff',
  '#9be6ff',
  '#5cc0f5',
  '#3184d6',
  '#1c3f8a',
].map(rgba));

/** Tidal water: foam white, pale aqua, bright cyan, sea blue, deep blue, abyss blue. */
export const WATER_RAMP: readonly RGBA[] = Object.freeze([
  '#f2fdff',
  '#bdf0ff',
  '#63c8f5',
  '#2b8fd8',
  '#1c5aa8',
  '#0e2f68',
].map(rgba));

/** Venom and acid: pale lime, toxic green, leaf green, moss, dark green, near-black green. */
export const POISON_RAMP: readonly RGBA[] = Object.freeze([
  '#f6ffd8',
  '#c8f06a',
  '#7fd13b',
  '#3d9a3a',
  '#1f5e2e',
  '#123322',
].map(rgba));

/** Radiant light: white, warm cream, gold, amber, bronze, deep brown. */
export const HOLY_RAMP: readonly RGBA[] = Object.freeze([
  '#ffffff',
  '#fff8d6',
  '#ffe89a',
  '#f9cf58',
  '#d99a2e',
  '#8f5a16',
].map(rgba));

/** Umbral shade: pale lavender, muted violet, dusky purple, deep indigo, dark plum, near-black. */
export const SHADOW_RAMP: readonly RGBA[] = Object.freeze([
  '#d8d0f0',
  '#9a8fd8',
  '#6558b4',
  '#40358a',
  '#261f5c',
  '#110e33',
].map(rgba));

/** Arcane magic: white, lilac, orchid, bright purple, royal purple, dark violet. */
export const ARCANE_RAMP: readonly RGBA[] = Object.freeze([
  '#ffffff',
  '#eed4ff',
  '#d09bff',
  '#9b5ef0',
  '#5f30b8',
  '#2a1257',
].map(rgba));

/** Plasma discharge: pink-white, hot pink, magenta, violet, deep purple, dark indigo. */
export const PLASMA_RAMP: readonly RGBA[] = Object.freeze([
  '#fff7ff',
  '#ffd0f5',
  '#ff7ae0',
  '#c83bd6',
  '#6a2ab0',
  '#2e125c',
].map(rgba));

/** Crimson blood: pale pink, salmon, bright red, dark red, maroon, near-black crimson. */
export const BLOOD_RAMP: readonly RGBA[] = Object.freeze([
  '#ffe0d6',
  '#ff8a6a',
  '#e83a3a',
  '#a81f2e',
  '#6b1024',
  '#360818',
].map(rgba));

/** Treasure gold: pale cream, bright yellow, amber gold, ochre, brown, dark umber. */
export const GOLD_RAMP: readonly RGBA[] = Object.freeze([
  '#fffbe0',
  '#ffe66a',
  '#ffc02e',
  '#e08a1a',
  '#a35a10',
  '#5c2f08',
].map(rgba));

/** Spectral mist: white, pale seafoam, mint, teal, ocean teal, deep slate blue. */
export const GHOST_RAMP: readonly RGBA[] = Object.freeze([
  '#ffffff',
  '#e0fff8',
  '#a6f0e6',
  '#62c6c9',
  '#3a8a9c',
  '#1f4a66',
].map(rgba));

/** Molten lava: pale yellow, orange, red-orange, crimson, dark red, charred maroon. */
export const LAVA_RAMP: readonly RGBA[] = Object.freeze([
  '#fff3b0',
  '#ffb52e',
  '#ff6a1f',
  '#d42a1a',
  '#7a1512',
  '#3a0d0d',
].map(rgba));

/** Gale wind: white, pale mint, light seafoam, soft jade, teal, deep teal. */
export const WIND_RAMP: readonly RGBA[] = Object.freeze([
  '#ffffff',
  '#e8fff6',
  '#b6f0dc',
  '#7fd6b8',
  '#4fa69a',
  '#2a6b6e',
].map(rgba));

/** Canonical ramp per themed effect family, ordered hot/bright to cool/dark. */
export const THEME_RAMPS: Readonly<Record<EffectTheme, readonly RGBA[]>> = Object.freeze({
  fire: FIRE_RAMP,
  ice: ICE_RAMP,
  water: WATER_RAMP,
  storm: ENERGY_RAMP,
  nature: HEAL_RAMP,
  poison: POISON_RAMP,
  holy: HOLY_RAMP,
  shadow: SHADOW_RAMP,
  arcane: ARCANE_RAMP,
  plasma: PLASMA_RAMP,
  blood: BLOOD_RAMP,
  gold: GOLD_RAMP,
  ghost: GHOST_RAMP,
  lava: LAVA_RAMP,
  earth: ROCK_RAMP,
  wind: WIND_RAMP,
});

/**
 * Resamples a ramp to a target length by nearest-index mapping, so a custom
 * ramp of any length still covers every tier an effect draws with. Returns
 * the ramp unchanged when it already has the requested length.
 */
export function resampleRamp(ramp: readonly RGBA[], length: number): readonly RGBA[] {
  if (length <= 0 || ramp.length === 0) return Object.freeze([]);
  if (ramp.length === length) return ramp;
  const output: RGBA[] = [];
  for (let index = 0; index < length; index += 1) {
    const source = length === 1 ? 0 : Math.round((index * (ramp.length - 1)) / (length - 1));
    output.push(ramp[source] as RGBA);
  }
  return Object.freeze(output);
}

/**
 * Resolves the ramp a renderer should draw with: the custom ramp resampled to
 * the canonical ramp's length, or the canonical ramp itself when no override
 * is set.
 */
export function resolveRamp(
  custom: readonly RGBA[] | undefined,
  base: readonly RGBA[],
): readonly RGBA[] {
  if (custom === undefined) return base;
  return resampleRamp(custom, base.length);
}

