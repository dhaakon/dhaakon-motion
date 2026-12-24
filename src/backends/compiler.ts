import {
  Track,
  assertRepeat,
  assertTime,
  frameRate,
  parseTime,
  resolveEasing,
  serializeEasing,
  totalDuration as cycleTotalDuration,
  type Direction,
  type EasingInput,
  type FillMode,
  type Keyframe,
  type MotionValueShape,
  type RenderContext,
  type TimelineItem,
  type TrackOptions,
} from '@dhaakon/motion';
import { toWasmError } from './errors';
import {
  assertSampleTime,
  createJsEvaluator,
  curveProblem,
  easingCode,
  idIdentity,
  numericLimits,
  trustPlan,
  type NumericCurve,
  type NumericEvaluator,
  type NumericPlan,
  type NumericTrack,
} from './numeric';
import { HostOnly, cloneValue, compileShape, snapshotValue, type ShapePlan } from './shape';
import { createWasmEvaluator, type WasmRuntime } from './wasm';

/**
 * One track of a compiled group: a `Track` description as plain data, plus the `id` its
 * values are read and delivered by. Everything `Track` accepts is accepted here except
 * `apply`/`target` (give setters to the player as `targets`) and `fill` (a group is one
 * timeline item, so `fill` belongs to the player).
 * @experimental Part of the experimental compiled engine.
 */
export interface CompiledTrackInput<T extends MotionValueShape = MotionValueShape> extends Omit<
  TrackOptions<T>,
  'apply' | 'target' | 'fill'
> {
  id: string;
}

/**
 * Why something did not run on the engine it could have. `id` is a track id, or `'*'`
 * for a note about the whole group.
 * @experimental Part of the experimental compiled engine.
 */
export interface CompileDiagnostic {
  readonly id: string;
  readonly reason: string;
}

interface AuthoredTrack extends Omit<CompiledTrackInput, 'keyframes'> {
  keyframes: Keyframe<MotionValueShape>[];
}
interface PreparedTrack {
  authored: AuthoredTrack;
  /** Detached authored values in time order: the exact values `Track` returns at its endpoints. */
  sortedValues: readonly MotionValueShape[];
  shape?: ShapePlan;
  offset: number;
}
interface PreparedPlan {
  entries: readonly PreparedTrack[];
  ir: NumericPlan;
}

/**
 * An immutable compiled group, made by `compileTracks` and played by `createCompiledPlayer`.
 * @experimental Part of the experimental compiled engine.
 */
export interface CompiledPlan {
  /** True when every track compiled to numbers. Only a portable plan can run on the compiled JS or Wasm engine. */
  readonly portable: boolean;
  /** One entry per track that needs ordinary `Track` execution, with the reason. Empty when `portable`. */
  readonly diagnostics: readonly CompileDiagnostic[];
  /** Detached, frozen copies of the inputs, preserving frame literals and easing descriptions. Recompilable. */
  readonly authored: readonly CompiledTrackInput[];
  /** The longest track's total duration, including delay and repeats. `Infinity` if any track repeats forever. */
  readonly totalDuration: number;
}
// A plan's compiled data cannot be forged by building a look-alike object or importing a second copy.
const prepared = new WeakMap<CompiledPlan, PreparedPlan>();

const TRACK_KEYS = new Set([
  'id',
  'name',
  'keyframes',
  'frameRate',
  'delay',
  'repeat',
  'repeatDelay',
  'direction',
  'easing',
]);
const KEYFRAME_KEYS = new Set(['at', 'value', 'easing']);
const DIRECTIONS: readonly string[] = ['normal', 'reverse', 'alternate', 'alternate-reverse'];
const MOVED_TRACK_KEYS: Record<string, string> = {
  apply: 'pass setters to createCompiledPlayer({ targets })',
  target: 'pass setters to createCompiledPlayer({ targets })',
  fill: 'a compiled group is one timeline item; pass fill to createCompiledPlayer({ fill })',
  yoyo: "removed in 1.0; use direction: 'alternate'",
};

