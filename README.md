<p align="center">
  <img src="assets/logo.svg" alt="vfx-forge" width="560" />
</p>

<h3 align="center">Bake seeded, palette-locked pixel-art VFX sprite sheets for games.</h3>

<p align="center">
  An open-source CLI and TypeScript library from <a href="https://pixlora.io.vn">PIXLORA</a>.<br />
  Generate explosions, fireballs, flame breath, firewalls, muzzle flashes, energy beams, flames, shockwaves, slashes, lightning bolts, smoke puffs, healing sparkles, and 320 themed effects (fire, ice, storm, arcane, shadow, and more) as deterministic, frame-by-frame pixel-art sprite sheets with engine-ready metadata — in one offline pass.<br />
  Have your own art? Point `--train` at a reference PNG and vfx-forge keys out a uniform opaque background, fits a procedural effect model and color ramp to it, offline and deterministically.<br />
  Pure JavaScript. Zero native dependencies. No external AI APIs.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat&labelColor=30363d" alt="License: MIT" /></a>
  <a href="https://www.npmjs.com/package/vfx-forge"><img src="https://img.shields.io/npm/v/vfx-forge?style=flat&labelColor=30363d" alt="npm: vfx-forge" /></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%3E%3D18-3fb950?style=flat&labelColor=30363d" alt="Node.js >= 18" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/dependencies-2-8b5cf6?style=flat&labelColor=30363d" alt="Dependencies: 2" /></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#demo">Demo</a> ·
  <a href="#effect-catalog">Effects</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#cli-reference">CLI reference</a> ·
  <a href="#library-usage">Library API</a> ·
  <a href="#contributing">Contributing</a>
</p>

---

## Install

Requires **Node.js 18 or newer**.

```bash
# Run the CLI without installing
npx vfx-forge --help

# Or install it globally
npm install -g vfx-forge

# Use it as a library in your project
npm install vfx-forge
```

