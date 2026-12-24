# Compiled engine (experimental)

`@dhaakon/motion/compiled` is an opt-in way to evaluate many numeric tracks at once. You describe
tracks as plain data, compile them into an immutable plan, and play that plan through the same
`Timeline` and `Transport` as everything else. A plan can run on the built-in JavaScript evaluator or
on a Rust evaluator compiled to WebAssembly.

It does not replace the ordinary `Tween`/`Track`/`Timeline` API, it does not render anything, and
nothing loads WebAssembly unless your code asks for it. The whole entry is experimental: every
declaration it exports is tagged `@experimental`, and it may change in a minor release. See
[ADR 0001](adr/0001-compiled-execution.md) for the design and
[the kernel notes](../crates/motion-wasm/README.md) for the Wasm ABI. The docs site has live studies
at `/rust/experimental`, described in [RUST-EXPERIMENTAL.md](RUST-EXPERIMENTAL.md).

The public surface is four exports and their types:

| Export                 | What it is                                                               |
| ---------------------- | ------------------------------------------------------------------------ |
| `compileTracks`        | Track descriptions in, an immutable `CompiledPlan` out                   |
| `createCompiledPlayer` | A plan as one timeline item, with `sampleAt`, `get` and `dispose`        |
| `loadWasmRuntime`      | Loads the Rust kernel and returns a `WasmRuntime` for players to run on  |
| `MotionWasmError`      | The error type for everything that can go wrong at the Wasm boundary     |

## Usage

```ts
import { Timeline, Transport } from '@dhaakon/motion';
import { compileTracks, createCompiledPlayer } from '@dhaakon/motion/compiled';

const plan = compileTracks([
  {
    id: 'logo',
    frameRate: 24,
    easing: 'dhaakon',
    keyframes: [
      { at: '0f', value: { x: 0, opacity: 0 } },
      { at: '24f', value: { x: 300, opacity: 1 } },
    ],
  },
]);
const player = createCompiledPlayer(plan, {
  targets: { logo: (value) => console.log(value) },
});
const transport = new Transport({ root: new Timeline({ frameRate: 24 }).add(player) });
transport.seek(500); // Synchronous; same clock/Timeline integration.
transport.dispose();
player.dispose(); // Explicit compiled ownership; not done by Transport teardown.
```

### Tracks

A compiled track is a `Track` description plus an `id`: `keyframes`, `frameRate`, `delay`, `repeat`,
`repeatDelay`, `direction`, `easing` and `name` mean what they mean on `Track`. Three `Track` options
live elsewhere: `apply` and `target` become the player's `targets`, and `fill` is a player option,
because the whole group is one timeline item. Any other option is an error rather than something
silently ignored.

`compileTracks` throws, naming the track, for anything `new Track(...)` would also reject: a
negative, `NaN` or infinite `delay`, `repeatDelay` or key time, a `repeat` that is not a non-negative
integer or `Infinity`, an unknown easing name, a `cubicBezier` whose x is outside 0..1. It also
throws for input a plan cannot hold: a missing or duplicate `id`, an unknown option, or a value that
is not plain data (class instances, accessors, cycles, non-finite numbers).

Compiled plans resolve their timebase once; a containing Timeline does not rebind their authored
frames. Set `frameRate` on each compiled input when it uses frame or SMPTE literals. Without one, a
track resolves at 60 fps, or at 29.97 drop-frame if any of its times (keyframes, `delay`,
`repeatDelay`) is a `;` timecode, exactly as a standalone `Track` does.

### What compiles to numbers

Numbers, lengths with one unit (`'10px'`), hex and `rgb()` colours, and arrays and objects of those,
with the same shape in every keyframe. Easings: the built-in names, `cubicBezier`, `spring` and
`steps` tuples and the functions those factories return.

A track that `Track` can play but numbers cannot express does not throw. It is listed in
`plan.diagnostics` with the reason, `plan.portable` is false, and the player runs the whole group on
ordinary `Track` objects (`player.engine === 'host'`), so the result is still correct:

