import { type EasingFunction, type EasingInput, resolveEasing } from './easing';
import { interpolate, type MotionValueShape } from './interpolate';
import { scheduler, type FrameScheduler, type FrameTask } from './scheduler';
import {
  assertRepeat,
  assertTime,
  lapIndex,
  sampleCycle,
  type CycleSample,
  type Direction,
} from './cycle';
import type { FillMode, RenderContext, TimelineItem } from './items';
import {
  frameRate,
  msToFrame,
  parseTime,
  type FrameRate,
  type FrameRateInput,
  type TimeInput,
} from './time';
import { msToTimecode, type Timecode } from './timecode';
import { Track } from './track';
import { assertDirection, assertFill, rejectOptions } from './validate';
import { InertiaItem, SpringItem, type InertiaOptions, type PhysicsSpringOptions } from './physics';

export type TweenState = 'idle' | 'delayed' | 'running' | 'paused' | 'finished' | 'cancelled';
export interface PropertyRange {
  start: number;
  end: number;
  unit?: string;
}
export interface TweenOptions<T extends MotionValueShape = number> {
  name?: string;
  from?: T;
  to?: T;
  curve?: [T, T] | Line;
  properties?: Record<string, PropertyRange>;
  node?: HTMLElement | null;
  /** Milliseconds, seconds (`'1.5s'`), frames (`'36f'`), or SMPTE timecode. Frame forms inherit their parent Transport/Timeline rate unless `frameRate` is explicit. */
  duration?: TimeInput;
  delay?: TimeInput;
  /** Extra laps after the first: a non-negative integer or `Infinity`. */
  repeat?: number;
  repeatDelay?: TimeInput;
  direction?: Direction;
  frameRate?: FrameRateInput;
  easing?: EasingInput;
  /** What a containing timeline writes outside this tween's range. Default `'both'`. */
  fill?: FillMode;
  autoplay?: boolean;
  onStart?: (tween: Tween<T>) => void;
  onUpdate?: (value: T, progress: number, tween: Tween<T>) => void;
  onComplete?: (tween: Tween<T>) => void;
  scheduler?: FrameScheduler;
}

const REMOVED_OPTIONS = {
  yoyo: "was removed in 1.0; use direction: 'alternate'",
  ease: 'was removed in 1.0; use easing',
  onBegin: 'was removed in 1.0; use onStart',
  onEnd: 'was removed in 1.0; use onComplete',
};

export class Line {
  readonly curves: [number[], number[]];
  constructor(start: number[], end: number[]) {
    if (start.length !== end.length)
      throw new Error(`Uneven amount of lines: ${start.length} != ${end.length}`);
    this.curves = [start.slice(), end.slice()];
  }
  value(progress: number) {
    return interpolate(this.curves[0], this.curves[1], progress);
  }
}

export class Tween<T extends MotionValueShape = number> implements TimelineItem {
  static Line = Line;
  readonly kind = 'tween' as const;
  name?: string;
  duration = 300;
  delay = 0;
  repeat = 0;
  repeatDelay = 0;
  direction: Direction = 'normal';
  fill: FillMode = 'both';
  state: TweenState = 'idle';
  isAnimating = false;
  isPaused = false;
  isReversed = false;
  node: HTMLElement | null = null;
  properties?: Record<string, PropertyRange>;
  from: T = 0 as T;
  toValue: T = 1 as T;
  easing: EasingFunction = resolveEasing();
  onStart?: TweenOptions<T>['onStart'];
  onUpdate?: TweenOptions<T>['onUpdate'];
  onComplete?: TweenOptions<T>['onComplete'];
  value: T = this.from;
  progress = 0;
  elapsed = 0;
  /**
   * Resolves with this tween whenever a run ends: it finished, was cancelled, or was stopped.
   * Read `state` to tell which (`'finished'`, `'cancelled'`, or `'idle'` after `stop()`).
   * Playing again after a run has ended replaces this promise.
   */
  finished: Promise<this>;
  private sampledTime = 0;
  private durationInput: TimeInput = 300;
  private delayInput: TimeInput = 0;
  private repeatDelayInput: TimeInput = 0;
  private explicitRateInput?: FrameRateInput;
  private inheritedRateInput?: FrameRateInput;
  private frameLoop: FrameScheduler = scheduler;
  private startedAt = 0;
  private removeFrame?: () => void;
  private resolveFinished!: (tween: this) => void;
  private runPending = false;
  private runSettled = false;
  private autoplayPending = false;

