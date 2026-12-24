/**
 * `@dhaakon/motion/compiled`: experimental, opt-in compiled execution of track groups.
 *
 * The whole entry is experimental: every export carries `@experimental`, and it may
 * change in a minor release. The numeric plan format, the binary descriptor and the
 * Wasm ABI behind it are internal and are not exported from here.
 */
export { compileTracks, createCompiledPlayer } from './backends/compiler';
export type {
  CompileDiagnostic,
  CompiledEngine,
  CompiledPlan,
  CompiledPlayer,
  CompiledPlayerOptions,
  CompiledTrackInput,
} from './backends/compiler';
export { loadWasmRuntime } from './backends/wasm';
export type { WasmRuntime, WasmSource } from './backends/wasm';
export { MotionWasmError } from './backends/errors';
export type { MotionWasmErrorCode } from './backends/errors';