- an easing that is an arbitrary or registered JavaScript function, or a replaced built-in;
- booleans, `hsl()` and named colours, strings with several numbers, mixed units, a shape that
  changes between keyframes, sparse or empty values;
- a numeric limit: more than 4,096 keyframes or 64 numeric channels in a track, a time beyond 1e12 ms,
  a finite `repeat` above 1,000,000, a value beyond ±1e100, `cubicBezier` y beyond ±100, spring
  parameters outside 1e-6..1e6, more than 4,000,000 key values or 1,000,000 output values in a plan.

Pass `{ requirePortable: true }` to make any of these an error instead.

A plan holds at most 100,000 tracks. It is not a compiler for nested timelines, per-track placement,
cues, markers, regions, physics items or cue sheets: place the player on a `Timeline` for those.

### Players and engines

```ts
const player = createCompiledPlayer(plan, { engine: 'auto', runtime, targets, fill: 'both' });
player.engine; // 'wasm' | 'js' | 'host'
player.diagnostics; // why it is not on a faster engine; empty when nothing was given up
```

- `engine: 'auto'` (the default) uses the Wasm kernel when you pass a `runtime` and the plan is
  portable, and compiled JavaScript otherwise. If the kernel cannot create the plan, `'auto'` falls
  back to compiled JavaScript and adds a `'*'` diagnostic with the kernel's error code.
- `engine: 'wasm'` requires a runtime and a portable plan, and throws instead of falling back.
- `engine: 'js'` never uses the kernel.

A non-portable plan always runs on `'host'`. The engine is chosen when the player is created and
never changes afterwards.

`targets` are called in authored track order after the whole group has been sampled, so a target can
read any other track through `player.get(id)`. `get` returns the first keyframe's value before the
first sample, as `Track.value` does. Every value a target receives or `get` returns is plain and
yours: objects and arrays are fresh copies on every sample, including the authored endpoint values,
so you may keep or mutate them. At a track's endpoints the authored spelling is preserved (`'#fff'`
stays `'#fff'`), as with `Track`.

Sampling the same player from inside one of its own targets throws. `dispose()` is terminal and
idempotent; disposing a `Transport` does not dispose a player you gave it.

## Loading the Wasm kernel

```ts
import { loadWasmRuntime, createCompiledPlayer, MotionWasmError } from '@dhaakon/motion/compiled';

// In application startup or an owned effect, never during render.
const runtime = await loadWasmRuntime();
const player = createCompiledPlayer(plan, { runtime, targets });
// ... use the player, then clean up its owner ...
player.dispose();
runtime.dispose();
```

`loadWasmRuntime()` takes no path, no generated module and no memory. It imports the package's own
loader (`@dhaakon/motion/wasm`), instantiates the one binary the package ships, checks that the
kernel's ABI, IR and binary versions and easing table match the JavaScript you are running, and
returns a runtime.

- **Vite** emits the binary as a hashed asset and loads the loader as its own chunk; nothing is
  fetched until you call `loadWasmRuntime()`. Other bundlers that understand
  `new URL(..., import.meta.url)`, such as webpack 5, should do the same but are not in the test
  matrix.
- **Node** reads the binary from the installed package. This works from ESM and from CommonJS
  (`require('@dhaakon/motion/compiled')`), on a server and during SSR. That loader is selected by
  the `node` export condition, which Deno and Bun also honour; neither is tested.
- **Anything else** (a bundler that does not emit the asset, such as plain esbuild; a platform that
  imports `.wasm` modules itself; a CDN path of your own): pass the binary. `loadWasmRuntime` accepts
  a URL, bytes, a `Response` or a compiled `WebAssembly.Module`, and the package exports the file as
  `@dhaakon/motion/wasm/motion_wasm_bg.wasm`:

  ```ts
  import wasmUrl from '@dhaakon/motion/wasm/motion_wasm_bg.wasm?url'; // Vite syntax
  const runtime = await loadWasmRuntime(wasmUrl);
  ```

