import { M as MotionValueShape } from './interpolate-vldsdzfF.cjs';
export { a as MotionPrimitive, i as interpolate, m as mix } from './interpolate-vldsdzfF.cjs';
import { a as TimelineItem, F as FillMode, b as TimeInput, R as RenderContext, c as FrameRateInput, d as FrameRate, e as FrameScheduler, f as Timecode, T as Transport, g as TransportOutput, h as Timeline, i as FrameInfo, C as CueEvent } from './transport-lUODtKWE.cjs';
export { j as Clock, k as CueOptions, l as FrameDriver, m as FrameRates, n as FrameTask, I as InspectNode, M as Marker, o as TimelineDirection, p as TimelineOptions, q as TimelinePosition, r as Trace, s as TraceEntry, t as TransportOptions, u as TransportState, v as addFrames, w as createTrace, x as defaultRenderContext, y as formatTime, z as formatTimecode, A as frameRate, B as frameToMs, D as framesToTimecode, E as msToFrame, G as msToTimecode, H as parseTime, J as parseTimecode, K as scheduler, L as snapToFrame, N as timecodeToFrames, O as timecodeToMs } from './transport-lUODtKWE.cjs';

type EasingFunction = (progress: number) => number;
/** How an easing function was built, so `serializeEasing` can recover a JSON-safe description of it. */
type EasingTuple = ['cubicBezier', number, number, number, number] | ['spring', {
    stiffness?: number;
    damping?: number;
    mass?: number;
}] | ['steps', number, ('start' | 'end')?];
/** Anything that can describe an easing curve: a built-in or registered name, a tuple that builds one, or a function directly. */
type EasingInput = EasingFunction | EasingTuple | string;
declare function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFunction;
interface SpringOptions {
    stiffness?: number;
    damping?: number;
    mass?: number;
}
declare function spring(options?: SpringOptions): EasingFunction;
/** A stepped ("hold") easing: `count` discrete plateaus across the curve. As in CSS, `count` is a positive integer. */
declare function steps(count: number, position?: 'start' | 'end'): EasingFunction;
declare const Easing: {
    linear: (t: number) => number;
    easeInQuad: (t: number) => number;
    easeOutQuad: (t: number) => number;
    easeInOutQuad: (t: number) => number;
    easeInCubic: (t: number) => number;
    easeOutCubic: (t: number) => number;
    easeInOutCubic: (t: number) => number;
    easeInQuart: (t: number) => number;
    easeOutQuart: (t: number) => number;
    easeInOutQuart: (t: number) => number;
    easeOutBack: (t: number) => number;
    dhaakon: EasingFunction;
};
type EasingName = keyof typeof Easing;
/** Register a custom easing under a name, so it can be used as a string (e.g. in a cue sheet) and round-trip through `serializeEasing`. */
declare function registerEasing(name: string, fn: EasingFunction): EasingFunction;
/** Resolve any `EasingInput` — a built-in or registered name, a `['cubicBezier', ...]`/`['spring', ...]`/`['steps', n]` tuple, or a function — into a function. */
declare function resolveEasing(easing?: EasingFunction | EasingName | EasingInput): EasingFunction;
/**
 * The inverse of `resolveEasing`: recover a JSON-safe description of an
 * easing function — its registered/built-in name if it has one, else the
 * tuple it was built from (`cubicBezier`/`spring`/`steps` all tag their
 * result), else `undefined` for an anonymous function.
 */
declare function serializeEasing(input: EasingInput | undefined): EasingInput | undefined;

type Direction = 'normal' | 'reverse' | 'alternate' | 'alternate-reverse';
interface CycleSpec {
    duration: number;
    delay: number;
    repeat: number;
    repeatDelay: number;
    direction: Direction;
    reversed: boolean;
}
interface CycleSample {
    iteration: number;
    cycleTime: number;
    progress: number;
    active: number;
}
/** Total time a cycle spends actively running, excluding its leading delay. `Infinity` when `repeat` is `Infinity`. */
declare function activeDuration(spec: Pick<CycleSpec, 'duration' | 'repeat' | 'repeatDelay'>): number;
/** Total time a cycle occupies, including its leading delay. */
declare function totalDuration(spec: Pick<CycleSpec, 'duration' | 'delay' | 'repeat' | 'repeatDelay'>): number;
/**
 * Which lap `active` falls in. Laps are half-open: a time within float error of
 * a boundary belongs to the lap that starts there, so a frame-aligned time such
 * as frame 35 of a 5-frame loop is the first frame of lap 7, never the last
 * instant of lap 6. The compiled JavaScript and Rust kernels use the same rule.
 */
