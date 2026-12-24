# ADR 0001 — Explicit compiled groups, shared numeric IR

Accepted for the experimental engine spike · 2026-09-06 · revised for 1.0.0 · 2026-12-23

The 1.0 revision keeps the decision and changes its contracts: one lap-folding rule
shared with the JavaScript engine, numeric IR and binary version 2 (with `delay`), a
smaller public entry, typed Wasm errors, one shipped binary with enforced provenance,
and validation once per trust boundary. Each section below describes the current state.

## Decision

Keep existing mutable `Tween`, `Track`, `Timeline`, `Transport`, MotionValue and React APIs as the compatibility engine. Add a separately imported `@dhaakon/motion/compiled` entry with immutable authoring snapshots, a compiled JavaScript evaluator, and an optional Rust/Wasm evaluator. No root import initializes Wasm, fetches an asset, creates a worker, or installs a second clock.

`compileTracks()` accepts authored Track descriptions, not live object graphs. Its source IDs map directly to output targets and capability diagnostics. A compiled player is one explicitly owned TimelineItem; existing Timeline/Transport scheduling can drive it synchronously. This is not a compiler for nested cue sheets, per-track placement, cues, physics items, mutable Tweens, closures, render trees, or audio/MIDI.

The whole entry is experimental and says so on every declaration it emits. Its public surface is `compileTracks`, `createCompiledPlayer`, `loadWasmRuntime`, `MotionWasmError` and their types. The numeric IR, its validator and encoder, both evaluators and the kernel wrapper are internal (`src/backends/internal.ts`): they are not exported and not covered by semantic versioning.

## Representations and ownership

- Authoring retains detached values, key/time expressions, frame-rate inputs and easing descriptors. Caller objects are never frozen. Opaque host easing functions retain their JavaScript identity. Unknown options are errors, not silently ignored.
- Numeric IR version 2 contains bounded sorted keys, fixed numeric vectors, complete per-segment curve descriptors, delay/repeat/direction and source IDs. It contains no setters, payloads or browser references. Version 1 descriptors are rejected.
- DHM2 binary version 2 is the creation-time little-endian wire encoding and the only way a plan reaches the Wasm kernel. JSON creation exists only in native Rust tooling (a Cargo feature the Wasm build does not enable). Neither is serialized per sample.
- Rust `motion-ir` validates; `motion-core` compiles curves and samples into reserved output; `motion-wasm` manages generation-checked handles. GPU/encoder dependencies are excluded.
- `src/backends/numeric.ts` evaluates the same IR in JavaScript. `shape.ts` precompiles numeric/vector/color/CSS-unit reconstruction. Irregular, discrete and custom-easing tracks, and tracks beyond a numeric limit, select the host path with a diagnostic.
- Easing kinds have one definition per language (`easing_kinds!` in `motion-ir`, `EASING_KINDS` in `numeric.ts`). A runtime compares the two tables, and the ABI, IR and binary versions, before it creates any plan.
- `wasm/manifest.json` identifies the generated assets, the Rust inputs that produce them, the build recipe, ABI/IR/binary versions and the toolchain. `npm run verify:wasm` recomputes it and gates `npm run check`. Generated assets are separate from `dist/`, because ordinary tsup builds clean `dist/`. One binary is shipped; the browser and Node loaders share it.

The binary record layout and limits are documented in `crates/motion-wasm/README.md` and executable in the Rust decoder and TS encoder. Unknown versions, malformed data, resource-limit violations and stale handles fail explicitly.

### Validation happens once per trust boundary

- Authored input is checked by `compileTracks` while it builds the plan. The numeric plan it produces is deeply frozen and marked trusted, so the JavaScript evaluator and the binary encoder do not validate it again.
- A numeric plan from anywhere else (internal tooling, tests) is validated in full by whichever consumer receives it.
- The kernel validates the bytes it receives once: the decoder checks structure, then `Plan::validate` checks meaning and yields a `ValidPlan`, the only type the sampler can be built from.

## Time and numerical contract

Use f64 milliseconds. Authoring frame rates resolve through the existing rational-time helpers, with `Track`'s own inference (a `;` in any authored time, including `delay` and `repeatDelay`, means 29.97 drop-frame); offline timestamps derive from integer frame indices. A compiled plan resolves its timebase once and is not rebound by a containing timeline. Infinite repeat is encoded as `-1` only in private IR, never accepted as a negative authored repeat. `compileTracks` throws for exactly the timing `new Track(...)` rejects, naming the track.

