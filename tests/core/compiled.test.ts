import { describe, expect, test } from 'vitest';
import {
  Track,
  Timeline,
  Transport,
  steps,
  registerEasing,
  Easing,
  type MotionValueShape,
} from '@dhaakon/motion';
import * as compiledEntry from '@dhaakon/motion/compiled';
import {
  compileTracks,
  createCompiledPlayer,
  MotionWasmError,
  type CompiledTrackInput,
} from '@dhaakon/motion/compiled';

const linear: CompiledTrackInput = {
  id: 'x',
  easing: 'linear',
  keyframes: [
    { at: 0, value: 0 },
    { at: 1000, value: 100 },
  ],
};
const compound: CompiledTrackInput = {
  id: 'shape',
  easing: 'linear',
  keyframes: [
    { at: 0, value: { position: [0, 10, 20], color: '#102030', width: '001px', opacity: 0 } },
    { at: 1000, value: { position: [100, 200, 300], color: '#ff5a1f', width: '80px', opacity: 1 } },
  ],
};

describe('public entry', () => {
  test('exports the compiler, the player, one Wasm loader and the error type, and nothing internal', () => {
    expect(Object.keys(compiledEntry).sort()).toEqual([
      'MotionWasmError',
      'compileTracks',
      'createCompiledPlayer',
      'loadWasmRuntime',
    ]);
  });
  test('a plan exposes what was authored and what could not compile, not its numeric form', () => {
    const plan = compileTracks([linear]);
    expect(Object.keys(plan).sort()).toEqual([
      'authored',
      'diagnostics',
      'portable',
      'totalDuration',
    ]);
    expect(Object.isFrozen(plan)).toBe(true);
  });
});

