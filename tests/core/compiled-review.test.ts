import { expect, test, vi } from 'vitest';
import { Track, spring, type EasingInput } from '@dhaakon/motion';
import { compileTracks, createCompiledPlayer, MotionWasmError, type CompiledPlayer } from '@dhaakon/motion/compiled';
// Internal surface: not exported from the public entry, used here to test the boundary itself.
import {
  createJsEvaluator, createWasmEvaluator, createWasmRuntime, easingTable, encodeNumericPlan, numericPlanOf,
  validateNumericPlan, type NumericPlan, type WasmKernel,
} from '../../src/backends/internal';

// Hand-built plans are deliberately mutable and loosely typed here: these tests break them.
interface LooseTrack {
  id: string; delay?: number; times: number[]; values: number[][]; easings: unknown[];
  repeat: number; repeatDelay: number; direction: string;
}
interface LoosePlan { version: number; tracks: LooseTrack[]; }
function loosePlan(): LoosePlan {
  return { version: 2, tracks: [{
    id: 'x', delay: 0, times: [0, 100], values: [[0], [100]],
    easings: [{ kind: 'linear', args: [] }], repeat: 0, repeatDelay: 0, direction: 'normal',
  }] };
}
const asPlan = (plan: LoosePlan) => plan as unknown as NumericPlan;
const numericPlan = (): NumericPlan => asPlan(loosePlan());

/** A kernel double for wrapper control flow only. It is not evidence of Wasm behaviour. */
function fakeKernel(overrides: Partial<WasmKernel> = {}): WasmKernel {
  let next = 0;
  return {
    memory: new WebAssembly.Memory({ initial: 1 }),
    abi_version: () => 2, ir_version: () => 2, binary_version: () => 2, easing_kinds: () => easingTable,
    create: () => ++next, sample() {}, values_ptr: () => 8, values_len: () => 1, free() {}, ...overrides,
  };
}

test('host-only easing disposal prevents subsequent publication and value resurrection', () => {
  let player: CompiledPlayer;
  const target = vi.fn();
  const plan = compileTracks([{ id: 'x', keyframes: [{ at: 0, value: 0 }, { at: 100, value: 100 }], easing(t) { player.dispose(); return t; } }]);
  player = createCompiledPlayer(plan, { targets: { x: target } });
  expect(player.engine).toBe('host');
  player.sampleAt(50);
  expect(target).not.toHaveBeenCalled();
  expect(player.get('x')).toBeUndefined();
});

test('numeric validation rejects sparse channel arrays instead of producing NaN', () => {
  const plan = loosePlan();
  plan.tracks[0].values = [new Array<number>(1), [100]];
  expect(() => validateNumericPlan(asPlan(plan))).toThrow();
});

test('numeric validation rejects sparse segment-easing arrays before execution', () => {
  const plan = loosePlan();
  plan.tracks[0].easings = new Array(1);
  expect(() => validateNumericPlan(asPlan(plan))).toThrow();
});

test('numeric validation rejects other IR versions, missing delay, and ids that share UTF-8 bytes', () => {
  expect(() => validateNumericPlan(asPlan({ ...loosePlan(), version: 1 }))).toThrow('version');
  const noDelay = loosePlan();
  delete noDelay.tracks[0].delay;
  expect(() => validateNumericPlan(asPlan(noDelay))).toThrow('delay');
  const twins = loosePlan();
  twins.tracks = [{ ...twins.tracks[0], id: 'a\ud800' }, { ...twins.tracks[0], id: 'a\ud801' }];
  expect(() => validateNumericPlan(asPlan(twins))).toThrow('duplicate id');
});

test('a hand-built plan is validated at every consumer; a compiled plan is validated once, when built', () => {
  const loose = loosePlan();
  loose.tracks[0].times = [100, 0];
  const broken = asPlan(loose);
  expect(() => createJsEvaluator(broken)).toThrow('times');
  expect(() => encodeNumericPlan(broken)).toThrow('times');
  const runtime = createWasmRuntime(fakeKernel());
  expect(() => createWasmEvaluator(runtime, broken)).toThrow('times');
  // A plan from compileTracks is deeply frozen, so the check made while building it still holds.
  const ir = numericPlanOf(compileTracks([{ id: 'x', easing: 'linear', keyframes: [{ at: 0, value: 0 }, { at: 100, value: 1 }] }]));
  for (const part of [ir, ir.tracks, ir.tracks[0], ir.tracks[0].times, ir.tracks[0].values, ir.tracks[0].values[0], ir.tracks[0].easings, ir.tracks[0].easings[0], ir.tracks[0].easings[0].args])
    expect(Object.isFrozen(part)).toBe(true);
  expect(validateNumericPlan(ir)).toBe(1);
  runtime.dispose();
});

