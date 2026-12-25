# Numeric Wasm kernel (opt-in, experimental)

`motion-ir` validates immutable version-2 numeric plans; `motion-core` compiles and
samples them natively and in Wasm. This crate only adds instance-local handles
and JavaScript bindings. It has no renderer, clock, callback, worker, audio or GPU
dependency. Existing TypeScript APIs are not automatically redirected here.

Applications do not use this ABI directly. `loadWasmRuntime()` from
`@dhaakon/motion/compiled` loads the kernel, checks its versions and easing table,
and turns every failure into a `MotionWasmError`. See
[the compiled engine guide](../../docs/COMPILED-ENGINE.md).

## Build and verification

```sh
npm run rust:setup      # node scripts/setup-rust.mjs
npm run build:wasm      # node scripts/build-wasm.mjs: wasm/ artifacts and manifest
npm run verify:wasm     # node scripts/verify-wasm.mjs: is the artifact the source's?
npm run test:rust       # native tests, rustfmt, native and Wasm Clippy
npm run test:wasm       # Track / compiled JS / Wasm / native conformance
```

The setup command provisions Rust 1.94.1 and matching wasm-bindgen crate/CLI
0.2.114 locally in ignored `.tools/`. It does not modify shell profiles. A native
C linker and development headers are needed even when building Wasm proc macros.
On an Ubuntu x64 host with no `cc`, `setup-rust.mjs --local-cc`
extracts checksum-pinned GCC 15 packages into `.tools/host-cc`; it never installs
system packages. That optional bootstrap requires the host's glibc development
files and binutils. The automatic scripts are Linux x64 tooling; other operating
systems need manual Cargo/wasm-bindgen invocations and separate verification.

### Artifacts

One binary and one ESM glue module are generated into `wasm/`:
`motion_wasm_bg.wasm`, `motion_wasm.js` and their `.d.ts` files. Generated files are
never hand edited. Beside them are three hand-written files: `index.js` (browser and
bundler loader), `node.js` (Node loader, which reads the binary from disk) and
`index.d.ts`. The package exports the loader as `@dhaakon/motion/wasm` (the `node`
condition selects `node.js`), the binary as `@dhaakon/motion/wasm/motion_wasm_bg.wasm`
and the manifest as `@dhaakon/motion/wasm/manifest.json`. The generated glue is not
exported.

The kernel is built without JSON support (`motion-ir` and `motion-core` have a
`json` Cargo feature that only native tooling enables), with `opt-level = 3`, LTO
and `panic = "abort"`. No wasm-opt step runs. The binary uses the bulk-memory,
multivalue, mutable-globals, nontrapping-fptoint, reference-types and sign-ext
WebAssembly features and no SIMD or threads.

### Provenance

`wasm/manifest.json` records:

- `sourceSha256` over exactly the inputs that change the binary: the workspace
  `Cargo.toml` and `Cargo.lock`, `rust-toolchain.toml`, `.cargo/config.toml`, and
  each crate's `Cargo.toml` and `src/**/*.rs`. Scripts, documents, examples and
  integration tests are not hashed, so editing them does not invalidate the manifest.
- `recipe`: the exact `cargo` arguments, `rustc` flags and `wasm-bindgen` arguments.
- The toolchain (`rustc --version --verbose`, wasm-bindgen version, target), the
  ABI, IR and binary versions the built module reports, and the size and SHA-256
  of every generated file.

`npm run verify:wasm` recomputes all of that from the working tree and fails on any
difference. It needs only Node, and it is part of `npm run check`, which
`prepublishOnly` runs. `npm run verify:wasm -- --rebuild` additionally rebuilds
with the pinned toolchain in a temporary directory and requires identical bytes.

The build passes `--remap-path-prefix` for the workspace and for `CARGO_HOME`, so
the binary contains no path from the machine that built it (dependency sources
appear as `/cargo/registry/...`, the standard library as `/rustc/<commit>/...`) and
the bytes do not depend on where the repository is checked out. The build script
fails if the binary it produced contains a build-machine path, and `verify:wasm`
checks the committed one. It also passes `--remove-producers-section`: that section
names the commit that was checked out when wasm-bindgen was compiled inside this
repository, so two machines with the same pinned tools wrote different bytes.