describe('compiled authored contracts', () => {
  test('preserves authoring rate literals and recompiles from its own authored copy', () => {
    const plan = compileTracks([{ ...linear, frameRate: '24' }]);
    expect(plan.authored[0].frameRate).toBe('24');
    expect(compileTracks(plan.authored).totalDuration).toBe(plan.totalDuration);
  });
  test('a shadowed registry name or mutable builtin never masquerades as a numeric builtin', () => {
    const fn = registerEasing('linear', () => 0.25);
    const player = createCompiledPlayer(compileTracks([{ ...linear, easing: fn }]));
    expect(player.engine).toBe('host');
    player.sampleAt(500);
    expect(player.get('x')).toBe(25);
    player.dispose();
    const original = Easing.linear;
    try {
      Easing.linear = () => 0.75;
      const replaced = createCompiledPlayer(compileTracks([linear]));
      expect(replaced.engine).toBe('host');
      replaced.sampleAt(500);
      expect(replaced.get('x')).toBe(75);
      replaced.dispose();
    } finally {
      Easing.linear = original;
    }
  });
  test('detaches and freezes authoring without freezing caller values', () => {
    const value = { x: 0 };
    const input = {
      id: 'x',
      easing: 'linear',
      keyframes: [
        { at: '0f', value },
        { at: '24f', value: { x: 100 } },
      ],
      frameRate: 24,
    };
    const plan = compileTracks([input]);
    value.x = 70;
    input.keyframes[1].value.x = 200;
    const player = createCompiledPlayer(plan);
    player.sampleAt(500);
    expect(player.get('x')).toEqual({ x: 50 });
    expect(Object.isFrozen(value)).toBe(false);
    expect(plan.authored[0].keyframes[1].at).toBe('24f');
    expect(Object.isFrozen(plan.authored[0].keyframes[1].value)).toBe(true);
    player.dispose();
  });

  test.each(['normal', 'reverse', 'alternate', 'alternate-reverse'] as const)(
    'matches Track scalar and compound, %s direction, random/reverse seeks',
    (direction) => {
      for (const source of [linear, compound]) {
        const input = { ...source, direction, repeat: 3, repeatDelay: 25 };
        const player = createCompiledPlayer(compileTracks([input]));
        let expected: MotionValueShape = 0;
        const reference = new Track({
          ...input,
          apply(value) {
            expected = value;
          },
        });
        let seed = 947;
        for (let sample = 0; sample < 250; sample++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const time = sample < 5 ? [-1, 0, 500, 1000, 5000][sample] : seed % 5000;
          reference.sampleAt(time);
          player.sampleAt(time);
          expect(player.get(input.id)).toEqual(expected);
        }
        player.dispose();
      }
    },
  );

  test('sorts keys once and preserves duplicate segment boundaries and endpoint spelling', () => {
    const input = {
      id: 'units',
      easing: 'linear',
      keyframes: [
        { at: 100, value: '020px' },
        { at: 0, value: '001px' },
        { at: 50, value: '010px' },
        { at: 50, value: '030px' },
      ],
    };
    const player = createCompiledPlayer(compileTracks([input]));
    const reference = new Track({ ...input, apply() {} });
    for (const time of [0, 10, 49.9, 50, 50.1, 99, 100]) {
      player.sampleAt(time);
      expect(player.get('units')).toBe(reference.valueAt(time));
    }
    player.dispose();
  });

  test('supports steps-start descriptor in numeric execution', () => {
    const player = createCompiledPlayer(compileTracks([{ ...linear, easing: steps(4, 'start') }]));
    expect(player.engine).toBe('js');
    player.sampleAt(100);
    expect(player.get('x')).toBe(25);
  });

  test('classifies discrete/optional/custom values and keeps host callbacks inline', () => {
    const calls: string[] = [];
    const plan = compileTracks([
      {
        ...linear,
        id: 'first',
        easing: (t) => {
          calls.push('ease');
          return t;
        },
      },
      {
        id: 'discrete',
        keyframes: [
          { at: 0, value: false },
          { at: 1000, value: true },
        ],
      },
    ]);
    const player = createCompiledPlayer(plan, {
      targets: {
        first() {
          calls.push('first');
        },
        discrete() {
          calls.push('discrete');
        },
      },
    });
    expect(player.engine).toBe('host');
    expect(plan.portable).toBe(false);
    expect(plan.diagnostics.map((item) => item.id)).toEqual(['first', 'discrete']);
    expect(player.diagnostics).toEqual(plan.diagnostics);
    player.sampleAt(500);
    expect(calls).toEqual(['ease', 'first', 'discrete']);
    expect(player.get('discrete')).toBe(false);
    expect(() => compileTracks(plan.authored, { requirePortable: true })).toThrow(
      'Portable compilation',
    );
  });

  test('numeric limits are diagnostics, not errors: Track still plays the group', () => {
    const wide = Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`c${index}`, index]));
    const plan = compileTracks([
      {
        ...linear,
        id: 'wide',
        keyframes: [
          { at: 0, value: wide },
          { at: 1000, value: wide },
        ],
      },
      {
        ...linear,
        id: 'long',
        keyframes: [
          { at: 0, value: 0 },
          { at: 2e12, value: 1 },
        ],
      },
      { ...linear, id: 'many', repeat: 2_000_000 },
      { ...linear, id: 'steep', easing: ['cubicBezier', 0.2, 500, 0.4, 1] },
    ]);
    expect(plan.portable).toBe(false);
    expect(plan.diagnostics.map((item) => item.id)).toEqual(['wide', 'long', 'many', 'steep']);
    const player = createCompiledPlayer(plan);
    expect(player.engine).toBe('host');
    player.sampleAt(500);
    expect(player.get('many')).toBe(50);
    player.dispose();
  });

  test('engine selection is explicit, reported, and never changes after creation', () => {
    const plan = compileTracks([linear]);
    expect(() => createCompiledPlayer(plan, { engine: 'wasm' })).toThrow('runtime');
    const player = createCompiledPlayer(plan);
    expect(player.engine).toBe('js');
    expect(player.diagnostics).toEqual([]);
    expect(createCompiledPlayer(plan, { engine: 'js' }).engine).toBe('js');
    expect(() => createCompiledPlayer({ ...plan })).toThrow('Expected a plan');
    const hostOnly = compileTracks([{ ...linear, easing: (t) => t }]);
    expect(() => createCompiledPlayer(hostOnly, { engine: 'wasm', runtime: {} as never })).toThrow(
      'portable',
    );
  });

  test('options are checked: renamed and unknown names are errors, not silently ignored', () => {
    const plan = compileTracks([linear]);
    expect(() => createCompiledPlayer(plan, { backend: 'js' } as never)).toThrow(
      /"backend".*"engine"/,
    );
    expect(() => createCompiledPlayer(plan, { bindings: {} } as never)).toThrow(
      /"bindings".*"targets"/,
    );
    expect(() => createCompiledPlayer(plan, { engine: 'gpu' } as never)).toThrow('engine');
    expect(() => createCompiledPlayer(plan, { targets: { missing() {} } })).toThrow(
      'no track "missing"',
    );
    expect(() => createCompiledPlayer(plan, { runtime: {} as never })).toThrow('loadWasmRuntime');
  });

  test('callbacks see complete portable state; rejects reentry and stops publication on dispose', () => {
    const calls: string[] = [];
    const player = createCompiledPlayer(compileTracks([linear, { ...linear, id: 'y' }]), {
      targets: {
        x() {
          expect(player.get('y')).toBe(50);
          expect(() => player.sampleAt(900)).toThrow('Reentrant');
          calls.push('x');
          player.dispose();
        },
        y() {
          calls.push('y');
        },
      },
    });
    player.sampleAt(500);
    expect(calls).toEqual(['x']);
    expect(() => player.sampleAt(0)).toThrow('disposed');
    player.dispose();
  });

  test('caller callback exceptions are not retried and sampling guard recovers', () => {
    let calls = 0;
    const player = createCompiledPlayer(compileTracks([linear]), {
      targets: {
        x() {
          calls++;
          if (calls === 1) throw new Error('host');
        },
      },
    });
    expect(() => player.sampleAt(100)).toThrow('host');
    player.sampleAt(200);
    expect(calls).toBe(2);
    expect(player.get('x')).toBe(20);
  });

  test('can be driven by the existing Timeline and synchronous Transport', () => {
    const player = createCompiledPlayer(compileTracks([linear]), {
      name: 'group',
      fill: 'forwards',
    });
    expect(player.kind).toBe('compiled');
    expect(player.name).toBe('group');
    expect(player.fill).toBe('forwards');
    const timeline = new Timeline({ frameRate: 24 }).add(player);
    const transport = new Transport({ root: timeline, frameRate: 24 });
    transport.seek(500);
    expect(player.get('x')).toBe(50);
    transport.dispose();
    // Transport teardown does not free externally owned compiled data.
    player.sampleAt(250);
    expect(player.get('x')).toBe(25);
    player.dispose();
  });

  test('get() reports the first keyframe before any sample, as Track.value does', () => {
    const input = { ...compound, direction: 'reverse' as const };
    const player = createCompiledPlayer(compileTracks([input]));
    const reference = new Track({ ...input, apply() {} });
    expect(player.get('shape')).toEqual(reference.value);
    expect(player.get('unknown')).toBeUndefined();
    player.dispose();
    expect(player.get('shape')).toBeUndefined();
  });

  test.each(['js', 'host'] as const)(
    'sampled values are plain, mutable and never shared with the plan (%s engine)',
    (engine) => {
      const input = {
        ...compound,
        ...(engine === 'host' ? { easing: (t: number) => t } : {}),
      };
      const seen: MotionValueShape[] = [];
      const plan = compileTracks([input]);
      const player = createCompiledPlayer(plan, {
        targets: {
          shape(value) {
            // A target may keep or change what it is given, at any time including the endpoints.
            (value as { opacity: number }).opacity += 10;
            (value as { position: number[] }).position.push(99);
            seen.push(value);
          },
        },
      });
      expect(player.engine).toBe(engine);
      for (const time of [0, 500, 1000, 1000, 2000]) player.sampleAt(time);
      expect(seen.map((value) => Object.isFrozen(value))).toEqual([
        false,
        false,
        false,
        false,
        false,
      ]);
      expect(new Set(seen).size).toBe(5);
      // The mutation above never reached the plan: the endpoint is still the authored value.
      expect(seen[4]).toEqual({
        position: [100, 200, 300, 99],
        color: '#ff5a1f',
        width: '80px',
        opacity: 11,
      });
      expect(seen[0]).toEqual({
        position: [0, 10, 20, 99],
        color: '#102030',
        width: '001px',
        opacity: 10,
      });
      player.dispose();
    },
  );

  test('finite sample times are required', () => {
    const player = createCompiledPlayer(compileTracks([linear]));
    expect(() => player.sampleAt(NaN)).toThrow('finite');
    expect(() => player.sampleAt(Infinity)).toThrow('finite');
    expect(() => player.sampleAt(1e16)).toThrow(RangeError);
  });
});