test('every plan the compiler marks trusted passes the full validator: skipping it loses nothing', () => {
  const easings: EasingInput[] = [
    'linear', 'easeInOutQuart', 'easeOutBack', 'dhaakon', ['cubicBezier', 0, -100, 1, 100], ['spring', {}],
    ['spring', { stiffness: 1e-6, damping: 1e6, mass: 1e6 }], ['steps', 1], ['steps', 1e6, 'start'],
  ];
  const values = [
    [0, 1e100], ['-0.5px', '12.25px'], ['#000', '#ffffff80'], ['rgb(1, 2, 3)', 'rgba(4, 5, 6, 0.5)'],
    [{ a: [1, 2, 3], b: { c: '4%', d: '#abc' } }, { a: [-1, -2, -3], b: { c: '8%', d: '#def' } }],
    [Array.from({ length: 64 }, (_, i) => i), Array.from({ length: 64 }, (_, i) => -i)],
  ];
  const inputs = easings.flatMap((easing, e) => values.map(([from, to], v) => ({
    id: `ünï-${e}-${v}-${'x'.repeat(e * 20)}`,
    easing,
    delay: e % 2 ? '3f' : 0,
    repeat: [0, 1, 1_000_000, Infinity][v % 4],
    repeatDelay: v % 3 ? 0 : 1e12,
    direction: (['normal', 'reverse', 'alternate', 'alternate-reverse'] as const)[(e + v) % 4],
    keyframes: [{ at: 1e12, value: to }, { at: -0, value: from }, { at: '00:00:01:00', value: from }, { at: '00:00:01:00', value: to }],
  })));
  const plan = compileTracks(inputs, { requirePortable: true });
  const ir = numericPlanOf(plan);
  expect(ir.tracks).toHaveLength(inputs.length);
  expect(validateNumericPlan(ir)).toBe(easings.length * (1 + 1 + 4 + 4 + 8 + 64));
  // The same holds for the single-key, zero-duration and empty edge cases.
  for (const edge of [[], [{ id: 'one', keyframes: [{ at: 5, value: 1 }] }], [{ id: 'zero', keyframes: [{ at: 0, value: 1 }, { at: 0, value: 2 }] }]])
    expect(() => validateNumericPlan(numericPlanOf(compileTracks(edge, { requirePortable: true })))).not.toThrow();
});

test('authored repeat -1 cannot impersonate the private infinite-repeat sentinel', () => {
  expect(() => compileTracks([{ id: 'x', repeat: -1, keyframes: [{ at: 0, value: 0 }, { at: 100, value: 100 }] }])).toThrow(/repeat/i);
});

test.each([
  ['steps', 4, 'invalid'], ['steps', 4, 'start', 'extra'], ['spring', {}, 'extra'],
])('compiler does not silently normalize malformed %s descriptors', (...descriptor) => {
  expect(() => compileTracks([{ id: 'x', keyframes: [{ at: 0, value: 0 }, { at: 100, value: 100 }], easing: descriptor as EasingInput }])).toThrow();
});

test('tagged spring easing compilation retains the function actually authored', () => {
  const options = { stiffness: 170, damping: 26, mass: 1 };
  const easing = spring(options);
  options.stiffness = 10;
  const input = { id: 'x', easing, keyframes: [{ at: 0, value: 0 }, { at: 100, value: 100 }] };
  const player = createCompiledPlayer(compileTracks([input]));
  const reference = new Track({ ...input, apply() {} });
  player.sampleAt(25);
  expect(player.get('x')).toBe(reference.valueAt(25));
  player.dispose();
});