`vfx-forge` is part of the PIXLORA pixel-art toolchain: every effect is drawn procedurally from seeded math and canonical color ramps, then handed to [pixel-snap](https://github.com/PIXLORA-IO/pixel-snap) for palette locking, nearest-neighbor upscaling, sheet packing, and engine metadata. `pixel-snap` is included as an npm dependency.

## Quick start

Bake the default 8-frame explosion in one command:

```bash
npx vfx-forge explosion
# writes ./explosion-1/: sheet.png, sheet.json, manifest.json
```

Lock the colors to PICO-8, upscale 2x, and emit Godot metadata:

```bash
npx vfx-forge explosion --seed 7 --palette pico8 --scale 2 --format godot -o ./out
```

More examples:

```bash
# Per-effect params: diagonal slash, ground shockwave, double lightning, aimed muzzle flash
npx vfx-forge slash --direction diagonal --palette sweetie16 --pngs
npx vfx-forge shockwave --shape ground --colors 8 --json
npx vfx-forge lightning --strikes 2 --size 40 -o ./out
npx vfx-forge muzzle-flash --facing left --palette pico8
npx vfx-forge beam --direction vertical --scale 2

# Fire effects: aimed fireball, ground firewall, and directional flame breath
npx vfx-forge fireball --facing left --palette pico8 --pngs
npx vfx-forge firewall --size 48 --colors 8
npx vfx-forge flame-breath --facing down --scale 2

# Themed effects: any <theme>-<form> pair, e.g. ice-nova or shadow-vortex
npx vfx-forge ice-nova --palette pico8 --pngs
npx vfx-forge fire-beam --direction diagonal --scale 2
npx vfx-forge storm-chain --strikes 3 -o ./out
npx vfx-forge gold-trail --direction vertical --palette sweetie16
npx vfx-forge fire-rain --palette pico8
npx vfx-forge fire-shield --size 48 --pngs

# Post-processing: outline, mirror, custom ramps, and animated GIF previews
npx vfx-forge explosion --outline "#1a0d1f" --gif
npx vfx-forge fireball --facing left --flip-x --ramp "#ffffff,#ffea80,#ff5c1a,#3a1010"
npx vfx-forge slash --flip-y --palette pico8 --gif --pngs

# Self-training: fit an effect to your own reference PNG (single frame, strip, grid, sheet, or trimmed strip).
# A uniform opaque background is keyed out automatically; slashes fit a crescent arc and flames fit a comet tail.
npx vfx-forge --train ./spark_strip.png --train-epochs 8 --palette pico8 --gif
npx vfx-forge --train ./burst_grid.png --train-frames 6 --train-columns 3 --train-name my-burst
npx vfx-forge --train ./slash_frame.png --frames 6 --palette pico8 --gif
npx vfx-forge --model ./my-burst-1/training.json --size 48 --scale 2 --gif

# Several effects at once -> ./vfx-out/<effect>-<seed>/
npx vfx-forge explosion hit-flash debris -o ./vfx-out --palette pico8
npx vfx-forge flame smoke-puff spark-burst heal -o ./vfx-out --palette pico8
npx vfx-forge ice-nova fire-burst storm-chain -o ./vfx-out --palette pico8

# List every built-in effect with its default frame counts and params
npx vfx-forge --list

# Use it from Node.js
node -e "const { generateEffect, writeEffectOutput } = require('vfx-forge'); writeEffectOutput(generateEffect('explosion', { seed: 7, palette: 'pico8' }), 'out');"
```

## Demo

### The fifteen classics

All fifteen classic effects generated with the same settings — `seed: 7`, `size: 32`, `palette: "pico8"`, `scale: 2` (64 px cells), each at its default frame count — and composited on a `#0d1117` backdrop (564×1040):

<img src="assets/demo-sheet.png" alt="Contact sheet of the fifteen classic vfx-forge effects — explosion, hit-flash, shockwave, slash, lightning, debris, muzzle-flash, beam, flame, spark-burst, smoke-puff, heal, fireball, firewall, and flame-breath — shown frame by frame on a dark background" width="564" />

| Effect | Frames | Preview (564×88) |
| :--- | :---: | :--- |
| `explosion` | 8 | <img src="assets/demo-explosion.png" alt="Eight-frame pixel-art explosion: white-hot core expands, cools into dithered smoke, and breaks apart with flying sparks" width="520" /> |
| `hit-flash` | 4 | <img src="assets/demo-hit-flash.png" alt="Four-frame pixel-art impact star with four long cardinal spikes and short diagonals that dissolve away" width="520" /> |
| `shockwave` | 6 | <img src="assets/demo-shockwave.png" alt="Six-frame pixel-art energy ring that expands, thins, cracks into angular gaps, and dithers away" width="520" /> |
| `slash` | 6 | <img src="assets/demo-slash.png" alt="Six-frame pixel-art crescent blade arc sweeping across with a hot leading edge and a thinning tail" width="520" /> |
| `lightning` | 4 | <img src="assets/demo-lightning.png" alt="Four-frame pixel-art jagged lightning bolt with dithered glow halo and branches, ending in a sparse ghost" width="520" /> |
| `debris` | 6 | <img src="assets/demo-debris.png" alt="Six-frame pixel-art burst of tumbling rock and ember chunks thrown outward along gravity arcs" width="520" /> |
| `muzzle-flash` | 5 | <img src="assets/demo-muzzle-flash.png" alt="Five-frame pixel-art gun-tip flash with a white-hot core, long forward spike, two side prongs, and flying sparks that dissolve away" width="520" /> |
| `beam` | 5 | <img src="assets/demo-beam.png" alt="Five-frame pixel-art energy beam with a white-hot core, pale halo, and pulsing dithered blue glow that breaks apart" width="520" /> |
| `flame` | 8 | <img src="assets/demo-flame.png" alt="Eight-frame pixel-art anchored flame with swaying tongues and rising embers that burns down and dissolves" width="520" /> |
| `spark-burst` | 6 | <img src="assets/demo-spark-burst.png" alt="Six-frame pixel-art radial spray of hot streak sparks bursting outward from a central pop" width="520" /> |
| `smoke-puff` | 7 | <img src="assets/demo-smoke-puff.png" alt="Seven-frame pixel-art billowing smoke cluster that swells, drifts upward, and dissolves" width="520" /> |
| `heal` | 7 | <img src="assets/demo-heal.png" alt="Seven-frame pixel-art healing effect with rising plus-shaped mint-green sparkles over a soft ground ring that dithers away" width="520" /> |
| `fireball` | 6 | <img src="assets/demo-fireball.png" alt="Six-frame pixel-art fireball with a white-hot head, swaying flame tail, and trailing sparks that cool and dissolve" width="520" /> |
| `firewall` | 7 | <img src="assets/demo-firewall.png" alt="Seven-frame pixel-art wall of flame tongues flaring up across the ground with drifting embers that burns down" width="520" /> |
| `flame-breath` | 7 | <img src="assets/demo-flame-breath.png" alt="Seven-frame pixel-art cone of fire blasted from a white-hot mouth that widens, recedes, and dissolves into embers" width="520" /> |

- Every strip is the effect's default frame count (`explosion` 8, `hit-flash` 4, `shockwave` 6, `slash` 6, `lightning` 4, `debris` 6, `muzzle-flash` 5, `beam` 5, `flame` 8, `spark-burst` 6, `smoke-puff` 7, `heal` 7, `fireball` 6, `firewall` 7, `flame-breath` 7), padded to the same 8-column width so the previews line up with the overview sheet.
- All frames are locked to the built-in `pico8` palette (16 colors); `scale: 2` enlarges each 32×32 logical frame to a 64×64 pixel-art cell, and the default `12` FPS gives `83 ms` frame durations.
- The last frame of every effect except `lightning` is empty, and `lightning` ends on a sparse dither ghost, so playback cleanly returns to nothing when looping.
- Because `pico8` has no green, `heal` previews in pale white-toned sparkles here; the canonical `HEAL_RAMP` greens show with no palette lock or a green-capable palette.
- The demo images are documentation only. They were generated with `generateEffect(effect, { seed: 7, size: 32, palette: 'pico8', scale: 2 })`.

### Themed matrix

All 16 themes (columns, in catalog order: `fire`, `ice`, `water`, `storm`, `nature`, `poison`, `holy`, `shadow`, `arcane`, `plasma`, `blood`, `gold`, `ghost`, `lava`, `earth`, `wind`) × ten representative forms (rows, top to bottom: `burst`, `nova`, `slash`, `shards`, `pillar`, `orb`, `vortex`, `rune`, `cyclone`, `shatter`). Each cell is one peak frame from `generateEffect("<theme>-<form>", { seed: 7, size: 32, scale: 2 })` in canonical ramp colors, composited on a `#0d1117` backdrop (1100×692):

<img src="assets/demo-themed.png" alt="Matrix of themed vfx-forge effects: 16 theme columns from fire to wind by 10 form rows (burst, nova, slash, shards, pillar, orb, vortex, rune, cyclone, shatter) on a dark background, each row sharing a motion and each column sharing a color ramp" width="1100" />

- No palette lock is applied here so each theme's canonical ramp shows: fire orange and gold, ice and water blues, nature and poison greens, holy and gold yellows, shadow, arcane and plasma violets and magentas, blood reds, ghost and wind teals, lava embers, and earth browns.
- Every themed effect works with any palette lock too — e.g. `vfx-forge ice-nova --palette pico8` remaps `ICE_RAMP` onto PICO-8.
- The other 10 forms (`wave`, `beam`, `geyser`, `cloud`, `motes`, `flare`, `chain`, `trail`, `rain`, `shield`) follow the same `<theme>-<form>` naming; run `vfx-forge --list` to see all 335 effects.

## Effect catalog

| Effect | Default frames | Per-effect param | What it draws |
| --- | :---: | --- | --- |
| `explosion` | 8 | — | Seeded fireball with a white-hot core, cooling smoke, and flying sparks. |
| `hit-flash` | 4 | — | Instant impact star with four long cardinal spikes and short diagonals. |
| `shockwave` | 6 | `shape`: `ring` (default) or `ground` | Expanding energy ring that thins, breaks apart, and dithers away. |
| `slash` | 6 | `direction`: `horizontal` (default), `vertical`, or `diagonal` | Crescent blade sweep with a hot leading edge and a thinning tail. |
| `lightning` | 4 | `strikes`: `1`–`4` (default `1`) | Jagged procedural bolt with a dithered glow halo and branches. |
| `debris` | 6 | — | Tumbling rock and ember chunks thrown outward along gravity arcs. |
| `muzzle-flash` | 5 | `facing`: `right` (default), `left`, `up`, or `down` | Directional gun-tip flash with a long forward spike, side prongs, and sparks. |
| `beam` | 5 | `direction`: `horizontal` (default), `vertical`, or `diagonal` | Energy beam with a white-hot core, pale halo, and pulsing dithered glow. |
| `flame` | 8 | — | Anchored flame with swaying tongues and rising embers that burns down. |
| `spark-burst` | 6 | — | Radial spray of hot streak sparks bursting outward from a central pop. |
| `smoke-puff` | 7 | — | Billowing smoke cluster that swells, drifts upward, and dissolves. |
| `heal` | 7 | — | Rising plus-shaped sparkles over a soft ground ring that dithers away. |
| `fireball` | 6 | `facing`: `right` (default), `left`, `up`, or `down` | Aimed fireball with a white-hot head, swaying flame tail, and trailing sparks. |
| `firewall` | 7 | — | Row of flame tongues flaring up across the ground with drifting embers. |
| `flame-breath` | 7 | `facing`: `right` (default), `left`, `up`, or `down` | Directional cone of fire blasted from a white-hot mouth that recedes into embers. |

Every renderer draws each frame from normalized time `t = index / (frames - 1)` (`0` on the first frame, `1` on the last; a single-frame effect sits at `0.5`), seeded with `createRng(mixSeed(seed, salt))` plus stateless `hash2` for dissolve holes, dither patterns, and breakups.

### Themed effects: 16 themes × 20 forms

There are **335 built-in effects**: the 15 classics above plus **320 themed effects**, one for every `<theme>-<form>` pair. The theme picks the canonical color ramp and the form picks the motion and silhouette, so `ice-nova`, `fire-nova`, `shadow-nova`, and `plasma-nova` share one renderer drawn with different ramps.

| Theme | Ramp | Look |
| --- | --- | --- |
| `fire` | `FIRE_RAMP` | White-hot core through yellow and orange to charred red. |
| `ice` | `ICE_RAMP` | White and pale cyan frost shading to deep icy blue. |
| `water` | `WATER_RAMP` | Foam white through aqua and sea blue to abyss blue. |
| `storm` | `ENERGY_RAMP` | White core, pale cyan, sky blue, deep blue (the classic energy ramp). |
| `nature` | `HEAL_RAMP` | Pale mint through soft green to deep pine (the classic heal ramp). |
| `poison` | `POISON_RAMP` | Pale lime through toxic green to near-black green. |
| `holy` | `HOLY_RAMP` | White, warm cream, gold, amber, bronze, deep brown. |
| `shadow` | `SHADOW_RAMP` | Pale lavender through dusky purple to near-black indigo. |
| `arcane` | `ARCANE_RAMP` | White, lilac, orchid, bright purple, royal purple, dark violet. |
| `plasma` | `PLASMA_RAMP` | Pink-white, hot pink, magenta, violet, deep purple. |
| `blood` | `BLOOD_RAMP` | Pale pink, salmon, bright red, dark red, maroon, near-black crimson. |
| `gold` | `GOLD_RAMP` | Pale cream, bright yellow, amber gold, ochre, brown, dark umber. |
| `ghost` | `GHOST_RAMP` | White, pale seafoam, mint, teal, ocean teal, deep slate blue. |
| `lava` | `LAVA_RAMP` | Pale yellow, orange, red-orange, crimson, dark red, charred maroon. |
| `earth` | `ROCK_RAMP` | Light tan through brown to dark charcoal (the classic rock ramp). |
| `wind` | `WIND_RAMP` | White, pale mint, seafoam, soft jade, teal, deep teal. |

| Form | Default frames | Per-effect param | What it draws |
| --- | :---: | --- | --- |
| `burst` | 6 | — | Radial streaks bursting outward from a central pop. |
| `nova` | 6 | — | Expanding energy ring with a shrinking core flash and a dithered echo. |
| `wave` | 6 | `shape`: `ring` (default) or `ground` | Expanding shockwave that thins, cracks, and dithers away. |
| `beam` | 5 | `direction`: `horizontal` (default), `vertical`, or `diagonal` | Focused beam with a bright core, halo, and pulsing dithered glow. |
| `slash` | 6 | `direction`: `horizontal` (default), `vertical`, or `diagonal` | Crescent blade sweep with a hot leading edge and a thinning tail. |
| `shards` | 6 | — | Angular crystal shards flying outward along gravity arcs. |
| `pillar` | 7 | — | Column of energy rising from the ground in a swaying, fading spire. |
| `geyser` | 7 | — | Upward jet of droplets erupting from a ground ring. |
| `orb` | 6 | — | Pulsing sphere with a bright core, dithered glow, and orbiting sparks. |
| `cloud` | 7 | — | Billowing cloud cluster that swells, drifts upward, and dissolves. |
| `vortex` | 7 | — | Spiral arms of particles swirling into a glowing eye. |
| `rune` | 7 | — | Ground sigil of rings, rotating ticks, and rune dots that dithers away. |
| `motes` | 7 | — | Rising twinkling sparkles that drift upward and dissolve. |
| `flare` | 4 | — | Snap impact star with long cardinal spikes and short diagonals. |
| `chain` | 4 | `strikes`: `1`–`4` (default `1`) | Branching arcs of energy cracking outward from the center. |
| `trail` | 5 | `direction`: `horizontal` (default), `vertical`, or `diagonal` | Directional comet head dragging a tapering, sparking trail. |
| `cyclone` | 7 | — | Swirling funnel that widens at the top and kicks up ground dust. |
| `shatter` | 6 | — | Ring that cracks into drifting arc fragments and dithers apart. |
| `rain` | 7 | — | Streaks of energy raining down from above and bursting on the ground. |
| `shield` | 6 | — | Protective dome barrier that shimmers, pulses, and dithers away. |

Themed renderer notes:

- **Shared forms** — each form module in `src/core/effects/themed/` takes `(ctx, ramp)`; every pixel is picked from that ramp's tiers, so one form renders in any theme's colors and palette locks behave identically to the classics.
- **Catalog exports** — `EFFECT_THEMES` and `EFFECT_FORMS` (labels, summaries, default frames, and params) and `THEME_RAMPS` are exported for tooling, and `listEffects()` / `vfx-forge --list` enumerate all 335 names.
- **Per-effect params** — `wave` honors `shape`, `beam`/`slash`/`trail` honor `direction`, and `chain` honors `strikes`; other options are validated for every effect exactly like the classics.
- **Clean endings** — every themed form except `chain` ends on an empty last frame; `chain` ends on a sparse dither ghost (like `lightning`), so loops return cleanly to nothing.

### Classic renderer notes

- **`explosion`** — three seeded lobes (`sin 3a`, `sin 5a`, `sin 9a`) wobble the fireball silhouette as the radius eases out (`easeOutCubic(t / 0.55)`) to `0.44 × size`. Fire bands cool tone by tone (`FIRE_RAMP`), the outer shell turns into checker-dithered smoke (`SMOKE_RAMP`), and hash-driven dissolve opens holes from the outside in. `5`–`12` sparks (`round(size / 3.5)`, clamped) fly outward on eased paths; at `size >= 40` early sparks get a second pixel. The last frame is empty.
- **`hit-flash`** — an `easeOutCubic(t / 0.34)` pop followed by a fade: bright core (`FIRE_RAMP[0]`), four long cardinal spikes shaped `cos(4a)^7`, four short diagonals shaped `(-cos(4a))^11`, and hash dissolve as the flash fades. Seeded length, diagonal ratio, and core jitter vary the silhouette per seed. The last frame is empty.
- **`shockwave`** — a ring centered on the canvas (`ring`) or a `0.48`-squashed ellipse anchored below center (`ground`). The radius eases outward to `0.44 × size`, the band thins as it grows, angular bins crack into gaps after `t = 0.3`, and hash fade erodes the ring. Colors come from `ENERGY_RAMP`. The last frame is empty.
- **`slash`** — a crescent formed as the difference of two equal circles, rotated `0`, `π/2`, or `π/4` for `horizontal`, `vertical`, or `diagonal`. A sweeping angular window (`±1.5 rad` around the bulge) lets the head race ahead of the tail; thickness tapers with `sin(π q)^0.45`, the leading edge stays white (`SLASH_RAMP`), and the trailing tip dissolves with hash holes. The last frame is empty.
- **`lightning`** — each full frame re-rolls its bolts from a frame-derived seed (`mixSeed(seed, index * 7919 + 17)`) for flicker. Bolts use midpoint displacement (5 iterations, `0.52` roughness) with a 1 px white core, a 1 px pale-cyan halo, and a checker-dithered outer glow (skipped on odd frames). `strikes > 1` fans parallel bolts across `size × 0.2` lanes with `1 / sqrt(strikes)` spread; single-strike bolts at `size >= 20` grow two branches. The final frame leaves a sparse dither ghost of the last bolt.
- **`debris`** — `clamp(round(size / 3.2), 5, 14)` irregular chunks with 3–5 jittered sides; `30%` are glowing embers (`FIRE_RAMP`) and the rest rock (`ROCK_RAMP`). Each chunk gets a seeded outward velocity, slight upward bias, gravity `0.3 × size`, and spin; it shrinks after 70% of its life and dissolves with hash holes after 60%. The last frame is empty.
- **`muzzle-flash`** — anchored `0.2 × size` behind center along the facing axis (`0`, `π/2`, `π`, or `-π/2` for `right`, `down`, `left`, or `up`). A white-hot core with a `0.03 + 0.05 × grow` radius carries a forward spike shaped `cos(a)^40`, two prongs at a seeded `±(0.58–0.78) rad` (`cos^56`), and a short rear stub. Lengths ease in over `t / 0.22`, then shrink and hash-dissolve under `smoothstep(0.22, 0.95, t)`; `clamp(round(size / 10), 2, 5)` forward embers keep flying after the flash is gone. Colors come from `FIRE_RAMP`. The last frame is empty.
- **`beam`** — punches out from the center along `0`, `π/2`, or `π/4` (`horizontal`, `vertical`, or `diagonal`), reaching up to `0.5 × size` (`0.7 × size` diagonally) of half-length with `easeOutCubic(t / 0.2)` growth and a `smoothstep(0.42, 0.96, t)` fade. The width is split into 18 seeded pulse bins and tapers to rounded tips with `sqrt(1 - x^8)`; each pixel is a white core (`ENERGY_RAMP[0]`), pale halo (`[1]`), or checker-dithered cyan/blue glow (`[2]`/`[3]`), with per-frame flicker and hash fade. The last frame is empty.
- **`flame`** — an anchored teardrop rising from `y = 0.86 × size` up to `0.7 × size` tall: half-width tapers as `(1 - h)^0.62` above a base bulge, two overlapping sine tongues sway the spine, and heat bands run from `FIRE_RAMP[0]` at the hot base to `FIRE_RAMP[5]` at the cool tip and edges. It grows over the first 24% of the timeline, then burns down (`smoothstep(0.55, 1, t)`) while hash dissolve eats from the tip; `clamp(round(size / 10), 2, 5)` embers rise out of the top. The last frame is empty.
- **`spark-burst`** — a central `FIRE_RAMP[0]` pop that fades by `t = 0.42`, then `clamp(round(size / 2.1), 8, 20)` streak sparks fly radially on eased paths with trails `0.32–0.55 ×` their speed. Streaks are rasterized as Bresenham lines, colored from white-hot head to orange tail (cooling as each spark ages), and hash-dissolve from the tail after 62% of the spark's life. The last frame is empty.
- **`smoke-puff`** — `clamp(round(size / 3.8), 6, 10)` overlapping puffs spiral out from `0.04–0.17 × size`, each swelling with `easeOutCubic(t / 0.8)` while drifting upward `0.16–0.34 × size` with a small sine wobble. Shading blends the nearest-puff depth, a top-left light offset, and hash grain across `SMOKE_RAMP`; a hash dissolve opens holes as the cloud thins out with `smoothstep(0.52, 0.97, t)`. The last frame is empty.
- **`heal`** — a checker-dithered, `0.42`-squashed ground ring at `y = 0.74 × size` expands with `easeOutCubic(t / 0.7)` and dithers out by `t = 0.72`; meanwhile `clamp(round(size / 3.2), 6, 14)` plus-shaped sparkles (compact 3-px pluses and wide 5-px crosses) rise `0.34–0.56 × size` on staggered births — the final two held back to carry the tail — and dither away at the end of their lives. Colors come from `HEAL_RAMP`. The last frame is empty.
- **`fireball`** — aimed along the facing axis (`right`, `left`, `up`, or `down`): a seeded head (`0.175 × size` radius, jittered `0.92–1.08`) drifts forward from `0.02 × size` to `0.14 × size` with `easeOutCubic(t / 0.85)` while a `0.4 × size` tail tapers behind it as `(1 - q)^0.72`, sways on a sine spine, and cools from `FIRE_RAMP[1]` at the head to `FIRE_RAMP[5]` at the tip. The head is white-hot at the core (`FIRE_RAMP[0]`), grows in over `t / 0.2`, and both parts burn down and hash-dissolve from the tail tip under `smoothstep(0.58, 0.96, t)`; `clamp(round(size / 10), 2, 5)` sparks stream off the tail. The last frame is empty.
- **`firewall`** — `clamp(round(size / 5), 4, 8)` flame tongues stand on a glowing base line at `y = 0.86 × size` (taller toward the center), each with a staggered `0–0.16` growth delay, `easeOutCubic((t - delay) / 0.26)` flare-up, double-sine sway, and heat bands from `FIRE_RAMP[0]` at the hot base center to `FIRE_RAMP[5]` at the cool tips and edges; a min-heat grid merges overlapping tongues. The base band fades from `t = 0.42`, tongues shrink under `smoothstep(0.56, 0.98, t)` and hash-dissolve, and `clamp(round(size / 6), 3, 8)` embers drift upward. The last frame is empty.
- **`flame-breath`** — aimed along the facing axis from a mouth `0.28 × size` behind center: a white-hot flare marks the mouth while a widening cone (`0.72–0.78 × size` long, up to `0.3–0.34 × size` half-width) grows in over `t / 0.26`, flickers with a sine-wobbled edge, and cools from `FIRE_RAMP[0]` near the mouth to `FIRE_RAMP[5]` at the tip. During `smoothstep(0.52, 0.97, t)` the cone recedes and hash-dissolves from the far end inward, and `clamp(round(size / 9), 2, 5)` sparks shoot forward. The last frame is empty.

## Features

- **335 built-in effects** — 15 classic combat & impact effects (`explosion`, `hit-flash`, `shockwave`, `slash`, `lightning`, `debris`, `muzzle-flash`, `beam`, `flame`, `spark-burst`, `smoke-puff`, `heal`, `fireball`, `firewall`, `flame-breath`) plus 320 themed effects from 16 themes × 20 forms, each a pure procedural pixel-art renderer.
- **Deterministic and seeded** — the same seed and options always produce byte-identical frames; change the seed to get a new variant.
- **One-pass pipeline** — option validation, seeded rendering, post-processing, palette locking, integer upscaling, sheet packing, engine metadata, and manifest in a single offline call.
- **Post-processing** — `outline` (`--outline <hex>`) adds a 1 px, 4-connected outline around solid pixels before packing; `flipX` / `flipY` (`--flip-x` / `--flip-y`) mirror every frame horizontally or vertically; `ramp` (`--ramp <colors>`) redraws effects with your own hot-to-cool colors. All three work for every effect, including custom renderers, and are recorded in the manifest.
- **Palette lock** — 10 built-in palettes (`pico8`, `gameboy`, `endesga32`, `sweetie16`, `cga`, `c64`, `zxspectrum`, `slso8`, `nyx8`, `steam-lords`), custom `.hex`/`.gpl`/`.pal` files, inline palettes, or one shared Median-Cut palette for the whole animation (`--colors <n>`), with Euclidean or perceptual distance.
- **Canonical ramps** — every effect draws with fixed hot-to-cool color ramps, one per theme (`FIRE_RAMP`, `ICE_RAMP`, `ARCANE_RAMP`, …; `THEME_RAMPS` maps theme names to ramps); with no palette lock the output keeps those canonical colors, and `ramp` replaces the effect's primary ramp with 2–64 custom hex colors.
- **Per-effect parameters** — `direction` for `slash`, `beam`, `trail`, and their themed variants; `facing` for `muzzle-flash`, `fireball`, and `flame-breath`; `shape` for `shockwave` and themed `wave`; `strikes` for `lightning` and themed `chain`. Every option is validated up front, including per-effect options that the selected effect does not use.
- **Custom effects** — `defineEffect` + `generateCustomEffect` run your own deterministic `render(ctx)` through the same palette lock, upscale, packing, metadata, and manifest pipeline as the built-in effects; authoring helpers (`frameTime`, `dither`, RNG, math, drawing, ramps) are exported.
- **Self-training from a reference image** — `--train <image.png>` (or `trainEffectFromImage`) learns a procedural effect model and hot-to-cool color ramp from your own pixel art — a single frame, horizontal/vertical strip, square grid, gutter-separated sheet, or tight strip of trimmed frames — by deterministic multi-start coordinate descent. A uniform opaque background detected along the image border is keyed out automatically before fitting. The fitted model is saved as `training.json` and regenerates through the full pipeline (`--model`, `generateTrainedEffect`) at any size, frame count, seed, palette, scale, or post-processing option; the learned structure (`burst`, `ring`, `plume`, `cone`, `comet`, `slash`, or `static`), loss curve, keyed background, and fit score are recorded in the model. Particle frames shade each particle and core flash in three radial layers (cool rim, body, hot core), and `comet` models draw a flickering directional flame tail that shrinks frame by frame.
- **Engine-ready packing** — uniform grid packing with `--columns`, `--padding`, per-frame durations from `--fps`, frame names `<effect>_<index>`, and Phaser, Godot, Aseprite, or Unity metadata branded with `vfx-forge`.
- **Per-frame PNGs** — `--pngs` writes every final frame to `frames/<name>.png`.
- **Animated GIF preview** — `--gif` also writes `preview.gif`, a looping GIF89a animation at the effect's `fps` with transparency and disposal handling, encoded in pure JavaScript by `encodeGif` (zero native dependencies).
- **Manifest and JSON summary** — `manifest.json` records the generator, effect, resolved settings, palette, sheet layout, timing, and per-frame opaque pixel counts; `--json` prints a pure JSON summary with absolute paths.
- **Batch generation** — pass several effects at once into one output root (`<dir>/<effect>-<seed>/` with shared flags).
- **Scriptable** — stable exit codes, `--json` output, and a programmatic `runCli`.
- **Portable** — strict TypeScript, ESM + CommonJS + `.d.ts`, deterministic output, offline, and only two runtime dependencies (`commander`, `pixel-snap`).

## How it works

```text
options ─▶ validate ─▶ seeded render (canonical or custom ramps) ─▶ post-process (outline, flips) ─▶ palette lock ─▶ upscale ─▶ pack + metadata ─▶ manifest
```

### Pipeline order

`generateEffect` runs these stages in order:

1. **Resolve and validate every option** — `resolveEffectOptions` checks all fields (including per-effect options unused by the selected effect) and resolves sources up front: palette sources (built-in names, `.hex`/`.gpl`/`.pal` files, and inline palettes) are loaded through `loadPalette`, the optional `outline` color is parsed, and the optional `ramp` is parsed into a frozen RGBA list, all before any pixels are rendered.
2. **Render raw frames** — the effect renderer draws `frames` square canvases of `size × size` pixels using the canonical ramps — built-in renderers swap in the custom `ramp` resampled to their ramp length when one is set (see [Effect catalog](#effect-catalog)), and custom renderers receive the parsed `ramp` as `ctx.ramp`.
3. **Post-process** — with `outline`, `addOutline(frame, outline, 4, false)` from `pixel-snap` paints the 4-connected neighbors of solid pixels (alpha `>= 128`) in the outline color (alpha `255`) without expanding the canvas; `flipX` mirrors each frame with `flipHorizontal`, then `flipY` mirrors it with `flipVertical`. The order is always outline → `flipX` → `flipY`, built-in and custom renderers alike, before palette locking so the outline color is quantized with everything else.
4. **Palette lock** — with `palette`, every frame is quantized (`quantizeImage`) to the resolved palette; with `colors`, all frames are stacked into one image, a single Median-Cut palette (named `median-cut`) is built from the opaque pixels of the whole animation, and every frame is quantized to it. Without either, the rendered (or custom-ramp) colors are kept.
5. **Upscale** — `scale > 1` applies `upscaleNearest` after palette locking, so upscaled pixels stay crisp and palette-locked.
6. **Pack and metadata** — each frame's duration is `frameDurationMs = max(1, round(1000 / fps))`. `packSheet` folds frames into uniform cells (top-left inside each cell, frames in order, `padding` as a transparent gap between cells, `columns` defaulting to `ceil(sqrt(frames))`, names `<effect>_<index>` zero-padded to the width of the last index). `buildMetadata` renders the chosen format, and its `meta` block is stamped with `app: "vfx-forge"` and `version`.
7. **Manifest and info** — per-frame opaque pixel counts (`countOpaque`), `peakFrame` (the first frame with the most opaque pixels), unique visible sheet colors (`countColors`), total `durationMs = frameDurationMs × count`, the resolved settings, and the full palette color list.

`generateEffect` returns the final `frames`, the packed `sheet`, `metadata`, `manifest`, and `info` diagnostics without touching the filesystem. `renderEffect` stops after step 3 and returns those frames without palette locking, upscaling, or packing (render-stage post-processing — custom ramp, outline, and flips — is included). `generateCustomEffect` runs the same stages for a custom `defineEffect` renderer: your `render(ctx)` supplies step 2 and the rest is shared with built-in effects (see [Custom effects](#custom-effects)).

### Canonical ramps

Effects render with these fixed ramps before any palette lock. All are exported so custom tooling and `defineEffect` renderers can match the generator's colors.

| Ramp | Colors (hot/bright → cool/dark) | Used by |
| --- | --- | --- |
| `FIRE_RAMP` | `#fff8dc`, `#ffe066`, `#ffb020`, `#f26522`, `#b32424`, `#5c1a1b` | explosion, hit-flash, debris embers, muzzle-flash, flame, fireball, firewall, flame-breath, spark-burst, `fire-*` |
| `SMOKE_RAMP` | `#c9d1de`, `#8b95a8`, `#586174`, `#343b4a` | explosion, smoke-puff |
| `ENERGY_RAMP` | `#ffffff`, `#c8f4ff`, `#5bc8ff`, `#2f7fe0`, `#1f3f8f` | shockwave, lightning, beam, `storm-*` |
| `SLASH_RAMP` | `#ffffff`, `#d7f4ff`, `#8fd0ff`, `#4f7fd0` | slash |
| `ROCK_RAMP` | `#c2a78e`, `#8a7462`, `#5a4a42`, `#372e30` | debris rock, `earth-*` |
| `HEAL_RAMP` | `#f2fff5`, `#aef2bd`, `#57d67b`, `#279a58`, `#155c3b` | heal, `nature-*` |
| `ICE_RAMP` | `#ffffff`, `#dcf7ff`, `#9be6ff`, `#5cc0f5`, `#3184d6`, `#1c3f8a` | `ice-*` |
| `WATER_RAMP` | `#f2fdff`, `#bdf0ff`, `#63c8f5`, `#2b8fd8`, `#1c5aa8`, `#0e2f68` | `water-*` |
| `POISON_RAMP` | `#f6ffd8`, `#c8f06a`, `#7fd13b`, `#3d9a3a`, `#1f5e2e`, `#123322` | `poison-*` |
| `HOLY_RAMP` | `#ffffff`, `#fff8d6`, `#ffe89a`, `#f9cf58`, `#d99a2e`, `#8f5a16` | `holy-*` |
| `SHADOW_RAMP` | `#d8d0f0`, `#9a8fd8`, `#6558b4`, `#40358a`, `#261f5c`, `#110e33` | `shadow-*` |
| `ARCANE_RAMP` | `#ffffff`, `#eed4ff`, `#d09bff`, `#9b5ef0`, `#5f30b8`, `#2a1257` | `arcane-*` |
| `PLASMA_RAMP` | `#fff7ff`, `#ffd0f5`, `#ff7ae0`, `#c83bd6`, `#6a2ab0`, `#2e125c` | `plasma-*` |
| `BLOOD_RAMP` | `#ffe0d6`, `#ff8a6a`, `#e83a3a`, `#a81f2e`, `#6b1024`, `#360818` | `blood-*` |
| `GOLD_RAMP` | `#fffbe0`, `#ffe66a`, `#ffc02e`, `#e08a1a`, `#a35a10`, `#5c2f08` | `gold-*` |
| `GHOST_RAMP` | `#ffffff`, `#e0fff8`, `#a6f0e6`, `#62c6c9`, `#3a8a9c`, `#1f4a66` | `ghost-*` |
| `LAVA_RAMP` | `#fff3b0`, `#ffb52e`, `#ff6a1f`, `#d42a1a`, `#7a1512`, `#3a0d0d` | `lava-*` |
| `WIND_RAMP` | `#ffffff`, `#e8fff6`, `#b6f0dc`, `#7fd6b8`, `#4fa69a`, `#2a6b6e` | `wind-*` |

`THEME_RAMPS` maps each theme name to its ramp (`fire` → `FIRE_RAMP`, `storm` → `ENERGY_RAMP`, `nature` → `HEAL_RAMP`, `earth` → `ROCK_RAMP`, and the dedicated ramp for every other theme).

#### Custom ramps (`ramp` / `--ramp`)

Pass `ramp` (CLI: `--ramp "#ffffff,#ffea80,#ff5c1a,#3a1010"`) to replace the effect's primary ramp with your own hot-to-cool colors:

- **Format** — 2 to 64 hex colors, either as a comma-separated string (CLI and API) or a string array (API). Each entry uses `pixel-snap`'s hex syntax: 3, 4, 6, or 8 hexadecimal digits, with or without a leading `#`; alpha digits are ignored and every ramp stop is opaque (`a: 255`). Colors are normalized to lowercase `#rrggbb` in `manifest.settings.ramp`.
- **Resampling** — for built-in effects the custom ramp is resampled to the effect's canonical ramp length with nearest-index sampling (`resampleRamp(custom, base.length)`; `resolveRamp(custom, base)` does both), so a 4-color ramp can drive a 6-tier effect and a 6-color ramp can drive a 4-tier one.
- **Coverage** — all 15 classic renderers use the custom ramp as their primary ramp, and all 320 themed effects draw only from it. `explosion`'s outer smoke shell (`SMOKE_RAMP`) and `debris` rock chunks (`ROCK_RAMP` tones 1 and 2) keep their fixed colors; `debris` embers follow the custom ramp.
- **Custom renderers** — `ctx.ramp` holds the parsed, frozen `readonly RGBA[]` ramp (or `undefined` when `ramp` is not set); see [Custom effects](#custom-effects).
- **Validation** — fewer than 2 or more than 64 colors throws a `RangeError`, and a non-hex entry throws an `Error` naming the color (`ramp color 2 must be a hex color like #ff004d (received "zzz").`). `parseRampColors`, `resampleRamp`, and `resolveRamp` are exported for tooling.

### Palette lock

| Name | Aliases | Colors | Credit |
| --- | --- | --- | --- |
| `pico8` | `pico-8` | 16 | PICO-8 palette by Lexaloffle Games |
| `gameboy` | `game-boy`, `gameboy-dmg`, `gb`, `dmg` | 4 | Classic Game Boy (DMG) green palette |
| `endesga32` | `endesga-32`, `edg32` | 32 | Endesga 32 by Endesga |
| `sweetie16` | `sweetie-16` | 16 | Sweetie 16 by GrafxKid |
| `cga` | — | 4 | IBM CGA mode 4 hardware palette |
| `c64` | `commodore64`, `commodore-64` | 16 | Commodore 64 hardware palette |
| `zxspectrum` | `zx-spectrum`, `spectrum`, `zx` | 15 | ZX Spectrum by Polyducks |
| `slso8` | `slso-8` | 8 | SLSO8 by Luis Miguel Maldonado |
| `nyx8` | `nyx-8` | 8 | NYX8 by Javier Guerrero |
| `steam-lords` | `steamlords` | 16 | Steam Lords by Slynyrd |

- Built-in names are matched case-insensitively (spaces and underscores are treated as hyphens). Palette values are included for convenience; check each palette's license/terms for your use case.
- **Custom files:** `.hex` (Lospec-style, one hex color per line, `#`-prefixed lines with non-hex text are comments), `.gpl` (GIMP palette, `GIMP Palette` header required, `Name:` sets the palette name), and `.pal` (JASC-PAL text: `JASC-PAL` and version headers, a color count, then `R G B` lines). The format is auto-detected from the content. The palette name for `.hex` and `.pal` files is the file's basename. In the CLI, relative palette paths are resolved against the current directory when the file exists.
- **Shared Median-Cut palette:** `--colors <n>` (1–65536) builds one palette from the opaque pixels of all raw frames of the effect, so the whole animation shares the same colors. The palette is named `median-cut`.
- **Mapping metric:** `euclidean` (default, plain RGB distance) or `perceptual` (redmean-weighted RGB distance); ties keep the first palette entry, so results are stable. Transparent pixels stay transparent.
- **Ordering:** palette mapping runs before upscaling and packing, so `info.colors` counts the unique visible colors actually on the final sheet, and the manifest's `palette` holds the full resolved color list as `#rrggbb` strings.

### Packing and metadata formats

`packSheet` uses uniform cells and places each frame top-left in its cell, in sheet order. `padding` adds a transparent gap between cells (not on the outer border). `columns` must not exceed the frame count. Frame names are `<effect>_<index>`, zero-padded to the width of the last index: `explosion_0` … `explosion_7` for 8 frames, `slash_00` … `slash_15` for 16.

Every frame receives the same duration, `frameDurationMs = max(1, round(1000 / fps))` — `83 ms` at the default `12` FPS. The texture filename recorded in metadata is always `sheet.png`.

| Format | Shape | Notes |
| --- | --- | --- |
| `phaser` (default) | Phaser 3 JSON Hash atlas | `frames[name] = { frame: { x, y, w, h }, rotated, trimmed, spriteSourceSize, sourceSize }`, plus `meta` with `app`, `version`, `image`, `format: "RGBA8888"`, `size: { w, h }`, and `scale: 1`. |
| `godot` | Godot-oriented JSON atlas | `texture`, `format: "RGBA8888"`, `size: { width, height }`, `frames[]` with `index`, `name`, `region: { x, y, width, height }`, and `duration` in seconds, `animations` with a `default` entry listing all frame indices (`loop: true`), and `meta: { app, version }`. |
| `aseprite` | Aseprite JSON Hash | Same frame rects as Phaser, plus per-frame `duration` in milliseconds, `meta.scale: "1"`, and a `frameTags` entry named `animation` spanning all frames. |
| `unity` | TexturePacker-style JSON Hash | Adds `filename` and `pivot: { x: 0.5, y: 0.5 }` to each frame entry. |

The Godot output is a JSON atlas description rather than a native `.tres`/`.tscn` resource: use `texture` and each frame's `region` to build `AtlasTexture` regions, and `animations[].frames` for playback order. Every format records `meta.app: "vfx-forge"` and the library `meta.version`.

Example Godot metadata from `vfx-forge explosion --seed 7 --palette pico8 --scale 2 --format godot -o out` (8 frames of 64×64 px, abbreviated to the first two frames):

```json
{
  "texture": "sheet.png",
  "format": "RGBA8888",
  "size": { "width": 192, "height": 192 },
  "frames": [
    { "index": 0, "name": "explosion_0", "region": { "x": 0, "y": 0, "width": 64, "height": 64 }, "duration": 0.083 },
    { "index": 1, "name": "explosion_1", "region": { "x": 64, "y": 0, "width": 64, "height": 64 }, "duration": 0.083 }
  ],
  "animations": [{ "name": "default", "frames": [0, 1, 2, 3, 4, 5, 6, 7], "loop": true }],
  "meta": { "app": "vfx-forge", "version": "1.3.0" }
}
```

## CLI reference

```text
Usage: vfx-forge [options] [effects...]
```

Effect names are matched case-insensitively. `--list` prints the catalog and ignores effect names. It prints one aligned line per effect — 335 lines, abridged here after `fire-shield` and before `wind-shatter`:

```text
explosion       default  8 frames  Seeded fireball with a white-hot core, cooling smoke, and flying sparks.
hit-flash       default  4 frames  Instant impact star with four long cardinal spikes and short diagonals.
shockwave       default  6 frames  Expanding energy ring that thins, breaks apart, and dithers away. [params: shape]
slash           default  6 frames  Crescent blade sweep with a hot leading edge and a thinning tail. [params: direction]
lightning       default  4 frames  Jagged procedural bolt with a dithered glow halo and branches. [params: strikes]
debris          default  6 frames  Tumbling rock and ember chunks thrown outward along gravity arcs.
muzzle-flash    default  5 frames  Directional gun-tip flash with a long forward spike, side prongs, and sparks. [params: facing]
beam            default  5 frames  Energy beam with a white-hot core, pale halo, and pulsing dithered glow. [params: direction]
flame           default  8 frames  Anchored flame with swaying tongues and rising embers that burns down.
spark-burst     default  6 frames  Radial spray of hot streak sparks bursting outward from a central pop.
smoke-puff      default  7 frames  Billowing smoke cluster that swells, drifts upward, and dissolves.
heal            default  7 frames  Rising plus-shaped sparkles over a soft ground ring that dithers away.
fireball        default  6 frames  Aimed fireball with a white-hot head, swaying flame tail, and trailing sparks. [params: facing]
firewall        default  7 frames  Row of flame tongues flaring up across the ground with drifting embers.
flame-breath    default  7 frames  Directional cone of fire blasted from a white-hot mouth that recedes into embers. [params: facing]
fire-burst      default  6 frames  Fire burst: radial streaks bursting outward from a central pop.
fire-nova       default  6 frames  Fire nova: expanding energy ring with a shrinking core flash and a dithered echo.
fire-wave       default  6 frames  Fire wave: expanding shockwave that thins, cracks, and dithers away. [params: shape]
fire-beam       default  5 frames  Fire beam: focused beam with a bright core, halo, and pulsing dithered glow. [params: direction]
fire-rain       default  7 frames  Fire rain: streaks of energy raining down from above and bursting on the ground.
fire-shield     default  6 frames  Fire shield: protective dome barrier that shimmers, pulses, and dithers away.
...
wind-shatter    default  6 frames  Wind shatter: ring that cracks into drifting arc fragments and dithers apart.
wind-shield     default  6 frames  Wind shield: protective dome barrier that shimmers, pulses, and dithers away.
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `--list` | off | List every built-in effect with its default frame count and per-effect params. |
| `-o, --output <dir>` | see below | Output directory. Required when generating multiple effects. |
| `--seed <n>` | `1` | Seed for the deterministic RNG (`0`–`4294967295`). |
| `--size <n>` | `32` | Square canvas edge in pixels (`8`–`128`). |
| `--frames <n>` | per effect | Number of animation frames (`1`–`64`). |
| `--fps <n>` | `12` | Frame rate used for frame durations, `1000 / fps` ms (rounded, minimum `1`). |
| `-p, --palette <name\|path>` | — | Lock colors to a built-in palette name or a `.hex`/`.gpl`/`.pal` palette file. Mutually exclusive with `--colors`. |
| `-c, --colors <n>` | — | Quantize all frames to one shared Median-Cut palette of N colors (`1`–`65536`). Mutually exclusive with `--palette`. |
| `--metric <metric>` | `euclidean` | Palette distance metric: `euclidean` or `perceptual`. |
| `-s, --scale <n>` | `1` | Integer nearest-neighbor upscale (`>= 1`) applied after palette locking. |
| `--columns <n>` | `ceil(sqrt(frames))` | Number of columns on the output sheet (`1`–`frames`). |
| `--padding <n>` | `0` | Transparent padding between packed cells (`>= 0`). |
| `--format <format>` | `phaser` | Metadata format: `phaser`, `godot`, `aseprite`, or `unity`. |
| `--direction <direction>` | `horizontal` | `slash`, `beam`, `trail`, and their themed variants: `horizontal`, `vertical`, or `diagonal`. |
| `--facing <facing>` | `right` | `muzzle-flash`, `fireball`, and `flame-breath` only: `right`, `left`, `up`, or `down`. |
| `--shape <shape>` | `ring` | `shockwave` and themed `wave`: `ring` or `ground`. |
| `--strikes <n>` | `1` | `lightning` and themed `chain`: parallel bolts per frame (`1`–`4`). |
| `--outline <hex>` | — | Add a 1 px, 4-connected outline around solid pixels before palette locking (e.g. `"#1a0d1f"`). Applies to every effect. |
| `--flip-x` | off | Mirror every frame horizontally (applies to every effect). |
| `--flip-y` | off | Mirror every frame vertically (applies to every effect). |
| `--ramp <colors>` | — | Custom hot-to-cool ramp of 2–64 comma-separated hex colors (e.g. `"#ffffff,#ffea80,#ff5c1a,#3a1010"`), replacing the effect's primary ramp. |
| `--gif` | off | Also write `preview.gif`, an animated GIF89a preview at the effect's `fps`. |
| `--train <image.png>` | — | Self-train an effect from a reference PNG (single frame, strip, grid, gutter, or trimmed-strip layout); a uniform opaque background is keyed out, and `training.json` is written beside the output. Cannot be combined with effect names or `--model`. |
| `--train-name <slug>` | from file name | Lowercase slug for the trained effect (`a-z`, `0-9`, single hyphens, at most 48 characters). Defaults to the reference file name, slugified (`My_Burst.PNG` → `my-burst`, fallback `trained`). |
| `--train-epochs <n>` | `8` | Optimization epochs for `--train` (`1`–`32`). |
| `--train-colors <n>` | `8` | Maximum colors in the learned hot-to-cool ramp (`2`–`64`). |
| `--train-frame-size <n>` | inferred | Explicit square reference cell edge in pixels (`>= 2`). |
| `--train-frames <n>` | inferred | Number of reference frames to read (`1`–`64`); also a layout hint, separate from `--frames` (which sets the output frame count). |
| `--train-columns <n>` | inferred | Reference sheet grid columns (layout hint). |
| `--train-rows <n>` | inferred | Reference sheet grid rows (layout hint). |
| `--model <training.json>` | — | Generate an effect from a saved self-trained model JSON. Cannot be combined with effect names or `--train`. |
| `--pngs` | off | Also write each final frame to `frames/<name>.png`. |
| `--json` | off | Print a machine-readable JSON summary to stdout instead of human-readable log lines. |
| `-V, --version` | — | Print the version number. |
| `-h, --help` | — | Print help. |

### Output behavior

**Single effect**

- Without `-o`: writes `./<effect>-<seed>/` in the current directory.
- With `-o <dir>`: writes directly into `<dir>`.
- Output must be a directory: an existing file or a path ending in `.png` is rejected.

**Multiple effects**

- Requires `-o <dir>`; writes each effect to `<dir>/<effect>-<seed>/`.
- Repeated effect names are deduplicated while keeping their first-seen order.
- Every target directory is checked before anything is written: if any target exists and is not a directory, the run fails without writing files.
- Shared flags apply to every effect in the run. Per-effect options such as `--shape`, `--direction`, or `--facing` are validated and recorded in every manifest, even for effects that ignore them.

**Files written into each output directory**

- `sheet.png` — the packed sprite sheet.
- `sheet.json` — engine metadata in the selected `--format` (`imageName` is always `sheet.png`).
- `manifest.json` — generator, effect, resolved settings, palette, sheet layout, timing, and frames.
- `frames/<name>.png` — one PNG per final frame, with `--pngs`.
- `preview.gif` — an animated GIF89a preview at the effect's `fps`, with `--gif`.
- `training.json` — the self-trained model (reference layout, keyed background, learned ramp, fitted parameters, loss history, fit score), with `--train`.

Existing files in the target directory are overwritten.

**Human-readable logs** (stdout, unless `--json`):

```text
explosion -> explosion-1: 8 frames (32x32 px, 83 ms/frame, 10 colors, no palette lock, sheet 96x96)
Wrote explosion-1\sheet.png
Wrote explosion-1\sheet.json (phaser metadata)
Wrote explosion-1\manifest.json
```

With palette lock, upscale, and Godot metadata (`explosion --seed 7 --palette pico8 --scale 2 --format godot -o out`):

```text
explosion -> out: 8 frames (64x64 px, 83 ms/frame, 9 colors, palette pico8 (16 colors), sheet 192x192)
Wrote out\sheet.png
Wrote out\sheet.json (godot metadata)
Wrote out\manifest.json
```

With `--pngs`, one more line is logged: `Wrote out\frames\ (8 frames)` (the path separator follows the platform). With `--gif`, one more line is logged after it (or after `manifest.json` when `--pngs` is off): `Wrote out\preview.gif`.

**Self-training (`--train` / `--model`)**

- `--train <image.png>` reads the reference PNG, infers the frame layout (pass `--train-frame-size`, `--train-frames`, `--train-columns`, or `--train-rows` when the layout is ambiguous), fits the model, and then generates with every generation option applied (`--size`, `--frames`, `--seed`, `--palette`, `--colors`, `--scale`, `--outline`, `--flip-x`, `--flip-y`, `--ramp`, `--gif`, `--pngs`).
- Without `-o`, the output directory is `./<train-name>-<seed>/` (the default `--train-name` is the reference file name slugified).
- `training.json` is written next to `sheet.png` and `manifest.json`. With `--json`, the summary's `command` is `"train"` and each output carries a `training` block (see [JSON summaries](#json-summaries)).
- The text-mode log gains a training line before the generation lines:

  ```text
  trained spark-strip from spark_strip.png: burst structure, 8 epochs, loss 0.9685 -> 0.7450, score 0.5731, 4 colors, reference 6 frames (strip)
  spark-strip -> spark-strip-1: 6 frames (24x24 px, 83 ms/frame, 4 colors, no palette lock, sheet 72x48)
  Wrote spark-strip-1\sheet.png
  Wrote spark-strip-1\sheet.json (phaser metadata)
  Wrote spark-strip-1\manifest.json
  Wrote spark-strip-1\training.json
  ```

  When a uniform opaque background is keyed out during training, the training line inserts `keyed background #rrggbb, ` before `reference`: `trained slash from slash.png: slash structure, 8 epochs, loss 0.3079 -> 0.1371, score 0.8795, 8 colors, keyed background #010101, reference 1 frame (single)`.
- The layout named in parentheses after the reference frame count is the inferred reference layout: `single`, `strip`, `grid`, `gutters`, `trimmed`, or `explicit`. `trimmed` is a tight strip of differently sized frames (for example a comet shrinking frame to frame) cut on transparent gaps and centered in square cells.

- `--model <training.json>` loads and validates a saved model and generates through the normal pipeline. Its `--json` summary keeps `command: "generate"` and adds `model`, `structure`, and `score` to each output.
- Conflicts and missing files fail before anything is written: `Specify either --train or --model, not both.`, `Effect names cannot be combined with --train.` / `--model.`, `<flag> requires --train.` for every `--train-*` option used with `--model` or on its own, `Reference image not found: "<path>".`, `Trained model file not found: "<path>".`, and `Invalid --train-name "<value>": expected a lowercase slug (a-z, 0-9, single hyphens, at most 48 characters).` Reference PNGs and model JSON files that cannot be read report `Could not read reference image "<path>": <reason>` and `Could not read trained model "<path>": <reason>`.

**Exit codes and errors**

- Exit code `0` on success, `1` on failure.
- Human-readable errors go to stderr as `vfx-forge: error: <message>`, and nothing is written.
- With `--json`, runtime errors are printed to stdout as `{ "ok": false, "error": "<message>" }`; Commander option syntax errors still go to stderr.

Examples of error messages:

```text
vfx-forge: error: Specify at least one effect to generate, or use --list to see every effect.
vfx-forge: error: Unknown effect "nuke". Expected one of 335 built-in effects; use --list or listEffects() to list them.
vfx-forge: error: Invalid --size "4": expected an integer between 8 and 128.
vfx-forge: error: Invalid --outline "nope": expected a hex color like #1a0d1f.
vfx-forge: error: Invalid --ramp "#ffffff": ramp must contain at least 2 colors (received 1).
vfx-forge: error: columns (9) cannot exceed the number of frames (8).
vfx-forge: error: Unknown palette "missing.hex". Use a built-in palette (pico8, gameboy, endesga32, sweetie16, cga, c64, zxspectrum, slso8, nyx8, steam-lords) or a path to an existing .hex, .gpl, or .pal file.
vfx-forge: error: An output directory is required when generating multiple effects (use -o <dir>).
vfx-forge: error: Output must be a directory (received "sheet.png").
vfx-forge: error: Output path "explosion-1" exists and is not a directory.
```

### JSON manifest

`manifest.json` for the default `vfx-forge explosion` run (seed 1, size 32, 8 frames, 12 FPS):

```json
{
  "generator": { "name": "vfx-forge", "version": "1.3.0" },
  "effect": "explosion",
  "settings": {
    "seed": 1,
    "size": 32,
    "frames": 8,
    "fps": 12,
    "palette": null,
    "colors": null,
    "metric": "euclidean",
    "scale": 1,
    "columns": 3,
    "padding": 0,
    "format": "phaser",
    "direction": "horizontal",
    "facing": "right",
    "shape": "ring",
    "strikes": 1,
    "outline": null,
    "flipX": false,
    "flipY": false,
    "ramp": null
  },
  "palette": null,
  "sheet": {
    "file": "sheet.png",
    "width": 96,
    "height": 96,
    "cellWidth": 32,
    "cellHeight": 32,
    "columns": 3,
    "rows": 3
  },
  "metadata": { "file": "sheet.json", "format": "phaser" },
  "frameDurationMs": 83,
  "durationMs": 664,
  "count": 8,
  "frames": [
    { "index": 0, "name": "explosion_0", "opaquePixels": 112 },
    { "index": 1, "name": "explosion_1", "opaquePixels": 371 },
    { "index": 2, "name": "explosion_2", "opaquePixels": 554 },
    { "index": 3, "name": "explosion_3", "opaquePixels": 564 },
    { "index": 4, "name": "explosion_4", "opaquePixels": 410 },
    { "index": 5, "name": "explosion_5", "opaquePixels": 275 },
    { "index": 6, "name": "explosion_6", "opaquePixels": 35 },
    { "index": 7, "name": "explosion_7", "opaquePixels": 0 }
  ]
}
```

- `settings` echoes the fully resolved options (`frames` is always the resolved count, `columns` the resolved grid width, and unused per-effect options keep their defaults).
- `settings.outline` is the normalized lowercase `#rrggbb` outline color or `null`; `settings.flipX` and `settings.flipY` record the mirrors; `settings.ramp` is the normalized custom ramp as a lowercase `#rrggbb` string array, or `null` when the effect's canonical ramp is used.
- `settings.palette` is the resolved palette name — for example `"pico8"`, a `.hex`/`.pal` basename, a `.gpl` `Name:`, `"median-cut"`, or an inline palette's `name` — or `null`; the full color list lives in `palette`.
- `palette` is `{ "name", "colors": ["#rrggbb", ...] }` when a palette lock is active, otherwise `null`.
- `sheet` holds the packed sheet geometry: total size, grid shape, and uniform cell size in pixels.
- `metadata` records the engine metadata filename and format.
- `frameDurationMs` is the per-frame duration and `durationMs` is `frameDurationMs × count`.
- Each frame records its index, sheet name, and `opaquePixels` — the number of non-transparent pixels on the final (palette-locked, scaled) frame.

### JSON summaries

With `--json`, stdout contains only JSON. Example from `vfx-forge lightning --seed 6 --strikes 3 -o lightning-out --json`:

```json
{
  "ok": true,
  "command": "generate",
  "outputs": [
    {
      "effect": "lightning",
      "outputDir": "C:\\Users\\you\\lightning-out",
      "sheet": "C:\\Users\\you\\lightning-out\\sheet.png",
      "metadata": "C:\\Users\\you\\lightning-out\\sheet.json",
      "manifest": "C:\\Users\\you\\lightning-out\\manifest.json",
      "framesDir": null,
      "preview": null,
      "settings": {
        "seed": 6, "size": 32, "frames": 4, "fps": 12, "palette": null, "colors": null, "metric": "euclidean",
        "scale": 1, "columns": 2, "padding": 0, "format": "phaser", "direction": "horizontal", "facing": "right", "shape": "ring", "strikes": 3,
        "outline": null, "flipX": false, "flipY": false, "ramp": null
      },
      "palette": null,
      "layout": { "width": 64, "height": 64, "columns": 2, "rows": 2, "cellWidth": 32, "cellHeight": 32 },
      "frameDurationMs": 83,
      "durationMs": 332,
      "count": 4,
      "colors": 4,
      "peakFrame": 0,
      "frames": [
        { "index": 0, "name": "lightning_0", "opaquePixels": 418, "file": null },
        { "index": 1, "name": "lightning_1", "opaquePixels": 317, "file": null },
        { "index": 2, "name": "lightning_2", "opaquePixels": 409, "file": null },
        { "index": 3, "name": "lightning_3", "opaquePixels": 40, "file": null }
      ]
    }
  ]
}
```

All paths in a summary are absolute (`framesDir` is `null` without `--pngs`, `preview` is `null` without `--gif`, and each frame's `file` is `null` or the absolute path of its PNG). `layout` mirrors the manifest's `sheet` geometry, `colors` is the unique visible color count on the sheet, and `peakFrame` is the index of the frame with the most opaque pixels. The example is compacted in places for readability; real output is pretty-printed with 2-space indentation.

`--train` prints `"command": "train"` and adds a `training` block to each output (generation fields are the same as above; abridged here):

```json
{
  "ok": true,
  "command": "train",
  "outputs": [
    {
      "effect": "spark-strip",
      "outputDir": "C:\\Users\\you\\spark-strip-1",
      "sheet": "C:\\Users\\you\\spark-strip-1\\sheet.png",
      "metadata": "C:\\Users\\you\\spark-strip-1\\sheet.json",
      "manifest": "C:\\Users\\you\\spark-strip-1\\manifest.json",
      "framesDir": null,
      "preview": null,
      "count": 6,
      "colors": 4,
      "training": {
        "model": "C:\\Users\\you\\spark-strip-1\\training.json",
        "name": "spark-strip",
        "structure": "burst",
        "size": 24,
        "frames": 6,
        "ramp": ["#fff8dc", "#ffe066", "#ffb020", "#f26522"],
        "epochs": 8,
        "seed": 1,
        "colors": 8,
        "backgroundKey": null,
        "initialLoss": 0.9684646445605419,
        "finalLoss": 0.7449754647895284,
        "score": 0.5730739601663201,
        "reference": { "width": 144, "height": 24, "frames": 6, "columns": 6, "rows": 1, "cellSize": 24, "layout": "strip" }
      }
    }
  ]
}
```

`training.colors` is the configured ramp color budget (`--train-colors`); the learned `ramp` may be shorter when the reference uses fewer distinct opaque colors. `training.backgroundKey` is the opaque background color keyed out of the reference (lowercase `#rrggbb`), or `null` when no background was keyed. `--model` keeps `"command": "generate"` and adds `model` (absolute path of the loaded JSON), `structure`, and `score` to each output.

`--list --json` prints the catalog instead:

```json
{
  "ok": true,
  "command": "list",
  "effects": [
    {
      "name": "explosion",
      "summary": "Seeded fireball with a white-hot core, cooling smoke, and flying sparks.",
      "defaultFrames": 8,
      "params": []
    }
  ]
}
```

(abbreviated; all 335 effects are listed in catalog order — 15 classics, then 320 themed `<theme>-<form>` entries).

## Library usage

`vfx-forge` ships ESM, CommonJS, and TypeScript declarations.

### TypeScript / ESM: full pipeline

```ts
import { generateEffect, writeEffectOutput } from 'vfx-forge';

const result = generateEffect('explosion', {
  seed: 7,            // same seed + options = identical pixels
  size: 32,           // 8-128 px square canvas
  palette: 'pico8',   // built-in name, .hex/.gpl/.pal path, or inline Palette; or use colors: 9
  scale: 2,           // integer nearest-neighbor upscale after palette locking
  padding: 2,         // transparent gap between packed cells
  fps: 10,            // 100 ms frame durations
  format: 'godot',    // phaser | godot | aseprite | unity
});

// Writes sheet.png, sheet.json, manifest.json, and (optionally) frames/<name>.png + preview.gif
const written = writeEffectOutput(result, 'out', { pngs: true, gif: true });

console.log(result.info.sheetWidth, result.info.sheetHeight, result.info.colors, result.info.peakFrame);
console.log(result.manifest.frames.map((frame) => `${frame.name}: ${frame.opaquePixels}`));
console.log(written.sheet, written.framesDir, written.preview);
```

`generateEffect` returns the final `frames` (rendered, palette-locked, and upscaled), the packed `sheet`, engine `metadata`, `manifest` (generator, effect, settings, palette, sheet geometry, timing, and frames), and `info` diagnostics (`width`, `height`, `sheetWidth`, `sheetHeight`, `columns`, `rows`, `count`, `frameDurationMs`, `durationMs`, `colors`, `peakFrame`, `opaquePixels`). Nothing is mutated or shared between calls.

### CommonJS

```js
const { generateEffect, writeEffectOutput } = require('vfx-forge');

const result = generateEffect('slash', { direction: 'diagonal', colors: 6, format: 'unity' });
writeEffectOutput(result, 'out');
console.log(result.sheet.width, 'x', result.sheet.height, result.manifest.palette);
```

### Raw frames without packing

```ts
import { generateEffect, renderEffect } from 'vfx-forge';

// Raw frames use the effect's canonical ramps: no palette lock, scaling, or packing.
const frames = renderEffect('debris', { seed: 4, size: 16, frames: 6 });
console.log(frames.length, frames[0]?.width, frames[0]?.height);

// With palette locking and scaling off, generateEffect keeps those exact frames.
const { frames: finalFrames } = generateEffect('debris', { seed: 4, size: 16, frames: 6 });
console.log(finalFrames.length === frames.length);
```

`renderEffect` and `renderCustomEffect` apply render-stage post-processing (custom `ramp`, `outline`, `flipX`, `flipY`) and stop there: no palette lock, upscaling, or packing.

### Post-processing and custom ramps

`outline`, `flipX`, `flipY`, and `ramp` run on every effect — built-in and custom — before palette locking, so the outline color is quantized and upscaled with the rest of the art.

```ts
import { FIRE_RAMP, generateEffect, parseRampColors, resampleRamp, renderEffect } from 'vfx-forge';

const result = generateEffect('fireball', {
  facing: 'left',
  outline: '#1a0d1f',                        // 1 px, 4-connected outline around solid pixels
  flipX: true,                               // mirror every frame horizontally
  flipY: false,                              // mirror every frame vertically
  ramp: '#ffffff,#ffea80,#ff5c1a,#3a1010',   // custom hot-to-cool ramp (2-64 hex colors)
});

console.log(result.manifest.settings.outline); // '#1a0d1f'
console.log(result.manifest.settings.ramp);    // ['#ffffff', '#ffea80', '#ff5c1a', '#3a1010']

// Ramps can also be passed as arrays, and the ramp helpers are exported for tooling.
const stops = parseRampColors(['#ffffff', '#ffea80', '#ff5c1a', '#3a1010']); // RGBA[], every alpha 255
const sixStops = resampleRamp(stops, 6);       // nearest-index resample to 6 stops
console.log(sixStops.length, FIRE_RAMP.length); // 6 6

const raw = renderEffect('explosion', { ramp: stops, outline: '#1a0d1f' }); // post-processed, no palette lock
console.log(raw.length);
```

- `outline` accepts `pixel-snap`'s hex color syntax (3, 4, 6, or 8 hex digits, optional `#`; alpha is ignored) and is normalized to lowercase `#rrggbb` in `manifest.settings.outline`.
- The post-processing order is always outline → `flipX` → `flipY`. Flips are applied after the outline, then palette locking runs on the result.
- For built-in effects, `ramp` replaces the primary ramp, resampled to the effect's ramp length with nearest-index sampling (`resolveRamp(custom, base)` returns `resampleRamp(custom, base.length)` when a custom ramp is set). Custom renderers receive the parsed stops unchanged as `ctx.ramp`.
- `flipHorizontal(image)` and `flipVertical(image)` are exported standalone helpers: each returns a new mirrored `PixelGrid` and never mutates its input.

### Animated GIF preview

```ts
import { encodeGif, generateEffect, writeEffectOutput } from 'vfx-forge';

const result = generateEffect('explosion', { seed: 7, fps: 10, palette: 'pico8', scale: 2 });

// Write preview.gif next to sheet.png (and frames/<name>.png with pngs: true).
const written = writeEffectOutput(result, 'out', { gif: true });
console.log(written.preview); // '...\\out\\preview.gif'

// Or encode frames yourself; writeEffectOutput passes the effect's fps.
const gif = encodeGif(result.frames, { fps: 10, loop: 0, alphaThreshold: 128 });
console.log(gif instanceof Uint8Array, gif.length > 0);
```

- `encodeGif(frames, options?)` is a pure-JavaScript GIF89a encoder with zero native dependencies; identical input always produces identical bytes.
- `fps` (default `12`) sets the frame delay to `clamp(round(100 / fps), 1, 65535)` centiseconds, matching the effect's frame durations. `loop` (default `0`, loop forever) is written as a `NETSCAPE2.0` application extension only when the animation has two or more frames. `alphaThreshold` (default `128`, integer `0`–`255`) is the alpha cutoff below which pixels become transparent.
- Colors are stored exactly when the animation uses at most 255 opaque colors plus transparency (256 without); otherwise all frames are quantized to one shared Median-Cut palette built from the opaque pixels.
- When any pixel in the animation is transparent, every frame uses disposal method `2` (restore to background) so transparent areas never smear; fully opaque animations use disposal method `1` (do not dispose). Invalid frames or options throw `TypeError`/`RangeError`/`Error`.

### Custom effects

When the built-in catalog is not enough, define your own effect with `defineEffect` and run it through the same pipeline. A definition is a lowercase slug `name`, an optional `defaultFrames` (`1`–`64`, default `8`), and a pure `render(ctx)` that returns exactly `ctx.frames` canvases of `ctx.size` × `ctx.size` pixels.

```ts
import {
  FIRE_RAMP,
  createCanvas,
  createRng,
  defineEffect,
  frameTime,
  generateCustomEffect,
  mixSeed,
  setPixel,
  writeEffectOutput,
  type PixelGrid,
} from 'vfx-forge';

// A two-pixel ember that rises, drifts, and fades out on the last frame.
const emberRise = defineEffect({
  name: 'ember-rise',
  defaultFrames: 6,
  render: (ctx) => {
    const frames: PixelGrid[] = [];
    const startX = createRng(mixSeed(ctx.seed, 11)).int(2, ctx.size - 3);
    for (let index = 0; index < ctx.frames; index += 1) {
      const canvas = createCanvas(ctx.size, ctx.size);
      const t = frameTime(index, ctx.frames);
      if (t < 1) {
        const x = startX + Math.round(Math.sin(t * 6));
        const y = Math.round((ctx.size - 4) * (1 - t)) + 1;
        setPixel(canvas, x, y + 1, FIRE_RAMP[2]);
        setPixel(canvas, x, y, FIRE_RAMP[0]);
      }
      frames.push(canvas);
    }
    return frames;
  },
});

// Same options and stages as built-in effects: palette lock, upscale, packing, metadata, manifest.
const result = generateCustomEffect(emberRise, { seed: 7, palette: 'pico8', scale: 2 });
writeEffectOutput(result, 'ember-rise-out', { pngs: true, gif: true }); // frames/ember-rise_0.png …, preview.gif
```

- `ctx` carries the resolved `size`, `frames`, and `seed`, the shared per-effect parameters (`direction`, `facing`, `shape`, `strikes`), and the parsed custom ramp as `ctx.ramp` (`readonly RGBA[]`, frozen, or `undefined` when `ramp` is not set) so one definition can react to them.
- Renderer output is validated: the renderer must return an array of exactly `ctx.frames` frames, each a `ctx.size` × `ctx.size` `PixelGrid` (`createCanvas`) with a `Uint8ClampedArray` of `size × size × 4` bytes. Invalid output throws a `TypeError` or `RangeError` naming the offending frame.
- The name must be a lowercase slug (`a-z`, `0-9`, single hyphens, at most 48 characters). It prefixes frame names (`<name>_<index>`) and is recorded in the manifest, metadata, and diagnostics.
- `defineEffect` validates and freezes the definition. Plain objects are accepted too; they are validated on every `renderCustomEffect` / `generateCustomEffect` call.
- Render-stage post-processing applies to your renderer's output exactly as it does to built-in effects: `outline`, `flipX`, and `flipY` are applied (in that order) before palette locking, upscaling, and packing.
- `renderCustomEffect(definition, options?)` is the custom counterpart of `renderEffect`: it returns raw frames (post-processing applied) before palette locking or scaling.
- Authoring helpers are exported: `createRng`, `hash2`, `mixSeed`, `frameTime`, `dither`, `clamp`, `lerp`, `smoothstep`, `easeOutCubic`, the drawing helpers, and the canonical ramps — build from the ramps so palette locks behave like the built-in effects.
- Custom effects are library-only for now: the CLI generates the built-in catalog. To propose a new built-in effect, open a "New effect request" issue.

### Self-training from a reference image

When you already have VFX art — a single frame, a strip, a sprite grid, a gutter-separated sheet, or a tight strip of trimmed frames — `trainEffectFromImage` fits a procedural effect model to it offline and deterministically. A uniform opaque background (for example a flat dark backdrop behind a single slash frame) is keyed out automatically before fitting. The fitted model is plain JSON (`training.json`), reloads with `validateTrainedEffectModel`, and regenerates through the full pipeline at any size, frame count, seed, palette, scale, or post-processing option. The CLI `--train` / `--model` commands are thin wrappers around the same functions.

```ts
import { readFileSync, writeFileSync } from 'node:fs';
import {
  generateTrainedEffect,
  readPngFile,
  renderTrainedEffect,
  trainEffectFromImage,
  validateTrainedEffectModel,
  writeEffectOutput,
} from 'vfx-forge';

// 1. Train from a 6-frame 24x24 horizontal strip (144x24) of your own VFX art.
const reference = readPngFile('spark_strip.png');
const model = trainEffectFromImage(reference, {
  name: 'spark-strip', // lowercase slug; default 'trained'
  epochs: 12,          // optimizer epochs, 1-32 (default 8)
  colors: 8,           // max colors in the learned ramp, 2-64 (default 8)
});
console.log(model.structure, model.training.score, model.ramp);
// e.g. 'burst' 0.5731 [ '#fff8dc', '#ffe066', '#ffb020', '#f26522' ]

// 2. Save the model (plain JSON) wherever you like.
writeFileSync('training.json', JSON.stringify(model, null, 2));

// 3. Reload and validate later, then generate with any vfx-forge options.
const saved = validateTrainedEffectModel(JSON.parse(readFileSync('training.json', 'utf8')));
const result = generateTrainedEffect(saved, { size: 48, frames: 8, seed: 3, palette: 'pico8', scale: 2 });
writeEffectOutput(result, 'out', { pngs: true, gif: true });

// Raw post-processed frames (outline, flips, custom ramp) without packing:
const frames = renderTrainedEffect(saved, { size: 32 });
```

**Layout inference.** `trainEffectFromImage(image, options?)` accepts any `PixelGrid` (for example from `readPngFile`) and cuts it into square frames using the first rule that applies:

1. `frameSize` — explicit square cell edge in pixels; `columns` / `rows` default to however many cells fit, and `frames` defaults to every cell (layout `'explicit'`).
2. `columns` / `rows` hints — a square grid that divides the image evenly (layout `'grid'`).
3. `frames` hint — the largest square grid whose cells hold that many frames, trying exact factor pairs and the padded `ceil(sqrt(frames))` grid used by sheet packing (layout `'grid'`).
4. No hints — a gutter-separated sheet of at least two row bands, each band holding the same number of column runs (layout `'gutters'`); then a square image as one frame (`'single'`); then a horizontal or vertical strip of square frames (`'strip'`); then a tight strip of trimmed frames (`'trimmed'`). A trimmed strip applies when the image is clearly strip-shaped (long side at least 1.5× the short side) and the opaque runs along the long axis — split on gaps of at least 2 empty columns or rows, so a 1 px gap between a flame and its detached sparks stays inside one frame — form at least two groups. Each group is cropped to its own content and centered in a square whose side is the largest group extent (`cellSize`). Anything ambiguous throws a `RangeError` asking for hints.

Each cell is resampled (nearest neighbor) to a working size clamped to `8`–`128` px, which becomes the model's default `size`. Up to 64 frames are supported.

**Automatic background keying.** Many reference images are exported on a flat opaque backdrop. When the image is effectively opaque (at most 2% of pixels below `alphaThreshold`), the trainer reads the 1 px border ring: if at least 85% of the ring matches its most common color (Euclidean RGB distance `<= 24`), every opaque pixel within that distance becomes fully transparent before layout inference, ramp learning, and mask analysis, and the keyed color is stored as `training.backgroundKey` (lowercase `#rrggbb`). Images that already have transparency, a non-uniform border, or nothing left after keying are trained untouched (`backgroundKey: null`). Pass `keyBackground: false` to disable keying and use the pixels exactly as supplied.

**Learned ramp.** Opaque reference pixels (`alpha >= alphaThreshold`, default `128`) keep their exact colors when they fit in `colors` (default `8`), otherwise they are quantized to one shared Median-Cut palette from `pixel-snap`. Colors are deduplicated, ordered hot to cool by luminance (`0.299r + 0.587g + 0.114b` descending), and a single-color reference is duplicated so the ramp always has at least two entries.

**Model fit.** The trainer scores per-frame opaque masks with a combined loss (mask IoU, coverage, centroid, 8-bin radial histogram, and RMS radius) and fits 28 normalized parameters: 18 emitter parameters (`count`, `originX`/`originY`, `aim`, `spread`, `speed`, `innerRadius`, `ease`, `driftX`/`driftY`, `bend`, `sizeStart`/`sizeEnd`, `core`, `streak`, `jitter`, `stagger`, `life`), 7 arc parameters (`arcX`/`arcY` circle center, `arcRadius`, `arcStart`, `arcSpan`, `arcThickness`, `arcSkew`) that describe a crescent blade swept around that circle, and 3 comet-flame parameters (`tail` tail length beyond the head, `flameWidth` maximum tail half-width, `flicker` edge ripple amplitude) that describe a directional flame trailing from the origin along `aim`. The renderer picks one primitive: when the arc is active (`arcRadius`, `arcThickness`, and `arcSpan` all non-zero) the frame is the swept `slash` blade; otherwise, when `tail` and `flameWidth` are both positive, the frame is the `comet` flame; otherwise the model renders particles from the emitter parameters. Seven starting guesses — `burst`, `ring`, `plume`, `cone`, `comet`, `slash`, and `static` — are derived from the reference statistics: the `slash` guess fits a circle through the two tips and the bulge of the widest frame's mask, reads blade thickness and skew from radial bin spreads, and is the default guess for single-frame crescents; the `comet` guess anchors the head at the centroid of the widest frame's hottest ramp pixels (`ramp[0]`), runs the tail along the mask's principal axis away from the head, reads tail length and flame width from the mask extents along and across that axis, and takes the shrink rate from the RMS-radius trend across frames. All seven are rendered and scored, the lowest-loss structure is kept, and coordinate descent refines its parameters for `epochs` rounds. `training.history` records the initial-guess loss (epoch `0`) and the loss after every epoch (never increasing); `score = 1 / (1 + finalLoss)` in `(0, 1]`, where `1` is a pixel-perfect fit.

**Model shape.** `TrainedEffectModel`: `version` (`3`), `name`, `size` (`8`–`128`), `frames` (`1`–`64`), `structure` (`burst` | `ring` | `plume` | `cone` | `comet` | `slash` | `static`), `ramp` (2–64 lowercase `#rrggbb` colors), `params` (the 18 emitter, 7 arc, and 3 comet-flame parameters), and `training` (`epochs`, `seed`, `colors`, `alphaThreshold`, `backgroundKey`, `initialLoss`, `finalLoss`, `score`, `history: [{ epoch, loss }]`, and `reference: { width, height, frames, columns, rows, cellSize, layout }`, where `layout` is `single` | `strip` | `grid` | `gutters` | `trimmed` | `explicit`). `training.backgroundKey` is the keyed background color as lowercase `#rrggbb`, or `null` when no uniform opaque background was keyed. Trained models are deeply frozen; `validateTrainedEffectModel` returns a validated frozen deep copy (lowercasing hex colors and rounding parameters to 4 decimals) and throws `TypeError`/`RangeError` with exact messages for any malformed field; saved models with an older version are rejected as unsupported.

**Generation.** `generateTrainedEffect(model, options?)` and `renderTrainedEffect(model, options?)` accept every `EffectOptions` generation option: `size` defaults to `model.size`, `frames` to `model.frames`, and the color source to `model.ramp` (override with `ramp`); `palette`, `colors`, `metric`, `scale`, `columns`, `padding`, `fps`, `format`, `outline`, `flipX`, and `flipY` behave exactly as they do for built-in and custom effects. `seed` (default `1`) drives particle jitter, so the seed used for training reproduces the fitted frames and a new seed gives a variant of the same effect; `slash` and `comet` models draw pure geometry, so their frames are identical for every seed. A `slash` model animates a crescent blade that grows in, sweeps along the fitted arc, then thins from its trailing end and fades out, with its thickness profile set by `arcThickness` and `arcSkew`. A `comet` model draws a hot round head at the emitter origin (`originX`/`originY`) with a flickering, jagged flame tail extending along `aim`; `tail` sets the tail length, `flameWidth` its maximum half-width, and `flicker` the edge ripple, and the whole shape shrinks from `sizeStart` to `sizeEnd` over the animation with the coolest ramp tier doubling as a 1–2 px outline. Particle frames shade each particle in three radial layers (cool rim, body, hot core) and the core flash in three layers too. Use the same model with any other seed and `size` / `frames` to produce 48px, 12-frame, PICO-8-locked, 3x-scaled, outlined, or GIF versions.

**Training options (`TrainingOptions`).**

| Option | Default | Description |
| --- | --- | --- |
| `name` | `'trained'` | Lowercase slug for the trained effect (`a-z`, `0-9`, single hyphens, at most 48 characters). |
| `frameSize` | inferred | Explicit square reference cell edge in pixels (`>= 2`). |
| `frames` | inferred | Number of reference frames to read (`1`–`64`); also a layout hint. Independent from the output `frames` option used when generating. |
| `columns` / `rows` | inferred | Reference grid layout hints (`>= 1`). |
| `epochs` | `8` | Optimizer epochs (`1`–`32`). |
| `colors` | `8` | Maximum colors in the learned ramp (`2`–`64`). |
| `alphaThreshold` | `128` | Alpha cutoff (`0`–`255`) for opaque reference pixels. |
| `keyBackground` | `true` | Key out a uniform opaque background detected from the image border before fitting; `false` trains on the image exactly as supplied. |
| `seed` | `1` | Seed used while fitting; generating with the same seed reproduces the fitted frames. |

Training is deterministic: identical reference pixels and options always produce an identical model. Candidate scoring renders with `seed`, every optimization step is deterministic, and no `Math.random`, clock, or network is involved.

### Palette lock options

```ts
import { generateEffect } from 'vfx-forge';

// Built-in palette (case-insensitive; aliases such as "pico-8" or "edg32" work)
generateEffect('explosion', { palette: 'pico8' });

// Custom palette file (.hex, .gpl, or .pal; format is auto-detected from content)
generateEffect('explosion', { palette: './palettes/ember.gpl', metric: 'perceptual' });

// Inline palette
generateEffect('hit-flash', {
  palette: {
    name: 'duo',
    colors: [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 0, b: 255 },
    ],
  },
});

// One shared Median-Cut palette built from the opaque pixels of every frame
generateEffect('shockwave', { colors: 6 });

// No palette lock: canonical ramp colors stay untouched
generateEffect('debris');
```

### Themed effects

Themed effects are regular catalog entries: pass any `<theme>-<form>` name to `generateEffect`, `renderEffect`, or the CLI. The catalog exports the building blocks so tooling can enumerate or cross-reference them.

```ts
import {
  EFFECT_FORMS,
  EFFECT_THEMES,
  ICE_RAMP,
  THEME_RAMPS,
  generateEffect,
  listEffects,
  type EffectName,
} from 'vfx-forge';

// 16 themes x 20 forms = 320 themed entries, plus 15 classics = 335 built-ins.
console.log(EFFECT_THEMES.map((theme) => theme.name)); // ['fire', 'ice', ..., 'wind']
console.log(EFFECT_FORMS.map((form) => form.name));    // ['burst', 'nova', ..., 'shield']
console.log(THEME_RAMPS.ice === ICE_RAMP);              // true

const result = generateEffect('ice-nova', { seed: 7, palette: 'pico8', scale: 2 });
const name: EffectName = 'storm-chain';
const fireEffects = listEffects().filter((effect) => effect.name.startsWith('fire-'));
console.log(result.info.colors, name, fireEffects.length); // 20 fire-* entries
```

- `EFFECT_THEMES` — frozen `{ name, label }` descriptors in catalog order; `EFFECT_FORMS` — frozen `{ name, summary, defaultFrames, params }` descriptors.
- `THEME_RAMPS` maps every theme name to its frozen `readonly RGBA[]` ramp (`fire` → `FIRE_RAMP`, `storm` → `ENERGY_RAMP`, `nature` → `HEAL_RAMP`, `earth` → `ROCK_RAMP`, and the dedicated ramp for the rest), and each themed effect draws only with its theme ramp.
- Every form works with every theme: `wave` takes `shape`, `beam` / `slash` / `trail` take `direction`, and `chain` takes `strikes`; the other forms have no per-effect params.

### Per-effect parameters

```ts
import { generateEffect } from 'vfx-forge';

generateEffect('slash', { direction: 'vertical' });
generateEffect('beam', { direction: 'diagonal' });
generateEffect('muzzle-flash', { facing: 'left' });
generateEffect('fireball', { facing: 'left' });
generateEffect('flame-breath', { facing: 'up' });
generateEffect('shockwave', { shape: 'ground' });
generateEffect('lightning', { strikes: 3, size: 48 });

// Themed variants accept the same per-effect options
generateEffect('fire-slash', { direction: 'vertical' });
generateEffect('ice-beam', { direction: 'diagonal' });
generateEffect('gold-trail', { direction: 'vertical' });
generateEffect('gold-wave', { shape: 'ground' });
generateEffect('storm-chain', { strikes: 3, size: 48 });
```

### Option reference (`EffectOptions`)

| Option | Default | Description |
| --- | --- | --- |
| `seed` | `1` | Seed for the deterministic RNG, integer `0`–`4294967295`. Same seed + options always produce identical pixels. |
| `size` | `32` | Square canvas edge in pixels, integer `8`–`128`. |
| `frames` | per effect | Number of animation frames, integer `1`–`64`. Defaults: `explosion` 8, `hit-flash` 4, `shockwave` 6, `slash` 6, `lightning` 4, `debris` 6, `muzzle-flash` 5, `beam` 5, `flame` 8, `spark-burst` 6, `smoke-puff` 7, `heal` 7, `fireball` 6, `firewall` 7, `flame-breath` 7. Themed forms: `burst` 6, `nova` 6, `wave` 6, `beam` 5, `slash` 6, `shards` 6, `pillar` 7, `geyser` 7, `orb` 6, `cloud` 7, `vortex` 7, `rune` 7, `motes` 7, `flare` 4, `chain` 4, `trail` 5, `cyclone` 7, `shatter` 6, `rain` 7, `shield` 6. Custom effects use their definition's `defaultFrames`, or `8`. |
| `fps` | `12` | Frame rate used for frame durations (`1000 / fps` ms, rounded, minimum `1`). Any finite number `> 0`; fractional values are allowed. |
| `palette` | — | Built-in palette name (10 palettes), `.hex`/`.gpl`/`.pal` path, or inline `Palette`. Mutually exclusive with `colors`. |
| `colors` | — | Build one shared Median-Cut palette of `1`–`65536` colors from all frames of the effect; its name is `median-cut`. Mutually exclusive with `palette`. |
| `metric` | `euclidean` | Palette distance metric: `euclidean` or `perceptual` (redmean-weighted RGB). |
| `scale` | `1` | Integer nearest-neighbor upscale (`>= 1`) applied after palette locking. |
| `columns` | `ceil(sqrt(frames))` | Columns on the packed sheet, integer `1`–`frames`. |
| `padding` | `0` | Transparent padding gap between packed cells, integer `>= 0`. |
| `format` | `phaser` | Metadata format: `phaser`, `godot`, `aseprite`, or `unity`. |
| `direction` | `horizontal` | `slash`, `beam`, `trail`, and their themed variants only: `horizontal`, `vertical`, or `diagonal`. Also passed to custom renderers. |
| `facing` | `right` | `muzzle-flash`, `fireball`, and `flame-breath` only: `right`, `left`, `up`, or `down`. Also passed to custom renderers. |
| `shape` | `ring` | `shockwave` and themed `wave` only: `ring` or `ground`. Also passed to custom renderers. |
| `strikes` | `1` | `lightning` and themed `chain` only: number of parallel bolts, integer `1`–`4`. Also passed to custom renderers. |
| `outline` | — | Hex color for a 1 px, 4-connected outline drawn around solid pixels (alpha `>= 128`) before palette locking. Normalized to lowercase `#rrggbb` in settings. Applies to all effects. |
| `flipX` | `false` | Mirror every frame horizontally after outlining and before palette locking. Applies to all effects, including custom renderers. |
| `flipY` | `false` | Mirror every frame vertically after outlining and before palette locking. Applies to all effects, including custom renderers. |
| `ramp` | — | Custom hot-to-cool ramp of `2`–`64` hex colors, as a comma-separated string or string array. Replaces the effect's primary ramp (resampled to its stop count) and is passed to custom renderers as `ctx.ramp`. |

Invalid values throw `TypeError`, `RangeError`, or `Error` from `resolveEffectOptions` before any pixels are rendered — including per-effect options the chosen effect does not use (for example `{ strikes: 9 }` on `explosion` throws), an invalid `outline` color, a malformed `ramp`, and palette sources (palette files and inline palettes are loaded during validation). Pass only one of `palette` or `colors`; providing both throws `Specify either "colors" or "palette", not both.` Custom effects are validated with the same rules by `renderCustomEffect` and `generateCustomEffect`.

## API reference

### Pipeline

| Export | Description |
| --- | --- |
| `generateEffect(effect, options?)` | Full pipeline: validate → render → post-process → palette lock → upscale → pack → metadata + manifest. Returns `GeneratedEffect`. |
| `renderEffect(effect, options?)` | Validates options, renders, and applies render-stage post-processing (custom ramp, outline, flips); returns the raw `PixelGrid[]` frames (no palette lock, scaling, or packing). |
| `writeEffectOutput(effect, outputDir, options?)` | Writes `sheet.png`, `sheet.json`, `manifest.json`, optional `frames/<name>.png` (`{ pngs: true }`), and optional `preview.gif` (`{ gif: true }`). Returns `WrittenEffect` with absolute paths (`preview` is `null` without `gif`). |
| `resolveEffectOptions(effect, options?)` | Validates and normalizes every option into `ResolvedEffectOptions`. |
| `settingsFromResolved(resolved)` | Converts resolved options into the JSON-friendly `ManifestSettings` block. |
| `listEffects()` | Returns a copy of the effect catalog (`name`, `summary`, `defaultFrames`, `params`). |
| `defaultFramesFor(effect)` | Default frame count for one effect. |
| `isEffectName(value)` | Type guard for `EffectName`. |
| `EFFECT_DESCRIPTORS` | Frozen effect catalog (`readonly EffectDescriptor[]`). |

### Custom effects

| Export | Description |
| --- | --- |
| `defineEffect(definition)` | Validates and freezes a `CustomEffectDefinition` (`name`, optional `defaultFrames`, `render(ctx)`). |
| `generateCustomEffect(definition, options?)` | Full pipeline for a custom effect: same options and stages as `generateEffect` (render-stage post-processing included), returning `GeneratedEffect`. |
| `renderCustomEffect(definition, options?)` | Validates options, renders, and applies render-stage post-processing (custom ramp, outline, flips); returns the raw `PixelGrid[]` frames (no palette lock, scaling, or packing). |
| `DEFAULT_CUSTOM_FRAMES` | `8` — frame count used when neither the definition nor options specify one. |

### Self-training

| Export | Description |
| --- | --- |
| `trainEffectFromImage(image, options?)` | Fits a `TrainedEffectModel` (structure, 18 normalized emitter parameters, 7 arc parameters, and 3 comet-flame parameters, learned hot-to-cool ramp, loss history, fit score) to a reference `PixelGrid` — single frame, strip, grid, gutter-separated sheet, or trimmed strip. A uniform opaque background is keyed out automatically (`keyBackground: false` disables it), single-frame crescents fit a swept `slash` arc, and directional flame strips fit a `comet` tail. Deterministic; throws `TypeError`/`RangeError` for malformed images, options, layouts, or references without opaque pixels. |
| `validateTrainedEffectModel(input)` | Validates an unknown value (for example parsed `training.json`) and returns a deeply frozen normalized `TrainedEffectModel`; throws `TypeError`/`RangeError` with exact messages for any malformed field. |
| `renderTrainedEffect(model, options?)` | Renders raw frames of a trained model with render-stage post-processing (custom ramp override, outline, flips) and no palette lock, scaling, or packing; defaults `size` to `model.size` and `frames` to `model.frames`. |
| `generateTrainedEffect(model, options?)` | Full pipeline for a trained model: same options and stages as `generateEffect` (defaults: model size, frame count, and learned ramp), returning `GeneratedEffect<string>`. |
| `TRAINED_MODEL_VERSION` | `3` — format version written into every model (`version` field). |
| `DEFAULT_TRAIN_EPOCHS` / `MIN_TRAIN_EPOCHS` / `MAX_TRAIN_EPOCHS` | `8` / `1` / `32`. |
| `DEFAULT_TRAIN_COLORS` | `8` — default ramp color budget. |
| `DEFAULT_TRAIN_NAME` | `'trained'`. |
| `TRAIN_ALPHA_THRESHOLD` | `128` — default alpha cutoff for opaque reference pixels. |

### Effects and options constants

| Export | Description |
| --- | --- |
| `EFFECT_NAMES` | All 335 built-in effect names in catalog order: the 15 classics, then the 320 themed entries in theme-major order (`fire-burst` … `wind-shield`). Frozen. |
| `BASE_EFFECT_NAMES` | The 15 classic effect names: `['explosion', 'hit-flash', 'shockwave', 'slash', 'lightning', 'debris', 'muzzle-flash', 'beam', 'flame', 'spark-burst', 'smoke-puff', 'heal', 'fireball', 'firewall', 'flame-breath']`. |
| `THEME_NAMES` | The 16 theme names: `['fire', 'ice', 'water', 'storm', 'nature', 'poison', 'holy', 'shadow', 'arcane', 'plasma', 'blood', 'gold', 'ghost', 'lava', 'earth', 'wind']`. |
| `FORM_NAMES` | The 20 form names: `['burst', 'nova', 'wave', 'beam', 'slash', 'shards', 'pillar', 'geyser', 'orb', 'cloud', 'vortex', 'rune', 'motes', 'flare', 'chain', 'trail', 'cyclone', 'shatter', 'rain', 'shield']`. |
| `EFFECT_THEMES` | Frozen theme descriptors (`{ name, label }`) in catalog order. |
| `EFFECT_FORMS` | Frozen form descriptors (`{ name, summary, defaultFrames, params }`) in catalog order. |
| `SLASH_DIRECTIONS` | `['horizontal', 'vertical', 'diagonal']`. |
| `FACING_DIRECTIONS` | `['right', 'left', 'up', 'down']`. |
| `SHOCKWAVE_SHAPES` | `['ring', 'ground']`. |
| `DEFAULT_SEED` / `DEFAULT_SIZE` / `DEFAULT_FPS` | `1` / `32` / `12`. |
| `MIN_SIZE` / `MAX_SIZE` / `MIN_FRAMES` / `MAX_FRAMES` / `MAX_STRIKES` / `MAX_COLORS` | `8` / `128` / `1` / `64` / `4` / `65536`. |
| `MIN_RAMP_COLORS` / `MAX_RAMP_COLORS` | `2` / `64`. |

### RNG

| Export | Description |
| --- | --- |
| `createRng(seed)` | Seeded mulberry32 generator (`Rng`): `next()`, `range(min, max)`, `int(min, max)` (inclusive), `chance(probability)`. |
| `hash2(x, y, seed)` | Stateless integer hash returning a deterministic float in `[0, 1)`. |
| `mixSeed(seed, ...parts)` | Mixes a base seed with integer salts into a derived 32-bit seed. |

### Canvas and drawing helpers

| Export | Description |
| --- | --- |
| `createCanvas(width, height)` | Creates a fully transparent RGBA `PixelGrid`. |
| `setPixel(image, x, y, color)` | Writes one pixel; out-of-bounds coordinates are ignored. |
| `fillRect(image, x, y, width, height, color)` | Fills an axis-aligned rectangle, clipped to the canvas. |
| `linePixels(x0, y0, x1, y1)` | Bresenham line as integer `[x, y]` pairs (both endpoints included). |
| `drawLine(image, x0, y0, x1, y1, color)` | Draws an integer line. |
| `drawCircle(image, cx, cy, radius, color)` | Filled disk; coordinates and radius are continuous (pixel centers at `+0.5`). |
| `pointInPolygon(px, py, points)` | Even-odd point-in-polygon test for continuous coordinates. |
| `fillPolygon(image, points, color)` | Fills a simple polygon at pixel centers, clipped to the canvas. |
| `countOpaque(image)` | Counts pixels with non-zero alpha. |

### Timing, dither, and math helpers

| Export | Description |
| --- | --- |
| `frameTime(index, frames)` | Normalized frame time: `0` on the first frame, `1` on the last; a single frame sits at `0.5`. |
| `dither(x, y)` | Checkerboard test for 50% stipple patterns: `true` when `(x + y) & 1 === 0`. |
| `clamp(value, min, max)` | Clamps a number into `[min, max]`. |
| `lerp(a, b, t)` | Linear interpolation, `a + (b - a) * t`. |
| `smoothstep(edge0, edge1, value)` | Hermite smoothstep: `0` below `edge0`, `1` above `edge1`. |
| `easeOutCubic(t)` | Cubic ease-out `1 - (1 - t)^3`, with `t` clamped to `[0, 1]`. |

### Ramps and PNG I/O

| Export | Description |
| --- | --- |
| `FIRE_RAMP`, `ICE_RAMP`, `WATER_RAMP`, `ENERGY_RAMP`, `HEAL_RAMP`, `POISON_RAMP`, `HOLY_RAMP`, `SHADOW_RAMP`, `ARCANE_RAMP`, `PLASMA_RAMP`, `BLOOD_RAMP`, `GOLD_RAMP`, `GHOST_RAMP`, `LAVA_RAMP`, `ROCK_RAMP`, `WIND_RAMP`, `SLASH_RAMP`, `SMOKE_RAMP` | Frozen canonical `readonly RGBA[]` ramps (18 total). |
| `THEME_RAMPS` | Frozen `Record<EffectTheme, readonly RGBA[]>` mapping each theme name to its ramp. |
| `readPngFile(filePath)` / `writePngFile(filePath, image)` | PNG file helpers re-exported from `pixel-snap` (parent directories are created on write). |
| `VERSION` | Library version string. |

### Post-processing, ramps, and GIF

| Export | Description |
| --- | --- |
| `encodeGif(frames, options?)` | Pure-JavaScript GIF89a encoder returning a `Uint8Array`. Options: `fps` (default `12`), `loop` (default `0`, forever; the `NETSCAPE2.0` extension is written only for 2+ frames), `alphaThreshold` (default `128`, integer `0`–`255`). Exact palette when the frames use at most 255 opaque colors plus transparency (256 without), otherwise one shared Median-Cut palette; deterministic. |
| `flipHorizontal(image)` | Returns a new `PixelGrid` mirrored left-to-right (no mutation). |
| `flipVertical(image)` | Returns a new `PixelGrid` mirrored top-to-bottom (no mutation). |
| `parseRampColors(input)` | Parses a comma-separated string or string array into `RGBA[]` with alpha `255`; requires `2`–`64` valid hex colors and throws `RangeError`/`TypeError`/`Error` otherwise. |
| `resampleRamp(ramp, length)` | Nearest-index resampling of a ramp to `length` stops (frozen result); returns the same reference when the lengths already match. |
| `resolveRamp(custom, base)` | Returns `base` when `custom` is `undefined`, otherwise `resampleRamp(custom, base.length)`. |

Result and option shapes are exported as TypeScript types: `BaseEffectName`, `EffectTheme`, `EffectForm`, `ThemedEffectName`, `EffectName`, `SlashDirection`, `FacingDirection`, `ShockwaveShape`, `EffectOptions`, `ResolvedEffectOptions`, `ManifestSettings`, `ManifestPalette`, `EffectDescriptor`, `EffectThemeDescriptor`, `EffectFormDescriptor`, `EffectFrameInfo`, `EffectInfo`, `EffectManifest`, `GeneratedEffect`, `CustomEffectDefinition`, `WriteEffectOptions`, `WrittenEffect`, `GifEncodeOptions`, `TrainingOptions`, `TrainedEffectModel`, `TrainedEffectParams`, `TrainedEffectStructure`, `TrainedEffectLayout`, `TrainedEffectReference`, `TrainedModelTraining`, `TrainingHistoryEntry`, `Rng`, `Point`, and `RenderContext`, plus re-exported `DistanceMetric`, `MetadataFormat`, `Palette`, `PaletteColor`, `PixelGrid`, `RGB`, `RGBA`, `SpriteFrameRect`, and `SpriteMetadata`.

The CLI is also importable for programmatic use: `src/cli.ts` (bundled as `dist/cli.js`) exports `runCli(argv, io?)` (returns the exit code; `io` accepts `writeStdout`, `writeStderr`, and `cwd`) and the summary types (`CliIO`, `FrameOutputSummary`, `EffectOutputSummary` — including `preview`, the absolute `preview.gif` path or `null` — `GenerateSummary`, `ListSummary`, `TrainSummary`, `TrainOutputSummary`, `TrainModelSummary`, `ModelGenerateSummary`, `ModelOutputSummary`).

## Development

```bash
npm install        # installs dependencies from npm (commander, pixel-snap ^1.1.0)
npm run typecheck  # tsc --noEmit (strict)
npm test           # vitest run (335 tests across 9 suites)
npm run build      # tsup -> dist/ (ESM, CJS, .d.ts, CLI binary)
npm run dev        # tsup --watch
```

- `pixel-snap` is a regular npm dependency (`^1.1.0`) consumed straight from the registry; installing from a clone needs no git or GitHub access.
- GitHub Actions CI runs `typecheck`, `test`, `build`, and a CLI smoke check on **Node 18, 20, and 22** across **Ubuntu, Windows, and macOS**.
- Releases are cut from `vX.Y.Z` tags: pushing a tag runs the `Publish` workflow (typecheck, tests, build, then `npm publish --provenance --access public`), authenticating through npm Trusted Publishing (OIDC) when configured or an `NPM_TOKEN` secret as a fallback (see [CONTRIBUTING.md](CONTRIBUTING.md#releasing-maintainers)); every release is summarized in [CHANGELOG.md](CHANGELOG.md).
- Tests use synthetic verification only — no binary fixtures, no network calls, and no wall-clock timing. CLI tests drive `runCli` in-process with captured streams and temporary directories.
- The demo images in `assets/` are for documentation only and are regenerated with `generateEffect` as described in [Demo](#demo).

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening an issue or pull request — it includes a step-by-step [Adding a new effect](CONTRIBUTING.md#adding-a-new-effect) guide, and the **New effect request** issue template is the place to propose built-in effects. For effects that don't need to live upstream, use [`defineEffect`](#custom-effects) in your own project. Follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report security issues privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © PIXLORA

Built for the indie gamedev community by PIXLORA (https://pixlora.io.vn)
