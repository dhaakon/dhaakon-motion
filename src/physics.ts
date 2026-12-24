import type { MotionValueShape } from './interpolate';
import type { FillMode, TimelineItem } from './items';
import { scheduler, type FrameScheduler, type FrameTask } from './scheduler';
import { frameRate, parseTime, type FrameRateInput, type TimeInput } from './time';
import { assertFill } from './validate';

export type VelocityShape<T> = T extends number
  ? number
  : T extends readonly unknown[]
    ? { [K in keyof T]: number }
    : T extends object
      ? { [K in keyof T]: number }
      : number;

export interface PhysicsSpringOptions<T = number> {
  stiffness?: number;
  damping?: number;
  mass?: number;
  velocity?: number | T;
  /** How close to the target counts as arrived. Default: a ten-thousandth of how far the value travels, at most 0.01. */
  restDelta?: number;
  /** Units per millisecond. Default: the same number as `restDelta`'s default, for each channel. */
  restSpeed?: number;
  /** With `duration`: 0 (the default) does not overshoot, 1 overshoots most. */
  bounce?: number;
  /** How long the spring runs. Replaces `stiffness`, and `damping` too unless that is given. */
  duration?: TimeInput;
  frameRate?: FrameRateInput;
  scheduler?: FrameScheduler;
}

export interface InertiaOptions<T = number> {
  velocity?: number | T;
  power?: number;
  timeConstant?: number;
  min?: number;
  max?: number;
  /** Bounds spring by default; false stops at the first bound without overshoot. */
  bounce?: PhysicsSpringOptions<T> | false;
  /** The speed, in units per millisecond, at which the glide leaves its exponential for a settling tail of two time constants. Default 0.01. */
  restDelta?: number;
  /** Changes the exponential amplitude to target - from (and therefore its initial velocity). */
  modifyTarget?(projected: number): number;
  scheduler?: FrameScheduler;
}

type ScalarState = { value: number; velocity: number };

/** A spring's options resolved to what its equation of motion needs. */
interface SpringMotion {
  /** Undamped angular frequency, in radians per second. */
  omega0: number;
  /** Decay rate, per second. */
  alpha: number;
  /** Set when `duration` alone decides how long the spring runs. */
  duration?: number;
}
function springMotion(options: PhysicsSpringOptions<unknown>): SpringMotion {
  const mass = Math.max(0.0001, options.mass ?? 1);
  const duration =
    options.duration == null
      ? undefined
      : Math.max(1, parseTime(options.duration, frameRate(options.frameRate ?? 60)));
  const stiffness =
    duration == null
      ? Math.max(0.0001, options.stiffness ?? 170)
      : stiffnessFor(duration, options.bounce, mass);
  const damping =
    options.damping ??
    (duration == null ? 26 : 2 * dampingRatio(options.bounce) * Math.sqrt(stiffness * mass));
  return {
    omega0: Math.sqrt(stiffness / mass),
    alpha: Math.max(0, damping) / (2 * mass),
    duration: options.damping == null ? duration : undefined,
  };
}

function scalarSpring(
  from: number,
  to: number,
  velocityMs: number,
  milliseconds: number,
  { omega0, alpha }: SpringMotion,
): ScalarState {
  const t = Math.max(0, milliseconds) / 1000;
  const v0 = velocityMs * 1000;
  const y0 = from - to;
  let y: number;
  let velocity: number;
  if (alpha < omega0 - 1e-7) {
    const wd = Math.sqrt(omega0 * omega0 - alpha * alpha);
    const b = (v0 + alpha * y0) / wd;
    const cos = Math.cos(wd * t);
    const sin = Math.sin(wd * t);
    const decay = Math.exp(-alpha * t);
    y = decay * (y0 * cos + b * sin);
    velocity = decay * ((-alpha * y0 + b * wd) * cos + (-alpha * b - y0 * wd) * sin);
  } else if (alpha > omega0 + 1e-7) {
    const root = Math.sqrt(alpha * alpha - omega0 * omega0);
    const r1 = -alpha + root;
    const r2 = -alpha - root;
    const a = (v0 - r2 * y0) / (r1 - r2);
    const b = y0 - a;
    y = a * Math.exp(r1 * t) + b * Math.exp(r2 * t);
    velocity = a * r1 * Math.exp(r1 * t) + b * r2 * Math.exp(r2 * t);
  } else {
    const b = v0 + alpha * y0;
    const decay = Math.exp(-alpha * t);
    y = (y0 + b * t) * decay;
    velocity = (b - alpha * (y0 + b * t)) * decay;
  }
  return { value: to + y, velocity: velocity / 1000 };
}

