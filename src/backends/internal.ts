/**
 * Internal surface of the compiled engine: the numeric IR, its validator and encoder,
 * both evaluators and the kernel wrapper. Nothing here is exported from
 * `@dhaakon/motion/compiled` or covered by semantic versioning; it exists for this
 * repository's conformance tests, benchmarks and tooling.
 */
export {
  EASING_KINDS,
  NUMERIC_IR_VERSION,
  contentTime,
  createJsEvaluator,
  easingTable,
  ensureValidPlan,
  idIdentity,
  numericLimits,
  validateNumericPlan,
} from './numeric';
export type { NumericCurve, NumericEvaluator, NumericPlan, NumericTrack } from './numeric';
export { NUMERIC_BINARY_VERSION, encodeNumericPlan } from './binary';
export { WASM_ABI_VERSION, createWasmEvaluator, createWasmRuntime } from './wasm';
export type { WasmKernel } from './wasm';
export { numericPlanOf } from './compiler';
export { toWasmError } from './errors';
