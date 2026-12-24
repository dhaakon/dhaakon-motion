import { lapIndex, resolveEasing, type Direction, type EasingFunction } from '@dhaakon/motion';

/**
 * Internal numeric interchange (IR version 2). Not part of the public entry: it is
 * built by `compileTracks`, encoded for the Wasm kernel, and never serialized per frame.
 */
export interface NumericCurve {
  kind: string;
  args: readonly number[];
}
export interface NumericTrack {
  id: string;
  /** Time before the first lap, during which the first lap's start state holds. */
  delay: number;
  times: readonly number[];
  values: readonly (readonly number[])[];
  easings: readonly NumericCurve[];
  /** -1 represents infinite repeat without nonfinite JSON. */
  repeat: number;
  repeatDelay: number;
  direction: Direction;
}
export interface NumericPlan {
  version: 2;
  tracks: readonly NumericTrack[];
}
export const NUMERIC_IR_VERSION = 2;
export const numericLimits = Object.freeze({
  tracks: 100_000,
  keys: 4096,
  width: 64,
  scalars: 4_000_000,
  output: 1_000_000,
  idBytes: 256,
  time: 1e12,
  value: 1e100,
  repeat: 1_000_000,
});

/**
 * The one TypeScript definition of every easing kind: name and argument count, in
 * binary-code order. `easingTable` is compared with the Rust table when a Wasm runtime
 * is created, so the two definitions cannot drift unnoticed.
 */
export const EASING_KINDS = Object.freeze([
  ['linear', 0],
  ['easeInQuad', 0],
  ['easeOutQuad', 0],
  ['easeInOutQuad', 0],
  ['easeInCubic', 0],
  ['easeOutCubic', 0],
  ['easeInOutCubic', 0],
  ['easeInQuart', 0],
  ['easeOutQuart', 0],
  ['easeInOutQuart', 0],
  ['easeOutBack', 0],
  ['cubicBezier', 4],
  ['spring', 3],
  ['steps', 2],
] as const);
export const easingTable = EASING_KINDS.map(([name, args]) => `${name}:${args}`).join(',');
const kindCodes = new Map<string, number>(EASING_KINDS.map(([name], code) => [name, code]));
const kindArgs = new Map<string, number>(EASING_KINDS);
/** Binary code of a kind, or -1 if it is not a numeric kind. */
export const easingCode = (kind: string): number => kindCodes.get(kind) ?? -1;

// Fixed mathematical operations, not the mutable host easing registry. Each is written
// operation for operation like `Easing` in `src/easing.ts` and the Rust kernel, with
// explicit multiplication chains, so all three produce the same bits.
const polynomials: Record<string, EasingFunction> = {
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => t * (2 - t),
  easeInOutQuad: (t) => {
    if (t < 0.5) return 2 * t * t;
    const u = -2 * t + 2;
    return 1 - (u * u) / 2;
  },
  easeInCubic: (t) => t * t * t,
  easeOutCubic: (t) => {
    const u = 1 - t;
    return 1 - u * u * u;
  },
  easeInOutCubic: (t) => {
    if (t < 0.5) return 4 * t * t * t;
    const u = -2 * t + 2;
    return 1 - (u * u * u) / 2;
  },
  easeInQuart: (t) => t * t * t * t,
  easeOutQuart: (t) => {
    const u = 1 - t;
    return 1 - u * u * u * u;
  },
  easeInOutQuart: (t) => {
    if (t < 0.5) return 8 * t * t * t * t;
    const u = -2 * t + 2;
    return 1 - (u * u * u * u) / 2;
  },
  easeOutBack: (t) => {
    const u = t - 1;
    return 1 + 2.70158 * u * u * u + 1.70158 * u * u;
  },
};

const finite = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const fail = (path: string, message: string): never => {
  throw new Error(`Numeric IR ${path}: ${message}`);
};

