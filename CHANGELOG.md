# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.6.0] - 2026-12-28

### Added

- **Trimmed-strip layout inference for self-training** — tight sprite strips whose frames are trimmed to their own content (for example a comet shrinking frame to frame) are now cut into frames automatically:
  - When no layout hints are given and the image is clearly strip-shaped (long side at least 1.5× the short side, `TRIMMED_STRIP_MIN_ASPECT`), opaque runs along the long axis are split on gaps of at least 2 empty columns or rows (`TRIMMED_STRIP_SPLIT_GAP`); narrower gaps (such as a 1 px gap between a flame and its detached sparks) stay inside one frame, and at least two groups must exist.
  - Each group is cropped to its own content, centered in a square whose side is the largest group extent, and resampled to the working size; `columns`/`rows` become the frame count on the long axis. `TrainedEffectLayout` gains `'trimmed'`, recorded in `training.reference.layout`.
- **`comet` structure and comet-flame parameters** — a seventh motion structure for directional flame/comet strips:
  - Three new normalized parameters in `TrainedEffectParams` / `TRAINED_PARAM_SPECS`: `tail` (tail length beyond the head, `0`–`1.6`), `flameWidth` (maximum half-width of the tail, `0`–`0.6`), and `flicker` (edge ripple amplitude, `0`–`1`). The renderer picks one primitive in order: an active arc draws the `slash` blade; otherwise, when `tail` and `flameWidth` are both positive, the `comet` renderer draws a hot round head at the origin with a flickering, jagged, color-striated tail along `aim`, shrinking uniformly from `sizeStart` to `sizeEnd` over the animation, with the coolest ramp tier doubling as a 1–2 px outline. Comet frames are pure geometry and identical for every seed.
  - Reference analysis fits a comet guess (`fitCometGuess`) to the widest frame: the head sits at the centroid of the hottest ramp pixels (`ramp[0]`), the tail runs along the mask's principal axis away from the head, tail length and flame width come from the mask extents along and across that axis, and the shrink rate comes from the RMS-radius trend across frames. The `comet` candidate joins the deterministic multi-start search and becomes the default guess for elongated, directional flame strips.
- **Layered shading for trained particles and core flash** — each trained particle now shades in three radial layers (cool rim, body, hot core) instead of one flat disc, and the core flash draws a cool ring, a warm body, and a hot center.

### Changed

- Trained model format is now version `3` (`TRAINED_MODEL_VERSION = 3`): `structure` accepts `comet`, `layout` accepts `trimmed`, and `params` require the 3 comet fields. Saved version `2` models are rejected with `Unsupported trained model version 2 (expected 3).`; `validateTrainedEffectModel` validates the comet parameter bounds.
- `README.md`: self-training quick start, feature bullet, CLI option/log/JSON reference, and the "Self-training from a reference image" guide cover trimmed-strip layout inference, the `comet` structure, comet parameters, layered shading, and model version `3`; API reference and test counts updated.
- `CONTRIBUTING.md`: project layout notes for `train-reference.ts` / `trained-render.ts`, the self-training test summary, and the release tag example updated.
- Bumped version to `1.6.0` (`package.json`, `package-lock.json`, `src/version.ts`).
- Test suite grew from 330 to 335 tests across 9 suites (trimmed-strip layout inference, comet flame training, comet parameter and version `3` validation, and CLI coverage for trimmed comet strips).

## [1.5.0] - 2026-12-28

### Added

- **Automatic background keying for self-training** — reference art exported on a flat opaque backdrop no longer pollutes the learned ramp or mask:
  - When at most 2% of pixels are transparent (`alpha < alphaThreshold`), the trainer inspects the 1 px border ring; if at least 85% of it matches one color (Euclidean RGB distance `<= 24`, `BACKGROUND_KEY_TOLERANCE`), every opaque pixel within that distance is keyed to fully transparent before layout inference, ramp learning, and mask analysis. Images with existing transparency, a non-uniform border, or nothing left after keying are trained untouched. New `TrainingOptions.keyBackground` (default `true`) disables keying.
  - `TrainedModelTraining.backgroundKey` records the keyed color as lowercase `#rrggbb` or `null`; the CLI `--train` log line inserts `keyed background #rrggbb, ` before `reference ...`, and `--json` train summaries add `backgroundKey` to the `training` block.
