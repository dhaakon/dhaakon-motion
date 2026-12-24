import { describe, expect, test } from 'vitest';
import {
  Easing,
  Track,
  Tween,
  frameRate,
  frameToMs,
  type EasingInput,
  type FrameRateInput,
  type MotionValueShape,
} from '@dhaakon/motion';
import {
  compileTracks,
  createCompiledPlayer,
  type CompiledTrackInput,
} from '@dhaakon/motion/compiled';
import { contentTime, numericPlanOf } from '../../src/backends/internal';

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
/** Collects what differed across a long sweep, so a failure shows the samples rather than the first one only. */
function sweep() {
  const differences: unknown[] = [];
  let samples = 0;
  return {
    check(label: unknown, compiled: unknown, track: unknown) {
      samples++;
      if (!identical(compiled, track) && differences.length < 5)
        differences.push({ label, compiled, track });
    },
    done(expectedSamples?: number) {
      expect(differences).toEqual([]);
      if (expectedSamples !== undefined) expect(samples).toBe(expectedSamples);
      expect(samples).toBeGreaterThan(0);
    },
  };
}

/** Sample the same description through `Track` and through the compiled JavaScript engine. */
function pair(input: CompiledTrackInput) {
  let expected: MotionValueShape = 0;
  const track = new Track({
    ...input,
    apply(value) {
      expected = value;
    },
  });
  const player = createCompiledPlayer(compileTracks([input], { requirePortable: true }), {
    engine: 'js',
  });
  return {
    track,
    player,
    at(ms: number): [MotionValueShape, MotionValueShape] {
      track.sampleAt(ms);
      player.sampleAt(ms);
      return [player.get(input.id)!, expected];
    },
  };
}

const loop = (
  frames: number,
  rate: FrameRateInput,
  extra: Partial<CompiledTrackInput> = {},
): CompiledTrackInput => ({
  id: 'loop',
  frameRate: rate,
  easing: 'linear',
  keyframes: [
    { at: '0f', value: 0 },
    { at: `${frames}f`, value: 100 },
  ],
  ...extra,
});

