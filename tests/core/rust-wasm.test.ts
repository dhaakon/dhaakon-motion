// The real Rust kernel, loaded from the committed `wasm/` artifact. This file is part of
// `npm test`, so `npm run check` (and with it `prepublishOnly`) cannot pass with a kernel
// that disagrees with the JavaScript engines. It needs Node only, not a Rust toolchain.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  Easing,
  Track,
  frameRate,
  frameToMs,
  type EasingInput,
  type MotionValueShape,
} from '@dhaakon/motion';
import {
  MotionWasmError,
  compileTracks,
  createCompiledPlayer,
  loadWasmRuntime,
  type CompiledTrackInput,
  type WasmRuntime,
} from '@dhaakon/motion/compiled';
import {
  NUMERIC_BINARY_VERSION,
  NUMERIC_IR_VERSION,
  WASM_ABI_VERSION,
  createJsEvaluator,
  createWasmEvaluator,
  createWasmRuntime,
  easingTable,
  encodeNumericPlan,
  numericPlanOf,
  toWasmError,
  type WasmKernel,
} from '../../src/backends/internal';
import { loadMotionWasm } from '../../wasm/node.js';
import { createBatchTracks } from '../../docs/src/labs/rust/batch';
import { createScoreInputs, SCORE_FPS, SCORE_FRAMES } from '../../docs/src/labs/rust/score';
import { verifyScore } from '../../docs/src/labs/rust/verification';

let kernel: WasmKernel;
let runtime: WasmRuntime;
beforeAll(async () => {
  kernel = await loadMotionWasm();
  runtime = createWasmRuntime(kernel);
});
afterAll(() => runtime.dispose());

const kf = [
  { at: 0, value: 0 },
  { at: 1000, value: 100 },
];
const bits = (values: Float64Array) =>
  Array.from(
    new BigUint64Array(
      values.buffer.slice(values.byteOffset, values.byteOffset + values.byteLength),
    ),
  );

