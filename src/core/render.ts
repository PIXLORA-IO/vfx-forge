import type { EffectName, PixelGrid, ResolvedEffectOptions } from '../types';
import { renderBeam } from './effects/beam';
import { renderDebris } from './effects/debris';
import { renderExplosion } from './effects/explosion';
import { renderFlame } from './effects/flame';
import { renderHeal } from './effects/heal';
import { renderHitFlash } from './effects/hit-flash';
import { renderLightning } from './effects/lightning';
import { renderMuzzleFlash } from './effects/muzzle-flash';
import { renderShockwave } from './effects/shockwave';
import { renderSlash } from './effects/slash';
import { renderSmokePuff } from './effects/smoke-puff';
import { renderSparkBurst } from './effects/spark-burst';
import type { RenderContext } from './effects/util';

type Renderer = (ctx: RenderContext) => PixelGrid[];

const RENDERERS: Record<EffectName, Renderer> = {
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
};

/** Renders the raw canonical-color frames for already-resolved options. */
export function renderEffectFrames(resolved: ResolvedEffectOptions): PixelGrid[] {
  const render = RENDERERS[resolved.effect];
  return render({
    size: resolved.size,
    frames: resolved.frames,
    seed: resolved.seed,
    direction: resolved.direction,
    facing: resolved.facing,
    shape: resolved.shape,
    strikes: resolved.strikes,
  });
}