describe('compile errors name the track', () => {
  test.each([
    ['duplicate id', [linear, linear], /compileTracks "x": duplicate id/],
    [
      'fractional repeat',
      [{ ...linear, repeat: 0.5 }],
      /compileTracks "x" repeat must be a non-negative integer/,
    ],
    ['negative repeat', [{ ...linear, repeat: -1 }], /compileTracks "x" repeat/],
    [
      'NaN key time',
      [{ ...linear, keyframes: [{ at: NaN, value: 0 }] }],
      /compileTracks "x" keyframe time/,
    ],
    [
      'negative key time',
      [{ ...linear, keyframes: [{ at: -5, value: 0 }] }],
      /compileTracks "x" keyframe time/,
    ],
    ['negative repeatDelay', [{ ...linear, repeatDelay: -50 }], /compileTracks "x" repeatDelay/],
    ['negative delay', [{ ...linear, delay: '-1s' }], /compileTracks "x" delay/],
    [
      'unparsable time',
      [{ ...linear, keyframes: [{ at: 'soon', value: 0 }] }],
      /compileTracks "x": .*soon/,
    ],
    ['unknown easing', [{ ...linear, easing: 'wobble' }], /compileTracks "x": Unknown easing/],
    [
      'bezier x outside 0..1',
      [{ ...linear, easing: ['cubicBezier', 1.5, 0, 0.5, 1] }],
      /compileTracks "x": cubicBezier x1 and x2/,
    ],
    ['unknown option', [{ ...linear, loop: true }], /compileTracks "x": unknown option "loop"/],
    [
      'removed yoyo',
      [{ ...linear, yoyo: true }],
      /compileTracks "x": unknown option "yoyo".*alternate/,
    ],
    ['apply', [{ ...linear, apply() {} }], /compileTracks "x": unknown option "apply".*targets/],
    [
      'fill',
      [{ ...linear, fill: 'none' }],
      /compileTracks "x": unknown option "fill".*createCompiledPlayer/,
    ],
    [
      'unknown keyframe option',
      [{ ...linear, keyframes: [{ at: 0, value: 0, ease: 'linear' }] }],
      /compileTracks "x": unknown keyframe option "ease"/,
    ],
    [
      'no keyframes',
      [{ ...linear, keyframes: [] }],
      /compileTracks "x": needs at least one keyframe/,
    ],
    ['bad direction', [{ ...linear, direction: 'yoyo' }], /compileTracks "x": direction/],
    [
      'reserved value key',
      [{ ...linear, keyframes: [{ at: 0, value: JSON.parse('{"__proto__":{"x":1}}') }] }],
      /compileTracks "x": Reserved/,
    ],
    [
      'class instance value',
      [{ ...linear, keyframes: [{ at: 0, value: new Date(0) }] }],
      /compileTracks "x": Value must be a plain object/,
    ],
    [
      'nonfinite value',
      [{ ...linear, keyframes: [{ at: 0, value: Infinity }] }],
      /compileTracks "x": Value must be a finite number/,
    ],
  ] as const)('%s', (_label, inputs, message) => {
    expect(() => compileTracks(inputs as unknown as CompiledTrackInput[])).toThrow(message);
  });

  test('missing ids and non-arrays are rejected before any track is named', () => {
    expect(() => compileTracks([{ keyframes: [] } as never])).toThrow(
      'track 0 needs a non-empty string id',
    );
    expect(() => compileTracks({} as never)).toThrow('array');
  });

  test('value accessors are rejected without being read', () => {
    let read = false;
    const value = {
      get x() {
        read = true;
        return 1;
      },
    };
    expect(() => compileTracks([{ ...linear, keyframes: [{ at: 0, value }] }])).toThrow(
      'compileTracks "x": Value accessors',
    );
    expect(read).toBe(false);
  });

  test('ids are compared as the UTF-8 bytes every engine sees', () => {
    // Two different lone surrogates encode to the same bytes, so they are one id.
    expect(() =>
      compileTracks([
        { ...linear, id: 'a\ud800' },
        { ...linear, id: 'a\ud801' },
      ]),
    ).toThrow('duplicate id');
    expect(
      compileTracks([
        { ...linear, id: 'a\ud83d\ude00' },
        { ...linear, id: 'a\ud83d\ude01' },
      ]).portable,
    ).toBe(true);
    expect(() => compileTracks([{ ...linear, id: 'é'.repeat(129) }])).toThrow('258 UTF-8 bytes');
    expect(compileTracks([{ ...linear, id: 'é'.repeat(128) }]).portable).toBe(true);
  });
});

test('MotionWasmError is a real Error with a code', () => {
  const error = new MotionWasmError('RESOURCE_LIMIT', 'budget', {
    cause: 'RESOURCE_LIMIT: budget',
  });
  expect(error).toBeInstanceOf(Error);
  expect(error.name).toBe('MotionWasmError');
  expect(error.code).toBe('RESOURCE_LIMIT');
  expect(error.message).toBe('budget');
  expect(error.cause).toBe('RESOURCE_LIMIT: budget');
  expect(typeof error.stack).toBe('string');
});