  constructor(options: TweenOptions<T> = {}) {
    this.finished = this.newFinishedPromise();
    this.configure(options);
    if (options.autoplay) {
      this.autoplayPending = true;
      queueMicrotask(() => {
        if (this.autoplayPending) this.play();
      });
    }
  }

  configure(options: TweenOptions<T>) {
    rejectOptions(options, 'Tween', REMOVED_OPTIONS);
    if (options.name !== undefined) this.name = options.name;
    if (options.node !== undefined) this.node = options.node;
    if (options.repeat !== undefined) {
      assertRepeat(options.repeat, 'Tween');
      this.repeat = options.repeat;
    }
    if (options.direction !== undefined) {
      assertDirection(options.direction, 'Tween');
      this.direction = options.direction;
    }
    if (options.fill !== undefined) {
      assertFill(options.fill, 'Tween');
      this.fill = options.fill;
    }
    if (options.onStart !== undefined) this.onStart = options.onStart;
    if (options.onUpdate !== undefined) this.onUpdate = options.onUpdate;
    if (options.onComplete !== undefined) this.onComplete = options.onComplete;
    if (options.duration !== undefined) this.durationInput = options.duration;
    if (options.delay !== undefined) this.delayInput = options.delay;
    if (options.repeatDelay !== undefined) this.repeatDelayInput = options.repeatDelay;
    if (options.frameRate !== undefined) this.explicitRateInput = options.frameRate;
    this.resolveTiming();
    if (options.scheduler) this.frameLoop = options.scheduler;
    if (options.easing !== undefined) this.easing = resolveEasing(options.easing);
    if (options.curve instanceof Line) {
      this.from = options.curve.curves[0] as T;
      this.toValue = options.curve.curves[1] as T;
    } else if (options.curve) [this.from, this.toValue] = options.curve;
    if (options.from !== undefined) this.from = options.from;
    if (options.to !== undefined) this.toValue = options.to;
    if (options.properties) {
      this.properties = options.properties;
      this.from = Object.fromEntries(
        Object.entries(options.properties).map(([key, range]) => [key, range.start]),
      ) as T;
      this.toValue = Object.fromEntries(
        Object.entries(options.properties).map(([key, range]) => [key, range.end]),
      ) as T;
    }
    this.value = this.from;
    return this;
  }