/** Describe an easing as a numeric curve, or throw `HostOnly` if only JavaScript can run it. */
function curve(input: EasingInput | undefined): NumericCurve {
  // Invalid easings throw here exactly as they would in `new Track(...)`.
  const resolved = resolveEasing(input);
  // Classify the function actually resolved: a replaced built-in or a shadowed name is not the built-in.
  const description = serializeEasing(resolved);
  let result: NumericCurve;
  if (description == null || typeof description === 'function')
    throw new HostOnly('easing is a JavaScript function');
  if (typeof description === 'string') {
    if (resolveEasing(description) !== resolved)
      throw new HostOnly('easing name does not identify the supplied function');
    if (description === 'dhaakon') result = { kind: 'cubicBezier', args: [0.16, 1, 0.3, 1] };
    else if (easingCode(description) >= 0) result = { kind: description, args: [] };
    else throw new HostOnly(`easing "${description}" is a registered JavaScript function`);
  } else if (description[0] === 'spring') {
    const options = description[1] ?? {};
    result = {
      kind: 'spring',
      args: [options.stiffness ?? 170, options.damping ?? 26, options.mass ?? 1],
    };
  } else if (description[0] === 'steps') {
    result = { kind: 'steps', args: [description[1], description[2] === 'start' ? 1 : 0] };
  } else result = { kind: description[0], args: description.slice(1) as number[] };
  const problem = curveProblem(result.kind, result.args);
  if (problem) throw new HostOnly(`${problem} for numeric execution`);
  return Object.freeze({ kind: result.kind, args: Object.freeze([...result.args]) });
}

function snapshotEasing(input?: EasingInput): EasingInput | undefined {
  if (!Array.isArray(input)) return input;
  if (input[0] === 'spring')
    return Object.freeze(['spring', Object.freeze({ ...input[1] })]) as unknown as EasingInput;
  return Object.freeze([...input]) as unknown as EasingInput;
}

/** Prefix an error raised while compiling one track with that track's id, keeping its type. */
function forTrack<T>(label: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof Error && !(error instanceof HostOnly) && !error.message.startsWith(label))
      error.message = `${label}: ${error.message}`;
    throw error;
  }
}

/**
 * Compile track descriptions into an immutable plan.
 *
 * Throws, naming the track, for anything `new Track(...)` would also reject (invalid
 * times, `repeat`, `delay`, `repeatDelay`, easing) and for input a plan cannot hold
 * (missing or duplicate ids, unknown options, values that are not plain data).
 * A track that `Track` can play but numbers cannot express (a function easing, a
 * discrete value, a shape that changes between keys, a numeric limit) does not throw:
 * it is listed in `diagnostics`, `portable` is false, and the player runs the whole
 * group on ordinary `Track` objects. Pass `requirePortable` to throw instead.
 *
 * Frame and timecode literals are resolved here, once, at each track's `frameRate`
 * (default 60 fps, or 29.97 drop-frame if any literal uses `;`). A containing timeline
 * does not rebind them.
 * @experimental Part of the experimental compiled engine.
 */