/** Why these arguments cannot be a numeric curve, or `undefined` if they can. Shared by the compiler and the validator. */
export function curveProblem(kind: string, a: readonly unknown[]): string | undefined {
  const count = kindArgs.get(kind);
  if (count === undefined) return `"${kind}" is not a numeric easing kind`;
  if (a.length !== count) return `${kind} takes ${count} arguments`;
  if (kind === 'cubicBezier') {
    // The JavaScript engine rejects x outside 0..1 outright; y is bounded for the kernel.
    if (!finite(a[0], 0, 1) || !finite(a[2], 0, 1))
      return 'cubicBezier x1 and x2 must be between 0 and 1';
    if (!finite(a[1], -100, 100) || !finite(a[3], -100, 100))
      return 'cubicBezier y1 and y2 must be within ±100';
  } else if (kind === 'spring') {
    if (!finite(a[0], 1e-6, 1e6) || !finite(a[2], 1e-6, 1e6))
      return 'spring stiffness and mass must be within 1e-6..1e6';
    if (!finite(a[1], 0, 1e6)) return 'spring damping must be within 0..1e6';
  } else if (kind === 'steps') {
    if (!finite(a[0], 1, 1e6) || !Number.isInteger(a[0]))
      return 'steps count must be an integer within 1..1e6';
    if (a[1] !== 0 && a[1] !== 1) return 'steps position must be 0 (end) or 1 (start)';
  }
  return undefined;
}

function fields(value: object, names: string[], path: string) {
  if (
    !value ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
  )
    fail(path, 'expected plain descriptor');
  if (Object.getOwnPropertySymbols(value).length) fail(path, 'symbol properties are not supported');
  for (const key of Object.getOwnPropertyNames(value)) {
    if (!names.includes(key) || !('value' in Object.getOwnPropertyDescriptor(value, key)!))
      fail(path, `unknown/accessor field ${key}`);
  }
}
function dense(value: readonly unknown[], path: string) {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    Object.getOwnPropertySymbols(value).length
  )
    fail(path, 'expected dense plain array');
  const keys = Object.getOwnPropertyNames(value);
  if (keys.length !== value.length + 1) fail(path, 'sparse/custom-property array');
  for (let i = 0; i < value.length; i++)
    if (!Object.hasOwn(value, i) || !('value' in Object.getOwnPropertyDescriptor(value, i)!))
      fail(path, 'sparse/accessor array');
}

export function validateCurve(curve: NumericCurve, path = 'easing'): void {
  if (!curve || typeof curve.kind !== 'string' || !Array.isArray(curve.args))
    fail(path, 'invalid descriptor');
  fields(curve, ['kind', 'args'], path);
  dense(curve.args, path + '.args');
  const problem = curveProblem(curve.kind, curve.args);
  if (problem) fail(path, problem);
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
/**
 * How an id looks to every runtime: its UTF-8 byte length and the key it is compared by.
 * A well-formed id is its own key. An ill-formed one (a lone surrogate) is encoded the
 * way `TextEncoder` does, so two ids with the same bytes are the same id here as in Rust.
 */
export function idIdentity(id: string): { bytes: number; key: string } {
  let bytes = 0;
  let wellFormed = true;
  for (let i = 0; i < id.length; i++) {
    const unit = id.charCodeAt(i);
    if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = id.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
        wellFormed = false;
      }
    } else {
      if (unit >= 0xdc00 && unit <= 0xdfff) wellFormed = false;
      bytes += 3;
    }
  }
  return { bytes, key: wellFormed ? id : decoder.decode(encoder.encode(id)) };
}

// Plans built by `compileTracks` are deeply frozen and were checked while they were built.
const trusted = new WeakSet<NumericPlan>();
/** Mark a deeply frozen plan that its builder already checked. Internal to the compiler. */
export function trustPlan(plan: NumericPlan): NumericPlan {
  trusted.add(plan);
  return plan;
}
const outputWidth = (plan: NumericPlan) =>
  plan.tracks.reduce((sum, track) => sum + track.values[0].length, 0);
/**
 * The trust boundary for a numeric plan: a plan from `compileTracks` passes without a
 * second look, anything else is validated in full. Returns the output scalar count.
 */
export function ensureValidPlan(plan: NumericPlan): number {
  return trusted.has(plan) ? outputWidth(plan) : validateNumericPlan(plan);
}