A page (or Node process) has one kernel instance. Every runtime shares it, later calls to
`loadWasmRuntime` reuse it whatever source they pass, and it holds at most 256 live plans, 8,000,000
key values and 2,000,000 output values. `runtime.dispose()` releases the plans that runtime created;
the instance and its memory stay.

The binary is about 69 KB and needs a WebAssembly engine with bulk memory, multi-value and reference
types (current evergreen browsers; Node 18 and later). It uses no threads, SIMD or shared memory. A
Content Security Policy that blocks Wasm compilation needs `'wasm-unsafe-eval'`.

### Errors

Everything that fails at the Wasm boundary is a `MotionWasmError`, an `Error` with a `code` and the
original failure as `cause`:

| `code`             | When                                                                               |
| ------------------ | ---------------------------------------------------------------------------------- |
| `LOAD_FAILED`      | `loadWasmRuntime` could not fetch, read, compile or instantiate the binary         |
| `ABI_MISMATCH`     | The kernel's versions or easing table differ from this package's JavaScript        |
| `RESOURCE_LIMIT`   | The instance's plan budget, or the 64 MiB descriptor limit, was exceeded           |
| `TRAP`             | The kernel aborted, for example on an allocation failure                           |
| `STALE_HANDLE`, `INVALID_BINARY`, `INVALID_TRACK`, `INVALID_TIME`, `VERSION_MISMATCH`, `INVALID_OUTPUT`, `REENTRANT_CALL`, `UNKNOWN` | Defects: a kernel and wrapper that disagree. Please report them. |

A rejected `loadWasmRuntime()` changes nothing: keep using the default JavaScript engine, and call it
again to retry. With `engine: 'auto'` a creation failure is a diagnostic, not an exception. Existing
players keep working after another plan fails to create.

### React

React needs no special hook. Memoize a plan if useful (compiling is pure); create the player and
transport in `useEffect`, and dispose both in that effect's cleanup. Load the runtime once, outside
render, and keep it caller-owned if several components share it. If loading finishes after the
component unmounted, dispose that late runtime.

## How closely the engines agree

`Track`, compiled JavaScript and the Wasm kernel fold repeats with one rule (`lapIndex` in
`src/cycle.ts`): frame `k·N` of an `N`-frame loop is the first frame of lap `k` in all three, for
finite and infinite repeats, at every frame rate.

- Compiled JavaScript is bit-identical to `Track` for every easing, numbers and strings alike.
- The Wasm kernel is bit-identical to both for `linear`, the polynomial built-ins (`easeInQuad` …
  `easeOutBack`) and `steps`.
- For `spring`, and for `cubicBezier` including the default `dhaakon` curve, the kernel agrees with
  JavaScript to a relative 1e-12. A number that differs in its last bit can print as a string that
  differs in its last digit (`'4.10062px'` against `'4.10063px'`).

The tests enforce each of these as stated: identical bits where bits are promised, a tolerance only
for the two curve families above.

## Performance

Measure your own workload before choosing an engine. The reference benchmark (`npm run bench:engine`)
pools 540 samples per cell (3 rounds × 60 warm-up + 180 measured) and reports p50 sampling time
including materialization and target calls, excluding construction and browser rendering.

The run below was taken on Node 24.20.0, Linux x64, i7-8809G, while the workstation was busy with other
jobs (load average about 10 on 8 logical CPUs). Absolute times are inflated by that load and are not
comparable with the 0.8 figures; the ratios in brackets, each engine against `Track` in the same row,
are the meaningful part. Rounds rotate through the engines so background load lands on all three.