- **`slash` structure and arc parameters** — a sixth motion structure for crescent slash art:
  - Seven new normalized arc parameters in `TrainedEffectParams` / `TRAINED_PARAM_SPECS`: `arcX`, `arcY`, `arcRadius`, `arcStart`, `arcSpan`, `arcThickness`, and `arcSkew`. When `arcRadius > 0`, `arcThickness > 0`, and `arcSpan != 0`, the trained renderer draws only a swept crescent blade: it grows in, sweeps along the fitted arc, thins from its trailing end, and fades out, with depth shading across its thickness set by `arcThickness` and `arcSkew`. Slash frames are pure geometry and identical for every seed.
  - Reference analysis fits a circle through the two tips and the bulge of the widest frame's mask (`fitArcGuess`), derives start, span, thickness, and skew from radial bin spreads, and makes `slash` the default starting guess for single-frame crescents. The `slash` candidate joins `burst`, `ring`, `plume`, `cone`, and `static` in the deterministic multi-start search.

### Changed

- Trained model format is now version `2` (`TRAINED_MODEL_VERSION = 2`): `structure` accepts `slash`, `params` require the 7 arc fields, and `training` requires `backgroundKey`. Saved version `1` models are rejected with `Unsupported trained model version 1 (expected 2).`; `validateTrainedEffectModel` validates `backgroundKey` (hex color normalized to lowercase, or `null`) and the arc parameter bounds.
- `README.md`: self-training quick start, feature bullet, CLI option/output/log/JSON reference, and the "Self-training from a reference image" guide cover automatic background keying, the `slash` structure, arc parameters, model version `2`, and the `keyBackground` option; API reference and test counts updated.
- `CONTRIBUTING.md`: project layout notes for `train-reference.ts` / `trained-render.ts`, the self-training test summary, and the release tag example updated.
- Bumped version to `1.5.0` (`package.json`, `package-lock.json`, `src/version.ts`).
- Test suite grew from 321 to 330 tests across 9 suites (background keying, slash training, arc parameter and `backgroundKey` validation, and model version `2` expectations in `test/train.test.ts` and `test/cli.test.ts`).

## [1.4.0] - 2026-12-27

### Added

- **Self-training from a reference image** — vfx-forge can now fit a procedural effect to a user-supplied PNG:
  - `trainEffectFromImage(image, options?)` analyzes a reference `PixelGrid` — a single frame, horizontal/vertical strip, square grid, or gutter-separated sheet — and returns a deeply frozen `TrainedEffectModel`: a learned hot-to-cool ramp (2–64 colors, luminance-ordered, exact colors or one shared Median-Cut palette), `structure` (`burst`, `ring`, `plume`, `cone`, or `static`), 18 normalized emitter parameters, and `training` diagnostics (`epochs`, `seed`, `colors`, `alphaThreshold`, `initialLoss`, `finalLoss`, `score`, `history`, `reference`).
  - Layout inference: explicit `frameSize` → `columns`/`rows` hints → `frames` hint → gutter-separated sheet → square single frame → strip; ambiguous images throw a `RangeError` asking for hints. Reference cells are resampled to an 8–128 px working size; up to 64 frames.
  - Deterministic multi-start training: every motion structure (`burst`, `ring`, `plume`, `cone`, `static`) gets a starting guess derived from reference statistics; all five are scored with a combined mask loss (IoU, coverage, centroid, 8-bin radial histogram, RMS radius) and the lowest-loss candidate is refined by coordinate descent (`train-optimizer.ts`), re-evaluating the rounded parameters at the end of every epoch so `history` is non-increasing and `score = 1 / (1 + finalLoss)`.
  - `renderTrainedEffect(model, options?)` and `generateTrainedEffect(model, options?)` render trained models through the existing render → post-process → palette lock → upscale → pack → metadata → manifest pipeline at any size, frame count, seed, palette, scale, outline, flip, ramp, or metadata format; `validateTrainedEffectModel(input)` validates and normalizes saved JSON (`training.json`).
  - New exports and constants: `trainEffectFromImage`, `validateTrainedEffectModel`, `renderTrainedEffect`, `generateTrainedEffect`, `TRAINED_MODEL_VERSION` (`1`), `DEFAULT_TRAIN_EPOCHS` (`8`), `MIN_TRAIN_EPOCHS` (`1`), `MAX_TRAIN_EPOCHS` (`32`), `DEFAULT_TRAIN_COLORS` (`8`), `DEFAULT_TRAIN_NAME` (`'trained'`), `TRAIN_ALPHA_THRESHOLD` (`128`), plus types `TrainedEffectModel`, `TrainedEffectParams`, `TrainedEffectStructure`, `TrainedEffectLayout`, `TrainedEffectReference`, `TrainedModelTraining`, `TrainingHistoryEntry`, and `TrainingOptions`.