/** Full validation of an untrusted plan, including budgets before any output storage is allocated. */
export function validateNumericPlan(plan: NumericPlan): number {
  if (!plan || plan.version !== NUMERIC_IR_VERSION || !Array.isArray(plan.tracks))
    fail('version', `expected version ${NUMERIC_IR_VERSION} tracks`);
  fields(plan, ['version', 'tracks'], 'plan');
  dense(plan.tracks, 'tracks');
  if (plan.tracks.length > numericLimits.tracks) fail('tracks', 'resource limit exceeded');
  const ids = new Set<string>();
  let scalars = 0;
  let output = 0;
  for (const [i, track] of plan.tracks.entries()) {
    const path = `tracks[${i}]`;
    fields(
      track,
      ['id', 'delay', 'times', 'values', 'easings', 'repeat', 'repeatDelay', 'direction'],
      path,
    );
    if (typeof track.id !== 'string' || !track.id.length) fail(path, 'invalid id');
    const identity = idIdentity(track.id);
    if (identity.bytes > numericLimits.idBytes || ids.has(identity.key))
      fail(path, 'invalid or duplicate id');
    ids.add(identity.key);
    if (
      !Array.isArray(track.times) ||
      !track.times.length ||
      track.times.length > numericLimits.keys ||
      !Array.isArray(track.values) ||
      track.values.length !== track.times.length
    )
      fail(path, 'invalid key arrays');
    dense(track.times, path + '.times');
    dense(track.values, path + '.values');
    const width = track.values[0]?.length;
    if (!width || width > numericLimits.width) fail(path, 'invalid vector width');
    output += width;
    scalars += width * track.times.length;
    if (output > numericLimits.output || scalars > numericLimits.scalars)
      fail(path, 'resource limit exceeded');
    for (let k = 0; k < track.times.length; k++) {
      if (
        !finite(track.times[k], 0, numericLimits.time) ||
        (k && track.times[k] < track.times[k - 1])
      )
        fail(`${path}.times[${k}]`, 'expected finite nondecreasing times');
      if (
        !Array.isArray(track.values[k]) ||
        track.values[k].length !== width ||
        Array.from(track.values[k]).some(
          (n) => !finite(n, -numericLimits.value, numericLimits.value),
        )
      )
        fail(`${path}.values[${k}]`, 'invalid numeric vector');
      dense(track.values[k], `${path}.values[${k}]`);
    }
    if (!Array.isArray(track.easings) || track.easings.length !== track.times.length - 1)
      fail(path, 'one easing per segment required');
    dense(track.easings, path + '.easings');
    for (let k = 0; k < track.easings.length; k++)
      validateCurve(track.easings[k], `${path}.easings[${k}]`);
    if (
      !(
        track.repeat === -1 ||
        (finite(track.repeat, 0, numericLimits.repeat) && Number.isInteger(track.repeat))
      ) ||
      !finite(track.repeatDelay, 0, numericLimits.time) ||
      !finite(track.delay, 0, numericLimits.time)
    )
      fail(path, 'invalid repeat, repeatDelay or delay');
    if (!['normal', 'reverse', 'alternate', 'alternate-reverse'].includes(track.direction))
      fail(path, 'invalid direction');
  }
  return output;
}

export function curveFunction(curve: NumericCurve): EasingFunction {
  // Parameterized curves use the engine's own factories, so compiled JavaScript and
  // `Track` share one implementation of the Bezier solver and the spring response.
  if (curve.kind === 'cubicBezier')
    return resolveEasing(['cubicBezier', ...curve.args] as [
      'cubicBezier',
      number,
      number,
      number,
      number,
    ]);
  if (curve.kind === 'spring')
    return resolveEasing([
      'spring',
      { stiffness: curve.args[0], damping: curve.args[1], mass: curve.args[2] },
    ]);
  if (curve.kind === 'steps') {
    const [count, start] = curve.args;
    return (t) =>
      Math.min(1, Math.max(0, (start ? Math.ceil(t * count) : Math.floor(t * count)) / count));
  }
  return polynomials[curve.kind];
}

