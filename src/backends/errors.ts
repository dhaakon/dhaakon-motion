/**
 * Why a Wasm call failed. Codes in upper snake case come from the Rust kernel;
 * `ABI_MISMATCH`, `LOAD_FAILED`, `TRAP`, `INVALID_OUTPUT` and `UNKNOWN` are raised by this wrapper.
 * @experimental Part of the experimental compiled engine.
 */
export type MotionWasmErrorCode =
  | 'ABI_MISMATCH'
  | 'LOAD_FAILED'
  | 'TRAP'
  | 'INVALID_OUTPUT'
  | 'RESOURCE_LIMIT'
  | 'VERSION_MISMATCH'
  | 'INVALID_BINARY'
  | 'INVALID_TRACK'
  | 'INVALID_TIME'
  | 'STALE_HANDLE'
  | 'REENTRANT_CALL'
  | 'UNKNOWN';

const KERNEL_CODES = new Set<string>([
  'RESOURCE_LIMIT',
  'VERSION_MISMATCH',
  'INVALID_BINARY',
  'INVALID_TRACK',
  'INVALID_TIME',
  'STALE_HANDLE',
  'REENTRANT_CALL',
]);

/**
 * Every failure that crosses the Wasm boundary: a coded kernel error, a trap
 * (`code: 'TRAP'`, for example when the instance runs out of memory), a loader
 * failure or a kernel that does not match this package. The original value is `cause`.
 * @experimental Part of the experimental compiled engine.
 */
export class MotionWasmError extends Error {
  readonly code: MotionWasmErrorCode;
  constructor(code: MotionWasmErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MotionWasmError';
    this.code = code;
  }
}

/** Normalize whatever a kernel call threw: `CODE: message` strings, traps, or anything else. */
export function toWasmError(thrown: unknown): MotionWasmError {
  if (thrown instanceof MotionWasmError) return thrown;
  if (typeof thrown === 'string') {
    const separator = thrown.indexOf(': ');
    const code = separator > 0 ? thrown.slice(0, separator) : '';
    return KERNEL_CODES.has(code)
      ? new MotionWasmError(code as MotionWasmErrorCode, thrown.slice(separator + 2), {
          cause: thrown,
        })
      : new MotionWasmError('UNKNOWN', thrown, { cause: thrown });
  }
  if (typeof WebAssembly !== 'undefined' && thrown instanceof WebAssembly.RuntimeError) {
    return new MotionWasmError('TRAP', `Wasm kernel trapped: ${thrown.message}`, { cause: thrown });
  }
  return new MotionWasmError('UNKNOWN', thrown instanceof Error ? thrown.message : String(thrown), {
    cause: thrown,
  });
}