- **CLI `--train <image.png>` / `--model <training.json>`** — self-train and regenerate from the command line with `--train-name`, `--train-epochs`, `--train-colors`, `--train-frame-size`, `--train-frames`, `--train-columns`, and `--train-rows`. `--train` writes `training.json` beside `sheet.png` and `manifest.json`, logs a training summary line, and honors every generation option; `--model` regenerates from a saved model. `--json` gains `command: "train"` summaries with a `training` block (`model`, `name`, `structure`, `size`, `frames`, `ramp`, `epochs`, `seed`, `colors`, `initialLoss`, `finalLoss`, `score`, `reference`) and `model`/`structure`/`score` on `--model` outputs.

### Changed

- New core modules: `src/core/train.ts`, `src/core/train-reference.ts`, `src/core/train-optimizer.ts`, and `src/core/trained-render.ts`.
- `README.md`: self-training quick-start examples, feature bullet, CLI option rows, output/log/error reference, `--train` JSON summary example, a "Self-training from a reference image" library guide (layout inference, learned ramp, model fit, model shape, generation, options table), and updated API reference and test counts.
- `CONTRIBUTING.md`: project layout, deterministic-core guideline, test notes, and release tag example updated for self-training.
- Bumped version to `1.4.0` (`package.json`, `src/version.ts`).
- Test suite grew from 272 to 321 tests across 9 suites (new `test/train.test.ts` with 40 tests, plus CLI coverage for `--train` and `--model`).

## [1.3.0] - 2026-12-26

### Added

- **Post-processing options** — CLI flags and API options that run on every effect, built-in and custom, before palette locking:
  - `outline` / `--outline <hex>` — adds a 1 px, 4-connected outline around solid pixels (`alpha >= 128`) using `pixel-snap`'s `addOutline(frame, color, 4, false)` without expanding the canvas; the outline color is quantized and upscaled with the rest of the art.
  - `flipX` / `flipY` / `--flip-x` / `--flip-y` — mirror every frame horizontally or vertically across all 335 built-in effects and custom `defineEffect` renderers. The order is always outline → `flipX` → `flipY`. `flipHorizontal` and `flipVertical` are exported as standalone, non-mutating helpers.
  - `ramp` / `--ramp <colors>` — custom hot-to-cool ramp of 2–64 hex colors (comma-separated string or string array) that replaces the effect's primary ramp. Built-in renderers resample it to their canonical ramp length (`resampleRamp`, `resolveRamp`); all 15 classics and all 320 themed effects follow it (`explosion` smoke and `debris` rocks keep their fixed secondary ramps, `debris` embers follow the custom ramp), and custom renderers receive the parsed stops as `ctx.ramp`. New exports: `parseRampColors`, `resampleRamp`, `resolveRamp`, `MIN_RAMP_COLORS` (`2`), `MAX_RAMP_COLORS` (`64`).