function numericVelocity(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function mapSpring(
  from: MotionValueShape,
  to: MotionValueShape,
  velocity: unknown,
  time: number,
  motion: SpringMotion,
): { value: MotionValueShape; velocity: MotionValueShape | number } {
  if (typeof from === 'number' && typeof to === 'number')
    return scalarSpring(from, to, numericVelocity(velocity), time, motion);
  if (Array.isArray(from) && Array.isArray(to)) {
    const states = from.map((item, index) =>
      mapSpring(
        item,
        to[index] ?? item,
        Array.isArray(velocity) ? velocity[index] : 0,
        time,
        motion,
      ),
    );
    return {
      value: states.map((state) => state.value) as any,
      velocity: states.map((state) => state.velocity) as any,
    };
  }
  if (from && to && typeof from === 'object' && typeof to === 'object') {
    const values: Record<string, MotionValueShape> = {};
    const velocities: Record<string, MotionValueShape> = {};
    const v = velocity && typeof velocity === 'object' ? (velocity as Record<string, unknown>) : {};
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      const a = (from as Record<string, MotionValueShape | undefined>)[key];
      const b = (to as Record<string, MotionValueShape | undefined>)[key];
      if (a == null || b == null) {
        values[key] = (b ?? a)!;
        velocities[key] = 0;
        continue;
      }
      const state = mapSpring(a, b, v[key], time, motion);
      values[key] = state.value;
      velocities[key] = state.velocity as MotionValueShape;
    }
    return { value: values, velocity: velocities };
  }
  return { value: time <= 0 ? from : to, velocity: 0 };
}

export type PhysicsState = 'idle' | 'running' | 'paused' | 'finished' | 'cancelled';