This is kernel provenance, not visual or export provenance.

### Native conformance runner

`cargo run --locked --release -p motion-core --example sample` reads
`{ "plan": <numeric IR>, "times": [<milliseconds>] }` from stdin and writes
`{ "version": 2, "frames": [[<concatenated values>]] }`. Use the setup module's
`cargo` and `rustEnv` exports to select project-local tools. The runner limits
input to 64 MiB, samples to 100,000 and output scalars to 4,000,000. JSON numbers
are parsed exactly (`serde_json` with `float_roundtrip`). It is not a media export CLI.

## ABI version 2

- `abi_version(): number` returns 2. `ir_version()` and `binary_version()` return
  the numeric IR and binary descriptor versions this kernel accepts (both 2).
- `easing_kinds(): string` returns `name:argCount` pairs in binary-code order. The
  host compares it with its own table before creating any plan.
- `create(bytes: Uint8Array): number` validates, copies and compiles a binary
  descriptor, samples its initial time zero, and returns a u32 handle.
- `sample(handle, milliseconds): void` synchronously samples the whole batch.
- `values_ptr(handle): number` returns the output's byte offset, aligned for f64.
- `values_len(handle): number` returns the number of f64 values, not bytes.
- `free(handle): void` releases the plan and invalidates its handle.

The memory is the instance's exported `memory`, returned by the generated
initializer. Version 2 removed `wasm_memory()`, JSON creation (`create` took a JSON
string in version 1; `create_binary` is now `create`) and the single `version()`.

Errors are thrown strings with a stable leading code and descriptive context:
`RESOURCE_LIMIT`, `VERSION_MISMATCH`, `INVALID_BINARY`, `INVALID_TRACK`,
`INVALID_TIME`, `STALE_HANDLE`, `REENTRANT_CALL`. The TypeScript wrapper converts
them to `MotionWasmError` objects with that `code`. A trap (for example an
allocation failure, which aborts) surfaces in JavaScript as
`WebAssembly.RuntimeError`; the wrapper reports it as `MotionWasmError` with code
`TRAP`. Plans that already exist remain usable after a failed creation.

Handles are opaque instance-local u32 values: 16-bit generation and 16-bit slot.
Freeing a stale handle throws. Exhausted generations retire rather than wrap.
Never pass a handle to another instance: numeric handles do not encode instance
identity; the JavaScript owner must enforce that boundary.

The output buffer is allocated once per plan and never moves: `values_ptr` and
`values_len` are fixed for the life of a handle. Its contents are borrowed, not a
user snapshot: copy before callbacks/React publication, do not write into it, and
do not use it after free. Any creation or explicit memory growth can replace
`memory.buffer`; rebuild typed-array views whenever that buffer changes. There
are no user callbacks while the arena is borrowed.

Per-instance budgets are 256 live plans, 8,000,000 retained key scalars and
2,000,000 retained output scalars. A failed insertion leaves existing plans valid.
These bound retained resources, not exact peak bytes during descriptor parsing:
a descriptor is copied into linear memory before it is checked, and linear memory
never shrinks. Descriptors are accepted only at creation, never on the sampling
hot path.

## Binary descriptor version 2 (DHM2)

The byte budget is 64 MiB; all numeric IR limits still apply. Fields are packed
with no alignment/padding. Integers and IEEE-754 f64 numbers are little-endian.
The format is exactly:

```text
magic: ASCII DHM2
version: u32 = 2
trackCount: u32
for each track:
  idByteLength: u32
  id: UTF-8 bytes[idByteLength]
  width: u32
  keyCount: u32
  repeat: i32
  delay: f64
  repeatDelay: f64
  direction: u8 (normal=0, reverse=1, alternate=2, alternate-reverse=3)
  times: f64[keyCount]
  values: f64[keyCount * width] (key-major)
  for each of keyCount - 1 segments:
    kind: u8
    argCount: u8
    args: f64[argCount]
```

Kind codes are positions in this order, which has one definition in Rust
(`easing_kinds!` in `motion-ir`) and one in TypeScript (`EASING_KINDS` in
`src/backends/numeric.ts`), compared at runtime through `easing_kinds()`:

