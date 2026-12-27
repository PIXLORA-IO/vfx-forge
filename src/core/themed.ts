import type { EffectForm, EffectTheme, PixelGrid, RGBA } from '../types';
import { renderBeam } from './effects/themed/beam';
import { renderBurst } from './effects/themed/burst';
import { renderChain } from './effects/themed/chain';
import { renderCloud } from './effects/themed/cloud';
import { renderCyclone } from './effects/themed/cyclone';
import { renderFlare } from './effects/themed/flare';
import { renderGeyser } from './effects/themed/geyser';
import { renderMotes } from './effects/themed/motes';
import { renderNova } from './effects/themed/nova';
import { renderOrb } from './effects/themed/orb';
import { renderPillar } from './effects/themed/pillar';
import { renderRain } from './effects/themed/rain';
import { renderRune } from './effects/themed/rune';
import { renderShatter } from './effects/themed/shatter';
import { renderShards } from './effects/themed/shards';
import { renderShield } from './effects/themed/shield';
import { renderSlash } from './effects/themed/slash';
import { renderTrail } from './effects/themed/trail';
import { renderVortex } from './effects/themed/vortex';
import { renderWave } from './effects/themed/wave';
import type { RenderContext } from './effects/util';
import { THEME_RAMPS, resolveRamp } from './ramps';

export interface EffectThemeDescriptor {
  name: EffectTheme;
  label: string;
}

export interface EffectFormDescriptor {
  name: EffectForm;
  summary: string;
  defaultFrames: number;
  params: readonly string[];
}

type ThemedRenderer = (ctx: RenderContext, ramp: readonly RGBA[]) => PixelGrid[];

/** Themed families, each rendered through one of the shared effect forms. */
export const EFFECT_THEMES: readonly EffectThemeDescriptor[] = Object.freeze(
  (
    [
      { name: 'fire', label: 'Fire' },
      { name: 'ice', label: 'Ice' },
      { name: 'water', label: 'Water' },
      { name: 'storm', label: 'Storm' },
      { name: 'nature', label: 'Nature' },
      { name: 'poison', label: 'Poison' },
      { name: 'holy', label: 'Holy' },
      { name: 'shadow', label: 'Shadow' },
      { name: 'arcane', label: 'Arcane' },
      { name: 'plasma', label: 'Plasma' },
      { name: 'blood', label: 'Blood' },
      { name: 'gold', label: 'Gold' },
      { name: 'ghost', label: 'Ghost' },
      { name: 'lava', label: 'Lava' },
      { name: 'earth', label: 'Earth' },
      { name: 'wind', label: 'Wind' },
    ] as EffectThemeDescriptor[]
  ).map((theme) => Object.freeze({ ...theme })),
);

/** Shared effect forms; every form works with every theme and picks up its ramp. */
export const EFFECT_FORMS: readonly EffectFormDescriptor[] = Object.freeze(
  (
    [
      { name: 'burst', summary: 'radial streaks bursting outward from a central pop', defaultFrames: 6, params: [] },
      {
        name: 'nova',
        summary: 'expanding energy ring with a shrinking core flash and a dithered echo',
        defaultFrames: 6,
        params: [],
      },
      {
        name: 'wave',
        summary: 'expanding shockwave that thins, cracks, and dithers away',
        defaultFrames: 6,
        params: ['shape'],
      },
      {
        name: 'beam',
        summary: 'focused beam with a bright core, halo, and pulsing dithered glow',
        defaultFrames: 5,
        params: ['direction'],
      },
      {
        name: 'slash',
        summary: 'crescent blade sweep with a hot leading edge and a thinning tail',
        defaultFrames: 6,
        params: ['direction'],
      },
      {
        name: 'shards',
        summary: 'angular crystal shards flying outward along gravity arcs',
        defaultFrames: 6,
        params: [],
      },
      {
        name: 'pillar',
        summary: 'column of energy rising from the ground in a swaying, fading spire',
        defaultFrames: 7,
        params: [],
      },
      { name: 'geyser', summary: 'upward jet of droplets erupting from a ground ring', defaultFrames: 7, params: [] },
      {
        name: 'orb',
        summary: 'pulsing sphere with a bright core, dithered glow, and orbiting sparks',
        defaultFrames: 6,
        params: [],
      },
      {
        name: 'cloud',
        summary: 'billowing cloud cluster that swells, drifts upward, and dissolves',
        defaultFrames: 7,
        params: [],
      },
      { name: 'vortex', summary: 'spiral arms of particles swirling into a glowing eye', defaultFrames: 7, params: [] },
      {
        name: 'rune',
        summary: 'ground sigil of rings, rotating ticks, and rune dots that dithers away',
        defaultFrames: 7,
        params: [],
      },
      { name: 'motes', summary: 'rising twinkling sparkles that drift upward and dissolve', defaultFrames: 7, params: [] },
      {
        name: 'flare',
        summary: 'snap impact star with long cardinal spikes and short diagonals',
        defaultFrames: 4,
        params: [],
      },
      {
        name: 'chain',
        summary: 'branching arcs of energy cracking outward from the center',
        defaultFrames: 4,
        params: ['strikes'],
      },
      {
        name: 'trail',
        summary: 'directional comet head dragging a tapering, sparking trail',
        defaultFrames: 5,
        params: ['direction'],
      },
      {
        name: 'cyclone',
        summary: 'swirling funnel that widens at the top and kicks up ground dust',
        defaultFrames: 7,
        params: [],
      },
      {
        name: 'shatter',
        summary: 'ring that cracks into drifting arc fragments and dithers apart',
        defaultFrames: 6,
        params: [],
      },
      {
        name: 'rain',
        summary: 'streaks of energy raining down from above and bursting on the ground',
        defaultFrames: 7,
        params: [],
      },
      {
        name: 'shield',
        summary: 'protective dome barrier that shimmers, pulses, and dithers away',
        defaultFrames: 6,
        params: [],
      },
    ] as EffectFormDescriptor[]
  ).map((form) => Object.freeze({ ...form, params: Object.freeze([...form.params]) })),
);

const FORM_RENDERERS: Record<EffectForm, ThemedRenderer> = {
  burst: renderBurst,
  nova: renderNova,
  wave: renderWave,
  beam: renderBeam,
  slash: renderSlash,
  shards: renderShards,
  pillar: renderPillar,
  geyser: renderGeyser,
  orb: renderOrb,
  cloud: renderCloud,
  vortex: renderVortex,
  rune: renderRune,
  motes: renderMotes,
  flare: renderFlare,
  chain: renderChain,
  trail: renderTrail,
  cyclone: renderCyclone,
  shatter: renderShatter,
  rain: renderRain,
  shield: renderShield,
};

/**
 * Renders a themed effect by binding its theme ramp to the shared form
 * renderer; a custom options.ramp (ctx.ramp) overrides the theme ramp and is
 * resampled to its length.
 */
export function renderThemedEffect(theme: EffectTheme, form: EffectForm, ctx: RenderContext): PixelGrid[] {
  return FORM_RENDERERS[form](ctx, resolveRamp(ctx.ramp, THEME_RAMPS[theme]));
}