describe('lap boundaries: one folding rule for Track and the compiled engine', () => {
  // Frame rates whose frame is not a whole number of milliseconds, so k*N frames divided by
  // N frames rounds to either side of k. Frame k*N is the first frame of lap k in every case.
  const rates: FrameRateInput[] = [24, 30, 60, '29.97', '23.976', '59.94'];
  const lengths = [1, 2, 5, 12, 20, 48];

  test.each([Infinity, 1000])(
    'frame-aligned normal loops restart on the boundary frame (repeat %s)',
    (repeat) => {
      const sameBits = sweep();
      const atStart = sweep();
      for (const rate of rates) {
        const resolved = frameRate(rate);
        for (const frames of lengths) {
          const { at, player } = pair(loop(frames, rate, { repeat }));
          for (let lap = 1; lap <= 200; lap++) {
            const [compiled, track] = at(frameToMs(lap * frames, resolved));
            // The start of the lap to within float error (never the end value), and the same bits in both engines.
            atStart.check([rate, frames, lap], Math.abs(track as number) < 1e-9, true);
            sameBits.check([rate, frames, lap], compiled, track);
          }
          // One frame earlier is the last frame of the previous lap.
          if (frames > 1) {
            const [compiled, track] = at(frameToMs(7 * frames - 1, resolved));
            expect(compiled).toBe(track);
            expect(compiled as number).toBeCloseTo(((frames - 1) / frames) * 100, 6);
          }
          player.dispose();
        }
      }
      atStart.done(rates.length * lengths.length * 200);
      sameBits.done(rates.length * lengths.length * 200);
    },
  );

  test('the frames that used to show the end value now show the start value', () => {
    // 30 fps, 20-frame loop, frame 260: the compiled engines used to answer 99.99999999999997.
    const thirty = pair(loop(20, 30, { repeat: Infinity }));
    const [compiledThirty, trackThirty] = thirty.at(frameToMs(260, frameRate(30)));
    expect(compiledThirty).toBe(trackThirty);
    expect(compiledThirty as number).toBeLessThan(1e-9);
    // 24 fps, 5-frame loop, frame 35: Track itself used to answer 99.99999999999996.
    const film = pair(loop(5, 24, { repeat: Infinity }));
    const [compiledFilm, trackFilm] = film.at(frameToMs(35, frameRate(24)));
    expect(compiledFilm).toBe(trackFilm);
    expect(compiledFilm as number).toBeLessThan(1e-9);
  });

  test.each(['reverse', 'alternate', 'alternate-reverse'] as const)(
    '%s loops agree with Track on and around every boundary',
    (direction) => {
      const sameBits = sweep();
      for (const rate of rates) {
        const resolved = frameRate(rate);
        for (const repeat of [Infinity, 1000]) {
          const { at, player } = pair(loop(20, rate, { repeat, direction, repeatDelay: '3f' }));
          for (let frame = 0; frame <= 23 * 60; frame++) {
            const [compiled, track] = at(frameToMs(frame, resolved));
            sameBits.check([rate, repeat, frame], compiled, track);
          }
          player.dispose();
        }
      }
      sameBits.done(rates.length * 2 * (23 * 60 + 1));
    },
  );

  test('infinite and finite repeats of the same loop agree while the finite one is still running', () => {
    const sameBits = sweep();
    for (const rate of rates) {
      const resolved = frameRate(rate);
      const infinite = pair(loop(12, rate, { repeat: Infinity }));
      const finite = pair(loop(12, rate, { repeat: 1000 }));
      for (let frame = 0; frame <= 12 * 400; frame += 3) {
        const ms = frameToMs(frame, resolved);
        sameBits.check([rate, frame], infinite.at(ms)[0], finite.at(ms)[0]);
      }
    }
    sameBits.done();
  });

  test('sub-millisecond and zero-length laps stay finite and match Track', () => {
    const tiny = pair({
      id: 't',
      easing: 'linear',
      repeat: Infinity,
      direction: 'alternate',
      keyframes: [
        { at: 0, value: 0 },
        { at: 0.1, value: 100 },
      ],
    });
    for (const ms of [0, 0.05, 0.1, 0.15, 0.25, 500, 1e9, 1e15]) {
      const [compiled, track] = tiny.at(ms);
      expect(Number.isFinite(compiled as number)).toBe(true);
      expect(compiled).toBe(track);
    }
    const zero = pair({
      id: 'z',
      easing: 'linear',
      repeat: Infinity,
      keyframes: [
        { at: 0, value: 20 },
        { at: 0, value: 30 },
      ],
    });
    expect(zero.at(900)).toEqual([20, 20]);
  });
});

describe('every easing: compiled JavaScript is bit-identical to Track', () => {
  const easings: EasingInput[] = [
    ...(Object.keys(Easing) as EasingInput[]),
    ['cubicBezier', 0.2, -0.1, 0.6, 1.2],
    ['cubicBezier', 0.42, 0, 0.58, 1],
    ['spring', {}],
    ['spring', { stiffness: 180, damping: 14, mass: 1 }],
    ['spring', { stiffness: 100, damping: 20, mass: 1 }],
    ['spring', { stiffness: 100, damping: 60, mass: 1 }],
    ['steps', 5],
    ['steps', 5, 'start'],
  ];
  test.each(easings.map((easing) => [JSON.stringify(easing), easing] as const))(
    '%s',
    (_label, easing) => {
      const { at, player } = pair({
        id: 'e',
        easing,
        repeat: 2,
        repeatDelay: 25,
        direction: 'alternate',
        keyframes: [
          { at: 0, value: { n: -3.25, color: '#102030', width: '0px' } },
          { at: 400, value: { n: 977.5, color: '#ff5a1f', width: '3px' } },
          { at: 400, value: { n: 12, color: 'rgb(0, 255, 0)', width: '10px' } },
          { at: 1000, value: { n: 0.5, color: '#abcdef80', width: '7.5px' } },
        ],
      });
      const sameBits = sweep();
      for (let step = 0; step <= 2400; step++) {
        const [compiled, track] = at(step * 1.3);
        sameBits.check(step * 1.3, compiled, track);
      }
      sameBits.done(2401);
      player.dispose();
    },
  );
});