```text
linear, easeInQuad, easeOutQuad, easeInOutQuad, easeInCubic,
easeOutCubic, easeInOutCubic, easeInQuart, easeOutQuart,
easeInOutQuart, easeOutBack, cubicBezier, spring, steps
```

Codes 0..10 require zero arguments; `cubicBezier`, `spring` and `steps` require
4, 3 and 2. Version 2 added `delay` and removed the `dhaakon` alias kind (the
compiler writes that curve as `cubicBezier(0.16, 1, 0.3, 1)`).

The decoder checks structure: counts, remaining bytes, aggregate budgets and
multiplication overflow before allocating, UTF-8, direction and easing codes,
argument counts, truncation and trailing bytes (`INVALID_BINARY`). A descriptor
whose magic or version field names another format version is `VERSION_MISMATCH`.
What the numbers mean (ordering, ranges, unique ids, easing parameters) is
validated once, by the same `Plan::validate` every creation path uses
(`INVALID_TRACK`). It reads unaligned fields safely without pointer casts.
There is no per-record length or reserved space: any change to the layout is a
new version, and other versions are rejected rather than read optimistically.

## Numeric contract

Plan fields are `version: 2` and `tracks`. Tracks contain a unique UTF-8 `id`,
`delay`, nondecreasing `times`, equal-width numeric `values` vectors, one
`easings` descriptor per segment, `repeat`, `repeatDelay`, and `direction`.
Ids are compared as bytes. Duplicate times preserve the first-ending-segment rule.

Limits: 100,000 tracks; 4,096 keys/track; widths 1..64; 4,000,000 key
scalars; 1,000,000 output scalars; IDs 1..256 UTF-8 bytes. Key times, `delay` and
`repeatDelay` are finite 0..1e12 ms; values have magnitude <=1e100. Repeat is -1
for infinity or an integer 0..1,000,000. Samples accept finite milliseconds of
magnitude <=1e15; times before `delay` hold the first lap's start state.
Invalid samples leave the previous output intact.

`cubicBezier` uses `[x1,y1,x2,y2]` with x in 0..1 and y in -100..100. `spring`
uses `[stiffness,damping,mass]`: stiffness/mass 1e-6..1e6, damping 0..1e6.
`steps` uses `[count,position]`, integer count 1..1e6 and position 0=end /
1=start.

### Laps

Repeats fold with one rule, the same as `lapIndex` in `src/cycle.ts`, for finite
and infinite repeats alike: the lap is the quotient `active / cycle` rounded to
the nearest integer when it lies within `1e-9 * max(1, nearest)` of that integer,
and its floor otherwise. Laps are half-open, and a time within float error of a
boundary belongs to the lap that starts there. So frame `k*N` of an `N`-frame loop
is the first frame of lap `k` at every frame rate, even when the frame duration is
not an exact number of milliseconds. Finite repeat ends clamp. Positive cycle
durations are never rounded up to 1 ms. Zero-duration tracks return their first
key, consistent with `Track.valueAt(0)`. Sampling is analytic and order-independent.

### What is bit-identical

Lap folding, interpolation, `linear`, the polynomial easings and `steps` use only
correctly rounded IEEE operations, written in the same order in `src/cycle.ts`,
`src/easing.ts`, `src/backends/numeric.ts` and `motion-core` (explicit
multiplication chains, no `powi`, no fused multiply-add). Their results are
bit-identical across `Track`, compiled JavaScript, Wasm and native Rust, and so are
the strings formatted from them. The tests require exactly that.

`spring` calls `exp`, `sin` and `cos`, whose last bits are library-defined, so the
kernel's spring is compared with JavaScript's at a relative tolerance of 1e-12.
`cubicBezier` in the kernel is a multiplication chain; it matches JavaScript bit
for bit when `cubicBezier` in `src/easing.ts` is written the same way, and within
the same 1e-12 where JavaScript computes the cubic term with `**`. A value that
differs in its last bit can format to a string that differs in its last printed
digit. Compiled JavaScript uses the engine's own Bezier and spring functions and
is bit-identical to `Track` for every easing. This does not promise rendered-pixel
parity.
