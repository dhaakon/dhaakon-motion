// Hand-written loader for browsers and bundlers (the generated files beside it are
// `motion_wasm.js`, its `.d.ts` files and `motion_wasm_bg.wasm`). You do not normally
// import this module: `loadWasmRuntime()` from `@dhaakon/motion/compiled` does it for you.
import init, * as glue from './motion_wasm.js';

// The generated glue holds one instance per module. Sharing the in-flight promise keeps
// concurrent callers from instantiating twice and reading each other's memory.
let instance;

/**
 * Instantiate the kernel once per page or realm and return its memory and ABI functions.
 * With no `source` the binary beside this file is fetched; bundlers that understand
 * `new URL(..., import.meta.url)` emit it as an asset. Pass a URL, bytes, a `Response`
 * or a compiled `WebAssembly.Module` for hosts that need to supply it themselves.
 * Later calls return the same instance, whatever `source` they pass.
 */
export function loadMotionWasm(source) {
  instance ??= init(source === undefined ? undefined : { module_or_path: source }).then(
    (exports) =>
      Object.freeze({
        memory: exports.memory,
        abi_version: glue.abi_version,
        ir_version: glue.ir_version,
        binary_version: glue.binary_version,
        easing_kinds: glue.easing_kinds,
        create: glue.create,
        sample: glue.sample,
        values_ptr: glue.values_ptr,
        values_len: glue.values_len,
        free: glue.free,
      }),
    (error) => {
      // A failed load may be retried, for example with an explicit source.
      instance = undefined;
      throw error;
    },
  );
  return instance;
}