abstract class PhysicsItem<T extends MotionValueShape> implements TimelineItem {
  abstract readonly kind: string;
  name?: string;
  fill: FillMode = 'both';
  abstract readonly totalDuration: number;
  protected frameLoop: FrameScheduler;
  protected startedAt = 0;
  protected removeFrame?: () => void;
  protected resolveFinished!: (item: this) => void;
  /**
   * Resolves with this item whenever a run ends: it came to rest or was cancelled.
   * Read `state` to tell which. Playing again after a run has ended replaces this promise.
   */
  finished: Promise<this>;
  elapsed = 0;
  isAnimating = false;
  state: PhysicsState = 'idle';
  private runPending = false;
  private runSettled = false;
  private autoplayPending = false;
  protected constructor(
    protected apply?: (value: T, velocity: T | number, time: number) => void,
    scheduler_?: FrameScheduler,
  ) {
    this.frameLoop = scheduler_ ?? scheduler;
    this.finished = this.newFinishedPromise();
  }
  abstract sampleAt(milliseconds: number): T;
  /** Start on the next microtask unless `play()`, `pause()` or `cancel()` gets there first. */
  protected autoplay() {
    this.autoplayPending = true;
    queueMicrotask(() => {
      if (this.autoplayPending) this.play();
    });
  }
  play() {
    this.autoplayPending = false;
    if (this.isAnimating) return this;
    if (this.state === 'finished' || this.state === 'cancelled') this.elapsed = 0;
    if (this.runSettled) {
      this.finished = this.newFinishedPromise();
      this.runSettled = false;
    }
    this.runPending = true;
    this.isAnimating = true;
    this.state = 'running';
    this.startedAt = this.frameLoop.now() - this.elapsed;
    this.removeFrame = this.frameLoop.add(this.advance);
    return this;
  }
  pause() {
    this.autoplayPending = false;
    this.removeFrame?.();
    if (this.isAnimating) this.state = 'paused';
    this.isAnimating = false;
    return this;
  }
  /** Halt where it is. Settles `finished` if a run was in progress, and stops a pending autoplay from starting. */
  cancel() {
    this.autoplayPending = false;
    this.removeFrame?.();
    this.isAnimating = false;
    this.state = 'cancelled';
    this.settleRun();
    return this;
  }
  seekTime(milliseconds: number) {
    this.elapsed = Math.max(0, Math.min(this.totalDuration, milliseconds));
    this.sampleAt(this.elapsed);
    if (this.isAnimating) this.startedAt = this.frameLoop.now() - this.elapsed;
    return this;
  }
  private advance: FrameTask = (time) => {
    this.elapsed = Math.min(this.totalDuration, Math.max(0, time - this.startedAt));
    try {
      this.sampleAt(this.elapsed);
    } finally {
      // As in `Tween`: an `onUpdate` that throws on the last frame does not keep it coming back,
      // and one that paused, cancelled or moved this item keeps it from finishing.
      if (this.isAnimating && this.elapsed >= this.totalDuration) {
        this.removeFrame?.();
        this.isAnimating = false;
        this.state = 'finished';
        this.settleRun();
      }
    }
  };
  private settleRun() {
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

export interface SpringItemOptions<T extends MotionValueShape> extends PhysicsSpringOptions<T> {
  from: T;
  to: T;
  onUpdate?: (value: T, velocity: T | number, time: number) => void;
  name?: string;
  autoplay?: boolean;
  fill?: FillMode;
}

export class SpringItem<T extends MotionValueShape = number> extends PhysicsItem<T> {
  readonly kind = 'spring' as const;
  readonly from: T;
  readonly to: T;
  readonly initialVelocity: T | number;
  readonly options: PhysicsSpringOptions<T>;
  readonly totalDuration: number;
  value: T;
  velocity: T | number;
  private readonly motion: SpringMotion;
  constructor(options: SpringItemOptions<T>) {
    super(options.onUpdate, options.scheduler);
    this.name = options.name;
    this.from = options.from;
    this.to = options.to;
    this.initialVelocity = options.velocity ?? 0;
    this.options = options;
    this.value = this.from;
    this.velocity = this.initialVelocity;
    this.motion = springMotion(options as PhysicsSpringOptions<unknown>);
    this.totalDuration = springDuration({
      ...options,
      from: this.from,
      to: this.to,
      velocity: this.initialVelocity,
    });
    if (options.fill !== undefined) assertFill(options.fill, 'Physics item');
    if (options.fill) this.fill = options.fill;
    if (options.autoplay) this.autoplay();
  }
  sampleAt(milliseconds: number) {
    const time = Math.max(0, Math.min(this.totalDuration, milliseconds));
    if (time >= this.totalDuration) {
      this.value = this.to;
      this.velocity = 0;
    } else {
      const state = mapSpring(this.from, this.to, this.initialVelocity, time, this.motion);
      this.value = state.value as T;
      this.velocity = state.velocity as T | number;
    }
    this.apply?.(this.value, this.velocity, time);
    return this.value;
  }
}

export interface InertiaItemOptions<T extends MotionValueShape = number> extends InertiaOptions<T> {
  from: T;
  onUpdate?: (value: T, velocity: T | number, time: number) => void;
  name?: string;
  autoplay?: boolean;
  fill?: FillMode;
}

export class InertiaItem<T extends MotionValueShape = number> extends PhysicsItem<T> {
  readonly kind = 'inertia' as const;
  readonly from: T;
  readonly initialVelocity: T | number;
  readonly options: InertiaOptions<T>;
  readonly totalDuration: number;
  readonly target: T;
  value: T;
  velocity: T | number;
  private boundary?: number;
  private crossingTime = 0;
  private settle?: SpringItem<number>;
  private retargetedVelocity?: number;
  private decayTime = 0;
  private hasTail = false;
  constructor(options: InertiaItemOptions<T>) {
    super(options.onUpdate, options.scheduler);
    // Decay is one-dimensional: a vector has no single projected target or bound to settle on.
    if (typeof options.from !== 'number')
      throw new TypeError(
        'InertiaItem animates a single number; give each axis of a vector its own item.',
      );
    this.name = options.name;
    this.from = options.from;
    this.initialVelocity = options.velocity ?? 0;
    this.options = options;
    this.value = this.from;
    this.velocity = this.initialVelocity;
    const tau = Math.max(1, options.timeConstant ?? 325);
    const power = options.power ?? 0.8;
    if (typeof this.from === 'number') {
      const projected = projectFling(this.from, numericVelocity(this.initialVelocity) * power, tau);
      const modified = options.modifyTarget?.(projected) ?? projected;
      if (!Number.isFinite(modified)) throw new Error('Inertia target must be a finite number');
      if (modified !== projected) this.retargetedVelocity = (modified - this.from) / tau;
      this.target = modified as T;
      const bound =
        modified < (options.min ?? -Infinity)
          ? options.min
          : modified > (options.max ?? Infinity)
            ? options.max
            : undefined;
      if (bound != null) {
        this.boundary = bound;
        this.target = bound as T;
        const effectiveVelocity =
          this.retargetedVelocity ?? numericVelocity(this.initialVelocity) * power;
        const distance = bound - this.from;
        const full = effectiveVelocity * tau;
        const ratio = full === 0 ? 1 : Math.max(0, Math.min(0.999999, distance / full));
        this.crossingTime = Math.max(0, -tau * Math.log(1 - ratio));
        const crossingVelocity = effectiveVelocity * Math.exp(-this.crossingTime / tau);
        if (options.bounce !== false)
          this.settle = new SpringItem<number>({
            from: bound,
            to: bound,
            velocity: crossingVelocity,
            ...(typeof options.bounce === 'object'
              ? (options.bounce as PhysicsSpringOptions<number>)
              : {}),
            scheduler: options.scheduler,
          });
      }
    } else this.target = this.from;
    const rest = Math.max(0.00001, options.restDelta ?? 0.01);
    const v = Math.abs(this.retargetedVelocity ?? numericVelocity(this.initialVelocity) * power);
    this.decayTime = v <= rest ? 0 : Math.max(0, tau * Math.log(v / rest));
    this.hasTail = this.boundary === undefined && v > 0;
    this.totalDuration = this.settle
      ? this.crossingTime + this.settle.totalDuration
      : this.boundary !== undefined
        ? this.crossingTime
        : this.decayTime + (this.hasTail ? 2 * tau : 0);
    if (options.fill !== undefined) assertFill(options.fill, 'Physics item');
    if (options.fill) this.fill = options.fill;
    if (options.autoplay) this.autoplay();
  }
  sampleAt(milliseconds: number) {
    const time = Math.max(0, Math.min(this.totalDuration, milliseconds));
    if (typeof this.from !== 'number') {
      this.apply?.(this.value, this.velocity, time);
      return this.value;
    }
    if (time >= this.totalDuration) {
      this.value = this.target;
      this.velocity = 0;
    } else if (this.settle && this.boundary != null && time >= this.crossingTime) {
      this.value = this.settle.sampleAt(time - this.crossingTime) as T;
      this.velocity = this.settle.velocity as T | number;
    } else {
      const tau = Math.max(1, this.options.timeConstant ?? 325);
      const v0 =
        this.retargetedVelocity ??
        numericVelocity(this.initialVelocity) * (this.options.power ?? 0.8);
      if (this.hasTail && time >= this.decayTime) {
        // An exponential never arrives. The quadratic tail matches its position and velocity
        // where it takes over and reaches the target at rest, without overshoot or a jump.
        const remaining = 1 - (time - this.decayTime) / (2 * tau);
        const tailVelocity = v0 * Math.exp(-this.decayTime / tau);
        this.value = ((this.target as number) - tailVelocity * tau * remaining * remaining) as T;
        this.velocity = (tailVelocity * remaining) as T | number;
      } else {
        this.value = (this.from + v0 * tau * (1 - Math.exp(-time / tau))) as T;
        this.velocity = (v0 * Math.exp(-time / tau)) as T | number;
      }
    }
    this.apply?.(this.value, this.velocity, time);
    return this.value;
  }
}

/** One number a spring moves, and the measures by which it has come to rest. */
interface SpringChannel {
  from: number;
  to: number;
  velocity: number;
  restDelta: number;
  restSpeed: number;
}
/** Every number in a value, in one list. A leaf that is not a number switches at once and never needs time. */
function springChannels(
  from: MotionValueShape,
  to: MotionValueShape,
  velocity: unknown,
  options: PhysicsSpringOptions<unknown>,
  omega0: number,
): SpringChannel[] {
  if (typeof from === 'number' && typeof to === 'number') {
    const v0 = numericVelocity(velocity);
    // Rest is judged against how far the channel travels, so a spring over 0..1 rings as long as
    // the same spring over 0..100. The floor is float noise: a difference that small is none.
    const travel = Math.max(Math.abs(to - from), (Math.abs(v0) * 1000) / omega0);
    const noise = Math.max(Math.abs(from), Math.abs(to)) * 1e-9;
    const rest = Math.max(noise, Math.min(0.01, travel * 1e-4));
    return [
      {
        from,
        to,
        velocity: v0,
        restDelta: options.restDelta ?? rest,
        restSpeed: options.restSpeed ?? rest,
      },
    ];
  }
  if (!from || !to || typeof from !== 'object' || typeof to !== 'object') return [];
  const at = (value: unknown, key: string) =>
    value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;
  return Object.keys(from).flatMap((key) => {
    const a = at(from, key) as MotionValueShape | undefined;
    const b = at(to, key) as MotionValueShape | undefined;
    return a == null || b == null ? [] : springChannels(a, b, at(velocity, key), options, omega0);
  });
}

/** How long a spring with these options takes to come to rest, in milliseconds: its `duration`, if that is what shapes it. */
export function springDuration<T extends MotionValueShape>(
  options: PhysicsSpringOptions<T> & { from?: T; to?: T; velocity?: T | number } = {},
): number {
  const motion = springMotion(options as PhysicsSpringOptions<unknown>);
  if (motion.duration !== undefined) return motion.duration;
  const channels = springChannels(
    (options.from ?? 0) as MotionValueShape,
    (options.to ?? 1) as MotionValueShape,
    options.velocity ?? 0,
    options as PhysicsSpringOptions<unknown>,
    motion.omega0,
  );
  const atRest = (time: number) =>
    channels.every((channel) => {
      const state = scalarSpring(channel.from, channel.to, channel.velocity, time, motion);
      return (
        Math.abs(state.value - channel.to) <= channel.restDelta &&
        Math.abs(state.velocity) <= channel.restSpeed
      );
    });
  const step = 4;
  const longest = 20000;
  for (let time = 0; time <= longest; time += step) {
    if (!atRest(time)) continue;
    let low = Math.max(0, time - step);
    let high = time;
    for (let i = 0; i < 12; i += 1) {
      const mid = (low + high) / 2;
      if (atRest(mid)) high = mid;
      else low = mid;
    }
    return high;
  }
  return longest;
}

/** The damping ratio a `bounce` of 0..1 stands for: critical damping at 0, 0.18 at 1. */
const dampingRatio = (bounce = 0) => 1 - Math.max(0, Math.min(1, bounce)) * 0.82;

/**
 * The spring stiffness that settles in `duration` milliseconds with the given `bounce` and
 * `mass`: started at rest, the spring is within 0.1% of its travel by then and stays there.
 */
export function stiffnessFor(duration: number, bounce = 0, mass = 1): number {
  const seconds = Math.max(0.001, duration / 1000);
  const ratio = dampingRatio(bounce);
  // The response is at most e^-x times both 1 + x (exact at critical damping) and the ringing
  // amplitude 1 / sqrt(1 - ratio^2), for x = ratio * omega0 * t. Solve each for 0.001; the
  // tighter bound arrives first.
  const criticallyDamped = 9.233413476451586;
  const ringing = Math.log(1000 / Math.sqrt(1 - ratio * ratio));
  return mass * (Math.min(criticallyDamped, ringing) / (ratio * seconds)) ** 2;
}

export function rubberband(
  value: number,
  min: number,
  max: number,
  coefficient = 0.55,
  dimension = 300,
): number {
  if (value >= min && value <= max) return value;
  const boundary = value < min ? min : max;
  const distance = Math.abs(value - boundary);
  const resisted =
    (1 - 1 / ((distance * coefficient) / Math.max(1, dimension) + 1)) * Math.max(1, dimension);
  return boundary + Math.sign(value - boundary) * resisted;
}

export function clampWithRubberband(
  value: number,
  min: number,
  max: number,
  coefficient: number | false = 0.55,
  dimension = 300,
): number {
  return coefficient === false
    ? Math.max(min, Math.min(max, value))
    : rubberband(value, min, max, coefficient, dimension);
}

export function projectFling(value: number, velocity: number, timeConstant = 325): number {
  return value + velocity * timeConstant;
}

export function snapTo(
  points: number[] | { step: number; offset?: number } | ((projected: number) => number),
  value: number,
  velocity: number,
  timeConstant = 325,
): number {
  const projected = projectFling(value, velocity, timeConstant);
  if (typeof points === 'function') return points(projected);
  if (!Array.isArray(points)) {
    const offset = points.offset ?? 0;
    return Math.round((projected - offset) / points.step) * points.step + offset;
  }
  return points.reduce(
    (nearest, point) =>
      Math.abs(point - projected) < Math.abs(nearest - projected) ? point : nearest,
    points[0] ?? value,
  );
}