test('sparse-array snapshots retain authored length and holes on the host path', () => {
  const value = new Array<number>(3);
  value[0] = 1;
  const player = createCompiledPlayer(compileTracks([{ id: 'x', keyframes: [{ at: 0, value }] }]));
  player.sampleAt(0);
  const snapshot = player.get('x') as number[];
  expect(snapshot.length).toBe(3);
  expect(1 in snapshot).toBe(false);
  expect(2 in snapshot).toBe(false);
  player.dispose();
});

test('array metadata does not become an interpolated numeric channel', () => {
  const from = Object.assign([0], { label: 10 });
  const to = Object.assign([100], { label: 20 });
  const input = { id: 'x', easing: 'linear', keyframes: [{ at: 0, value: from }, { at: 100, value: to }] };
  const player = createCompiledPlayer(compileTracks([input]));
  const reference = new Track({ ...input, apply() {} });
  player.sampleAt(50);
  expect(player.get('x')).toEqual(reference.valueAt(50));
  expect(Object.hasOwn(player.get('x') as object, 'label')).toBe(false);
  player.dispose();
});

test('the kernel receives bytes built from validated data, never a caller hook', () => {
  let submitted: Uint8Array | undefined;
  const runtime = createWasmRuntime(fakeKernel({ create(bytes) { submitted = bytes; return 1; } }));
  const substitute = vi.fn(() => ({ version: 2, tracks: [] }));
  const plan = Object.assign(numericPlan(), { toJSON: substitute });
  // Rejecting the extra field is the defensive outcome; encoding canonical data would also be valid.
  try { createWasmEvaluator(runtime, plan); } catch { /* A defensive rejection is valid. */ }
  expect(substitute).not.toHaveBeenCalled();
  if (submitted) expect(submitted).toEqual(encodeNumericPlan(numericPlan()));
  runtime.dispose();
});

test('binary descriptors are DHM2: versioned header, delay, and one easing table', () => {
  const plan = loosePlan();
  plan.tracks[0].delay = 12.5;
  const bytes = encodeNumericPlan(asPlan(plan));
  const view = new DataView(bytes.buffer);
  expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('DHM2');
  expect(view.getUint32(4, true)).toBe(2);
  expect(view.getUint32(8, true)).toBe(1);
  // idLength, id, width, keyCount, repeat, then delay and repeatDelay.
  expect(view.getFloat64(12 + 4 + 1 + 4 + 4 + 4, true)).toBe(12.5);
  expect(bytes.length).toBe(12 + 4 + 1 + 4 + 4 + 4 + 8 + 8 + 1 + 16 + 16 + 2);
  expect(easingTable).toBe(
    'linear:0,easeInQuad:0,easeOutQuad:0,easeInOutQuad:0,easeInCubic:0,easeOutCubic:0,easeInOutCubic:0,easeInQuart:0,easeOutQuart:0,easeInOutQuart:0,easeOutBack:0,cubicBezier:4,spring:3,steps:2',
  );
});

test.each([
  ['ABI version', { abi_version: () => 1 }],
  ['IR version', { ir_version: () => 1 }],
  ['binary version', { binary_version: () => 3 }],
  ['easing table', { easing_kinds: () => 'linear:0' }],
] as const)('a kernel with a different %s is refused before any plan is created', (_label, override) => {
  const create = vi.fn(() => 1);
  let thrown: unknown;
  try { createWasmRuntime(fakeKernel({ ...override, create })); } catch (error) { thrown = error; }
  expect(thrown).toBeInstanceOf(MotionWasmError);
  expect((thrown as MotionWasmError).code).toBe('ABI_MISMATCH');
  expect(create).not.toHaveBeenCalled();
});

test('kernel failures surface as MotionWasmError: coded strings, traps and anything else', () => {
  const codes: string[] = [];
  for (const failure of ['RESOURCE_LIMIT: budget', new WebAssembly.RuntimeError('unreachable'), 'gibberish', new Error('odd')]) {
    const runtime = createWasmRuntime(fakeKernel({ create() { throw failure; } }));
    try { createWasmEvaluator(runtime, numericPlan()); } catch (error) {
      expect(error).toBeInstanceOf(MotionWasmError);
      expect((error as MotionWasmError).cause).toBe(failure);
      codes.push((error as MotionWasmError).code);
    }
    runtime.dispose();
  }
  expect(codes).toEqual(['RESOURCE_LIMIT', 'TRAP', 'UNKNOWN', 'UNKNOWN']);
});