  /** Stop, then apply new options. The tween is left idle at its new start value. */
  to(options: TweenOptions<T>) {
    this.stop();
    return this.configure(options);
  }
  play(options?: TweenOptions<T>) {
    this.autoplayPending = false;
    if (options) this.configure(options);
    if (this.isAnimating) return this;
    if (this.state === 'finished' || this.state === 'cancelled') this.elapsed = 0;
    if (this.runSettled) {
      this.finished = this.newFinishedPromise();
      this.runSettled = false;
    }
    this.runPending = true;
    this.isAnimating = true;
    this.isPaused = false;
    this.state = this.elapsed < this.delay ? 'delayed' : 'running';
    this.startedAt = this.frameLoop.now() - this.elapsed;
    this.removeFrame = this.frameLoop.add(this.advance);
    // Last, so that a `pause()`, `stop()` or `cancel()` in the handler has a run to act on.
    if (this.elapsed === 0) this.onStart?.(this);
    return this;
  }
  pause() {
    this.autoplayPending = false;
    if (!this.isAnimating) return this;
    this.removeFrame?.();
    this.isAnimating = false;
    this.isPaused = true;
    this.state = 'paused';
    return this;
  }
  /** Halt and rewind to the start value. Settles `finished` if a run was in progress. */
  stop() {
    this.autoplayPending = false;
    this.removeFrame?.();
    this.isAnimating = false;
    this.isPaused = false;
    this.state = 'idle';
    this.elapsed = 0;
    this.sampleAt(0);
    this.settle();
    return this;
  }
  /** Halt where it is. Settles `finished` if a run was in progress. */
  cancel() {
    this.autoplayPending = false;
    this.removeFrame?.();
    this.isAnimating = false;
    this.isPaused = false;
    this.state = 'cancelled';
    this.settle();
    return this;
  }
  /** Turn round where it is: a finite tween runs back to its start through every lap and repeat delay it has passed, an endless one within its current lap. */
  reverse() {
    const active = Math.max(0, this.elapsed - this.delay);
    this.isReversed = !this.isReversed;
    if (this.repeat === Infinity) {
      const cycleDuration = this.duration + this.repeatDelay;
      const iteration = cycleDuration > 0 ? lapIndex(active, cycleDuration) : 0;
      const cycleTime = Math.min(this.duration, Math.max(0, active - iteration * cycleDuration));
      this.elapsed =
        this.delay + iteration * cycleDuration + Math.max(0, this.duration - cycleTime);
    } else this.elapsed = this.delay + Math.max(0, this.activeDuration - active);
    if (this.isAnimating) this.startedAt = this.frameLoop.now() - this.elapsed;
    this.sampleAt(this.elapsed);
    return this;
  }
  seek(progress: number) {
    const seekDuration = this.repeat === Infinity ? this.duration : this.activeDuration;
    return this.seekTime(this.delay + Math.max(0, Math.min(1, progress)) * seekDuration);
  }
  seekTime(milliseconds: number) {
    if (!Number.isFinite(milliseconds)) return this;
    this.elapsed = Math.max(0, Math.min(this.totalDuration, milliseconds));
    this.sampleAt(this.elapsed);
    if (this.isAnimating) this.startedAt = this.frameLoop.now() - this.elapsed;
    return this;
  }
  setDuration(duration: TimeInput, rate?: FrameRateInput) {
    this.durationInput = duration;
    if (rate !== undefined) this.explicitRateInput = rate;
    this.resolveTiming();
    return this;
  }
  /** Effective timebase for authored frame/SMPTE fields. A standalone `;` timecode provisionally implies 29.97df until attached. */
  get frameRate(): FrameRate {
    const authored = [this.durationInput, this.delayInput, this.repeatDelayInput];
    const provisional = authored.some((input) => typeof input === 'string' && input.includes(';'))
      ? '29.97df'
      : 60;
    return frameRate(this.explicitRateInput ?? this.inheritedRateInput ?? provisional);
  }
  /** Called by Timeline/Transport attachment. An explicit `frameRate` option is never overwritten. */
  bindFrameRate(rate: FrameRateInput) {
    this.inheritedRateInput = rate;
    this.resolveTiming();
  }
  /** The frame index the tween's active time falls in, at `rate` (default 60 fps). Floor-based: matches which frame is on screen. */
  frameAt(rate: FrameRateInput = 60) {
    return msToFrame(Math.max(0, this.elapsed - this.delay), frameRate(rate));
  }
  /** The SMPTE timecode for the tween's active time, at `rate`. */
  timecodeAt(rate: FrameRateInput): Timecode {
    return msToTimecode(Math.max(0, this.elapsed - this.delay), frameRate(rate));
  }
  /** A finite reversed run is the forward run read backwards, laps, directions and repeat delays included. */
  private get mirrored() {
    return (
      this.isReversed &&
      this.duration > 0 &&
      Number.isFinite(this.duration) &&
      this.repeat !== Infinity
    );
  }
  private cycleAt(milliseconds: number): CycleSample {
    const mirrored = this.mirrored;
    return sampleCycle(
      {
        duration: this.duration,
        delay: this.delay,
        repeat: this.repeat,
        repeatDelay: this.repeatDelay,
        direction: this.direction,
        reversed: this.isReversed && !mirrored,
      },
      mirrored ? this.totalDuration - Math.max(0, milliseconds - this.delay) : milliseconds,
    );
  }
  /** Derivative for increasing sampled local time, in units/ms; stationary phases return zero. */
  instantaneousVelocity(): T | number {
    if (
      !(this.duration > 0) ||
      !Number.isFinite(this.duration) ||
      this.sampledTime < this.delay ||
      this.sampledTime >= this.totalDuration
    )
      return 0;
    const { active, iteration } = this.cycleAt(this.sampledTime);
    // Read backwards, a lap starts out from its far end and only what lies beyond that is a hold.
    const intoLap = active - iteration * (this.duration + this.repeatDelay);
    if (this.mirrored ? intoLap > this.duration * (1 + 1e-9) : intoLap >= this.duration) return 0;
    const alternating = this.direction === 'alternate' || this.direction === 'alternate-reverse';
    const startsReverse = this.direction === 'reverse' || this.direction === 'alternate-reverse';
    const reversed = (startsReverse !== (alternating && iteration % 2 === 1)) !== this.isReversed;
    const epsilon = 1e-4;
    const before = this.easing(Math.max(0, this.progress - epsilon));
    const after = this.easing(Math.min(1, this.progress + epsilon));
    const span = Math.min(1, this.progress + epsilon) - Math.max(0, this.progress - epsilon);
    const slope = span > 0 ? (after - before) / span : 0;
    return scaleVelocity(
      velocityBetween(this.from, this.toValue, this.duration),
      reversed ? -slope : slope,
    ) as T | number;
  }
  /**
   * A two-keyframe `Track` with this tween's `from`/`to`/`duration`/`delay`/`easing`/`repeat`/`repeatDelay`/`direction`.
   * Its `apply` forwards sampled values to this tween's own `onUpdate` (progress is not recomputed — read `value` from the callback).
   */
  toTrack() {
    return new Track<T>({
      name: this.name,
      keyframes: [
        { at: 0, value: this.from },
        { at: this.duration, value: this.toValue, easing: this.easing },
      ],
      delay: this.delay,
      repeat: this.repeat,
      repeatDelay: this.repeatDelay,
      direction: this.direction,
      fill: this.fill,
      apply: (value) => {
        this.value = value;
        this.onUpdate?.(value, this.progress, this);
      },
    });
  }
  get activeDuration() {
    return this.repeat === Infinity
      ? Infinity
      : this.duration * (this.repeat + 1) + this.repeatDelay * this.repeat;
  }
  get totalDuration() {
    return this.delay + this.activeDuration;
  }