export function compileTracks(
  inputs: readonly CompiledTrackInput[],
  options: { requirePortable?: boolean } = {},
): CompiledPlan {
  if (!Array.isArray(inputs))
    throw new TypeError('compileTracks expects an array of track descriptions');
  if (inputs.length > numericLimits.tracks)
    throw new RangeError(
      `compileTracks accepts at most ${numericLimits.tracks} tracks; got ${inputs.length}`,
    );
  const diagnostics: CompileDiagnostic[] = [];
  const entries: PreparedTrack[] = [];
  const tracks: NumericTrack[] = [];
  const ids = new Set<string>();
  const budget = { nodes: 4_000_000, characters: 16_000_000 };
  // The same easing input is usually shared by many segments: describe each one once.
  const curves = new Map<EasingInput | undefined, NumericCurve | HostOnly>();
  const describe = (easing: EasingInput | undefined): NumericCurve => {
    let known = curves.get(easing);
    if (known === undefined) {
      try {
        known = curve(easing);
      } catch (error) {
        if (!(error instanceof HostOnly)) throw error;
        known = error;
      }
      curves.set(easing, known);
    }
    if (known instanceof HostOnly) throw known;
    return known;
  };
  let offset = 0,
    total = 0,
    keyScalars = 0;

  for (const [index, input] of inputs.entries()) {
    if (!input || typeof input !== 'object' || typeof input.id !== 'string' || !input.id.length)
      throw new TypeError(`compileTracks: track ${index} needs a non-empty string id`);
    const label = `compileTracks "${input.id}"`;
    forTrack(label, () => {
      // Ids are compared as the UTF-8 bytes every runtime sees.
      const identity = idIdentity(input.id);
      if (identity.bytes > numericLimits.idBytes)
        throw new RangeError(
          `id is ${identity.bytes} UTF-8 bytes; the limit is ${numericLimits.idBytes}`,
        );
      if (ids.has(identity.key)) throw new Error('duplicate id; ids must be unique in a plan');
      ids.add(identity.key);
      for (const key of Object.keys(input)) {
        if (TRACK_KEYS.has(key)) continue;
        throw new TypeError(
          `unknown option "${key}"${MOVED_TRACK_KEYS[key] ? ` (${MOVED_TRACK_KEYS[key]})` : ''}`,
        );
      }
      if (!Array.isArray(input.keyframes) || !input.keyframes.length)
        throw new TypeError('needs at least one keyframe');
      for (const key of input.keyframes as Keyframe<MotionValueShape>[]) {
        if (!key || typeof key !== 'object')
          throw new TypeError('every keyframe must be an object with `at` and `value`');
        if (typeof key.at !== 'number' && typeof key.at !== 'string')
          throw new TypeError('every keyframe needs a number or string `at`');
        for (const name of Object.keys(key))
          if (!KEYFRAME_KEYS.has(name)) throw new TypeError(`unknown keyframe option "${name}"`);
      }
      const direction: Direction = input.direction ?? 'normal';
      if (!DIRECTIONS.includes(direction))
        throw new TypeError(
          `direction must be one of ${DIRECTIONS.join(', ')}; got ${String(direction)}`,
        );
      const repeat = input.repeat ?? 0;
      assertRepeat(repeat, label);

      // The same inference as `Track.frameRate`: a `;` in any authored time means drop-frame.
      const literals = [
        ...(input.keyframes as Keyframe<MotionValueShape>[]).map((key) => key.at),
        input.repeatDelay ?? 0,
        input.delay ?? 0,
      ];
      const rate = frameRate(
        input.frameRate ??
          (literals.some((literal) => typeof literal === 'string' && literal.includes(';'))
            ? '29.97df'
            : 60),
      );
      const repeatDelay = parseTime(input.repeatDelay ?? 0, rate);
      assertTime(repeatDelay, `${label} repeatDelay`);
      const delay = parseTime(input.delay ?? 0, rate);
      assertTime(delay, `${label} delay`);

      const authored: AuthoredTrack = Object.freeze({
        ...input,
        frameRate:
          input.frameRate && typeof input.frameRate === 'object'
            ? Object.freeze({ ...input.frameRate })
            : input.frameRate,
        easing: snapshotEasing(input.easing),
        keyframes: Object.freeze(
          (input.keyframes as Keyframe<MotionValueShape>[]).map((key) =>
            Object.freeze({
              ...key,
              value: snapshotValue(key.value, 0, new Set(), budget),
              easing: snapshotEasing(key.easing),
            }),
          ),
        ) as Keyframe<MotionValueShape>[],
      });
      const keys = authored.keyframes
        .map((key) => ({ ...key, time: parseTime(key.at, rate) }))
        .sort((a, b) => a.time - b.time);
      for (const key of keys) assertTime(key.time, `${label} keyframe time`);
      const duration = keys[keys.length - 1].time;
      total = Math.max(total, cycleTotalDuration({ duration, delay, repeat, repeatDelay }));

      let shape: ShapePlan | undefined;
      try {
        // Limits of the numeric plan, not errors: `Track` plays all of these.
        if (keys.length > numericLimits.keys)
          throw new HostOnly(
            `${keys.length} keyframes; the numeric limit is ${numericLimits.keys}`,
          );
        if (
          duration > numericLimits.time ||
          delay > numericLimits.time ||
          repeatDelay > numericLimits.time
        )
          throw new HostOnly(`a time beyond the numeric limit of ${numericLimits.time} ms`);
        if (repeat !== Infinity && repeat > numericLimits.repeat)
          throw new HostOnly(`repeat ${repeat}; the numeric limit is ${numericLimits.repeat}`);
        shape = compileShape(keys[0].value);
        if (shape.width > numericLimits.width)
          throw new HostOnly(
            `${shape.width} numeric channels; the limit is ${numericLimits.width}`,
          );
        const values = keys.map((key) => {
          const flat = shape!.flatten(key.value);
          for (const number of flat)
            if (!Number.isFinite(number) || Math.abs(number) > numericLimits.value)
              throw new HostOnly(`a value beyond the numeric limit of ±${numericLimits.value}`);
          return Object.freeze(flat);
        });
        const easings = keys.slice(1).map((key) => describe(key.easing ?? input.easing));
        if (
          keyScalars + shape.width * keys.length > numericLimits.scalars ||
          offset + shape.width > numericLimits.output
        )
          throw new HostOnly(
            `the plan exceeds ${numericLimits.scalars} key values or ${numericLimits.output} output values`,
          );
        tracks.push(
          Object.freeze({
            id: input.id,
            delay,
            times: Object.freeze(keys.map((key) => key.time)),
            values: Object.freeze(values),
            easings: Object.freeze(easings),
            repeat: repeat === Infinity ? -1 : repeat,
            repeatDelay,
            direction,
          }),
        );
      } catch (error) {
        if (!(error instanceof HostOnly)) throw error;
        shape = undefined;
        // A host-only track still has to be one `Track` would accept.
        for (const key of keys.slice(1)) resolveEasing(key.easing ?? input.easing);
        diagnostics.push(Object.freeze({ id: input.id, reason: error.message }));
      }
      entries.push({ authored, sortedValues: keys.map((key) => key.value), shape, offset });
      if (shape) {
        keyScalars += shape.width * keys.length;
        offset += shape.width;
      }
    });
  }
  if (options.requirePortable && diagnostics.length)
    throw new Error(
      `Portable compilation unavailable: ${diagnostics.map((item) => `${item.id}: ${item.reason}`).join('; ')}`,
    );
  // Built from checked, frozen parts: this is the plan's one validation on the JavaScript side.
  const ir = trustPlan(Object.freeze({ version: 2 as const, tracks: Object.freeze(tracks) }));
  const plan: CompiledPlan = Object.freeze({
    portable: diagnostics.length === 0,
    diagnostics: Object.freeze(diagnostics),
    authored: Object.freeze(entries.map((entry) => entry.authored)),
    totalDuration: total,
  });
  prepared.set(plan, { entries, ir });
  return plan;
}