describe('delay', () => {
  test.each(['normal', 'reverse', 'alternate', 'alternate-reverse'] as const)(
    '%s: holds the first lap start state, then shifts every lap',
    (direction) => {
      const { at, track, player } = pair({
        id: 'd',
        easing: 'easeInOutCubic',
        delay: 150,
        repeat: 2,
        repeatDelay: 40,
        direction,
        keyframes: [
          { at: 0, value: 0 },
          { at: 100, value: 10 },
        ],
      });
      expect(
        compileTracks([
          {
            id: 'd',
            delay: 150,
            repeat: 2,
            repeatDelay: 40,
            keyframes: [
              { at: 0, value: 0 },
              { at: 100, value: 10 },
            ],
          },
        ]).totalDuration,
      ).toBe(track.totalDuration);
      expect(track.totalDuration).toBe(150 + 300 + 80);
      for (let ms = -20; ms <= 600; ms += 2.5) {
        const [compiled, reference] = at(ms);
        expect(compiled).toBe(reference);
      }
      const held = direction === 'reverse' || direction === 'alternate-reverse' ? 10 : 0;
      expect(at(0)[0]).toBe(held);
      expect(at(149)[0]).toBe(held);
      player.dispose();
    },
  );

  test('frame and timecode delays resolve at the track frame rate; a Tween delay compiles through toTrack()', () => {
    const framed = pair({
      id: 'f',
      frameRate: 24,
      easing: 'linear',
      delay: '12f',
      keyframes: [
        { at: '0f', value: 0 },
        { at: '24f', value: 100 },
      ],
    });
    expect(framed.at(500)).toEqual([0, 0]);
    expect(framed.at(1000)).toEqual([50, 50]);
    // A Tween with a delay is this Track: keys at 0..duration plus `delay` (see Tween.toTrack()).
    const tween = new Tween({
      from: 0,
      to: 100,
      duration: 1000,
      delay: 250,
      repeat: 1,
      direction: 'alternate',
      easing: 'easeOutQuad',
    });
    const compiled = createCompiledPlayer(
      compileTracks([
        {
          id: 't',
          easing: 'easeOutQuad',
          delay: 250,
          repeat: 1,
          direction: 'alternate',
          keyframes: [
            { at: 0, value: 0 },
            { at: 1000, value: 100 },
          ],
        },
      ]),
    );
    expect(compiled.totalDuration).toBe(tween.totalDuration);
    for (const ms of [0, 250, 750, 1250, 1750, 2250, 3000]) {
      compiled.sampleAt(ms);
      tween.sampleAt(ms);
      expect(compiled.get('t')).toBe(tween.value);
    }
  });

  test('the numeric plan carries delay; content time is the engine lap rule applied after it', () => {
    const plan = compileTracks([
      {
        id: 'd',
        delay: 50,
        repeat: Infinity,
        easing: 'linear',
        keyframes: [
          { at: 0, value: 0 },
          { at: 100, value: 1 },
        ],
      },
    ]);
    const [numeric] = numericPlanOf(plan).tracks;
    expect(numeric.delay).toBe(50);
    expect(numeric.repeat).toBe(-1);
    expect([0, 50, 100, 150, 175].map((ms) => contentTime(numeric, ms))).toEqual([0, 0, 50, 0, 25]);
  });
});

