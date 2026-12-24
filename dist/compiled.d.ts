import { MotionValueShape, TrackOptions, TimelineItem, RenderContext, FillMode } from '@dhaakon/motion';

/**
 * Anything the kernel can be instantiated from: a URL, bytes, a `Response` or a compiled
 * `WebAssembly.Module`. Omit it to use the binary shipped in the package.
 * @experimental Part of the experimental compiled engine.
 */
type WasmSource = string | URL | Request | Response | ArrayBuffer | ArrayBufferView | WebAssembly.Module | Promise<Response | ArrayBuffer | ArrayBufferView | WebAssembly.Module>;
/**
 * A loaded Wasm kernel that compiled players can run on. Get one from `loadWasmRuntime()`,
 * pass it to `createCompiledPlayer(plan, { runtime })`, and call `dispose()` when its
 * owner goes away; that releases every player still running on it.
 * @experimental Part of the experimental compiled engine.
 */
interface WasmRuntime {
    /** True once `dispose()` has been called. A disposed runtime cannot create players. */
    readonly disposed: boolean;
    /** Release every plan this runtime created. Idempotent. */
    dispose(): void;
}
/**
 * Load the Rust/Wasm kernel and return a runtime for `createCompiledPlayer`.
 *
 * With no argument the binary shipped in the package is used: fetched beside its loader
 * in a browser (bundlers that understand `new URL(..., import.meta.url)` emit it as an
 * asset), read from disk in Node. Pass a URL, bytes, a `Response` or a
 * `WebAssembly.Module` when the host has to supply it, for example under a bundler that
 * does not emit the asset or on a platform that imports `.wasm` modules itself.
 *
 * A page or realm has one kernel instance; every runtime shares it and its limit of 256
 * live plans. Nothing is fetched or instantiated until this is called. Rejects with a
 * `MotionWasmError` (`LOAD_FAILED` or `ABI_MISMATCH`); the JavaScript engines keep working.
 * @experimental Part of the experimental compiled engine.
 */
declare function loadWasmRuntime(source?: WasmSource): Promise<WasmRuntime>;

/**
 * One track of a compiled group: a `Track` description as plain data, plus the `id` its
 * values are read and delivered by. Everything `Track` accepts is accepted here except
 * `apply`/`target` (give setters to the player as `targets`) and `fill` (a group is one
 * timeline item, so `fill` belongs to the player).
 * @experimental Part of the experimental compiled engine.
 */
interface CompiledTrackInput<T extends MotionValueShape = MotionValueShape> extends Omit<TrackOptions<T>, 'apply' | 'target' | 'fill'> {
    id: string;
}
/**
 * Why something did not run on the engine it could have. `id` is a track id, or `'*'`
 * for a note about the whole group.
 * @experimental Part of the experimental compiled engine.
 */
interface CompileDiagnostic {
    readonly id: string;
    readonly reason: string;
}
/**
 * An immutable compiled group, made by `compileTracks` and played by `createCompiledPlayer`.
 * @experimental Part of the experimental compiled engine.
 */
interface CompiledPlan {
    /** True when every track compiled to numbers. Only a portable plan can run on the compiled JS or Wasm engine. */
    readonly portable: boolean;
    /** One entry per track that needs ordinary `Track` execution, with the reason. Empty when `portable`. */
    readonly diagnostics: readonly CompileDiagnostic[];
    /** Detached, frozen copies of the inputs, preserving frame literals and easing descriptions. Recompilable. */
    readonly authored: readonly CompiledTrackInput[];
    /** The longest track's total duration, including delay and repeats. `Infinity` if any track repeats forever. */
    readonly totalDuration: number;
}
/**
 * Compile track descriptions into an immutable plan.
 *
 * Throws, naming the track, for anything `new Track(...)` would also reject (invalid
 * times, `repeat`, `delay`, `repeatDelay`, easing) and for input a plan cannot hold
 * (missing or duplicate ids, unknown options, values that are not plain data).
 * A track that `Track` can play but numbers cannot express (a function easing, a
 * discrete value, a shape that changes between keys, a numeric limit) does not throw:
 * it is listed in `diagnostics`, `portable` is false, and the player runs the whole
 * group on ordinary `Track` objects. Pass `requirePortable` to throw instead.
 *
 * Frame and timecode literals are resolved here, once, at each track's `frameRate`
 * (default 60 fps, or 29.97 drop-frame if any literal uses `;`). A containing timeline
 * does not rebind them.
 * @experimental Part of the experimental compiled engine.
 */
