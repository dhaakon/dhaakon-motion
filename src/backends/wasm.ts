import { NUMERIC_BINARY_VERSION, encodeNumericPlan } from './binary';
import { MotionWasmError, toWasmError } from './errors';
import {
  NUMERIC_IR_VERSION,
  assertSampleTime,
  easingTable,
  foldTime,
  trackTiming,
  type NumericEvaluator,
  type NumericPlan,
} from './numeric';

/** Version of the kernel's exported function set and calling contract that this wrapper speaks. */
export const WASM_ABI_VERSION = 2;

/**
 * One initialized kernel instance, as returned by the loader in `@dhaakon/motion/wasm`:
 * its memory and the generated ABI functions. Internal: the public handle is `WasmRuntime`.
 */
export interface WasmKernel {
  readonly memory: WebAssembly.Memory;
  abi_version(): number;
  ir_version(): number;
  binary_version(): number;
  easing_kinds(): string;
  create(bytes: Uint8Array): number;
  sample(handle: number, milliseconds: number): void;
  values_ptr(handle: number): number;
  values_len(handle: number): number;
  free(handle: number): void;
}

/**
 * Anything the kernel can be instantiated from: a URL, bytes, a `Response` or a compiled
 * `WebAssembly.Module`. Omit it to use the binary shipped in the package.
 * @experimental Part of the experimental compiled engine.
 */
export type WasmSource =
  | string
  | URL
  | Request
  | Response
  | ArrayBuffer
  | ArrayBufferView
  | WebAssembly.Module
  | Promise<Response | ArrayBuffer | ArrayBufferView | WebAssembly.Module>;

/**
 * A loaded Wasm kernel that compiled players can run on. Get one from `loadWasmRuntime()`,
 * pass it to `createCompiledPlayer(plan, { runtime })`, and call `dispose()` when its
 * owner goes away; that releases every player still running on it.
 * @experimental Part of the experimental compiled engine.
 */
export interface WasmRuntime {
  /** True once `dispose()` has been called. A disposed runtime cannot create players. */
  readonly disposed: boolean;
  /** Release every plan this runtime created. Idempotent. */
  dispose(): void;
}

const internals = new WeakMap<WasmRuntime, (plan: NumericPlan) => NumericEvaluator>();

/** Run a kernel call, turning coded strings and traps into `MotionWasmError`. */
function call<T>(operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw toWasmError(error);
  }
}

/**
 * Wrap an initialized kernel. Checks, before any plan is created, that the kernel speaks
 * this wrapper's ABI, IR and binary versions and has the same easing table.
 * Internal: applications call `loadWasmRuntime()`.
 */
export function createWasmRuntime(kernel: WasmKernel): WasmRuntime {
  if (
    !kernel ||
    typeof kernel.memory?.buffer?.byteLength !== 'number' ||
    typeof kernel.abi_version !== 'function'
  )
    throw new MotionWasmError('ABI_MISMATCH', 'Expected an initialized Motion Wasm kernel');
  const reported = call(() => ({
    abi: kernel.abi_version(),
    ir: kernel.ir_version(),
    binary: kernel.binary_version(),
    easings: kernel.easing_kinds(),
  }));
  if (
    reported.abi !== WASM_ABI_VERSION ||
    reported.ir !== NUMERIC_IR_VERSION ||
    reported.binary !== NUMERIC_BINARY_VERSION
  )
    throw new MotionWasmError(
      'ABI_MISMATCH',
      `Motion Wasm kernel reports ABI ${reported.abi}, IR ${reported.ir}, binary ${reported.binary}; this package needs ABI ${WASM_ABI_VERSION}, IR ${NUMERIC_IR_VERSION}, binary ${NUMERIC_BINARY_VERSION}`,
    );
  if (reported.easings !== easingTable)
    throw new MotionWasmError(
      'ABI_MISMATCH',
      'Motion Wasm kernel has a different easing table than this package',
    );
  const { memory } = kernel;
  const evaluators = new Set<NumericEvaluator>();
  let disposed = false;

  const createEvaluator = (plan: NumericPlan): NumericEvaluator => {
    if (disposed) throw new Error('Motion Wasm runtime is disposed');
    // The plan crosses its JavaScript trust boundary inside the encoder, and the kernel
    // validates the bytes once on its side. Nothing is validated twice.
    const bytes = encodeNumericPlan(plan);
    const length = plan.tracks.reduce((sum, track) => sum + track.values[0].length, 0);
    const timings = plan.tracks.map(trackTiming);
    const contentTimes = new Float64Array(timings.length);
    const handle = call(() => kernel.create(bytes));
    // The output buffer is allocated once per plan and never moves, so its address and
    // length are fixed for the life of the handle. Only the memory buffer's identity changes.
    let pointer: number, count: number;
    try {
      pointer = call(() => kernel.values_ptr(handle));
      count = call(() => kernel.values_len(handle));
      if (
        count !== length ||
        !Number.isSafeInteger(pointer) ||
        pointer < 0 ||
        pointer % 8 ||
        pointer + count * 8 > memory.buffer.byteLength
      )
        throw new MotionWasmError(
          'INVALID_OUTPUT',
          'Motion Wasm returned an invalid output buffer',
        );
    } catch (error) {
      try {
        kernel.free(handle);
      } catch {
        /* The creation error is the one to report. */
      }
      throw error;
    }
    let freed = false;
    let view: Float64Array | undefined;
    const evaluator: NumericEvaluator = {
      engine: 'wasm',
      length,
      contentTimes,
      sample(ms) {
        if (freed || disposed) throw new Error('Compiled evaluator is disposed');
        assertSampleTime(ms);
        call(() => kernel.sample(handle, ms));
        for (let index = 0; index < timings.length; index++)
          contentTimes[index] = foldTime(timings[index], ms);
        // Growth replaces memory.buffer and detaches every earlier view.
        if (!view || view.buffer !== memory.buffer) {
          if (pointer + count * 8 > memory.buffer.byteLength)
            throw new MotionWasmError(
              'INVALID_OUTPUT',
              'Motion Wasm returned an invalid output buffer',
            );
          view = new Float64Array(memory.buffer, pointer, count);
        }
        return view;
      },
      dispose() {
        if (freed) return;
        freed = true;
        view = undefined;
        evaluators.delete(evaluator);
        call(() => kernel.free(handle));
      },
    };
    evaluators.add(evaluator);
    return evaluator;
  };

  const runtime: WasmRuntime = {
    get disposed() {
      return disposed;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const errors: unknown[] = [];
      for (const evaluator of [...evaluators]) {
        try {
          evaluator.dispose();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, 'Motion Wasm runtime cleanup failed');
    },
  };
  internals.set(runtime, createEvaluator);
  return Object.freeze(runtime);
}

/** Create a kernel-backed evaluator on a runtime from this module. Internal. */
export function createWasmEvaluator(runtime: WasmRuntime, plan: NumericPlan): NumericEvaluator {
  const create = internals.get(runtime);
  if (!create) throw new TypeError('Expected a runtime from loadWasmRuntime()');
  return create(plan);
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
export async function loadWasmRuntime(source?: WasmSource): Promise<WasmRuntime> {
  let kernel: WasmKernel;
  try {
    const loader = (await import('@dhaakon/motion/wasm')) as {
      loadMotionWasm(source?: WasmSource): Promise<WasmKernel>;
    };
    kernel = await loader.loadMotionWasm(source);
  } catch (error) {
    throw new MotionWasmError(
      'LOAD_FAILED',
      `Motion Wasm kernel failed to load: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return createWasmRuntime(kernel);
}
