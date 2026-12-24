# Architecture and development map

## Data flow

```text
Authored JSON / React composition / imperative objects
                       ↓
             Timeline → nested items
                       ↑
             Transport (clock authority)
                       ↑
       shared scheduler OR exact offline frame index
                       ↓
             values written → outputs drawn
```

`Tween` interpolates two values, `Track` samples multiple keys, and physics items
sample analytic spring/inertia curves. `Timeline` owns item placement and cue
crossing state. `Transport` owns playback state, timebase, rate, looping, and
ordered outputs. A root timeline lazily creates its own transport when played.
Nested timelines must not independently own transports or form cycles.

Three rules hold across the engine and are worth knowing before changing it:

- **A timeline samples an item while the playhead is inside it, and once as the
  playhead leaves it.** It does not write every item on every frame. An item's
  `fill` chooses which of the two out-of-range writes happen. Laps are folded by
  one function (`lapIndex` in `src/cycle.ts`), shared with the compiled evaluator
  and the Rust kernel.
- **Ranges are half-open.** A loop region is `[from, to)` and so is an offline
  render; the frame at `to` belongs to whatever comes next.
- **Timing input is validated where it enters.** `NaN`, negative times and
  fractional repeats throw instead of producing `NaN` values downstream.
- **Showing an instant and announcing what was crossed are separate.** A timeline
  writes values for where the playhead is, and calls cues, `onStart` and `onComplete`
  for everything between there and where it was, lap by lap. An edit is not a
  movement and announces nothing.

## Change map

UI transitions also have an explicit browser-owned CSS path; they do not enter
the Transport graph above. See [CSS-native UI motion](CSS-UI-MOTION.md) for the
CSS / JavaScript / Rust boundary, lifecycle and current limits.

| Concern | Source | Focused tests |
| --- | --- | --- |
| Tween and observable values | `src/core.ts` | `tests/core/tween.test.ts`, `motion-value.test.ts` |
| Easing/interpolation | `src/easing.ts`, `interpolate.ts` | `interpolate.test.ts`, `track.test.ts` |
| Option checks shared by items and timelines | `src/validate.ts` | `contract.test.ts`, `lifecycle.test.ts` |
| Repeat/direction folding | `src/cycle.ts`, `track.ts` | `cycle.test.ts`, `regressions.test.ts` |
| Scheduling, lag smoothing and playback | `src/scheduler.ts`, `transport.ts` | `scheduler.test.ts`, `transport.test.ts` |
| Placement/cues/inspection | `src/timeline.ts`, `items.ts` | `timeline.test.ts`, `cues.test.ts`, `cue-crossing.test.ts`, `lifecycle.test.ts`, `inspect.test.ts` |
| Rational frames/SMPTE | `src/time.ts`, `timecode.ts` | `time.test.ts`, `timecode.test.ts` |
| Spring/inertia | `src/physics.ts` | `physics.test.ts` |
| JSON and scene state | `src/sheet.ts`, `schemas/cue-sheet-2.schema.json` | `sheet.test.ts`, `authored-contracts.test.ts`, `advanced-cue-sheet.test.ts` |
| Deterministic export | `src/offline.ts` | `offline.test.ts` |
| React elements and hooks | `src/react.tsx`, `react-shared.ts` | `tests/react/bindings.test.tsx`, `contract.test.tsx`, `tests/core/server-render.test.ts` |
| What a `motion` element shows: `animate`, `while...` states, drags | `src/react-element.ts` | `tests/react/gesture-react.test.tsx` |
| Declarative transport composition | `src/react-transport.tsx` | `tests/react/transport.test.tsx` |
| CSS-native UI motion and shared config | `src/css.ts`, `src/react-css.tsx`, `src/react-config.tsx` | `tests/react/css-motion.test.tsx`, `docs/scripts/verify-css-ui.mjs` |
| Gesture lifecycle, touch-action and controls | `src/gesture/` | `tests/react/gesture.test.tsx`, `gesture-react.test.tsx` |
| Following a pressed pointer, capture, who gets it when gestures are nested | `src/gesture/session.ts` (`pointer.ts` is its public face) | `tests/react/pointer.test.tsx`, `pointer-ownership.test.tsx` |
| Recording and replaying pointers | `src/gesture/record.ts` | `tests/react/recording.test.tsx` |
| Velocity | `src/gesture/velocity.ts` | `tests/core/velocity-estimator.test.ts` |
| Renderer/device adapters | `src/three.ts`, `audio.ts`, `midi.ts`, `outputs.ts` | `three.test.ts`, `audio.test.ts`, `midi.test.ts`, `transport.test.ts` |
| Diagnostics | `src/testing.ts`, `devtools.ts`, `trace.ts` | `testing-helpers.test.ts`, `tests/react/devtools.test.tsx` |
| The 1.0 contract (removed options, validation, `finished`, fill) | across `src/` | `contract.test.ts`, `tests/react/contract.test.tsx` |
| Public packaging | `package.json`, `tsup.config.ts`, `scripts/check-package.mjs` | `tests/dist/*.test.mjs`, `npm run check:package` |
| Experimental compiled groups | `src/compiled.ts`, `src/backends/` | `compiled.test.ts`, `compiled-review.test.ts`, `compiled-parity.test.ts`, `tests/react/compiled.test.tsx` |
| Rust/Wasm IR and kernels | `crates/motion-ir`, `motion-core`, `motion-wasm` | `rust-wasm.test.ts` (real kernel, in `npm test`), `npm run verify:wasm`, `npm run test:rust`, `npm run test:wasm` |
| Packed compiled consumers | `scripts/test-packed-engine.mjs` | `npm run test:packed-engine` |
| Docs route registry | `docs/src/routes.ts`, `router.ts` | `docs-routes.test.ts`, `docs/scripts/smoke.mjs` |
| Generated API reference | `docs/scripts/api-reference.mjs`, `docs/src/pages/ApiPage.tsx` | `docs-routes.test.ts`, `tests/react/docs-navigation.test.tsx` |
| Documentation samples | `README.md`, `docs/scripts/check-samples.mjs` | `node docs/scripts/check-samples.mjs` |