- **Animated GIF preview** — `--gif` (CLI) and `writeEffectOutput(result, dir, { gif: true })` write `preview.gif` at the effect's `fps`; `WrittenEffect.preview` and the CLI `--json` summary (`preview`) report its path.
- **Pure-JS GIF89a encoder** — `encodeGif(frames, options?)` (zero native dependencies, deterministic) with `fps`, `loop`, and `alphaThreshold` options: exact color table up to 255 opaque colors plus transparency (256 without), otherwise one shared Median-Cut palette; pixels below `alphaThreshold` (default `128`) become transparent with disposal method `2` (`1` when fully opaque); centisecond frame delays `clamp(round(100 / fps), 1, 65535)`; `NETSCAPE2.0` loop extension only for multi-frame animations. New `GifEncodeOptions` type.
- Manifest `settings` now record `outline` (lowercase `#rrggbb` or `null`), `flipX`, `flipY`, and `ramp` (lowercase `#rrggbb` array or `null`); CLI `--json` summaries add `preview`.
- `pixel-snap` `^1.1.0`: six additional built-in palettes (`cga`, `c64`, `zxspectrum`, `slso8`, `nyx8`, `steam-lords`) and JASC-PAL `.pal` palette files.

### Changed

- Pipeline order is now validate → render → post-process (outline, flips) → palette lock → upscale → pack + metadata → manifest. `renderEffect` and `renderCustomEffect` include render-stage post-processing (custom ramp, outline, flips).
- `README.md`: live npm badge and `npx` / `npm install` instructions, post-processing and GIF sections, updated palette table, and refreshed CLI, option, manifest, and API references.
- `package.json`: `npm pkg fix` normalized the `bin` field (no more publish warning), `prepublishOnly` no longer runs `tsup` twice (typecheck + tests only; the build runs once via `prepare`), and `pixel-snap` stays a regular `^1.1.0` npm dependency with a synced `package-lock.json`.
- `.github/workflows/publish.yml`: publishes through npm Trusted Publishing (OIDC) when configured, with the `NPM_TOKEN` secret kept as a manual-publish fallback; supports tag pushes and manual `workflow_dispatch` runs, and is documented in `CONTRIBUTING.md`.
- Bumped version to `1.3.0` (`package.json`, `src/version.ts`).
- Test suite grew from 217 to 272 tests across 8 suites (new `test/postprocess.test.ts` and `test/gif.test.ts`, plus CLI coverage for `--outline`, `--flip-x`, `--flip-y`, `--ramp`, and `--gif`).

## [1.2.0] - 2026-12-26

### Added

- **Fire classics** — 3 new classic effects on top of the 12 originals: `fireball` (aimed projectile with a white-hot head, swaying flame tail, and trailing sparks), `firewall` (row of flame tongues flaring up across the ground with drifting embers), and `flame-breath` (directional cone of fire blasted from a white-hot mouth that recedes into embers). `fireball` and `flame-breath` accept `--facing` (`right`, `left`, `up`, `down`).
- **Two new themed forms** — `rain` (slanted streaks of energy falling from above and bursting on the ground, 7 frames) and `shield` (protective dome barrier that shimmers, pulses, and dithers away, 6 frames) across all 16 themes: 32 new `<theme>-<form>` effects such as `fire-rain`, `fire-shield`, and `ice-shield` → **335 built-in effects** (15 classics + 320 themed).
- `assets/demo-fireball.png`, `assets/demo-firewall.png`, and `assets/demo-flame-breath.png` strips, plus a regenerated `assets/demo-sheet.png` (15 classics, 564×1040).

### Changed

- `--facing` now applies to `fireball` and `flame-breath` in addition to `muzzle-flash`; CLI help, per-effect options, and `README.md` list all three.
- The themed catalog is now 16 themes × 20 forms = 320 themed effects; `--list` still pads names to 14 characters (`shadow-cyclone` / `shadow-shatter`).
- The unknown-effect error is count-based: `Expected one of 335 built-in effects; use --list or listEffects() to list them.`
- Test suite grew from 201 to 217 tests across 6 suites (3 new classic effects, facing variants, and an invariant loop over all 320 themed combinations).

## [1.1.0] - 2026-12-26

### Added

