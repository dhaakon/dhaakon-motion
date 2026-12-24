import { loadWasmRuntime, type WasmRuntime } from '@dhaakon/motion/compiled';

/**
 * Every page visit owns a disposable runtime and the plans it creates. The kernel
 * instance behind it is created once per page by the package's loader, which also
 * resolves and fetches the hashed binary: nothing is fetched until this is called.
 */
export function loadExperimentalRuntime(): Promise<WasmRuntime> {
  return loadWasmRuntime();
}
