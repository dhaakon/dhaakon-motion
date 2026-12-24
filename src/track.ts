import { interpolate, type MotionValueShape } from './interpolate';
import { resolveEasing, serializeEasing, type EasingFunction, type EasingInput } from './easing';
import {
  frameRate as resolveFrameRate,
  parseTime,
  type FrameRateInput,
  type TimeInput,
} from './time';
import {
  assertRepeat,
  assertTime,
  sampleCycle,
  totalDuration as cycleTotalDuration,
  type Direction,
} from './cycle';
import type { FillMode, RenderContext, TimelineItem } from './items';
import { MotionValue } from './core';
import { assertDirection, assertFill, rejectOptions } from './validate';

/** One value at a point in time. `easing` describes the segment *ending* at this key (ignored on the first key). */
export interface Keyframe<T> {
  at: TimeInput;
  value: T;
  easing?: EasingInput;
}

export interface TrackOptions<T extends MotionValueShape> {
  keyframes: Keyframe<T>[];
  /** How a sampled value is written. Required unless `target` is given. */
  apply?: (value: T, ctx?: RenderContext) => void;
  /** Convenience for `apply: (v) => target.set(v)`. */
  target?: MotionValue<T>;
  name?: string;
  /** Resolves frame/timecode `at` values. */
  frameRate?: FrameRateInput;
  /** Time before the first lap starts, during which the first keyframe's value holds. */
  delay?: TimeInput;
  /** Extra laps after the first: a non-negative integer or `Infinity`. */
  repeat?: number;
  repeatDelay?: TimeInput;
  direction?: Direction;
  /** Default easing for every segment that doesn't specify its own. */
  easing?: EasingInput;
  /** What a containing timeline writes outside this track's range. Default `'both'`. */
  fill?: FillMode;
}

/** A multi-keyframe animation track — the N-keyframe generalization of a two-key `Tween`. */
export class Track<T extends MotionValueShape> implements TimelineItem {
  readonly kind = 'track' as const;
  name?: string;
  fill: FillMode;
  /** The value most recently sampled; the first keyframe's value until then. */
  value: T;
  private resolvedKeyframes: ReadonlyArray<{ at: number; value: T }> = [];
  private authoredKeyframes: Keyframe<T>[];

  private segments: Array<{ from: number; to: number; ease: EasingFunction }> = [];
  private apply: (value: T, ctx?: RenderContext) => void;
  private repeat: number;
  private repeatDelay: number;
  private repeatDelayInput: TimeInput;
  private delay = 0;
  private delayInput: TimeInput;
  private direction: Direction;
  private explicitRateInput?: FrameRateInput;
  private inheritedRateInput?: FrameRateInput;
  private defaultEasing?: EasingInput;

  constructor(options: TrackOptions<T>) {
    rejectOptions(options, 'Track', {
      yoyo: "does not exist; use direction: 'alternate'",
      ease: 'does not exist; use easing',
    });
    if (!options.apply && !options.target)
      throw new Error('Track needs either `apply` or `target`.');
    this.name = options.name;
    this.apply = options.apply ?? ((value) => options.target!.set(value));
    this.repeat = options.repeat ?? 0;
    assertRepeat(this.repeat, 'Track');
    this.repeatDelayInput = options.repeatDelay ?? 0;
    this.repeatDelay = 0;
    this.delayInput = options.delay ?? 0;
    this.fill = options.fill ?? 'both';
    assertFill(this.fill, 'Track');
    this.direction = options.direction ?? 'normal';
    assertDirection(this.direction, 'Track');
    this.explicitRateInput = options.frameRate;
    this.defaultEasing = options.easing;
    this.authoredKeyframes = options.keyframes.map((key) => ({ ...key }));

    if (!options.keyframes.length) throw new Error('Track needs at least one keyframe.');
    this.resolveTiming();
    this.value = this.resolvedKeyframes[0].value;
  }

