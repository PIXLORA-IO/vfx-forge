import { BASE_EFFECT_NAMES } from '../types';
import type {
  BaseEffectName,
  EffectForm,
  EffectName,
  EffectTheme,
  PixelGrid,
  ResolvedEffectOptions,
} from '../types';
import { renderBeam } from './effects/beam';
import { renderDebris } from './effects/debris';
import { renderExplosion } from './effects/explosion';
import { renderFireball } from './effects/fireball';
import { renderFirewall } from './effects/firewall';
import { renderFlame } from './effects/flame';
import { renderFlameBreath } from './effects/flame-breath';
import { renderHeal } from './effects/heal';
import { renderHitFlash } from './effects/hit-flash';
import { renderLightning } from './effects/lightning';
import { renderMuzzleFlash } from './effects/muzzle-flash';
import { renderShockwave } from './effects/shockwave';
import { renderSlash } from './effects/slash';
import { renderSmokePuff } from './effects/smoke-puff';
import { renderSparkBurst } from './effects/spark-burst';
import type { RenderContext } from './effects/util';
import { postProcessFrames } from './postprocess';
import { renderThemedEffect } from './themed';

type Renderer = (ctx: RenderContext) => PixelGrid[];

const BASE_RENDERERS: Record<BaseEffectName, Renderer> = {
  explosion: renderExplosion,
  'hit-flash': renderHitFlash,
  shockwave: renderShockwave,
  slash: renderSlash,
  lightning: renderLightning,
  debris: renderDebris,
  'muzzle-flash': renderMuzzleFlash,
  beam: renderBeam,
  flame: renderFlame,
  'spark-burst': renderSparkBurst,
  'smoke-puff': renderSmokePuff,
  heal: renderHeal,
  fireball: renderFireball,
  firewall: renderFirewall,
  'flame-breath': renderFlameBreath,
};

function isBaseEffectName(value: string): value is BaseEffectName {
  return (BASE_EFFECT_NAMES as readonly string[]).includes(value);
}

function themedRenderer(effect: Exclude<EffectName, BaseEffectName>): Renderer {
  const separator = effect.indexOf('-');
  const theme = effect.slice(0, separator) as EffectTheme;
  const form = effect.slice(separator + 1) as EffectForm;
  return (ctx) => renderThemedEffect(theme, form, ctx);
}

/**
 * Renders frames for already-resolved options and applies the render-stage
 * post-processing (outline, horizontal/vertical mirroring).
 */
export function renderEffectFrames(resolved: ResolvedEffectOptions): PixelGrid[] {
  const render: Renderer = isBaseEffectName(resolved.effect)
    ? BASE_RENDERERS[resolved.effect]
    : themedRenderer(resolved.effect);
  const frames = render({
    size: resolved.size,
    frames: resolved.frames,
    seed: resolved.seed,
    direction: resolved.direction,
    facing: resolved.facing,
    shape: resolved.shape,
    strikes: resolved.strikes,
    ramp: resolved.ramp ?? undefined,
  });
  return postProcessFrames(frames, resolved);
}
