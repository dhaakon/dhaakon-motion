import { expect, test, vi } from 'vitest';
import { compileTracks, type WasmRuntime } from '@dhaakon/motion/compiled';
import {
  NUMERIC_BINARY_VERSION,
  NUMERIC_IR_VERSION,
  WASM_ABI_VERSION,
  createWasmRuntime,
  easingTable,
  type WasmKernel,
} from '../../src/backends/internal';
import { verifyScore } from '../../docs/src/labs/rust/verification';

const numeric = compileTracks([
  {
    id: 'value',
    easing: 'linear',
    keyframes: [
      { at: 0, value: 0 },
      { at: 1000, value: 100 },
    ],
  },
]);
const length = compileTracks([
  {
    id: 'width',
    easing: 'linear',
    keyframes: [
      { at: 0, value: '0px' },
      { at: 1000, value: '100px' },
    ],
  },
]);

// Instrumentation for verification control flow only, not Wasm conformance evidence:
// a kernel double that answers the one linear 0→100 channel, optionally altered.
function instrumentedRuntime(change = (value: number) => value) {
  const times: number[] = [];
  const memory = new WebAssembly.Memory({ initial: 1 });
  const create = vi.fn(() => 1);
  const free = vi.fn();
  const kernel: WasmKernel = {
    memory,
    abi_version: () => WASM_ABI_VERSION,
    ir_version: () => NUMERIC_IR_VERSION,
    binary_version: () => NUMERIC_BINARY_VERSION,
    easing_kinds: () => easingTable,
    create,
    sample(_handle, ms) {
      times.push(ms);
      new Float64Array(memory.buffer)[1] = change(Math.min(100, Math.max(0, ms / 10)));
    },
    values_ptr: () => 8,
    values_len: () => 1,
    free,
  };
  const runtime: WasmRuntime = createWasmRuntime(kernel);
  return { runtime, times, create, free };
}

test('verification traverses every frame three ways and reports the exact comparison count', async () => {
  const { runtime, times, free } = instrumentedRuntime();
  const progress = vi.fn();
  const result = await verifyScore(numeric, runtime, 5, 60, new AbortController().signal, progress);
  expect(result).toEqual({
    comparisons: 15,
    samples: 15,
    maxError: 0,
    maxScaledError: 0,
    textMismatches: 0,
    passed: true,
  });
  expect(times.slice(0, 5)).toEqual([0, 1, 2, 3, 4].map((frame) => (frame * 1000) / 60));
  expect(times.slice(5, 10)).toEqual([...times.slice(0, 5)].reverse());
  expect([...times.slice(10)].sort((a, b) => a - b)).toEqual(times.slice(0, 5));
  expect(free).toHaveBeenCalledTimes(1);
  expect(runtime.disposed).toBe(false);
  expect(progress).toHaveBeenLastCalledWith(1);
});

test('verification reports numeric mismatches instead of labeling the run a match', async () => {
  const { runtime, free } = instrumentedRuntime((value) => value + 0.1);
  const result = await verifyScore(numeric, runtime, 5, 60, new AbortController().signal, () => {});
  expect(result.passed).toBe(false);
  expect(result.maxError).toBeCloseTo(0.1);
  expect(result.textMismatches).toBe(0);
  expect(free).toHaveBeenCalledTimes(1);
});

test('a string that differs in its last printed digit is a mismatch, not a tolerated error', async () => {
  // 1e-5 px is far inside the numeric tolerance, but a renderer reads the text.
  const { runtime, free } = instrumentedRuntime((value) => value + 0.00001);
  const result = await verifyScore(length, runtime, 5, 60, new AbortController().signal, () => {});
  expect(result.passed).toBe(false);
  expect(result.textMismatches).toBeGreaterThan(0);
  expect(result.maxError).toBe(0);
  expect(free).toHaveBeenCalledTimes(1);
});

test('verification rejects nonfinite output and frees its plan', async () => {
  const { runtime, free } = instrumentedRuntime(() => NaN);
  await expect(
    verifyScore(numeric, runtime, 5, 60, new AbortController().signal, () => {}),
  ).rejects.toThrow(/nonfinite/);
  expect(free).toHaveBeenCalledTimes(1);
});

test('aborting before acquisition does not create a kernel plan', async () => {
  const { runtime, create } = instrumentedRuntime();
  const controller = new AbortController();
  controller.abort();
  await expect(verifyScore(numeric, runtime, 5, 60, controller.signal, () => {})).rejects.toThrow();
  expect(create).not.toHaveBeenCalled();
});

test('aborting in a yielded traversal stops sampling and releases the owned plan', async () => {
  const { runtime, times, free } = instrumentedRuntime();
  const controller = new AbortController();
  await expect(
    verifyScore(numeric, runtime, 60, 60, controller.signal, () => controller.abort()),
  ).rejects.toThrow();
  expect(times).toHaveLength(48);
  expect(free).toHaveBeenCalledTimes(1);
  expect(runtime.disposed).toBe(false);
});

test('a kernel that cannot run the plan is an error here, never a silent JavaScript fallback', async () => {
  const { runtime } = instrumentedRuntime();
  runtime.dispose();
  await expect(
    verifyScore(numeric, runtime, 5, 60, new AbortController().signal, () => {}),
  ).rejects.toThrow(/disposed/);
});