declare function compileTracks(inputs: readonly CompiledTrackInput[], options?: {
    requirePortable?: boolean;
}): CompiledPlan;
/**
 * Which evaluator a player runs on: the Rust kernel (`'wasm'`), the compiled JavaScript
 * evaluator (`'js'`), or ordinary `Track` objects (`'host'`) when the plan is not portable.
 * @experimental Part of the experimental compiled engine.
 */
type CompiledEngine = 'wasm' | 'js' | 'host';
/**
 * @experimental Part of the experimental compiled engine.
 */
interface CompiledPlayerOptions {
    /**
     * `'auto'` (the default) uses the Wasm kernel when a `runtime` is given and the plan is
     * portable, and compiled JavaScript otherwise; if the kernel cannot create the plan it
     * falls back to JavaScript and says why in `diagnostics`. `'wasm'` throws instead of
     * falling back. `'js'` never uses the kernel.
     */
    engine?: 'auto' | 'js' | 'wasm';
    /** A runtime from `loadWasmRuntime()`. It stays yours: disposing the player does not dispose it. */
    runtime?: WasmRuntime;
    /** Setters by track id, called in authored track order after the whole group has been sampled. */
    targets?: Readonly<Record<string, (value: MotionValueShape, context?: RenderContext) => void>>;
    /** What a containing timeline writes outside the group's range. Default `'both'`. */
    fill?: FillMode;
    name?: string;
}
/**
 * A compiled group as one timeline item: add it to a `Timeline`, or call `sampleAt` yourself.
 * @experimental Part of the experimental compiled engine.
 */
interface CompiledPlayer extends TimelineItem {
    readonly kind: 'compiled';
    /** The evaluator selected when the player was created. It never changes afterwards. */
    readonly engine: CompiledEngine;
    /**
     * Why the group is not on a faster engine: the plan's own diagnostics, plus a `'*'`
     * entry if a supplied runtime was not used. Empty when nothing was given up.
     */
    readonly diagnostics: readonly CompileDiagnostic[];
    /** Sample every track at `ms`, then call the targets. Synchronous. */
    sampleAt(ms: number, context?: RenderContext): void;
    /**
     * The most recently sampled value of a track; its first keyframe's value before the
     * first sample; `undefined` for an unknown id or after `dispose()`. Values are plain
     * and yours to mutate: a sample never hands out an object it will reuse.
     */
    get(id: string): MotionValueShape | undefined;
    /** Release the player's evaluator. Terminal and idempotent; a `Transport` that drove it is unaffected. */
    dispose(): void;
}
/**
 * Create a player for a compiled plan.
 * @experimental Part of the experimental compiled engine.
 */
declare function createCompiledPlayer(plan: CompiledPlan, options?: CompiledPlayerOptions): CompiledPlayer;

/**
 * Why a Wasm call failed. Codes in upper snake case come from the Rust kernel;
 * `ABI_MISMATCH`, `LOAD_FAILED`, `TRAP`, `INVALID_OUTPUT` and `UNKNOWN` are raised by this wrapper.
 * @experimental Part of the experimental compiled engine.
 */
type MotionWasmErrorCode = 'ABI_MISMATCH' | 'LOAD_FAILED' | 'TRAP' | 'INVALID_OUTPUT' | 'RESOURCE_LIMIT' | 'VERSION_MISMATCH' | 'INVALID_BINARY' | 'INVALID_TRACK' | 'INVALID_TIME' | 'STALE_HANDLE' | 'REENTRANT_CALL' | 'UNKNOWN';
/**
 * Every failure that crosses the Wasm boundary: a coded kernel error, a trap
 * (`code: 'TRAP'`, for example when the instance runs out of memory), a loader
 * failure or a kernel that does not match this package. The original value is `cause`.
 * @experimental Part of the experimental compiled engine.
 */
declare class MotionWasmError extends Error {
    readonly code: MotionWasmErrorCode;
    constructor(code: MotionWasmErrorCode, message: string, options?: {
        cause?: unknown;
    });
}

export { type CompileDiagnostic, type CompiledEngine, type CompiledPlan, type CompiledPlayer, type CompiledPlayerOptions, type CompiledTrackInput, MotionWasmError, type MotionWasmErrorCode, type WasmRuntime, type WasmSource, compileTracks, createCompiledPlayer, loadWasmRuntime };