test("engine 'auto' falls back to compiled JavaScript with a diagnostic; engine 'wasm' throws", () => {
  const plan = compileTracks([{ id: 'x', easing: 'linear', keyframes: [{ at: 0, value: 0 }, { at: 100, value: 100 }] }]);
  const runtime = createWasmRuntime(fakeKernel({ create() { throw 'RESOURCE_LIMIT: Wasm instance retained-plan budget exceeded'; } }));
  const player = createCompiledPlayer(plan, { runtime });
  expect(player.engine).toBe('js');
  expect(player.diagnostics).toEqual([{ id: '*', reason: expect.stringMatching(/RESOURCE_LIMIT.*compiled JavaScript selected/) }]);
  player.sampleAt(50);
  expect(player.get('x')).toBe(50);
  let thrown: unknown;
  try { createCompiledPlayer(plan, { engine: 'wasm', runtime }); } catch (error) { thrown = error; }
  expect(thrown).toBeInstanceOf(MotionWasmError);
  expect((thrown as MotionWasmError).code).toBe('RESOURCE_LIMIT');
  // A supplied runtime that a host-only plan cannot use is reported too.
  const hostOnly = compileTracks([{ id: 'x', easing: (t) => t, keyframes: [{ at: 0, value: 0 }, { at: 100, value: 100 }] }]);
  const host = createCompiledPlayer(hostOnly, { runtime });
  expect(host.engine).toBe('host');
  expect(host.diagnostics.map((item) => item.id)).toEqual(['x', '*']);
  for (const item of [player, host]) item.dispose();
  runtime.dispose();
});

test('Wasm output pointers must be finite, aligned and in bounds before a view is built', () => {
  for (const pointer of [NaN, -8, 4, 65536]) {
    const freed: number[] = [];
    const runtime = createWasmRuntime(fakeKernel({ values_ptr: () => pointer, free(handle) { freed.push(handle); } }));
    let thrown: unknown;
    try { createWasmEvaluator(runtime, numericPlan()); } catch (error) { thrown = error; }
    expect((thrown as MotionWasmError).code).toBe('INVALID_OUTPUT');
    // The handle the kernel issued is released rather than leaked.
    expect(freed).toEqual([1]);
    runtime.dispose();
  }
});

test('a view is rebuilt after memory growth and one boundary call is made per sample', () => {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const sample = vi.fn((_handle: number, ms: number) => { new Float64Array(memory.buffer)[1] = ms; });
  const pointer = vi.fn(() => 8);
  const runtime = createWasmRuntime(fakeKernel({ memory, sample, values_ptr: pointer }));
  const evaluator = createWasmEvaluator(runtime, numericPlan());
  const first = evaluator.sample(2);
  expect(first[0]).toBe(2);
  expect(evaluator.sample(3) === first).toBe(true);
  memory.grow(1);
  expect(first.length).toBe(0);
  const second = evaluator.sample(4);
  // (Compared by identity: a detached view cannot be inspected.)
  expect(second === first).toBe(false);
  expect(second[0]).toBe(4);
  expect(sample).toHaveBeenCalledTimes(3);
  expect(pointer).toHaveBeenCalledTimes(1);
  expect(Array.from(evaluator.contentTimes)).toEqual([4]);
  runtime.dispose();
});

test('runtime cleanup attempts every independent handle even if one free traps', () => {
  const freed: number[] = [];
  const runtime = createWasmRuntime(fakeKernel({ free(handle) { freed.push(handle); if (handle === 1) throw new Error('free trap'); } }));
  createWasmEvaluator(runtime, numericPlan());
  const second = createWasmEvaluator(runtime, numericPlan());
  expect(() => runtime.dispose()).toThrow();
  expect(freed).toEqual([1, 2]);
  expect(runtime.disposed).toBe(true);
  expect(() => second.sample(5)).toThrow('disposed');
  expect(() => createWasmEvaluator(runtime, numericPlan())).toThrow('disposed');
  runtime.dispose();
});