function preparedPlan(plan: CompiledPlan): PreparedPlan {
  const found = prepared.get(plan);
  if (!found)
    throw new TypeError('Expected a plan from compileTracks(); compile the authored inputs again');
  return found;
}
/**
 * The numeric plan behind a compiled plan. On a plan that is not `portable` it holds
 * only the tracks that compiled. Internal: for tooling and conformance tests.
 */
export function numericPlanOf(plan: CompiledPlan): NumericPlan {
  return preparedPlan(plan).ir;
}

/**
 * Which evaluator a player runs on: the Rust kernel (`'wasm'`), the compiled JavaScript
 * evaluator (`'js'`), or ordinary `Track` objects (`'host'`) when the plan is not portable.
 * @experimental Part of the experimental compiled engine.
 */
export type CompiledEngine = 'wasm' | 'js' | 'host';

/**
 * @experimental Part of the experimental compiled engine.
 */
export interface CompiledPlayerOptions {
  /**
   * `'auto'` (the default) uses the Wasm kernel when a `runtime` is given and the plan is
   * portable, and compiled JavaScript otherwise; if the kernel cannot create the plan it
   * falls back to JavaScript and says why in `diagnostics`. `'wasm'` throws instead of
   * falling back. `'js'` never uses the kernel.
   */
  engine?: 'auto' | 'js' | 'wasm';
  /** A runtime from `loadWasmRuntime()`. It stays yours: disposing the player does not dispose it. */
  runtime?: WasmRuntime;
  /** Setters by track id, called in authored track order after the whole group has been sampled. */
  targets?: Readonly<Record<string, (value: MotionValueShape, context?: RenderContext) => void>>;
  /** What a containing timeline writes outside the group's range. Default `'both'`. */
  fill?: FillMode;
  name?: string;
}