  get keyframes() {
    return this.resolvedKeyframes;
  }
  /** Resolved timing plus complete segment/playback metadata for runtime sheet serialization. */
  serializationOptions() {
    return {
      keyframes: this.keyframes.map((key, index) => ({
        ...key,
        ...(index ? { easing: serializeEasing(this.segments[index - 1].ease) } : {}),
      })),
      ...(this.delay ? { delay: this.delay } : {}),
      repeat: this.repeat,
      repeatDelay: this.repeatDelay,
      direction: this.direction,
    };
  }
  get frameRate() {
    const authored = [
      ...this.authoredKeyframes.map((keyframe) => keyframe.at),
      this.repeatDelayInput,
      this.delayInput,
    ];
    const provisional = authored.some((input) => typeof input === 'string' && input.includes(';'))
      ? '29.97df'
      : 60;
    return resolveFrameRate(this.explicitRateInput ?? this.inheritedRateInput ?? provisional);
  }
  bindFrameRate(rate: FrameRateInput) {
    this.inheritedRateInput = rate;
    this.resolveTiming();
  }

  private resolveTiming() {
    const rate = this.frameRate;
    const resolved = this.authoredKeyframes
      .map((key) => ({ at: parseTime(key.at, rate), value: key.value, easing: key.easing }))
      .sort((a, b) => a.at - b.at);
    for (const key of resolved) assertTime(key.at, 'Track keyframe time');
    this.resolvedKeyframes = resolved.map(({ at, value }) => ({ at, value }));
    this.repeatDelay = parseTime(this.repeatDelayInput, rate);
    this.delay = parseTime(this.delayInput, rate);
    assertTime(this.repeatDelay, 'Track repeatDelay');
    assertTime(this.delay, 'Track delay');
    this.segments = [];
    for (let i = 1; i < resolved.length; i += 1) {
      this.segments.push({
        from: resolved[i - 1].at,
        to: resolved[i].at,
        ease: resolveEasing(resolved[i].easing ?? this.defaultEasing),
      });
    }
  }

  /** Content length: the last keyframe's time. */
  get duration() {
    return this.keyframes.at(-1)?.at ?? 0;
  }
  get totalDuration() {
    return cycleTotalDuration({
      duration: this.duration,
      delay: this.delay,
      repeat: this.repeat,
      repeatDelay: this.repeatDelay,
    });
  }

  /** Pure: the interpolated value at a content-local time, without writing it anywhere. */
  valueAt(ms: number): T {
    const first = this.keyframes[0];
    const last = this.keyframes.at(-1)!;
    if (this.keyframes.length === 1 || ms <= first.at) return first.value;
    if (ms >= last.at) return last.value;
    // Lower bound preserves the old findIndex rule at duplicate-time keys.
    let low = 0;
    let high = this.segments.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (ms <= this.segments[mid].to) high = mid;
      else low = mid + 1;
    }
    const index = low;
    const segment = this.segments[index];
    const from = this.keyframes[index];
    const to = this.keyframes[index + 1];
    const span = segment.to - segment.from;
    const t = span <= 0 ? 1 : (ms - segment.from) / span;
    return interpolate(from.value, to.value, segment.ease(Math.max(0, Math.min(1, t))));
  }

  sampleAt(localMs: number, ctx?: RenderContext) {
    const spec = {
      duration: this.duration,
      delay: this.delay,
      repeat: this.repeat,
      repeatDelay: this.repeatDelay,
      direction: this.direction,
      reversed: false,
    };
    const { progress, cycleTime } = sampleCycle(spec, localMs);
    this.value = this.valueAt(
      Number.isFinite(this.duration) ? progress * this.duration : cycleTime,
    );
    this.apply(this.value, ctx);
  }
}

/** `new Track({ target, keyframes, ...options })`, accepting either a `MotionValue` or a plain setter as the first argument. */
export function track<T extends MotionValueShape>(
  target: MotionValue<T> | ((value: T) => void),
  keyframes: Keyframe<T>[],
  options: Omit<TrackOptions<T>, 'keyframes' | 'apply' | 'target'> = {},
): Track<T> {
  return target instanceof MotionValue
    ? new Track<T>({ ...options, keyframes, target })
    : new Track<T>({ ...options, keyframes, apply: target });
}
