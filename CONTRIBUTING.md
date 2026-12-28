# Contributing to vfx-forge

Thanks for your interest in improving **vfx-forge**! Bug reports, documentation fixes, new effect ideas, and focused pull requests are all welcome.

## Development setup

**Requirements:** Node.js 18 or newer and npm.

```bash
git clone <your-fork-url>
cd vfx-forge
npm install
npm run typecheck
npm test
npm run build
```

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`). |
| `npm test` | Run the Vitest suite once. |
| `npm run test:watch` | Run tests in watch mode. |
| `npm run build` | Build ESM, CJS, `.d.ts`, and the CLI bundle with tsup. |
| `npm run dev` | Rebuild in watch mode. |

## Project layout

```text
src/
├── index.ts              Public library API
├── cli.ts                CLI entry point (built to dist/cli.js)
├── types.ts              Shared option, result, manifest, and info types
├── version.ts            Library version string (keep in sync with package.json)
├── io/
│   ├── output.ts         Writes sheet.png, sheet.json, manifest.json, and optional frames/ and preview.gif
│   └── gif.ts            Pure-JS GIF89a encoder (encodeGif) with no native dependencies
└── core/
    ├── options.ts        Effect catalog, defaults, validation, and normalization (incl. outline, flips, ramp)
    ├── pipeline.ts       Full pipeline (render, post-process, palette lock, upscale, pack, metadata, manifest)
    ├── postprocess.ts    Outline and mirror post-processing (flipHorizontal, flipVertical, postProcessFrames)
    ├── custom.ts         defineEffect, renderCustomEffect, generateCustomEffect for user-defined effects
    ├── train.ts          trainEffectFromImage, validateTrainedEffectModel, renderTrainedEffect, generateTrainedEffect
    ├── train-reference.ts  Reference layout inference, background keying, ramp learning, structure, arc, and comet analysis, starting candidates
    ├── train-optimizer.ts  Mask statistics, combined loss, coordinate-descent optimizer
    ├── trained-render.ts   Trained emitter, slash-arc, and comet-flame renderer, parameter specs, and bounds
    ├── render.ts         Maps effect names to renderers
    ├── rng.ts            Seeded mulberry32 RNG, stateless hash, seed mixing
    ├── draw.ts           Canvas, pixel, line, circle, and polygon primitives
    ├── math.ts           clamp, lerp, smoothstep, easeOutCubic
    ├── ramps.ts          Canonical ramps (18), THEME_RAMPS, and custom-ramp helpers (resampleRamp, resolveRamp)
    ├── themed.ts         Theme and form catalog (EFFECT_THEMES, EFFECT_FORMS) and renderThemedEffect
    └── effects/
        ├── util.ts       Shared RenderContext, normalized frame time, dither test
        ├── explosion.ts  Fireball with cooling smoke and flying sparks
        ├── hit-flash.ts  Snap impact star with cardinal spikes and diagonals
        ├── shockwave.ts  Expanding ring or ground ellipse that breaks apart
        ├── slash.ts      Crescent blade sweep in three orientations
        ├── lightning.ts  Midpoint-displacement bolts with halo and ghost frame
        ├── debris.ts     Tumbling rock and ember chunks on gravity arcs
        ├── muzzle-flash.ts  Aimed gun-tip flash with forward spike, prongs, and sparks
        ├── beam.ts       Tapered energy beam with core, halo, and dithered glow
        ├── flame.ts      Anchored swaying flame with rising embers
        ├── spark-burst.ts  Radial streaks bursting from a central pop
        ├── smoke-puff.ts   Billowing smoke cluster that drifts upward
        ├── heal.ts       Rising plus-shaped sparkles over a ground ring
        ├── fireball.ts   Aimed fireball with a white-hot head and streaming flame tail
        ├── firewall.ts   Row of flame tongues flaring up across the ground
        ├── flame-breath.ts  Directional cone of fire blasted from a white-hot mouth
        └── themed/       Shared themed form renderers (one file per form, plus shared.ts helpers)