/** Exact structural equality: the same bits in every number, the same text in every string. */
function identical(a: unknown, b: unknown): boolean {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object')
    return Object.is(a, b);
  const keys = Object.keys(a);
  return (
    Array.isArray(a) === Array.isArray(b) &&
    keys.length === Object.keys(b).length &&
    keys.every((key) =>
      identical((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

/** Sample one plan on compiled JavaScript and on the kernel; `check` sees both raw outputs. */
function compareEvaluators(
  inputs: CompiledTrackInput[],
  times: number[],
  check: (wasm: Float64Array, js: Float64Array, ms: number) => void,
) {
  const ir = numericPlanOf(compileTracks(inputs, { requirePortable: true }));
  const js = createJsEvaluator(ir);
  const wasm = createWasmEvaluator(runtime, ir);
  try {
    for (const ms of times) check(wasm.sample(ms), js.sample(ms), ms);
  } finally {
    js.dispose();
    wasm.dispose();
  }
}

// Linear, the polynomial built-ins and steps use only correctly rounded operations, written
// in the same order in src/easing.ts, src/backends/numeric.ts and crates/motion-core.
const EXACT: EasingInput[] = [
  'linear',
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInQuart',
  'easeOutQuart',
  'easeInOutQuart',
  'easeOutBack',
  ['steps', 5],
  ['steps', 7, 'start'],
  ['steps', 1],
  'dhaakon',
  ['cubicBezier', 0.2, -0.1, 0.6, 1.2],
  ['cubicBezier', 0.42, 0, 0.58, 1],
  ['cubicBezier', 0, 0, 1, 1],
];
// A spring calls exp/sin/cos, which are not correctly rounded, so it is compared with a tolerance.
const TOLERANT: EasingInput[] = [
  ['spring', {}],
  ['spring', { stiffness: 180, damping: 14, mass: 1 }],
  ['spring', { stiffness: 100, damping: 20, mass: 1 }],
  ['spring', { stiffness: 100, damping: 60, mass: 1 }],
  ['spring', { stiffness: 40, damping: 0, mass: 1 }],
];
const directions = ['normal', 'reverse', 'alternate', 'alternate-reverse'] as const;
const grid = [
  -10,
  0,
  0.05,
  137,
  400,
  400.0000001,
  999.9,
  1000,
  1025,
  2050,
  4100,
  8100,
  ...Array.from({ length: 400 }, (_, i) => (i * 137.03) % 8999),
];

describe('the committed kernel belongs to this package', () => {
  test('it reports the ABI, IR and binary versions and the easing table this wrapper speaks', () => {
    expect(kernel.abi_version()).toBe(WASM_ABI_VERSION);
    expect(kernel.ir_version()).toBe(NUMERIC_IR_VERSION);
    expect(kernel.binary_version()).toBe(NUMERIC_BINARY_VERSION);
    expect(kernel.easing_kinds()).toBe(easingTable);
    const manifest = JSON.parse(
      readFileSync(new URL('../../wasm/manifest.json', import.meta.url), 'utf8'),
    );
    expect([manifest.abiVersion, manifest.irVersion, manifest.binaryVersion]).toEqual([
      WASM_ABI_VERSION,
      NUMERIC_IR_VERSION,
      NUMERIC_BINARY_VERSION,
    ]);
  });

  test('the binary embeds no path from the machine that built it', () => {
    const text = readFileSync(new URL('../../wasm/motion_wasm_bg.wasm', import.meta.url)).toString(
      'latin1',
    );
    for (const needle of ['/home/', '/Users/', '/root/', ':\\Users\\'])
      expect(text.includes(needle)).toBe(false);
  });

  test('the public loader resolves the same kernel and returns a working runtime', async () => {
    const loaded = await loadWasmRuntime();
    try {
      const plan = compileTracks([{ id: 'x', easing: 'easeInOutCubic', keyframes: kf }]);
      const player = createCompiledPlayer(plan, { runtime: loaded });
      expect(player.engine).toBe('wasm');
      expect(player.diagnostics).toEqual([]);
      const reference = createCompiledPlayer(plan, { engine: 'js' });
      for (const ms of [0, 1, 333, 500, 999, 1000]) {
        player.sampleAt(ms);
        reference.sampleAt(ms);
        expect(player.get('x')).toBe(reference.get('x'));
      }
      // Later loads, with or without a source, share the one instance per realm.
      expect(
        await loadMotionWasm(
          readFileSync(new URL('../../wasm/motion_wasm_bg.wasm', import.meta.url)),
        ),
      ).toBe(kernel);
    } finally {
      loaded.dispose();
    }
    expect(loaded.disposed).toBe(true);
    expect(() =>
      createCompiledPlayer(compileTracks([{ id: 'x', keyframes: kf }]), {
        engine: 'wasm',
        runtime: loaded,
      }),
    ).toThrow('disposed');
  });
});

describe('kernel output against compiled JavaScript', () => {
  test('linear, polynomial and steps easings are bit-identical in every direction and repeat mode', () => {
    let compared = 0;
    for (const repeat of [0, 3, Infinity]) {
      const inputs = EXACT.flatMap((easing, e) =>
        directions.map((direction, d): CompiledTrackInput => ({
          id: `${e}-${d}`,
          easing,
          direction,
          repeat,
          repeatDelay: 25,
          delay: d * 40,
          keyframes: [
            { at: 0, value: [-3.25, 0.1] },
            { at: 400, value: [977.5, 0.7] },
            { at: 400, value: [12, 1e-9] },
            { at: 1000, value: [0.5, -1e9] },
          ],
        })),
      );
      compareEvaluators(inputs, grid, (wasm, js, ms) => {
        expect(bits(wasm), `repeat ${repeat} @ ${ms}`).toEqual(bits(js));
        compared += js.length;
      });
    }
    expect(compared).toBe(3 * EXACT.length * 4 * 2 * grid.length);
  });

  test('Bezier and spring easings agree within 1e-12 relative', () => {
    let worst = 0;
    const inputs = TOLERANT.flatMap((easing, e) =>
      directions.map((direction, d): CompiledTrackInput => ({
        id: `${e}-${d}`,
        easing,
        direction,
        repeat: d === 3 ? Infinity : 2,
        repeatDelay: 25,
        keyframes: [
          { at: 0, value: -3.25 },
          { at: 400, value: 977.5 },
          { at: 1000, value: 0.5 },
        ],
      })),
    );
    compareEvaluators(inputs, grid, (wasm, js) => {
      for (let i = 0; i < js.length; i++)
        worst = Math.max(worst, Math.abs(wasm[i] - js[i]) / Math.max(1, Math.abs(js[i])));
    });
    expect(worst).toBeLessThanOrEqual(1e-12);
  });

  test('frame-aligned lap boundaries: Track, compiled JavaScript and the kernel give the same bits', () => {
    let samples = 0;
    const differences: unknown[] = [];
    for (const rate of [24, 30, 60, '29.97', '23.976'] as const) {
      const resolved = frameRate(rate);
      for (const frames of [1, 5, 12, 20]) {
        for (const repeat of [Infinity, 1000]) {
          for (const direction of ['normal', 'reverse', 'alternate'] as const) {
            const input: CompiledTrackInput = {
              id: 'loop',
              frameRate: rate,
              repeat,
              direction,
              easing: 'linear',
              keyframes: [
                { at: '0f', value: 0 },
                { at: `${frames}f`, value: 100 },
              ],
            };
            let expected: MotionValueShape = NaN;
            const track = new Track({
              ...input,
              apply(value) {
                expected = value;
              },
            });
            const plan = compileTracks([input], { requirePortable: true });
            const js = createCompiledPlayer(plan, { engine: 'js' });
            const wasm = createCompiledPlayer(plan, { engine: 'wasm', runtime });
            for (let lap = 0; lap <= 120; lap++) {
              for (const offset of [0, 1]) {
                const ms = frameToMs(lap * frames + offset, resolved);
                track.sampleAt(ms);
                js.sampleAt(ms);
                wasm.sampleAt(ms);
                const [fromJs, fromWasm] = [js.get('loop'), wasm.get('loop')];
                if (!Object.is(fromJs, expected) || !Object.is(fromWasm, expected))
                  differences.push({
                    rate,
                    frames,
                    repeat,
                    direction,
                    lap,
                    offset,
                    track: expected,
                    js: fromJs,
                    wasm: fromWasm,
                  });
                // A normal loop sampled on its boundary frame is at its start, never its end.
                if (
                  offset === 0 &&
                  direction === 'normal' &&
                  lap > 0 &&
                  !((fromWasm as number) < 1e-9)
                )
                  differences.push({ rate, frames, repeat, lap, atEndOnBoundary: fromWasm });
                samples++;
              }
            }
            js.dispose();
            wasm.dispose();
          }
        }
      }
    }
    expect(differences.slice(0, 5)).toEqual([]);
    expect(samples).toBe(5 * 4 * 2 * 3 * 121 * 2);
  });

  test('the kernel folds laps with the engine rule, not a remainder', () => {
    // 30 fps, 20-frame loop, frame 260: a remainder puts this at the end of lap 12.
    compareEvaluators(
      [
        {
          id: 'x',
          repeat: Infinity,
          easing: 'linear',
          keyframes: [
            { at: 0, value: 0 },
            { at: (20 * 1000) / 30, value: 100 },
          ],
        },
      ],
      [(260 * 1000) / 30],
      (wasm, js) => {
        expect(wasm[0]).toBeLessThan(1e-9);
        expect(wasm[0]).toBe(js[0]);
      },
    );
  });

  test('delay, zero-length and sub-millisecond tracks stay finite and identical', () => {
    compareEvaluators(
      [
        {
          id: 'delayed',
          delay: 250,
          repeat: 2,
          repeatDelay: 40,
          direction: 'alternate-reverse',
          easing: 'easeOutQuart',
          keyframes: kf,
        },
        {
          id: 'zero',
          repeat: Infinity,
          easing: 'linear',
          keyframes: [
            { at: 0, value: 5 },
            { at: 0, value: 7 },
          ],
        },
        {
          id: 'tiny',
          repeat: Infinity,
          direction: 'alternate',
          easing: 'linear',
          keyframes: [
            { at: 0, value: 0 },
            { at: 0.1, value: 100 },
          ],
        },
        {
          id: 'single',
          repeat: Infinity,
          direction: 'reverse',
          repeatDelay: 20,
          keyframes: [{ at: 100, value: 42 }],
        },
      ],
      [...grid, 1e9, 1e15, -1e15],
      (wasm, js) => {
        expect(Array.from(wasm).every(Number.isFinite)).toBe(true);
        expect(bits(wasm)).toEqual(bits(js));
      },
    );
  });
});

describe('materialized strings', () => {
  const exactNames = EXACT.filter((easing): easing is string => typeof easing === 'string');
  test('the cases that used to differ in the fifth decimal are now one string in all three engines', () => {
    for (const [easing, to, ms, expected] of [
      ['easeInCubic', '3px', 150, '0.01013px'],
      ['easeInQuart', '100px', 450, '4.10063px'],
      ['easeInQuart', '100px', 950, '81.45062px'],
    ] as const) {
      const input: CompiledTrackInput = {
        id: 'w',
        easing,
        keyframes: [
          { at: 0, value: '0px' },
          { at: 1000, value: to },
        ],
      };
      const plan = compileTracks([input], { requirePortable: true });
      const js = createCompiledPlayer(plan, { engine: 'js' });
      const wasm = createCompiledPlayer(plan, { engine: 'wasm', runtime });
      const track = new Track({ ...input, apply() {} });
      js.sampleAt(ms);
      wasm.sampleAt(ms);
      track.sampleAt(ms);
      expect([track.value, js.get('w'), wasm.get('w')]).toEqual([expected, expected, expected]);
      js.dispose();
      wasm.dispose();
    }
  });

  test('lengths and colours are identical strings across Track, compiled JavaScript and the kernel', () => {
    let strings = 0;
    const inputs = exactNames.map((easing): CompiledTrackInput => ({
      id: easing,
      easing,
      keyframes: [
        {
          at: 0,
          value: {
            length: '0px',
            percent: '-12.5%',
            bare: '1',
            color: '#000000',
            glass: '#10203040',
          },
        },
        {
          at: 1000,
          value: {
            length: '3px',
            percent: '87.5%',
            bare: '1000',
            color: 'rgb(255, 255, 255)',
            glass: 'rgba(250, 90, 31, 0.9)',
          },
        },
      ],
    }));
    const plan = compileTracks(inputs, { requirePortable: true });
    const js = createCompiledPlayer(plan, { engine: 'js' });
    const wasm = createCompiledPlayer(plan, { engine: 'wasm', runtime });
    const seen: Record<string, MotionValueShape> = {};
    const tracks = inputs.map(
      (input) =>
        new Track({
          ...input,
          apply(value) {
            seen[input.id] = value;
          },
        }),
    );
    const differences: unknown[] = [];
    for (let ms = 0; ms <= 1000; ms++) {
      js.sampleAt(ms);
      wasm.sampleAt(ms);
      for (const track of tracks) track.sampleAt(ms);
      for (const { id } of inputs) {
        if (!identical(js.get(id), seen[id]) || !identical(wasm.get(id), seen[id]))
          differences.push({ id, ms, track: seen[id], js: js.get(id), wasm: wasm.get(id) });
        strings += 5;
      }
    }
    expect(differences.slice(0, 5)).toEqual([]);
    expect(strings).toBe(1001 * exactNames.length * 5);
    js.dispose();
    wasm.dispose();
  });

  test('default-easing strings agree on a fixed grid (numbers are compared with tolerance above)', () => {
    const input: CompiledTrackInput = {
      id: 'd',
      keyframes: [
        { at: 0, value: { w: '0px', c: '#102030' } },
        { at: 1000, value: { w: '640px', c: '#ff5a1f' } },
      ],
    };
    expect(Easing.dhaakon).toBeTypeOf('function');
    const plan = compileTracks([input], { requirePortable: true });
    const js = createCompiledPlayer(plan, { engine: 'js' });
    const wasm = createCompiledPlayer(plan, { engine: 'wasm', runtime });
    const differences: unknown[] = [];
    for (let ms = 0; ms <= 1000; ms += 0.5) {
      js.sampleAt(ms);
      wasm.sampleAt(ms);
      const [fromJs, fromWasm] = [
        js.get('d') as { w: string; c: string },
        wasm.get('d') as { w: string; c: string },
      ];
      if (fromJs.w !== fromWasm.w || fromJs.c !== fromWasm.c)
        differences.push({ ms, js: fromJs, wasm: fromWasm });
    }
    expect(differences.slice(0, 5)).toEqual([]);
    js.dispose();
    wasm.dispose();
  });
});

describe('the boundary', () => {
  test('views survive real memory growth and a plan created in between', () => {
    const plan = compileTracks([{ id: 'x', easing: 'linear', keyframes: kf }]);
    const ir = numericPlanOf(plan);
    const evaluator = createWasmEvaluator(runtime, ir);
    const reference = createJsEvaluator(ir);
    expect(evaluator.sample(137)[0]).toBe(reference.sample(137)[0]);
    const before = evaluator.sample(137);
    kernel.memory.grow(1);
    expect(before.length).toBe(0);
    const other = createWasmEvaluator(runtime, ir);
    other.dispose();
    expect(evaluator.sample(250)[0]).toBe(25);
    evaluator.dispose();
    expect(() => evaluator.sample(1)).toThrow('disposed');
  });

  test('a player hands targets its own values even when a target creates more players', () => {
    const plan = compileTracks([
      { id: 'a', easing: 'linear', keyframes: kf },
      { id: 'b', easing: 'linear', keyframes: kf },
    ]);
    const extra: ReturnType<typeof createCompiledPlayer>[] = [];
    const seen: number[] = [];
    const player = createCompiledPlayer(plan, {
      engine: 'wasm',
      runtime,
      targets: {
        a(value) {
          kernel.memory.grow(1);
          extra.push(createCompiledPlayer(plan, { engine: 'wasm', runtime }));
          seen.push(value as number);
        },
        b(value) {
          seen.push(value as number);
        },
      },
    });
    player.sampleAt(500);
    expect(seen).toEqual([50, 50]);
    for (const item of [player, ...extra]) item.dispose();
  });

  test('the kernel rejects malformed descriptors with coded errors, and the wrapper types them', () => {
    const good = encodeNumericPlan(
      numericPlanOf(compileTracks([{ id: 'x', easing: ['spring', {}], keyframes: kf }])),
    );
    const attempt = (bytes: Uint8Array) => {
      try {
        kernel.free(kernel.create(bytes));
        return 'accepted';
      } catch (error) {
        // Across the raw ABI an error is a `CODE: message` string.
        expect(typeof error).toBe('string');
        const typed = toWasmError(error);
        expect(typed).toBeInstanceOf(MotionWasmError);
        return typed.code;
      }
    };
    expect(attempt(good)).toBe('accepted');
    for (const length of [0, 1, 11, 12, good.length - 1])
      expect(attempt(good.slice(0, length))).toBe('INVALID_BINARY');
    expect(attempt(new Uint8Array([...good, 0]))).toBe('INVALID_BINARY');
    const oldMagic = good.slice();
    oldMagic[3] = 0x31; // "DHM1"
    expect(attempt(oldMagic)).toBe('VERSION_MISMATCH');
    const otherVersion = good.slice();
    otherVersion[4] = 9;
    expect(attempt(otherVersion)).toBe('VERSION_MISMATCH');
    const notOurs = good.slice();
    notOurs.set([0x52, 0x49, 0x46, 0x46]);
    expect(attempt(notOurs)).toBe('INVALID_BINARY');
    const nanTime = good.slice();
    new DataView(nanTime.buffer).setFloat64(12 + 4 + 1 + 4 + 4 + 4 + 8 + 8 + 1 + 8, NaN, true);
    expect(attempt(nanTime)).toBe('INVALID_TRACK');
    const stiffness = good.slice();
    new DataView(stiffness.buffer).setFloat64(good.length - 24, 0, true);
    expect(attempt(stiffness)).toBe('INVALID_TRACK');
    // Stale and invented handles are refused, never dereferenced.
    const handle = kernel.create(good);
    kernel.free(handle);
    for (const stale of [handle, 0, 1, 0xffffffff]) {
      let thrown: unknown;
      try {
        kernel.sample(stale, 0);
      } catch (error) {
        thrown = error;
      }
      expect(toWasmError(thrown).code).toBe('STALE_HANDLE');
    }
  });

  test("the 256-plan limit: engine 'wasm' throws a typed error, engine 'auto' falls back to JavaScript and says so", () => {
    const plan = compileTracks([{ id: 'x', easing: 'linear', keyframes: kf }]);
    const players = Array.from({ length: 256 }, () => createCompiledPlayer(plan, { runtime }));
    expect(players.every((player) => player.engine === 'wasm')).toBe(true);
    let thrown: unknown;
    try {
      createCompiledPlayer(plan, { engine: 'wasm', runtime });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(MotionWasmError);
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as MotionWasmError).code).toBe('RESOURCE_LIMIT');
    expect((thrown as MotionWasmError).message).toContain('budget');
    expect(typeof (thrown as MotionWasmError).stack).toBe('string');
    const fallback = createCompiledPlayer(plan, { runtime });
    expect(fallback.engine).toBe('js');
    expect(fallback.diagnostics).toEqual([
      { id: '*', reason: expect.stringContaining('RESOURCE_LIMIT') },
    ]);
    fallback.sampleAt(500);
    expect(fallback.get('x')).toBe(50);
    // The players that did get a slot are unaffected, and freeing one makes room again.
    players[0].sampleAt(500);
    expect(players[0].get('x')).toBe(50);
    players[0].dispose();
    const next = createCompiledPlayer(plan, { runtime });
    expect(next.engine).toBe('wasm');
    for (const player of [...players, fallback, next]) player.dispose();
  });

  test('the kernel accepts every plan at the edge of the numeric limits that the compiler accepts', () => {
    const easings: EasingInput[] = [
      'linear',
      'easeOutBack',
      ['cubicBezier', 0, -100, 1, 100],
      ['spring', { stiffness: 1e-6, damping: 1e6, mass: 1e6 }],
      ['spring', { stiffness: 1e6, damping: 0, mass: 1e-6 }],
      ['steps', 1],
      ['steps', 1e6, 'start'],
    ];
    const inputs = easings.map((easing, index): CompiledTrackInput => ({
      id: `ünï-${index}-${'x'.repeat(index * 30)}`,
      easing,
      delay: index % 2 ? 1e12 : 0,
      repeat: [0, 1_000_000, Infinity][index % 3],
      repeatDelay: index % 3 ? 0 : 1e12,
      direction: directions[index % 4],
      keyframes: [
        { at: 1e12, value: Array.from({ length: 64 }, (_, i) => (i % 2 ? 1e100 : -1e100)) },
        { at: -0, value: Array.from({ length: 64 }, () => 0) },
        { at: 500, value: Array.from({ length: 64 }, (_, i) => i) },
        { at: 500, value: Array.from({ length: 64 }, (_, i) => -i) },
      ],
    }));
    compareEvaluators(inputs, [0, 250, 500, 1e6, 1e12, 5e11, 1e15, -1e15], (wasm, js) => {
      expect(wasm.length).toBe(easings.length * 64);
      expect(Array.from(wasm).every(Number.isFinite)).toBe(true);
      for (let i = 0; i < js.length; i++)
        expect(Math.abs(wasm[i] - js[i]) <= 1e-12 * Math.max(1, Math.abs(js[i]))).toBe(true);
    });
  });

  test('invalid sample times are rejected by the kernel itself and leave the output intact', () => {
    const handle = kernel.create(
      encodeNumericPlan(
        numericPlanOf(compileTracks([{ id: 'x', easing: 'linear', keyframes: kf }])),
      ),
    );
    kernel.sample(handle, 250);
    const read = () =>
      new Float64Array(
        kernel.memory.buffer,
        kernel.values_ptr(handle),
        kernel.values_len(handle),
      )[0];
    expect(read()).toBe(25);
    for (const ms of [NaN, Infinity, -Infinity, 1e16]) {
      let thrown: unknown;
      try {
        kernel.sample(handle, ms);
      } catch (error) {
        thrown = error;
      }
      expect(toWasmError(thrown).code).toBe('INVALID_TIME');
      expect(read()).toBe(25);
    }
    kernel.free(handle);
  });
});

describe('the docs studies on the real kernel', () => {
  test('the 720-frame vector score verifies in three orders: numbers within tolerance, every string identical', async () => {
    const plan = compileTracks(createScoreInputs(), { requirePortable: true });
    const result = await verifyScore(
      plan,
      runtime,
      SCORE_FRAMES,
      SCORE_FPS,
      new AbortController().signal,
      () => {},
    );
    expect(result.passed).toBe(true);
    expect(result.textMismatches).toBe(0);
    expect(result.samples).toBe(SCORE_FRAMES * 3);
    expect(result.comparisons).toBeGreaterThan(SCORE_FRAMES * 3 * 20);
    expect(result.maxScaledError).toBeLessThanOrEqual(1e-12);
  });

  test('the 2,048-point field is created and sampled by the kernel', () => {
    const tracks = createBatchTracks(2048);
    const plan = compileTracks(tracks, { requirePortable: true });
    const js = createCompiledPlayer(plan, { engine: 'js' });
    const wasm = createCompiledPlayer(plan, { engine: 'wasm', runtime });
    let worst = 0;
    for (const ms of [0, 1499.5, 2800, 5500, 6800, 7999]) {
      js.sampleAt(ms);
      wasm.sampleAt(ms);
      for (const { id } of tracks) {
        const [a, b] = [
          js.get(id) as Record<string, number>,
          wasm.get(id) as Record<string, number>,
        ];
        for (const key of Object.keys(a))
          worst = Math.max(worst, Math.abs(a[key] - b[key]) / Math.max(1, Math.abs(a[key])));
      }
    }
    expect(worst).toBeLessThanOrEqual(1e-12);
    js.dispose();
    wasm.dispose();
  });
});