  sampleAt(milliseconds: number, _ctx?: RenderContext) {
    this.sampledTime = milliseconds;
    this.progress = this.cycleAt(milliseconds).progress;
    this.value = interpolate(this.from, this.toValue, this.easing(this.progress));
    if (
      this.node &&
      this.properties &&
      typeof this.value === 'object' &&
      !Array.isArray(this.value)
    ) {
      for (const [key, value] of Object.entries(this.value))
        this.node.style.setProperty(key, `${value}${this.properties[key]?.unit ?? ''}`);
    }
    this.onUpdate?.(this.value, this.progress, this);
    return this.value;
  }

  // Never asks the scheduler to drop the task: `removeFrame` does, and a handler may have
  // added it again (to loop, or to restart) by the time this returns.
  private advance: FrameTask = (time) => {
    this.elapsed = Math.min(this.totalDuration, Math.max(0, time - this.startedAt));
    this.state = this.elapsed < this.delay ? 'delayed' : 'running';
    try {
      this.sampleAt(this.elapsed);
    } finally {
      // `onUpdate` may have thrown, which must not keep the last frame coming back, or have
      // paused, cancelled or moved this tween, which then has not finished.
      if (this.isAnimating && this.elapsed >= this.totalDuration) this.complete();
    }
  };
  private complete() {
    this.removeFrame?.();
    this.isAnimating = false;
    this.isPaused = false;
    this.state = 'finished';
    // Before the handler: this run is over even if the handler throws or starts another.
    this.settle();
    this.onComplete?.(this);
  }
  private resolveTiming() {
    const rate = this.frameRate;
    const duration = parseTime(this.durationInput, rate);
    const delay = parseTime(this.delayInput, rate);
    const repeatDelay = parseTime(this.repeatDelayInput, rate);
    assertTime(duration, 'Tween duration', true);
    assertTime(delay, 'Tween delay');
    assertTime(repeatDelay, 'Tween repeatDelay');
    this.duration = duration;
    this.delay = delay;
    this.repeatDelay = repeatDelay;
  }
  private settle() {
    if (!this.runPending) return;
    this.runPending = false;
    this.runSettled = true;
    this.resolveFinished(this);
  }
  private newFinishedPromise() {
    return new Promise<this>((resolve) => {
      this.resolveFinished = resolve;
    });
  }
}