| Workload               | `Track` p50 | Compiled JS p50 | Wasm kernel p50 | Construction: `Track` / JS / Wasm |
| ---------------------- | ----------: | --------------: | --------------: | --------------------------------: |
| 1,000 scalar tracks    |     0.79 ms | 0.83 ms (1.05×) | 0.45 ms (0.57×) |                    3 / 29 / 23 ms |
| 1,000 compound tracks  |     8.41 ms | 3.13 ms (0.37×) | 3.18 ms (0.38×) |                    6 / 60 / 58 ms |
| 10,000 scalar tracks   |     8.87 ms | 11.86 ms (1.34×) | 5.37 ms (0.61×) |                25 / 214 / 191 ms |
| 10,000 compound tracks |    79.27 ms | 34.58 ms (0.44×) | 30.86 ms (0.39×) |                25 / 429 / 560 ms |

What this run shows:

- **Scalar tracks.** The kernel samples in about 0.6× the time of `Track` and is about twice as fast
  as compiled JavaScript. Compiled JavaScript is not faster than `Track` for scalars, and at 10,000
  tracks it is slower.
- **Compound values** (objects with colours and lengths). Both compiled engines take about 0.4× the
  time of `Track`, and the kernel is at most about 1.1× faster than compiled JavaScript: rebuilding
  JavaScript objects and strings for the targets dominates, and that work is the same on both.
- **Construction** is still the cost. Compiling and creating a player for 10,000 two-key tracks took
  8× (scalar) to 22× (compound) as long as constructing 10,000 `Track` objects. That is down from
  27× to 70× in 0.8, where the same plan was validated five times in JavaScript; it is now checked
  once while it is built and once by the kernel. 1,000 tracks of 1,024 keys each took 3.5 s
  (compiled JavaScript) and 1.5 s (kernel) against 0.5 s for `Track`.

Do not trade that startup cost into ordinary UI. **Production promotion is not justified by this
run**: keep the engine explicit, and measure real browser and device workloads before relying on it.
The JSON report (`test-results/engine-benchmark.json`) records the load average it ran under; rerun
it on a quiet machine before quoting absolute numbers.

## Promotion gates

The engine stays experimental and opt-in until these hold. Status as of 1.0.0:

| Gate                                                                                     | Status |
| ---------------------------------------------------------------------------------------- | ------ |
| State parity with `Track`, with no tolerance at lap boundaries                           | Met: one folding rule; frame-boundary fixtures for finite and infinite repeats in `npm test` |
| Every unsupported input has a tested fallback or a clear error                           | Met: limits and host-only features are diagnostics; invalid input throws naming the track |
| Committed Wasm provably built from the committed source; publish gate loads the real kernel | Met: `verify:wasm` and `tests/core/rust-wasm.test.ts` run in `npm run check` |
| No Wasm download or initialization on an untouched JavaScript path                       | Met: checked by `test:packed-engine` and `docs:verify-rust` |
| Typed errors and no silent wrong answers at the Wasm boundary                             | Met: `MotionWasmError`; `'auto'` falls back with a diagnostic |
| At least 1.5× end-to-end throughput over optimized JavaScript on dense workloads         | Not met: about 2× on scalar tracks but about 1.1× on compound values, where host materialization dominates |
| Creation cost that does not regress ordinary UI                                           | Not met: 8× to 22× the cost of constructing `Track` objects (27× to 70× in 0.8) |
| Warm sampling in the kernel allocates nothing                                             | True by construction; not enforced by a test |
| Cold start, real-browser and device baselines                                             | Not measured |
| Consumer bundler matrix (webpack, Rollup, Parcel), hydration, workers                     | Not done: Vite, esbuild and Node ESM/CJS are exercised |
| Fuzzing of descriptors and handles in CI; continuous integration at all                   | Not done: the repository has no CI; tests run locally and in `prepublishOnly` |
| Kernel reports dirty channels so hosts materialize only what changed                      | Not implemented |

## Building and testing the engine