describe('timebase inference is Track’s', () => {
  const frames = [
    { at: 0, value: 0 },
    { at: 1000, value: 100 },
  ];
  test.each([
    ['a drop-frame literal only in repeatDelay', { repeat: 1, repeatDelay: '00:00:01;00' }],
    ['a drop-frame literal only in delay', { delay: '00:00:01;00' }],
    [
      'a drop-frame literal in a keyframe',
      {
        keyframes: [
          { at: '00:00:00;00', value: 0 },
          { at: '00:00:01;00', value: 100 },
        ],
      },
    ],
    ['no frame literal at all', { repeat: 1, repeatDelay: 250 }],
    ['an explicit rate with a non-drop literal', { frameRate: 25, delay: '00:00:01:00' }],
  ] as const)('%s', (_label, extra) => {
    const input = { id: 'r', easing: 'linear', keyframes: frames, ...extra } as CompiledTrackInput;
    const { at, track, player } = pair(input);
    expect(compileTracks([input]).totalDuration).toBe(track.totalDuration);
    for (const ms of [0, 500, 1000, 1500, 2000, 2500, 3000]) {
      const [compiled, reference] = at(ms);
      expect(compiled).toBe(reference);
    }
    player.dispose();
  });

  test('a compiled plan does not rebind to a containing timeline: the timebase is fixed at compile time', () => {
    const plan = compileTracks([
      {
        id: 'f',
        easing: 'linear',
        keyframes: [
          { at: '0f', value: 0 },
          { at: '24f', value: 100 },
        ],
      },
    ]);
    // 24 frames at the default 60 fps.
    expect(plan.totalDuration).toBe(400);
    expect(
      compileTracks([
        {
          id: 'f',
          frameRate: 24,
          easing: 'linear',
          keyframes: [
            { at: '0f', value: 0 },
            { at: '24f', value: 100 },
          ],
        },
      ]).totalDuration,
    ).toBe(1000);
  });
});

describe('compileTracks and Track reject the same timing', () => {
  const base = {
    keyframes: [
      { at: 0, value: 0 },
      { at: 100, value: 1 },
    ],
  };
  test.each([
    ['negative repeatDelay', { repeatDelay: -50 }],
    ['NaN repeatDelay', { repeatDelay: NaN }],
    ['infinite repeatDelay', { repeatDelay: Infinity }],
    ['negative delay', { delay: -1 }],
    ['NaN delay', { delay: NaN }],
    ['negative repeat', { repeat: -1 }],
    ['fractional repeat', { repeat: 1.5 }],
    ['NaN repeat', { repeat: NaN }],
    [
      'negative key time',
      {
        keyframes: [
          { at: -500, value: 0 },
          { at: 500, value: 1 },
        ],
      },
    ],
    ['NaN key time', { keyframes: [{ at: NaN, value: 0 }] }],
    ['unknown easing name', { easing: 'wobble' }],
    ['bezier x outside 0..1', { easing: ['cubicBezier', -0.2, 0, 1, 1] as EasingInput }],
  ] as const)('%s throws in both, and the compiler names the track', (_label, extra) => {
    const options = { ...base, ...extra } as Omit<CompiledTrackInput, 'id'>;
    let trackError: unknown;
    try {
      new Track({ ...options, apply() {} });
    } catch (error) {
      trackError = error;
    }
    let compileError: unknown;
    try {
      compileTracks([{ id: 'lead', ...options }]);
    } catch (error) {
      compileError = error;
    }
    expect(trackError).toBeInstanceOf(Error);
    expect(compileError).toBeInstanceOf(Error);
    expect((compileError as Error).constructor).toBe((trackError as Error).constructor);
    expect((compileError as Error).message).toMatch(/^compileTracks "lead"/);
  });

  test.each([
    ['zero repeatDelay and delay', { repeatDelay: 0, delay: 0 }],
    ['infinite repeat', { repeat: Infinity }],
    [
      'a first key after zero',
      {
        keyframes: [
          { at: 500, value: 0 },
          { at: 1500, value: 1 },
        ],
      },
    ],
    ['a single key', { keyframes: [{ at: 0, value: 4 }] }],
  ] as const)('%s is accepted by both', (_label, extra) => {
    const options = { ...base, ...extra } as Omit<CompiledTrackInput, 'id'>;
    expect(() => new Track({ ...options, apply() {} })).not.toThrow();
    expect(compileTracks([{ id: 'lead', ...options }]).portable).toBe(true);
  });
});
