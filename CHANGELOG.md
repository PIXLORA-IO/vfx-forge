# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/PIXLORA-IO/vfx-forge/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.1.0
[1.0.0]: https://github.com/PIXLORA-IO/vfx-forge/releases/tag/v1.0.0