- **Themed effects** — 16 themes (`fire`, `ice`, `water`, `storm`, `nature`, `poison`, `holy`, `shadow`, `arcane`, `plasma`, `blood`, `gold`, `ghost`, `lava`, `earth`, `wind`) × 18 forms (`burst`, `nova`, `wave`, `beam`, `slash`, `shards`, `pillar`, `geyser`, `orb`, `cloud`, `vortex`, `rune`, `motes`, `flare`, `chain`, `trail`, `cyclone`, `shatter`) = 288 new `<theme>-<form>` effects on top of the 12 classics, **300 built-in effects** in total.
- 12 new canonical ramps exported (`ICE_RAMP`, `WATER_RAMP`, `POISON_RAMP`, `HOLY_RAMP`, `SHADOW_RAMP`, `ARCANE_RAMP`, `PLASMA_RAMP`, `BLOOD_RAMP`, `GOLD_RAMP`, `GHOST_RAMP`, `LAVA_RAMP`, `WIND_RAMP`) and `THEME_RAMPS` mapping every theme to its ramp (`storm` → `ENERGY_RAMP`, `nature` → `HEAL_RAMP`, `earth` → `ROCK_RAMP`, and a dedicated ramp for the rest).
- Catalog exports `BASE_EFFECT_NAMES`, `THEME_NAMES`, `FORM_NAMES`, `EFFECT_THEMES`, `EFFECT_FORMS`, and types `BaseEffectName`, `EffectTheme`, `EffectForm`, `ThemedEffectName`, `EffectThemeDescriptor`, `EffectFormDescriptor`.
- Themed per-effect params: `shape` on `wave`, `direction` on `beam` / `slash` / `trail`, and `strikes` on `chain`, for all 16 themes.
- `assets/demo-themed.png`: 16 themes × 10 forms showcase matrix.

### Changed

- `--list` pads the effect name column to the longest catalog name (`shadow-cyclone` / `shadow-shatter`, 14 characters).
- The unknown-effect error is count-based: `Expected one of 300 built-in effects; use --list or listEffects() to list them.`
- CLI help, README catalog, and CONTRIBUTING guide cover themes and forms.
- Test suite grew from 195 to 201 tests across 6 suites (an invariant loop over all 288 themed combinations).

## [1.0.0] - 2026-12-26

### Added

- Initial release: 12 classic effects (`explosion`, `hit-flash`, `shockwave`, `slash`, `lightning`, `debris`, `muzzle-flash`, `beam`, `flame`, `spark-burst`, `smoke-puff`, `heal`) drawn procedurally from seeded math and canonical color ramps.
- Deterministic one-pass pipeline: option validation → seeded render → palette lock (`pico8`, `gameboy`, `endesga32`, `sweetie16`, `.hex`/`.gpl` palette files, inline palettes, or a shared Median-Cut palette via `colors`) → nearest-neighbor upscale → `packSheet` → Phaser, Godot, Aseprite, or Unity metadata → `manifest.json`.
- CLI (`vfx-forge`) with batch generation, `--pngs`, `--json`, stable exit codes, and `--list`; library API (`generateEffect`, `renderEffect`, `writeEffectOutput`, `resolveEffectOptions`, `settingsFromResolved`, `listEffects`, `defaultFramesFor`, `isEffectName`).
- Per-effect parameters: `direction` (`slash`, `beam`), `facing` (`muzzle-flash`), `shape` (`shockwave`), `strikes` (`lightning`).
- Custom effect API: `defineEffect`, `renderCustomEffect`, `generateCustomEffect`, `DEFAULT_CUSTOM_FRAMES`, plus exported authoring helpers (RNG, drawing, timing, math, ramps) and PNG I/O re-exported from `pixel-snap`.
- "New effect request" GitHub issue template and the CONTRIBUTING guide.
- 195 tests across 6 suites.

[Unreleased]: https://github.com/PIXLORA-IO/vfx-forge/compare/v1.6.0...HEAD
[1.6.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.6.0
[1.5.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.5.0
[1.4.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.4.0
[1.3.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.3.0
[1.2.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.2.0
[1.1.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.1.0
[1.0.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.0.0