declare function lapIndex(active: number, cycleDuration: number): number;
/** Throws unless `repeat` is a non-negative integer or `Infinity`. */
declare function assertRepeat(repeat: number, owner: string): void;
/** Throws unless `value` is a non-negative number. `Infinity` is accepted only when `allowInfinity` is set. */
declare function assertTime(value: number, owner: string, allowInfinity?: boolean): void;
/**
 * Pure repeat/direction sampler shared by `Tween`, `Track`, `Timeline` and offline rendering.
 * Shared reference for positive-duration folding and zero-duration endpoint policy: a
 * zero-duration cycle is at its start until `delay` has passed and at its end from then on.
 */
declare function sampleCycle(spec: CycleSpec, milliseconds: number): CycleSample;

/** One value at a point in time. `easing` describes the segment *ending* at this key (ignored on the first key). */
interface Keyframe<T> {
    at: TimeInput;
    value: T;
    easing?: EasingInput;
}
interface TrackOptions<T extends MotionValueShape> {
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
declare class Track<T extends MotionValueShape> implements TimelineItem {
    readonly kind: "track";
    name?: string;
    fill: FillMode;
    /** The value most recently sampled; the first keyframe's value until then. */
    value: T;
    private resolvedKeyframes;
    private authoredKeyframes;
    private segments;
    private apply;
    private repeat;
    private repeatDelay;
    private repeatDelayInput;
    private delay;
    private delayInput;
    private direction;
    private explicitRateInput?;
    private inheritedRateInput?;
    private defaultEasing?;
    constructor(options: TrackOptions<T>);
    get keyframes(): readonly {
        at: number;
        value: T;
    }[];
    /** Resolved timing plus complete segment/playback metadata for runtime sheet serialization. */
    serializationOptions(): {
        repeat: number;
        repeatDelay: number;
        direction: Direction;
        delay?: number | undefined;
        keyframes: {
            easing?: EasingInput | undefined;
            at: number;
            value: T;
        }[];
    };
    get frameRate(): FrameRate;
    bindFrameRate(rate: FrameRateInput): void;
    private resolveTiming;
    /** Content length: the last keyframe's time. */
    get duration(): number;
    get totalDuration(): number;
    /** Pure: the interpolated value at a content-local time, without writing it anywhere. */
    valueAt(ms: number): T;
    sampleAt(localMs: number, ctx?: RenderContext): void;
}
/** `new Track({ target, keyframes, ...options })`, accepting either a `MotionValue` or a plain setter as the first argument. */
declare function track<T extends MotionValueShape>(target: MotionValue<T> | ((value: T) => void), keyframes: Keyframe<T>[], options?: Omit<TrackOptions<T>, 'keyframes' | 'apply' | 'target'>): Track<T>;

type VelocityShape<T> = T extends number ? number : T extends readonly unknown[] ? {
    [K in keyof T]: number;
} : T extends object ? {
    [K in keyof T]: number;
} : number;
interface PhysicsSpringOptions<T = number> {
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
interface InertiaOptions<T = number> {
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
type PhysicsState = 'idle' | 'running' | 'paused' | 'finished' | 'cancelled';
declare abstract class PhysicsItem<T extends MotionValueShape> implements TimelineItem {
    protected apply?: ((value: T, velocity: T | number, time: number) => void) | undefined;
    abstract readonly kind: string;
    name?: string;
    fill: FillMode;
    abstract readonly totalDuration: number;
    protected frameLoop: FrameScheduler;
    protected startedAt: number;
    protected removeFrame?: () => void;
    protected resolveFinished: (item: this) => void;
    /**
     * Resolves with this item whenever a run ends: it came to rest or was cancelled.
     * Read `state` to tell which. Playing again after a run has ended replaces this promise.
     */
    finished: Promise<this>;
    elapsed: number;
    isAnimating: boolean;
    state: PhysicsState;
    private runPending;
    private runSettled;
    private autoplayPending;
    protected constructor(apply?: ((value: T, velocity: T | number, time: number) => void) | undefined, scheduler_?: FrameScheduler);
    abstract sampleAt(milliseconds: number): T;
    /** Start on the next microtask unless `play()`, `pause()` or `cancel()` gets there first. */
    protected autoplay(): void;
    play(): this;
    pause(): this;
    /** Halt where it is. Settles `finished` if a run was in progress, and stops a pending autoplay from starting. */
    cancel(): this;
    seekTime(milliseconds: number): this;
    private advance;
    private settleRun;
    private newFinishedPromise;
}
interface SpringItemOptions<T extends MotionValueShape> extends PhysicsSpringOptions<T> {
    from: T;
    to: T;
    onUpdate?: (value: T, velocity: T | number, time: number) => void;
    name?: string;
    autoplay?: boolean;
    fill?: FillMode;
}
declare class SpringItem<T extends MotionValueShape = number> extends PhysicsItem<T> {
    readonly kind: "spring";
    readonly from: T;
    readonly to: T;
    readonly initialVelocity: T | number;
    readonly options: PhysicsSpringOptions<T>;
    readonly totalDuration: number;
    value: T;
    velocity: T | number;
    private readonly motion;
    constructor(options: SpringItemOptions<T>);
    sampleAt(milliseconds: number): T;
}
interface InertiaItemOptions<T extends MotionValueShape = number> extends InertiaOptions<T> {
    from: T;
    onUpdate?: (value: T, velocity: T | number, time: number) => void;
    name?: string;
    autoplay?: boolean;
    fill?: FillMode;
}
declare class InertiaItem<T extends MotionValueShape = number> extends PhysicsItem<T> {
    readonly kind: "inertia";
    readonly from: T;
    readonly initialVelocity: T | number;
    readonly options: InertiaOptions<T>;
    readonly totalDuration: number;
    readonly target: T;
    value: T;
    velocity: T | number;
    private boundary?;
    private crossingTime;
    private settle?;
    private retargetedVelocity?;
    private decayTime;
    private hasTail;
    constructor(options: InertiaItemOptions<T>);
    sampleAt(milliseconds: number): T;
}
/** How long a spring with these options takes to come to rest, in milliseconds: its `duration`, if that is what shapes it. */
declare function springDuration<T extends MotionValueShape>(options?: PhysicsSpringOptions<T> & {
    from?: T;
    to?: T;
    velocity?: T | number;
}): number;
/**
 * The spring stiffness that settles in `duration` milliseconds with the given `bounce` and
 * `mass`: started at rest, the spring is within 0.1% of its travel by then and stays there.
 */
declare function stiffnessFor(duration: number, bounce?: number, mass?: number): number;
declare function rubberband(value: number, min: number, max: number, coefficient?: number, dimension?: number): number;
declare function clampWithRubberband(value: number, min: number, max: number, coefficient?: number | false, dimension?: number): number;
declare function projectFling(value: number, velocity: number, timeConstant?: number): number;
declare function snapTo(points: number[] | {
    step: number;
    offset?: number;
} | ((projected: number) => number), value: number, velocity: number, timeConstant?: number): number;

type TweenState = 'idle' | 'delayed' | 'running' | 'paused' | 'finished' | 'cancelled';
interface PropertyRange {
    start: number;
    end: number;
    unit?: string;
}
interface TweenOptions<T extends MotionValueShape = number> {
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
declare class Line {
    readonly curves: [number[], number[]];
    constructor(start: number[], end: number[]);
    value(progress: number): number[];
}
declare class Tween<T extends MotionValueShape = number> implements TimelineItem {
    static Line: typeof Line;
    readonly kind: "tween";
    name?: string;
    duration: number;
    delay: number;
    repeat: number;
    repeatDelay: number;
    direction: Direction;
    fill: FillMode;
    state: TweenState;
    isAnimating: boolean;
    isPaused: boolean;
    isReversed: boolean;
    node: HTMLElement | null;
    properties?: Record<string, PropertyRange>;
    from: T;
    toValue: T;
    easing: EasingFunction;
    onStart?: TweenOptions<T>['onStart'];
    onUpdate?: TweenOptions<T>['onUpdate'];
    onComplete?: TweenOptions<T>['onComplete'];
    value: T;
    progress: number;
    elapsed: number;
    /**
     * Resolves with this tween whenever a run ends: it finished, was cancelled, or was stopped.
     * Read `state` to tell which (`'finished'`, `'cancelled'`, or `'idle'` after `stop()`).
     * Playing again after a run has ended replaces this promise.
     */
    finished: Promise<this>;
    private sampledTime;
    private durationInput;
    private delayInput;
    private repeatDelayInput;
    private explicitRateInput?;
    private inheritedRateInput?;
    private frameLoop;
    private startedAt;
    private removeFrame?;
    private resolveFinished;
    private runPending;
    private runSettled;
    private autoplayPending;
    constructor(options?: TweenOptions<T>);
    configure(options: TweenOptions<T>): this;
    /** Stop, then apply new options. The tween is left idle at its new start value. */
    to(options: TweenOptions<T>): this;
    play(options?: TweenOptions<T>): this;
    pause(): this;
    /** Halt and rewind to the start value. Settles `finished` if a run was in progress. */
    stop(): this;
    /** Halt where it is. Settles `finished` if a run was in progress. */
    cancel(): this;
    /** Turn round where it is: a finite tween runs back to its start through every lap and repeat delay it has passed, an endless one within its current lap. */
    reverse(): this;
    seek(progress: number): this;
    seekTime(milliseconds: number): this;
    setDuration(duration: TimeInput, rate?: FrameRateInput): this;
    /** Effective timebase for authored frame/SMPTE fields. A standalone `;` timecode provisionally implies 29.97df until attached. */
    get frameRate(): FrameRate;
    /** Called by Timeline/Transport attachment. An explicit `frameRate` option is never overwritten. */
    bindFrameRate(rate: FrameRateInput): void;
    /** The frame index the tween's active time falls in, at `rate` (default 60 fps). Floor-based: matches which frame is on screen. */
    frameAt(rate?: FrameRateInput): number;
    /** The SMPTE timecode for the tween's active time, at `rate`. */
    timecodeAt(rate: FrameRateInput): Timecode;
    /** A finite reversed run is the forward run read backwards, laps, directions and repeat delays included. */
    private get mirrored();
    private cycleAt;
    /** Derivative for increasing sampled local time, in units/ms; stationary phases return zero. */
    instantaneousVelocity(): T | number;
    /**
     * A two-keyframe `Track` with this tween's `from`/`to`/`duration`/`delay`/`easing`/`repeat`/`repeatDelay`/`direction`.
     * Its `apply` forwards sampled values to this tween's own `onUpdate` (progress is not recomputed — read `value` from the callback).
     */
    toTrack(): Track<T>;
    get activeDuration(): number;
    get totalDuration(): number;
    sampleAt(milliseconds: number, _ctx?: RenderContext): T;
    private advance;
    private complete;
    private resolveTiming;
    private settle;
    private newFinishedPromise;
}
declare class MotionValueImpl<T extends MotionValueShape> {
    private current;
    private listeners;
    private animation?;
    /** The earlier write that velocity is measured from, and the one that takes its place next. */
    private from?;
    private next?;
    private explicitVelocity?;
    private updatedAtValue;
    /** When the latest write was made on the scheduler's clock, whatever time it was given. */
    private writtenAt;
    constructor(current: T);
    get(): T;
    get updatedAt(): number;
    /**
     * Units per millisecond, measured over at least 8 ms. Zero once the value has gone 50 ms without a
     * write, unless an animation it started is still running.
     */
    get velocity(): T | number;
    set(value: T, time?: number): void;
    setWithVelocity(value: T, velocity: T | number, time?: number): void;
    private write;
    /**
     * Pointer events arrive in bursts, and a release can follow right behind a frame. A distance
     * divided by the fraction of a millisecond between two such writes is not a speed.
     */
    private moveReference;
    /** Listeners take no arguments; read the new value with `get()`. Returns an unsubscribe function. */
    subscribe: (listener: () => void) => () => void;
    animate(to: T, options?: Omit<TweenOptions<T>, 'from' | 'to' | 'onUpdate'>): Tween<T>;
    spring(to: T, options?: PhysicsSpringOptions<T>): SpringItem<T>;
    /** Exponential decay from the current velocity. Scalar values only: decay each axis of a vector with its own `MotionValue`. */
    decay(this: MotionValueImpl<number>, options?: InertiaOptions<number>): InertiaItem<number>;
    stop(): void;
}
/** An observable value with a velocity, the write target for tweens, tracks, springs and gestures. */
type MotionValue<T extends MotionValueShape> = MotionValueImpl<T>;
declare const MotionValue: {
    new (initial: number): MotionValue<number>;
    new (initial: string): MotionValue<string>;
    new (initial: boolean): MotionValue<boolean>;
    new <T extends MotionValueShape>(initial: T): MotionValue<T>;
    readonly prototype: MotionValue<any>;
};
/** Play a tween from `from` to `to`. A literal pair widens: `animate(0, 100)` is a `Tween<number>`. */
declare function animate(from: number, to: number, options?: Omit<TweenOptions<number>, 'from' | 'to'>): Tween<number>;
declare function animate(from: string, to: string, options?: Omit<TweenOptions<string>, 'from' | 'to'>): Tween<string>;
declare function animate<T extends MotionValueShape>(from: T, to: T, options?: Omit<TweenOptions<T>, 'from' | 'to'>): Tween<T>;
declare function stagger(interval?: number, { start }?: {
    start?: number | undefined;
}): (index: number) => number;

/**
 * A `Transport` meant for offline export rather than real-time playback: it
 * is never `play()`ed, never touches the scheduler or `performance.now`, and
 * `attach()` skips (with one warning) any output whose `supportsOffline` is
 * `false` — e.g. live audio, which has nothing meaningful to do offline.
 */
declare class OfflineTransport extends Transport {
    attach(output: TransportOutput): () => void;
}
interface RenderFramesOptions {
    frameRate?: FrameRateInput;
    from?: TimeInput;
    to?: TimeInput;
    outputs?: TransportOutput[];
    /** Also render the frame that starts exactly at `to` (for a still of the end state). Default `false`. */
    includeEnd?: boolean;
    signal?: AbortSignal;
    /** Frames between forced `await` yields to the event loop (default 0 = never yield beyond what `onFrame` itself awaits). */
    yieldEvery?: number;
}
/**
 * Render every frame that starts in `[from, to)` (default the whole duration) at
 * an exact, accumulation-free frame clock, calling `onFrame` once per frame after
 * every value has been written and every attached output has drawn. The range is
 * half-open, like a loop region: a one-second timeline at 24 fps is frames 0 to 23,
 * and the frame at `to` belongs to whatever comes next. Pass `includeEnd` to render
 * it as well. Deterministic:
 * running it twice, or resuming it on the same transport from where a prior
 * call left off, produces identical sampled values. First use (including a partial
 * range), or `from <= 0`, resets cue history and includes the first boundary.
 * Subsequent `from > 0` calls resume existing crossing/once state. The owning
 * transport is reused, remains at the final sampled time, and must not be playing.
 * Playback loop wrapping is suspended during capture (the loop setting survives).
 * Explicit seeks/graph edits by the caller during capture remain unsupported.
 */
declare function renderFrames(source: Transport | Timeline, onFrame: (info: FrameInfo) => void | Promise<void>, options?: RenderFramesOptions): Promise<{
    frames: number;
    from: number;
    to: number;
}>;
/** A synchronous, pull-based equivalent of `renderFrames`: each `next()` renders and returns the next frame. */
declare function frames(source: Transport | Timeline, options?: {
    frameRate?: FrameRateInput;
    from?: TimeInput;
    to?: TimeInput;
    includeEnd?: boolean;
}): Generator<FrameInfo, void, unknown>;

type MotionStyle = Record<string, number | string>;
/**
 * Write a `MotionStyle` value onto a DOM node: transform keys (`x`, `rotate`, `scale`, ...) collapse into one
 * `transform`, everything else is a CSS custom/standard property. A number becomes pixels unless the property
 * is unitless or a custom property (`--name`), which is written as given.
 *
 * Only the keys given change. Transform keys written before stay in the `transform`, so two tracks can animate
 * `x` and `rotate` of one node, and are always listed in the same order: `x`, `y`, `z`, rotation, skew, scale.
 */
declare function writeStyle(node: HTMLElement, values: MotionStyle): void;
/**
 * The same declarations `writeStyle` would make, as a style object keyed the way the
 * authored value was (camelCase or `--custom`): what a renderer needs to put a
 * `MotionStyle` into markup, so a server-rendered element starts in its first state.
 */
declare function styleFor(values: MotionStyle): Record<string, string>;
/**
 * Read a `MotionStyle`-shaped starting point off a node. Transform keys come from the node's inline
 * `transform` when `writeStyle` put them there, and otherwise read as identity (0, or 1 for scale): a
 * transform that comes from a stylesheet cannot be split back into keys. Other keys come from the
 * computed style, as a number when `target` asks for a number and the computed value is a pixel length.
 */
declare function readStyle(node: HTMLElement, target: MotionStyle): MotionStyle;
/** A `Track` whose `apply` writes `MotionStyle` keyframes onto a DOM node, for plain (non-React) code. */
declare function styleTrack(node: HTMLElement, keyframes: Keyframe<MotionStyle>[], options?: Omit<TrackOptions<MotionStyle>, 'keyframes' | 'apply' | 'target'>): Track<MotionStyle>;

/** Wrap a plain "draw once after every value has been written" function as a `TransportOutput` — for Canvas, a custom renderer, or anything else that just needs one call per tick. */
declare function drawOutput(draw: (info: FrameInfo) => void, options?: {
    name?: string;
}): TransportOutput;
/**
 * Route every cue fired anywhere in the tree to `send`. The routing key is
 * the cue's own payload — conventionally `{ signal: <whatever the receiving
 * system understands> }`, in which case `send` receives just that inner
 * value; a payload without a `signal` property is forwarded as-is.
 */
declare function signalOutput(send: (signal: unknown, cue: CueEvent, info: FrameInfo) => void, options?: {
    filter?: (cue: CueEvent) => boolean;
    name?: string;
}): TransportOutput;

/** The cue-sheet format this version reads and writes. Version 1 sheets are upgraded on load. */
declare const CUE_SHEET_SCHEMA: "dhaakon-motion/cue-sheet/2";
type SheetDirection = 'normal' | 'alternate';
/** JSON has no `Infinity`, so an endless repeat is spelled `'infinite'`. `Infinity` is accepted in memory. */
type SheetRepeat = number | 'infinite';
interface SheetMarker {
    name: string;
    at: TimeInput;
    color?: string;
    payload?: unknown;
}
interface SheetCue {
    name: string;
    at: TimeInput;
    payload?: unknown;
    once?: boolean;
}
interface SheetRegion {
    name: string;
    from: TimeInput;
    to: TimeInput;
    payload?: unknown;
    once?: boolean;
}
interface TweenSheetItem {
    type: 'tween';
    name?: string;
    at?: TimeInput;
    target?: string;
    from: MotionValueShape;
    to: MotionValueShape;
    duration?: TimeInput;
    delay?: TimeInput;
    repeat?: SheetRepeat;
    repeatDelay?: TimeInput;
    direction?: Direction;
    easing?: EasingInput;
    fill?: FillMode;
}
interface TrackSheetItem {
    type: 'track';
    name?: string;
    at?: TimeInput;
    target?: string;
    delay?: TimeInput;
    repeat?: SheetRepeat;
    repeatDelay?: TimeInput;
    direction?: Direction;
    easing?: EasingInput;
    fill?: FillMode;
    keyframes: Array<{
        at: TimeInput;
        value: MotionValueShape;
        easing?: EasingInput;
    }>;
}
interface TimelineSheetItem {
    type: 'timeline';
    name?: string;
    at?: TimeInput;
    frameRate?: FrameRateInput;
    repeat?: SheetRepeat;
    repeatDelay?: TimeInput;
    direction?: SheetDirection;
    fill?: FillMode;
    markers?: SheetMarker[];
    cues?: SheetCue[];
    regions?: SheetRegion[];
    items: SheetItem[];
}
interface SpringSheetItem {
    type: 'spring';
    name?: string;
    at?: TimeInput;
    target?: string;
    from: MotionValueShape;
    to: MotionValueShape;
    velocity?: number | MotionValueShape;
    stiffness?: number;
    damping?: number;
    mass?: number;
    restDelta?: number;
    restSpeed?: number;
    bounce?: number;
    duration?: TimeInput;
    fill?: FillMode;
}
/** The spring that settles an inertia item on a bound it has overshot. */
interface SheetBounce {
    stiffness?: number;
    damping?: number;
    mass?: number;
    restDelta?: number;
    restSpeed?: number;
}
interface InertiaSheetItem {
    type: 'inertia';
    name?: string;
    at?: TimeInput;
    target?: string;
    from: number;
    velocity: number;
    power?: number;
    timeConstant?: number;
    min?: number;
    max?: number;
    restDelta?: number;
    /** `false` stops dead at a bound; an object tunes the settling spring. Omitted: the default spring. */
    bounce?: false | SheetBounce;
    fill?: FillMode;
}
interface ExtensionSheetItem {
    type: string;
    name?: string;
    at?: TimeInput;
    [key: string]: unknown;
}
type SheetItem = TweenSheetItem | TrackSheetItem | TimelineSheetItem | SpringSheetItem | InertiaSheetItem | ExtensionSheetItem;
interface CueSheet {
    $schema: typeof CUE_SHEET_SCHEMA;
    name?: string;
    frameRate?: FrameRateInput;
    repeat?: SheetRepeat;
    repeatDelay?: TimeInput;
    direction?: SheetDirection;
    markers?: SheetMarker[];
    cues?: SheetCue[];
    regions?: SheetRegion[];
    items: SheetItem[];
}
/** A version 1 sheet. `loadSheet`, `validateSheet` and `migrateSheet` accept one and upgrade it. */
interface LegacyCueSheet {
    $schema: 'dhaakon-motion/cue-sheet/1';
    items: unknown[];
    [key: string]: unknown;
}
interface SheetBindings {
    /** Named write targets a `tween`/`track` item's `target` resolves against. */
    targets?: Record<string, MotionValue<any> | ((value: any) => void)>;
    /** Handlers for named cues; a cue without one still fires (and its payload still reaches a `signalOutput`/`midiOutput`). */
    cues?: Record<string, (e: CueEvent) => void>;
    /** Registered under their own name for the duration of this load, in addition to the global easing registry. */
    easings?: Record<string, EasingFunction>;
    /** Escape hatch for item types the core doesn't know natively (e.g. `'audio'`, built from `./audio`'s `AudioClip`). */
    createItem?: (item: SheetItem, ctx: {
        bindings: SheetBindings;
        strict: boolean;
    }) => TimelineItem | undefined;
}
/**
 * Upgrade a version 1 sheet to version 2: tween `yoyo` becomes `direction: 'alternate'`,
 * and keys version 1 accepted but never used (the root `duration`, anything misspelt) are
 * dropped. A version 2 sheet, or anything that is not a sheet, comes back unchanged.
 * Call it on plain data only; `validateSheet` and `loadSheet` do so after their own checks.
 */
declare function migrateSheet(input: unknown): unknown;
/** Build a live `Timeline` (with a nested `Timeline`/`Tween`/`Track` for every item) from a `CueSheet`. */
declare function loadSheet(sheet: CueSheet | LegacyCueSheet | string, bindings?: SheetBindings, options?: {
    strict?: boolean;
    limits?: Partial<SheetLimits>;
}): Timeline;
/**
 * Loaded sheets default to a detached copy of their original authored snapshot,
 * including expressions/extensions. Runtime edits do not alter that snapshot.
 * `source: 'runtime'` explicitly serializes the live graph with resolved times;
 * opaque extension state and anonymous callbacks cannot be recovered that way.
 */
declare function saveSheet(timeline: Timeline, options?: {
    source?: 'authored' | 'runtime';
}): CueSheet;
interface ValidationError {
    path: string;
    message: string;
}
type ValidationResult = {
    ok: true;
    sheet: CueSheet;
} | {
    ok: false;
    errors: ValidationError[];
};
interface SheetLimits {
    maxDepth: number;
    maxNodes: number;
    maxItems: number;
    maxKeyframes: number;
    maxStringLength: number;
}
declare const DEFAULT_SHEET_LIMITS: Readonly<SheetLimits>;
interface SheetValidationOptions {
    limits?: Partial<SheetLimits>;
    easings?: Record<string, EasingFunction>;
    /** Only structural/data limits can be checked for extensions. Their trusted factory validates semantics at load time. */
    allowExtensions?: boolean;
}
/** Bounded data validation, with inherited timebases and contextual easing names.
 * No callbacks, extension factories or getters are executed. This is not a sandbox
 * for trusted host functions or a guarantee that an extension can be constructed.
 */
declare function validateSheet(input: unknown, options?: SheetValidationOptions): ValidationResult;
type SceneState = Record<string, MotionValueShape>;
interface SceneFile {
    $schema: 'dhaakon-motion/scene/1';
    states: Record<string, SceneState>;
}
type TargetMap = SheetBindings['targets'];
/** Read the current value of every `MotionValue` target (a plain setter has nothing to read back, so it's skipped). */
declare function captureScene(targets: TargetMap): SceneState;
interface ApplySceneOptions {
    transition?: Omit<TweenOptions<MotionValueShape>, 'from' | 'to' | 'onUpdate'> & {
        stagger?: number | ((id: string, index: number) => number);
    };
}
/** Write a captured (or hand-authored) scene onto its targets: immediately, or (with `transition`) as a playing `Timeline` of one `Tween` per target. */
declare function applyScene(state: SceneState, targets: TargetMap, options?: ApplySceneOptions): Timeline | void;
interface SceneTransitionOptions {
    duration?: TimeInput;
    easing?: EasingInput;
    delay?: TimeInput;
    stagger?: number | ((id: string, index: number) => number);
}
/** A `Timeline` (not auto-played) of one `Tween` per key present in `from` or `to`, ready to attach to a transport or `.play()`. */
declare function sceneTransition(from: SceneState, to: SceneState, targets: TargetMap, options?: SceneTransitionOptions): Timeline;
interface SceneSheetOptions {
    /** How long each state stands still. Default 1000. */
    hold?: TimeInput;
    /** How long it takes to move on to the next state. Default 500; `0` cuts. */
    transition?: TimeInput;
    /** The easing of every transition. */
    easing?: EasingInput;
}
/**
 * Turn a named sequence of scene states into a `CueSheet`: one `track` item per key, plus a marker at
 * the time each state is reached. Every state holds for `hold`, the last one included. A key that a
 * state leaves out keeps the value of the last one that had it.
 */
declare function sceneSheet(states: Record<string, SceneState>, order: string[], options?: SceneSheetOptions): CueSheet;

export { type ApplySceneOptions, CUE_SHEET_SCHEMA, CueEvent, type CueSheet, type CycleSample, type CycleSpec, DEFAULT_SHEET_LIMITS, type Direction, Easing, type EasingFunction, type EasingInput, type EasingName, type EasingTuple, type ExtensionSheetItem, FillMode, FrameInfo, FrameRate, FrameRateInput, FrameScheduler, InertiaItem, type InertiaItemOptions, type InertiaOptions, type InertiaSheetItem, type Keyframe, type LegacyCueSheet, Line, type MotionStyle, MotionValue, MotionValueShape, OfflineTransport, type PhysicsSpringOptions, type PhysicsState, type PropertyRange, RenderContext, type RenderFramesOptions, type SceneFile, type SceneSheetOptions, type SceneState, type SceneTransitionOptions, type SheetBindings, type SheetBounce, type SheetCue, type SheetDirection, type SheetItem, type SheetLimits, type SheetMarker, type SheetRegion, type SheetRepeat, type SheetValidationOptions, SpringItem, type SpringItemOptions, type SpringOptions, type SpringSheetItem, TimeInput, Timecode, Timeline, TimelineItem, type TimelineSheetItem, Track, type TrackOptions, type TrackSheetItem, Transport, TransportOutput, Tween, type TweenOptions, type TweenSheetItem, type TweenState, type ValidationError, type ValidationResult, type VelocityShape, activeDuration, animate, applyScene, assertRepeat, assertTime, captureScene, clampWithRubberband, cubicBezier, drawOutput, frames, lapIndex, loadSheet, migrateSheet, projectFling, readStyle, registerEasing, renderFrames, resolveEasing, rubberband, sampleCycle, saveSheet, sceneSheet, sceneTransition, serializeEasing, signalOutput, snapTo, spring, springDuration, stagger, steps, stiffnessFor, styleFor, styleTrack, totalDuration, track, validateSheet, writeStyle };