Test basenames without a directory above are under `tests/core/`.

The compiled entry is opt-in and does not replace compatibility rendering or the
existing clock. Read [the compiled engine guide](COMPILED-ENGINE.md) and
[ADR 0001](adr/0001-compiled-execution.md) for its semantics.

## Docs structure

```text
docs/src/
  App.tsx                  navigation, page heading, suspense/error boundary
  router.ts                History API, legacy bookmarks, location subscription
  routes.ts                lazy page registry + implementation/test pointers
  pages/                   one route per feature, default exports
  pages/ApiPage.tsx        renders /api-reference.json, generated from src/ at build time
  labs/                    isolated production demo implementations
  examples/                focused fundamental demos + code patterns
  components/
    Demo.tsx               presentation, copyable code, source disclosure
    DemoViewport.tsx       opt-in mount/suspend/reset for continuous visuals
  AdvancedCueSheetLab.tsx   standalone live SVG / offline MP4 comparison
  advancedCueSheet.ts       authored JSON and layer metadata
  cue-sheet/               pure geometry, shared SVG adapter, decoded-frame telemetry
  GestureLabs.tsx           event-driven gesture gallery and production labs
  ThreeShowcase.tsx         Three.js property showcase
  ShowstopperLab.tsx        flagship WebGL cue-sheet production
  docs.css                 existing feature styles
  routes.css               static shell, responsive navigation, route layouts
```

```text
docs/scripts/
  api-reference.mjs        every export and signature, read from src/ (used by vite.config.ts)
  check-samples.mjs        type-checks Markdown samples against src/
  check-build.mjs          what the first load contains; JS, CSS and per-route budgets
  smoke.mjs                every route in Chrome; DOCS_URL checks a deployment and its headers
  accessibility.mjs        axe on the page that is open, for smoke.mjs
  verify-css-ui.mjs        CSS-native playback, interruption, focus and cleanup
  verify-cue.mjs           decoded MP4 frames against fresh SVG renders
  verify-rust.mjs          the Rust/Wasm lab in a real browser
  render-cue.mjs           renders and encodes the offline master, writes its manifest
  gesture-bench.mjs        synthetic velocity-estimator accuracy (prints JSON, asserts nothing)
  browser.mjs              dependency-free Chrome DevTools Protocol harness
  serve-built.mjs          loopback static server for docs/dist
```

`ProductionLabs.tsx` is a compatibility re-export for existing tests/consumers;
route pages import leaf modules. The two gesture pages currently share one
small chunk but only mount the selected gallery. The large Three.js dependency
is shared between WebGL pages and never part of the overview's initial load.
The global style sheet remains shared; CSS loading is not equivalent to running a demo.