/** A track's repeat/direction timing, resolved once. */
export interface TrackTiming {
  readonly duration: number;
  readonly cycle: number;
  readonly delay: number;
  readonly repeat: number;
  readonly alternate: boolean;
  readonly reverse: boolean;
}
export function trackTiming(
  track: Pick<NumericTrack, 'times' | 'delay' | 'repeat' | 'repeatDelay' | 'direction'>,
): TrackTiming {
  const duration = track.times[track.times.length - 1];
  return {
    duration,
    cycle: duration + track.repeatDelay,
    delay: track.delay,
    repeat: track.repeat,
    alternate: track.direction === 'alternate' || track.direction === 'alternate-reverse',
    reverse: track.direction === 'reverse' || track.direction === 'alternate-reverse',
  };
}
/**
 * The content time a track shows at `ms`: `sampleCycle` in `src/cycle.ts` followed by
 * `progress * duration`, using the engine's own `lapIndex` for finite and infinite
 * repeats alike. The Rust kernel performs the same operations in the same order.
 */
export function foldTime(timing: TrackTiming, ms: number): number {
  const { duration, cycle } = timing;
  if (duration === 0) return 0;
  const active = Math.max(0, ms - timing.delay);
  const lap = lapIndex(active, cycle);
  const iteration = timing.repeat === -1 ? lap : Math.min(timing.repeat, lap);
  const local = Math.min(duration, Math.max(0, active - iteration * cycle));
  const progress = local / duration;
  const flipped = timing.reverse !== (timing.alternate && iteration % 2 === 1);
  return Math.min(1, Math.max(0, flipped ? 1 - progress : progress)) * duration;
}
export const contentTime = (track: NumericTrack, ms: number): number =>
  foldTime(trackTiming(track), ms);

export interface NumericEvaluator {
  readonly engine: 'js' | 'wasm';
  readonly length: number;
  /** Content time of each track at the last sample. Borrowed like the output. */
  readonly contentTimes: Float64Array;
  /** Borrowed internal view, valid until next sample/create/free. Hosts must copy before callbacks. */
  sample(ms: number): Float64Array;
  dispose(): void;
}

export function assertSampleTime(ms: number): void {
  if (!Number.isFinite(ms) || Math.abs(ms) > 1e15)
    throw new RangeError('Compiled sample time must be finite and within ±1e15ms');
}

export function createJsEvaluator(plan: NumericPlan): NumericEvaluator {
  const length = ensureValidPlan(plan);
  // Own the numeric plan; later mutation of a caller's IR cannot invalidate validation.
  // Each track's key values are one flat array, key-major, as in the kernel.
  const tracks = plan.tracks.map((track) => {
    const width = track.values[0].length;
    const values = new Float64Array(track.values.length * width);
    for (let key = 0; key < track.values.length; key++) values.set(track.values[key], key * width);
    return {
      timing: trackTiming(track),
      times: Float64Array.from(track.times),
      values,
      curves: track.easings.map(curveFunction),
      width,
    };
  });
  const output = new Float64Array(length);
  const contentTimes = new Float64Array(tracks.length);
  let disposed = false;
  return {
    engine: 'js',
    length,
    contentTimes,
    sample(ms) {
      if (disposed) throw new Error('Compiled evaluator is disposed');
      assertSampleTime(ms);
      let offset = 0;
      for (let index = 0; index < tracks.length; index++) {
        const track = tracks[index];
        const time = foldTime(track.timing, ms);
        contentTimes[index] = time;
        const { times, values, width } = track;
        const last = times.length - 1;
        if (last === 0 || time <= times[0]) {
          for (let channel = 0; channel < width; channel++)
            output[offset + channel] = values[channel];
        } else if (time >= times[last]) {
          const from = last * width;
          for (let channel = 0; channel < width; channel++)
            output[offset + channel] = values[from + channel];
        } else {
          // Lower-bound search retains the original first-ending-segment duplicate-key rule.
          let low = 1,
            high = last;
          while (low < high) {
            const middle = (low + high) >>> 1;
            if (times[middle] < time) low = middle + 1;
            else high = middle;
          }
          const span = times[low] - times[low - 1];
          const p = track.curves[low - 1](
            span <= 0 ? 1 : Math.min(1, Math.max(0, (time - times[low - 1]) / span)),
          );
          const from = (low - 1) * width,
            to = low * width;
          for (let channel = 0; channel < width; channel++) {
            const start = values[from + channel];
            output[offset + channel] = start + (values[to + channel] - start) * p;
          }
        }
        offset += width;
      }
      return output;
    },
    dispose() {
      disposed = true;
    },
  };
}