Laps fold with `lapIndex` from `src/cycle.ts`, for finite and infinite repeats alike, in `Track`, compiled JavaScript and the Rust kernel: a quotient within `1e-9` (relative) of an integer is that lap, otherwise its floor. A frame-aligned boundary therefore belongs to the lap that starts there in every engine. A zero-duration compiled Track returns its first key, matching Track's endpoint rule.

Built-in IR operations have fixed mathematical definitions, independent of the mutable host easing registry. Custom/replaced functions are classified using the actual resolved function. Color/unit formatting and duplicate-key segment selection are preserved.

What is compared how:

- State and lap boundaries are never accepted with a tolerance. The parity tests sample frame-aligned boundaries for finite and infinite repeats and require the same bits from `Track`, compiled JavaScript and the kernel.
- `linear`, the polynomial easings and `steps` are bit-identical in all engines, and so are the strings formatted from them. They are written as the same multiplication chains everywhere.
- Compiled JavaScript is bit-identical to `Track` for every easing: it calls the engine's own Bezier and spring functions.
- The kernel's `spring` (which calls `exp`/`sin`/`cos`) and, while `cubicBezier` in `src/easing.ts` uses `**` for its cubic term, the kernel's `cubicBezier` are compared with JavaScript at a relative tolerance of 1e-12. A number that differs in its last bit can format to a string that differs in its last printed digit; for these two curve families that is tolerated and documented, not claimed away.

## Observable ordering

The compatibility engine keeps timeline-cue → child evaluation/publication → timeline callback → output → subscriber ordering. No live graph is automatically converted into a batch.

Explicit portable groups evaluate and materialize every result before publishing to targets in authored track order. Targets can read the complete sampled group through `get()`. They cannot mutate its compiled plan. Every sampled value is handed out as a fresh, mutable copy, including the authored endpoint values, so a target may keep or change what it receives. Reentrant sampling of that same player throws; use the compatibility engine for callback-driven graph mutation. Disposing from a callback stops subsequent publication. Exceptions propagate and are never automatically replayed on another engine.

If any track requires host execution, the entire group uses inline host Track sampling/publication. This conservatively preserves host easing and setter ordering. A player reports its engine (`'wasm'`, `'js'` or `'host'`) and, in `diagnostics`, why it is not on a faster one. No player switches engine after creation.

## Engine selection and errors

Default selection is `engine: 'auto'`: the Wasm kernel when a runtime is supplied and the plan is portable, compiled JavaScript otherwise. If the kernel cannot create the plan (its 256-plan budget, the 64 MiB descriptor limit, an allocation failure), `'auto'` selects compiled JavaScript and records the kernel's error code in `diagnostics`. `engine: 'wasm'` throws instead. A host-only plan never uses a supplied runtime and says so.

Every failure that crosses the Wasm boundary is a `MotionWasmError` with a `code`: the kernel's coded errors, a trap (`TRAP`), a failed load (`LOAD_FAILED`) or a kernel that does not match the package (`ABI_MISMATCH`).

## Memory and lifecycle

Each runtime owns its evaluators. Rust's module-local arena enforces slot/generation and aggregate capacity limits; a page has one kernel instance, shared by every runtime. The public API never exposes handles, memory or numeric buffers.

Wasm views are rebuilt after memory growth. A plan's output address is fixed for its life and bounds-checked when the plan is created. A player materializes output into JavaScript values before any callback can grow memory or release a handle. `player.dispose()` and `runtime.dispose()` are explicit terminal operations and idempotent; cleanup attempts all owned handles even if one fails. `Transport.dispose()` does not destroy a caller-owned compiled player.

React consumers acquire players/evaluators in effects, not during render. A pure plan can be memoized during render. StrictMode effect replay creates fresh owned players; Suspense abandonment cannot leak a Wasm allocation because acquisition has not happened yet. A runtime loaded by the application is borrowed unless that component explicitly owns it.

## Promotion and follow-up

The engine stays experimental and opt-in. Supplying a runtime is the opt-in to the kernel. Benchmarks include host materialization/publication and report construction separately. A numeric speedup does not authorize global default selection: creation cost, common-UI latency, browser startup, payload limits and full application workloads still gate promotion. The current status of each gate is listed in [the compiled engine guide](../COMPILED-ENGINE.md#promotion-gates).

Rendering remains a separate backend decision. This ADR does not replace SVG/DOM/Three, implement wgpu, export native video, require HTTPS/shared memory, or claim pixel/audio equivalence.