```sh
npm run rust:setup -- --local-cc # Linux x64 helper; optional locally extracted GCC if cc is absent
npm run build:wasm             # pinned Cargo.lock + bindgen; regenerates wasm/ and its manifest
npm run verify:wasm            # is the committed artifact built from the committed Rust source?
npm run test:rust              # native tests, formatting and native/Wasm Clippy
npm run check                  # types, verify:wasm, source tests (incl. the real kernel), dist tests
npm run test:wasm              # Track / compiled JS / Wasm / native Rust conformance
npm run test:packed-engine     # installed tarball, SSR, declarations and actual Chrome loader
npm run bench:engine           # interpreter vs compiled JS vs Wasm; JSON report
npm run profile:cue            # built SVG snapshot stage spans; no MP4 replacement
npm run check:all              # docs routes, cleanup and decoded existing media too
```

`npm run check` is what `prepublishOnly` runs. It needs only Node: `verify:wasm` recomputes the
manifest's source hash, build recipe and artifact hashes and checks that the binary contains no
build-machine path, and the test suite loads the committed kernel and compares it with `Track` and
compiled JavaScript. `test:rust`, `test:wasm` and `verify:wasm -- --rebuild` need the Rust toolchain;
`test:packed-engine` needs a build and Chrome.

Rust tools and optional compiler packages are installed only in ignored `.tools/`; Rust output is in
ignored `target/`. Other platforms must provide the pinned toolchain locally. No normal import/build
provisions tools or accesses the network. Generated Wasm is checked in for ordinary npm consumers;
Rust is needed only when rebuilding it.

Reports live under ignored `test-results/`. The conformance corpus covers all 576 flagship control
frames in sequential, reverse and permuted order. This is **state conformance**, not a ported
rasterizer or pixel/audio claim. Browser package checks complement Node execution of the loader. The
existing decoded-media check remains a browser SVG versus lossy H.264 comparison.

The SVG profiler separates combined evaluation/host writes, serialization, image decode, canvas
submission, canvas export and CDP transfer. `pngMs` includes any deferred rasterization/flush/readback
performed by `toDataURL`, not isolated PNG encoder or GPU time. Its software-renderer timings must not
be presented as real-GPU performance.

## Changes from 0.8

| 0.8                                                             | 1.0                                                                    |
| --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `createCompiledPlayer(plan, { backend, bindings })`             | `createCompiledPlayer(plan, { engine, targets })`; default `'auto'`     |
| `player.diagnostics.engine` / `.reasons`, `'js-host'`           | `player.engine` (`'host'`) and `player.diagnostics` (same shape as the plan's) |
| `loadWasmRuntime(async () => ({ bindings, memory }))`           | `loadWasmRuntime()` or `loadWasmRuntime(source)`                        |
| `createWasmRuntime(bindings, memory)`                           | Internal; use `loadWasmRuntime`                                        |
| `@dhaakon/motion/wasm/web/…`, `@dhaakon/motion/wasm/node/…`     | `@dhaakon/motion/wasm` (loader), `…/wasm/motion_wasm_bg.wasm`, `…/wasm/manifest.json` |
| `plan.ir`, `plan.version`, `NumericPlan`, `createJsEvaluator`, `validateNumericPlan`, `encodeNumericPlan`, `numericLimits`, version constants | Internal, not exported |
| Wasm failures thrown as strings; `'auto'` threw at 256 plans    | `MotionWasmError` with `code`; `'auto'` falls back with a diagnostic   |
| Unknown track options ignored; negative `repeatDelay` rejected by the compiler only | Unknown options throw; the compiler and `Track` reject the same timing |
| Endpoint values were the frozen authored objects                | Every sampled object is a fresh, mutable copy                          |
| Infinite repeats folded with a remainder (end value on some boundary frames) | One lap rule shared with `Track`                         |
| `delay` not supported                                           | `delay` supported, as on `Track`                                       |
| Numeric IR 1, `DHM1`, Wasm ABI 1 (JSON and binary creation)     | Numeric IR 2, `DHM2`, Wasm ABI 2 (binary only)                         |