Navigation uses real anchors plus same-origin History API interception. Modified
clicks, downloads, external links, and in-page anchors keep browser behavior.
Each route has a document title, h1, active navigation state, and source/test hints.
The nginx SPA fallback supports direct links. Unknown paths render a 404 view
(the SPA host still responds HTTP 200); a request for a missing *file* is a real 404.

The `/api` page is not written by hand. `docs/scripts/api-reference.mjs` reads every
entry point in `package.json` `exports`, maps it to its source through `tsconfig.json`
`paths`, and asks the TypeScript checker for each export's signature, doc comment and
public members. `docs/vite.config.ts` emits the result as `api-reference.json` in a
build and serves it live in development. A test asserts that the runtime exports it
lists are exactly the keys of each module.

A description comes from the export's doc comment. Where the source has none,
`docs/scripts/api-descriptions.json` supplies one line. The same test fails when a
runtime export has neither, and when an entry in that file is no longer needed because
the source has since gained a doc comment, so the file only ever shrinks: prefer
documenting a new export where it is declared.

## Verification layers

1. TypeScript verifies source, docs, and tests together.
2. `docs/scripts/check-samples.mjs` compiles the TypeScript samples in `README.md`
   against `src/`. A sample that leaves something out says so in an HTML comment above
   its fence (`check-samples: declare`, `continue` or `skip`); the script's header
   documents the three forms.
3. Vitest runs deterministic engine tests and jsdom component tests.
4. Built ESM/CJS tests catch package-boundary and runtime identity mistakes.
5. `docs/scripts/check-build.mjs` checks the built site by what each chunk contains
   (`.vite/chunk-modules.json`, written by `docs/vite.config.ts`), not by chunk names:
   Three.js, the Wasm loader, the compiled entry, pages and labs must be absent from
   the first load; first-load JS and CSS have budgets; and each route has a budget for
   everything it adds, shared chunks included. Every rule first proves its pattern still
   matches a built module, so a rename cannot turn it into a check of nothing.
6. A disposable Chrome process (`docs/scripts/smoke.mjs`) loads every route as a deep
   link and leaves it by client navigation. While a route is mounted and again while it
   unmounts, it fails on uncaught exceptions, `console.error`, failed requests and error
   responses; it also checks animation-frame and renderer cleanup, history, mobile
   navigation and the 404 view. It then runs axe with the WCAG 2.2 A and AA rules on
   every route in a wide and a narrow window, with the demos at rest and started, and
   on the open mobile navigation. axe finds what can be computed, such as contrast,
   names, keyboard reach and target size; it does not replace trying a page.

Browser checks use local static output by default, not the development server.
`DOCS_URL=https://motion.dhaakon.com npm run docs:smoke` checks a deployment instead,
without a local build, and adds what only the real server can answer for: compression,
cache headers, byte ranges and a 404 for a missing chunk. Run it against the Docker
image before relying on a change to `docs/nginx.conf`.
GPU/software-renderer timing is not a performance benchmark. Physical touch,
Safari/Firefox, live MIDI hardware, and audio perceptual quality need separate testing.

The browser harness (`docs/scripts/browser.mjs`) needs only Chrome: `CHROME_PATH`
overrides `/usr/bin/google-chrome`. It uses a throwaway profile and never the OS keyring.

## Generated assets and deployment

`dist/` is generated and tracked for distribution. `docs/dist/` is disposable.
The offline MP4 lives in `docs/public/media/`; its public URL is root-relative so
deep routes do not break playback. Keep its source cue sheet and frame metadata
together when regenerating it. Never substitute state hashes for pixel validation.

The SVG director’s cut has 23 targets over five acts, with a 576-frame 1080p
master. See `CUE-SHEET.md` for render ownership, commands, limits, and comparison
semantics. `docs:verify-cue` checks decoded frames against fresh SVG pixels;
source hashes alone do not establish image equivalence.

The Docker build consumes source aliases and docs directly; it does not depend
on host `dist/`. Its base images are pinned to a minor line. `docs/nginx.conf`
compresses text assets, tells browsers to revalidate `index.html` on every visit,
and lets them cache the fingerprinted files under `/assets/` indefinitely.

The development server listens on loopback only. `DOCS_DEV_HOST` and
`DOCS_DEV_ALLOWED_HOSTS` expose it deliberately; see the top of `docs/vite.config.ts`.
