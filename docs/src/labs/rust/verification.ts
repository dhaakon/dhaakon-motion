import type { MotionValueShape } from '@dhaakon/motion';
import {
  createCompiledPlayer,
  type CompiledPlan,
  type CompiledPlayer,
  type WasmRuntime,
} from '@dhaakon/motion/compiled';

export interface VerificationResult {
  /** Leaves compared: every number, and every string or other primitive. */
  comparisons: number;
  samples: number;
  maxError: number;
  maxScaledError: number;
  /** Strings (colours, lengths) and other discrete values that were not identical. */
  textMismatches: number;
  passed: boolean;
}

function yieldTask(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, 0);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Numbers within a scaled tolerance; everything a renderer would read as text, exactly. */
function compare(
  actual: MotionValueShape | undefined,
  expected: MotionValueShape | undefined,
  result: VerificationResult,
): void {
  if (typeof expected === 'number') {
    if (typeof actual !== 'number' || !Number.isFinite(actual))
      throw new Error('Engine returned a nonfinite or non-numeric value');
    const error = Math.abs(actual - expected);
    const scaled = error / Math.max(1, Math.abs(expected));
    result.maxError = Math.max(result.maxError, error);
    result.maxScaledError = Math.max(result.maxScaledError, scaled);
    result.passed &&= scaled <= 1e-9;
    result.comparisons++;
  } else if (expected !== null && typeof expected === 'object') {
    if (
      actual === null ||
      typeof actual !== 'object' ||
      Array.isArray(actual) !== Array.isArray(expected)
    )
      throw new Error('Engine value shape differs');
    const keys = Object.keys(expected);
    if (Object.keys(actual).length !== keys.length) throw new Error('Engine value shape differs');
    for (const key of keys)
      compare(
        (actual as Record<string, MotionValueShape | undefined>)[key],
        (expected as Record<string, MotionValueShape | undefined>)[key],
        result,
      );
  } else {
    if (actual !== expected) {
      result.textMismatches++;
      result.passed = false;
    }
    result.comparisons++;
  }
}

/**
 * Real engine comparison through the public API, independent of SVG pixels and
 * wall-clock scheduling: the same plan on the compiled JavaScript engine and on the
 * Wasm kernel, every frame in three orders, every value each engine hands to a renderer.
 */
export async function verifyScore(
  plan: CompiledPlan,
  runtime: WasmRuntime,
  frames: number,
  fps: number,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
): Promise<VerificationResult> {
  const ids = plan.authored.map((track) => track.id);
  let js: CompiledPlayer | undefined;
  let wasm: CompiledPlayer | undefined;
  const result: VerificationResult = {
    comparisons: 0,
    samples: 0,
    maxError: 0,
    maxScaledError: 0,
    textMismatches: 0,
    passed: true,
  };
  // Even/odd permutation visits every frame exactly once, including non-720 test corpora.
  const shuffled = Array.from({ length: frames }, (_, index) => index).sort(
    (a, b) => (a % 2) - (b % 2) || b - a,
  );
  try {
    signal.throwIfAborted();
    js = createCompiledPlayer(plan, { engine: 'js' });
    // 'wasm' rather than 'auto': a kernel that cannot run the plan is an error here, not a fallback.
    wasm = createCompiledPlayer(plan, { engine: 'wasm', runtime });
    for (let order = 0; order < 3; order++) {
      for (let index = 0; index < frames; index++) {
        signal.throwIfAborted();
        const frame = order === 0 ? index : order === 1 ? frames - 1 - index : shuffled[index];
        const ms = (frame * 1000) / fps;
        js.sampleAt(ms);
        wasm.sampleAt(ms);
        for (const id of ids) compare(wasm.get(id), js.get(id), result);
        result.samples++;
        if (result.samples % 48 === 0) {
          onProgress(result.samples / (frames * 3));
          await yieldTask(signal);
        }
      }
    }
    onProgress(1);
    return result;
  } finally {
    js?.dispose();
    wasm?.dispose();
  }
}