/**
 * A compiled group as one timeline item: add it to a `Timeline`, or call `sampleAt` yourself.
 * @experimental Part of the experimental compiled engine.
 */
export interface CompiledPlayer extends TimelineItem {
  readonly kind: 'compiled';
  /** The evaluator selected when the player was created. It never changes afterwards. */
  readonly engine: CompiledEngine;
  /**
   * Why the group is not on a faster engine: the plan's own diagnostics, plus a `'*'`
   * entry if a supplied runtime was not used. Empty when nothing was given up.
   */
  readonly diagnostics: readonly CompileDiagnostic[];
  /** Sample every track at `ms`, then call the targets. Synchronous. */
  sampleAt(ms: number, context?: RenderContext): void;
  /**
   * The most recently sampled value of a track; its first keyframe's value before the
   * first sample; `undefined` for an unknown id or after `dispose()`. Values are plain
   * and yours to mutate: a sample never hands out an object it will reuse.
   */
  get(id: string): MotionValueShape | undefined;
  /** Release the player's evaluator. Terminal and idempotent; a `Transport` that drove it is unaffected. */
  dispose(): void;
}

const PLAYER_KEYS = new Set(['engine', 'runtime', 'targets', 'fill', 'name']);
const RENAMED_PLAYER_KEYS: Record<string, string> = { backend: 'engine', bindings: 'targets' };
const detach = (value: MotionValueShape): MotionValueShape =>
  value !== null && typeof value === 'object' && Object.isFrozen(value) ? cloneValue(value) : value;

/**
 * Create a player for a compiled plan.
 * @experimental Part of the experimental compiled engine.
 */
