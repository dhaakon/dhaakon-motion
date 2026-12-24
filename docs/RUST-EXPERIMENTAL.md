# Rust / Wasm experimental studies

The docs route `/rust/experimental` shows the optional compiled engine at work. It does not
make Wasm the default backend or replace browser rendering. For how to use the engine in your
own code, see [the compiled engine guide](COMPILED-ENGINE.md).

## Three studies

1. **Chromatic Assembly**: 20 fixed-shape compiled layer tracks, five acts,
   12 seconds at 60 fps. A dimensional SVG study with the Dhaakon logo, aperture
   masks, chromatic slice separation, orbital traces, grids and phase ribbons.
   Pause/play, reverse, single-frame seek, act selection and JS/Wasm switching
   use the existing Timeline/Transport. Sampling time excludes React and rasterization.
2. **Batched field**: 256, 1,024 or 2,048 points with seven channels each, morphing
   through orbit, point typography, interference and toroidal formations. Independent
   compiled JS and actual Wasm players sample the same timestamp at a selected
   24 or 60 fps. Both panes use the same Canvas 2D renderer. Sample/materialization
   rolling p50, last-frame draw submission and creation are measured separately.
   Target fps is not measured display fps. These exploratory timings are not a
   benchmark for production backend promotion.
3. **Random-access conformance**: all 720 vector-score frames, sequential, reverse
   and permuted. Through the public API, it samples the same plan on the compiled
   JavaScript engine and on the actual Rust/Wasm kernel and compares every value
   each hands to the renderer: numbers with a scaled tolerance of `1e-9`, colours
   and lengths as exact strings. This is state verification, not pixel, audio or
   MP4 equivalence.

## Ownership and loading

The route is lazy; its styles and code do not enter the overview's initial import
closure. `Load Rust / Wasm` calls `loadWasmRuntime()`, which loads the package's
loader chunk and the hashed 69,365-byte binary. The overview and an untouched
experimental route fetch no Wasm. A failed load leaves the JS study available
and permits retry.

The package's loader keeps one kernel instance per page. Every mounted page
owns a fresh disposable runtime; every live lab owns its players and
clock. Late initialization after navigation disposes the unclaimed runtime.
Verification is chunked, cancellable and releases its evaluator in `finally`.
DemoViewport unmounts continuous studies offscreen, while hidden or on suspension.
All studies start paused. Reduced-motion users explicitly start the viewport.

The vector score and point-field geometry are authored data, not `Math.random()`
or wall-clock effects. SVG/Canvas rendering remains host-side; no GPU, worker,
shared-memory, native scene renderer or native video export is implied.

## Source map and checks

| Concern                            | Source                                                          |
| ---------------------------------- | --------------------------------------------------------------- |
| Lazy route and page ownership      | `docs/src/pages/RustExperimentalPage.tsx`, `docs/src/routes.ts` |
| Explicit kernel loading            | `docs/src/labs/rust/runtime.ts`                                 |
| Vector authoring and host renderer | `docs/src/labs/rust/score.ts`, `ScoreScene.tsx`, `ScoreLab.tsx` |
| Point authoring and comparison     | `docs/src/labs/rust/batch.ts`, `BatchLab.tsx`                   |
| Cancellable engine conformance     | `docs/src/labs/rust/verification.ts`                            |
| Browser integration and failures   | `docs/scripts/verify-rust.mjs`                                  |

```sh
npm run check:all
npm run test:wasm
npm run test:packed-engine
# Check a deployed copy of the docs without rebuilding it:
DOCS_URL=https://motion.dhaakon.com node docs/scripts/verify-rust.mjs
DOCS_URL=https://motion.dhaakon.com npm run docs:smoke
```

The browser verifier checks actual Wasm bytes/MIME/hash against
`wasm/manifest.json`, opt-in loading,
frame controls, all-frame engine comparisons, every point-count tier,
both timebases, reduced motion, failed loading/retry, late loading after
navigation, and callback cleanup. Screenshots and JSON reports belong in
ignored `test-results/`. Existing SVG/MP4 decoded-image verification remains
a separate check and the offline master is unchanged by this page.

## Installing

The `/compiled` entry and its one Wasm binary ship in the regular
`@dhaakon/motion` package on npm. They remain opt-in and experimental: you import
`@dhaakon/motion/compiled` yourself and call `loadWasmRuntime()` to use the
kernel. Ordinary root/React imports neither fetch nor initialize WebAssembly.
The labs use only that public entry; the route's source is the integration
example.