test/                     Vitest suites (helpers, rng, draw, effects, pipeline, custom, postprocess, gif, train, CLI)
assets/                   README logo and demo images
```

## Coding guidelines

- **Strict TypeScript.** Avoid `any`; prefer explicit types and existing type guards.
- **Minimal dependencies.** Runtime dependencies are intentionally limited to `commander` and `pixel-snap`. `pixel-snap` is consumed from npm as `^1.1.0`; bump that range and re-run `npm install` to update `package-lock.json` when upgrading it. Open an issue before proposing a new dependency.
- **Pure JavaScript only.** Rendering, PNG processing, and GIF encoding must stay portable across Windows, macOS, and Linux without native modules or `node-gyp`.
- **Deterministic, offline core.** Functions in `src/core/` must not make network calls, use AI services, read environment-specific state, or mutate their inputs. Every effect must be a pure function of its resolved options and seed — never use `Math.random()`, `Date`, or wall-clock timing. Self-training follows the same rule: reference analysis, candidate scoring, and the optimizer are deterministic and seeded, so the same image and options always produce the same model.
- **No I/O in the core.** Core functions operate on in-memory `PixelGrid` values; logging, directory creation, and file output belong in `src/cli.ts` and `src/io/output.ts`. `src/io/gif.ts` encodes in memory and returns bytes, so it never touches the filesystem.
- **Prefer `pixel-snap` for pixel plumbing.** Palette loading (including `.hex`, `.gpl`, and `.pal` files), quantization, Median-Cut, nearest-neighbor upscaling, sheet packing, metadata, outline expansion (`addOutline`), and PNG I/O come from `pixel-snap`; prefer those exports over re-implementing them here. Add small local helpers to `src/core/draw.ts` or `src/core/math.ts` only when they are effect-specific.
- **Keep the effect contract explicit.** Each renderer receives a `RenderContext` and returns exactly `frames` square `size × size` canvases; frame time comes from `frameTime(index, frames)`. New per-effect parameters must be validated in `src/core/options.ts` for every effect (including effects that ignore them), surfaced in `EFFECT_DESCRIPTORS`, wired through the CLI, and documented.
- **Keep interfaces consistent.** When adding or changing options, update `src/types.ts`, `src/core/options.ts`, `src/core/pipeline.ts`, each affected renderer, the CLI, tests, and `README.md` together.
- **Match the existing style.** Keep code and comments concise and focused on intent.

## Adding a new effect

You don't need to modify this repository to ship your own effect: `defineEffect` with `renderCustomEffect` or `generateCustomEffect` runs any deterministic `render(ctx)` through the same palette lock, upscale, packing, metadata, and manifest pipeline as the built-in effects (see [Custom effects](README.md#custom-effects)). Built-in effects are for effects that belong in the shared catalog, CLI, and canonical ramps.

To propose a new built-in effect, open a **New effect request** issue first — the issue template asks for the name, how it should look and move, suggested frames, per-effect parameters, and references. Once the design is agreed on, a pull request adds the effect in these places:

1. **Renderer** — create `src/core/effects/<name>.ts` exporting a pure `(ctx: RenderContext) => PixelGrid[]` function. Draw from the canonical ramps in `src/core/ramps.ts` — wrap the effect's primary ramp with `resolveRamp(ctx.ramp, <ramp>)` so custom `--ramp` options apply automatically; derive time with `frameTime(index, ctx.frames)`, seed with `createRng(mixSeed(ctx.seed, salt))` and `hash2`, keep the last frame empty so playback returns cleanly to nothing (sparse ghost frames such as `lightning`'s are the exception), and make sure it renders at every `size` from `8` to `128` and every frame count from `1` to `64`.
2. **Catalog** — add the slug to `BASE_EFFECT_NAMES` in `src/types.ts` (it flows into `EFFECT_NAMES`, ahead of the themed entries) and an entry to `BASE_EFFECT_META` in `src/core/options.ts` (`summary`, `defaultFrames`, `params`). The CLI `--list`, default frames, option validation, and `listEffects()` all derive from these.
3. **Renderer map** — register the renderer in `BASE_RENDERERS` in `src/core/render.ts`; the `Record<BaseEffectName, Renderer>` type makes TypeScript flag a missing entry. Themed names route to `renderThemedEffect` and need no entry here.
4. **Tests** — add the effect to `EFFECT_CASES` and `BASE_RAMPS` in `test/effects.test.ts` and to its catalog-order assertions, update the `--list` expectations in `test/cli.test.ts` (human-readable and `--json`), and add a per-effect variant test for any new parameter. `test/pipeline.test.ts` runs its determinism and raw-frame checks over `EFFECT_NAMES` automatically, and `test/postprocess.test.ts` covers outline, flips, and custom ramps for every built-in effect.
5. **Docs and demo assets** — add the effect to the catalog table and bullets, the Demo section, the CLI `--list` block, and the default-frame lists in `README.md`; regenerate its `assets/demo-<name>.png` strip and the `assets/demo-sheet.png` contact sheet with `generateEffect(effect, { seed: 7, size: 32, palette: 'pico8', scale: 2 })` at the effect's default frame count, matching the existing layout.
6. **New per-effect parameters** (only if needed) — extend `EffectOptions` and `ResolvedEffectOptions` in `src/types.ts`, add validation and defaults in `src/core/options.ts`, list the parameter name in that effect's `params`, pass it through the CLI in `src/cli.ts`, and document it in the `README.md` option tables. Validation applies to every effect, even those that ignore the parameter.

### Adding a theme or form

Most catalog growth reuses the themed grid: every `<theme>-<form>` pair is generated automatically, so new looks rarely need a new renderer.

- **New theme** — add the name to `THEME_NAMES` in `src/types.ts`, add its frozen ramp to `src/core/ramps.ts` and map it in `THEME_RAMPS`, then add a `{ name, label }` entry to `EFFECT_THEMES` in `src/core/themed.ts`. Update the fixed effect counts in `test/effects.test.ts` and `test/cli.test.ts` and run the suite — the themed invariant tests cover the new theme across all forms, ramps, directions, shapes, and strikes.
- **New form** — add the name to `FORM_NAMES` in `src/types.ts`, add a `{ name, summary, defaultFrames, params }` entry to `EFFECT_FORMS`, register its renderer in `FORM_RENDERERS` in `src/core/themed.ts`, and create `src/core/effects/themed/<form>.ts` exporting a pure `(ctx: RenderContext, ramp: readonly RGBA[]) => PixelGrid[]` function. Draw only with tiers of the passed `ramp` (share helpers through `effects/themed/shared.ts`), keep the last frame empty, and update the counts, `README.md` tables, and demo matrix.
- **Themed tests** — `describe('themed effects')` in `test/effects.test.ts` iterates over every theme and form, so a correctly registered theme or form is validated for frame invariants, ramp colors, determinism, direction, shape, and strikes without new cases. The `--list` test in `test/cli.test.ts` pads names to the longest catalog name (currently 14) and asserts every entry; update its counts, samples, and padding when the catalog grows.

Run `npm run typecheck`, `npm test`, and `npm run build` before opening the pull request.

## Tests

- Tests use **Vitest** and run entirely in-memory or in temporary directories created per test.
- Do not add binary fixtures, network access, or tests that depend on wall-clock timing. The demo images in `assets/` are for documentation only.
- Cover normal behavior, edge cases, and invalid input. Most validation errors are `RangeError` or `TypeError`.
- Effect tests assert invariants across seeds and sizes (frame count, dimensions, non-empty frames, fade-out, palette lock, determinism); pipeline tests assert exact manifests, metadata, and packing output; post-processing and GIF tests (`test/postprocess.test.ts`, `test/gif.test.ts`) verify outlines, flips, custom ramps, and GIF decoding with the in-repo decoder helper (`test/gif-decode.ts`); `test/train.test.ts` covers layout inference (including trimmed strips), automatic background keying, ramp learning, training fit quality (particle, slash, and comet structures), model validation, rendering, and `generateTrainedEffect`; CLI tests drive `runCli` in-process with captured streams and per-test temp directories (including `--train` / `--model`), so no child processes are spawned and the suite runs identically on every OS.
- When intentionally changing an effect's look, update the deterministic expectations deliberately and include a seed and option set that reproduces the result in the pull request.
- Run `npm test` and `npm run typecheck` before opening a pull request.

## Submitting changes

1. Fork the repository and create a topic branch from `main` (for example `feat/impact-rings` or `fix/slash-tail-dissolve`).
2. Keep each pull request focused on one change.
3. Add tests for new behavior and update documentation for CLI/API changes.
4. Make sure `npm run typecheck`, `npm test`, and `npm run build` all pass.
5. Describe **what** changed and **why** in the pull request, and link any related issue. For new effects or visual changes, include a seed and option set that reproduces the result.

By contributing, you agree that your contributions are licensed under the project's [MIT License](LICENSE).

## Releasing (maintainers)

Releases are published to npm from GitHub Actions by the `Publish` workflow (`.github/workflows/publish.yml`).

1. Update the version in both `package.json` and `src/version.ts` (they must stay in sync), and move the `CHANGELOG.md` entries out of `Unreleased`.
2. Run `npm run typecheck`, `npm test`, and `npm run build`.
3. Smoke-test the bundled CLI: `node dist/cli.js --version` and a sample generation such as `node dist/cli.js explosion hit-flash --seed 7 --palette pico8 -o ./demo-out`.
4. Commit the release, then tag it and push the tag:

   ```bash
   git tag -a v1.6.0 -m "vfx-forge 1.6.0"
   git push origin v1.6.0
   ```

5. The tag push triggers the `Publish` workflow: it checks that the tag matches `package.json`, installs dependencies, upgrades the runner's npm (Trusted Publishing needs npm `>= 11.5.1`), then runs `npm publish --provenance --access public` (`prepublishOnly` runs typecheck and tests, and `prepare` builds once).
   - **Trusted Publishing (recommended, no secret):** on npmjs.com open the `vfx-forge` package → **Settings → Trusted Publishing → GitHub Actions** and add Organization/User `PIXLORA-IO`, Repository `vfx-forge`, Workflow `publish.yml` (leave Environment empty). The workflow then authenticates through OIDC using its `id-token: write` permission.
   - **Manual / token fallback:** if the `NPM_TOKEN` repository secret is set (an npm granular access token with read/write access to `vfx-forge` and 2FA bypass enabled), the workflow writes it to `.npmrc` and publishes with that token instead. Without either setup, the publish step fails with npm's authentication error.
6. Create the matching GitHub release from the tag and paste the `CHANGELOG.md` section into its notes.

To publish manually instead, run `npm publish` from a clean checkout with a valid npm login (`prepublishOnly` runs typecheck and tests, and `prepare` builds once).