/** A value that has not been written for this long, in milliseconds, is standing still. */
const VELOCITY_WINDOW = 50;
/** The shortest time, in milliseconds, over which a velocity is measured: half a frame at 60 Hz. */
const VELOCITY_SPAN = 8;

class MotionValueImpl<T extends MotionValueShape> {
  private listeners = new Set<() => void>();
  private animation?: { cancel(): unknown; readonly isAnimating: boolean };
  /** The earlier write that velocity is measured from, and the one that takes its place next. */
  private from?: { value: T; at: number };
  private next?: { value: T; at: number };
  private explicitVelocity?: T | number;
  private updatedAtValue: number;
  /** When the latest write was made on the scheduler's clock, whatever time it was given. */
  private writtenAt: number;
  constructor(private current: T) {
    this.writtenAt = scheduler.now();
    this.updatedAtValue = this.writtenAt;
  }
  get() {
    return this.current;
  }
  get updatedAt() {
    return this.updatedAtValue;
  }
  /**
   * Units per millisecond, measured over at least 8 ms. Zero once the value has gone 50 ms without a
   * write, unless an animation it started is still running.
   */
  get velocity(): T | number {
    if (!this.animation?.isAnimating && scheduler.now() - this.writtenAt > VELOCITY_WINDOW)
      return 0;
    if (this.explicitVelocity !== undefined) return this.explicitVelocity;
    const elapsed = this.from ? this.updatedAt - this.from.at : 0;
    if (!(elapsed >= VELOCITY_SPAN)) return 0;
    return velocityBetween(this.from!.value, this.current, elapsed) as T | number;
  }
  set(value: T, time?: number) {
    this.write(value, undefined, time);
  }
  setWithVelocity(value: T, velocity: T | number, time?: number) {
    this.write(value, velocity, time);
  }
  private write(value: T, velocity: T | number | undefined, time?: number) {
    const changed = !Object.is(value, this.current);
    this.writtenAt = scheduler.now();
    const at = time ?? this.writtenAt;
    this.moveReference(at);
    this.current = value;
    this.updatedAtValue = at;
    this.explicitVelocity = velocity;
    if (changed) for (const listener of this.listeners) listener();
  }
  /**
   * Pointer events arrive in bursts, and a release can follow right behind a frame. A distance
   * divided by the fraction of a millisecond between two such writes is not a speed.
   */
  private moveReference(at: number) {
    const last = { value: this.current, at: this.updatedAtValue };
    const gap = at - last.at;
    if (gap < 0 || gap > VELOCITY_WINDOW) this.from = this.next = undefined;
    else if (gap >= VELOCITY_SPAN) {
      this.from = last;
      this.next = undefined;
    } else if (this.next && at - this.next.at >= VELOCITY_SPAN) {
      this.from = this.next;
      this.next = last;
    } else this.next ??= last;
  }
  /** Listeners take no arguments; read the new value with `get()`. Returns an unsubscribe function. */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  animate(to: T, options: Omit<TweenOptions<T>, 'from' | 'to' | 'onUpdate'> = {}): Tween<T> {
    this.stop();
    const tween = new Tween<T>({
      ...options,
      from: this.current,
      to,
      onUpdate: (value, _progress, active) =>
        this.setWithVelocity(value, active.instantaneousVelocity()),
    }).play();
    this.animation = tween;
    return tween;
  }
  spring(to: T, options: PhysicsSpringOptions<T> = {}) {
    // Read before stopping: the animation being replaced is what says the value is moving.
    const velocity = options.velocity ?? this.velocity;
    this.stop();
    const item = new SpringItem<T>({
      ...options,
      from: this.current,
      to,
      velocity,
      onUpdate: (value, velocity) => this.setWithVelocity(value, velocity),
      autoplay: true,
    });
    this.animation = item;
    return item;
  }
  /** Exponential decay from the current velocity. Scalar values only: decay each axis of a vector with its own `MotionValue`. */
  decay(this: MotionValueImpl<number>, options: InertiaOptions<number> = {}) {
    const velocity = options.velocity ?? this.velocity;
    this.stop();
    const item = new InertiaItem<number>({
      ...options,
      from: this.current,
      velocity,
      onUpdate: (value, velocity) => this.setWithVelocity(value, velocity as number),
      autoplay: true,
    });
    this.animation = item;
    return item;
  }
  stop() {
    this.animation?.cancel();
    this.animation = undefined;
  }
}