export function createCompiledPlayer(
  plan: CompiledPlan,
  options: CompiledPlayerOptions = {},
): CompiledPlayer {
  const { entries, ir } = preparedPlan(plan);
  for (const key of Object.keys(options)) {
    if (!PLAYER_KEYS.has(key))
      throw new TypeError(
        `createCompiledPlayer: unknown option "${key}"${RENAMED_PLAYER_KEYS[key] ? ` (renamed "${RENAMED_PLAYER_KEYS[key]}")` : ''}`,
      );
  }
  const requested = options.engine ?? 'auto';
  if (requested !== 'auto' && requested !== 'js' && requested !== 'wasm')
    throw new TypeError(
      `createCompiledPlayer: engine must be 'auto', 'js' or 'wasm'; got ${String(requested)}`,
    );
  const known = new Set(entries.map((entry) => entry.authored.id));
  for (const id of Object.keys(options.targets ?? {})) {
    if (!known.has(id)) throw new TypeError(`createCompiledPlayer: targets has no track "${id}"`);
    if (typeof options.targets![id] !== 'function')
      throw new TypeError(`createCompiledPlayer: target "${id}" must be a function`);
  }
  // A disposed runtime is a lifecycle error in the caller, not a reason to fall back.
  if (options.runtime?.disposed && requested !== 'js')
    throw new Error('createCompiledPlayer: the supplied Wasm runtime is disposed');
  if (requested === 'wasm') {
    if (!options.runtime)
      throw new Error("createCompiledPlayer: engine 'wasm' needs a runtime from loadWasmRuntime()");
    if (!plan.portable)
      throw new Error(
        `createCompiledPlayer: engine 'wasm' needs a portable plan; ${plan.diagnostics.map((item) => `${item.id}: ${item.reason}`).join('; ')}`,
      );
  }

  const diagnostics: CompileDiagnostic[] = [...plan.diagnostics];
  let evaluator: NumericEvaluator | undefined;
  if (plan.portable) {
    if (options.runtime && requested !== 'js') {
      try {
        evaluator = createWasmEvaluator(options.runtime, ir);
      } catch (error) {
        if (requested === 'wasm' || error instanceof TypeError) throw error;
        const failure = toWasmError(error);
        diagnostics.push(
          Object.freeze({
            id: '*',
            reason: `Wasm kernel could not create this plan (${failure.code}: ${failure.message}); compiled JavaScript selected`,
          }),
        );
      }
    }
    evaluator ??= createJsEvaluator(ir);
  } else if (options.runtime && requested !== 'js') {
    diagnostics.push(
      Object.freeze({
        id: '*',
        reason: 'the plan is not portable; the supplied Wasm runtime is not used',
      }),
    );
  }

  const values = new Map<string, MotionValueShape>();
  // As `Track.value`: the first keyframe's value until something is sampled.
  for (const entry of entries) values.set(entry.authored.id, cloneValue(entry.sortedValues[0]));
  const targets = entries.map((entry) =>
    Object.hasOwn(options.targets ?? {}, entry.authored.id)
      ? options.targets![entry.authored.id]
      : undefined,
  );
  let disposed = false,
    sampling = false;
  const host = evaluator
    ? []
    : entries.map((entry, i) => {
        const { id, ...description } = entry.authored;
        return new Track({
          ...description,
          apply(value, ctx) {
            if (disposed) return;
            // At its endpoints `Track` returns the authored value itself; hand out a copy.
            const sampled = detach(value);
            values.set(id, sampled);
            targets[i]?.(sampled, ctx);
          },
        });
      });

  return {
    kind: 'compiled',
    name: options.name,
    fill: options.fill,
    totalDuration: plan.totalDuration,
    engine: evaluator?.engine ?? 'host',
    diagnostics: Object.freeze(diagnostics),
    sampleAt(ms, context) {
      if (disposed) throw new Error('Compiled player is disposed');
      if (sampling)
        throw new Error(
          'Reentrant compiled sampling is not supported; use ordinary Track and Timeline objects for that',
        );
      assertSampleTime(ms);
      sampling = true;
      try {
        if (!evaluator) {
          for (const track of host) {
            if (disposed) break;
            track.sampleAt(ms, context);
          }
          return;
        }
        const numeric = evaluator.sample(ms);
        const times = evaluator.contentTimes;
        // Materialize every result before any target runs: a target that grows Wasm memory cannot detach it.
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const keyTimes = ir.tracks[i].times;
          const time = times[i];
          // The authored spelling at the endpoints (for example '#fff' or '01px') is part of Track compatibility.
          const value =
            time <= keyTimes[0]
              ? cloneValue(entry.sortedValues[0])
              : time >= keyTimes[keyTimes.length - 1]
                ? cloneValue(entry.sortedValues[keyTimes.length - 1])
                : entry.shape!.materialize(numeric, entry.offset);
          values.set(entry.authored.id, value);
        }
        for (let i = 0; i < entries.length && !disposed; i++)
          targets[i]?.(values.get(entries[i].authored.id)!, context);
      } finally {
        sampling = false;
      }
    },
    get(id) {
      return values.get(id);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        evaluator?.dispose();
      } finally {
        values.clear();
      }
    },
  };
}