/** An observable value with a velocity, the write target for tweens, tracks, springs and gestures. */
export type MotionValue<T extends MotionValueShape> = MotionValueImpl<T>;
// The overloads widen a literal argument, so `new MotionValue(0)` is a
// `MotionValue<number>` rather than a `MotionValue<0>` that rejects every other number.
export const MotionValue = MotionValueImpl as unknown as {
  new (initial: number): MotionValue<number>;
  new (initial: string): MotionValue<string>;
  new (initial: boolean): MotionValue<boolean>;
  new <T extends MotionValueShape>(initial: T): MotionValue<T>;
  readonly prototype: MotionValue<any>;
};

function velocityBetween(
  from: MotionValueShape,
  to: MotionValueShape,
  milliseconds: number,
): MotionValueShape | number {
  if (typeof from === 'number' && typeof to === 'number') return (to - from) / milliseconds;
  if (Array.isArray(from) && Array.isArray(to))
    return from.map((value, index) =>
      velocityBetween(value, to[index] ?? value, milliseconds),
    ) as MotionValueShape;
  if (from && to && typeof from === 'object' && typeof to === 'object') {
    const output: Record<string, MotionValueShape> = {};
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      const a = (from as Record<string, MotionValueShape | undefined>)[key];
      const b = (to as Record<string, MotionValueShape | undefined>)[key];
      output[key] =
        a == null || b == null ? 0 : (velocityBetween(a, b, milliseconds) as MotionValueShape);
    }
    return output;
  }
  return 0;
}

function scaleVelocity(value: MotionValueShape | number, scale: number): MotionValueShape | number {
  if (typeof value === 'number') return value * scale;
  if (Array.isArray(value))
    return value.map((entry) => scaleVelocity(entry, scale)) as MotionValueShape;
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, scaleVelocity(entry!, scale)]),
    ) as MotionValueShape;
  return 0;
}

/** Play a tween from `from` to `to`. A literal pair widens: `animate(0, 100)` is a `Tween<number>`. */
export function animate(
  from: number,
  to: number,
  options?: Omit<TweenOptions<number>, 'from' | 'to'>,
): Tween<number>;
export function animate(
  from: string,
  to: string,
  options?: Omit<TweenOptions<string>, 'from' | 'to'>,
): Tween<string>;
export function animate<T extends MotionValueShape>(
  from: T,
  to: T,
  options?: Omit<TweenOptions<T>, 'from' | 'to'>,
): Tween<T>;
export function animate<T extends MotionValueShape>(
  from: T,
  to: T,
  options: Omit<TweenOptions<T>, 'from' | 'to'> = {},
): Tween<T> {
  return new Tween<T>({ ...options, from, to }).play();
}
export function stagger(interval = 60, { start = 0 } = {}) {
  return (index: number) => start + index * interval;
}
