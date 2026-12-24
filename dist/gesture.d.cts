import { MotionValue, InertiaOptions, PhysicsSpringOptions, TimeInput, Transport, FrameRateInput, Track } from '@dhaakon/motion';
import { ManualDriver } from './testing.cjs';
import '@dhaakon/motion/gesture';

/** A CSS `touch-action` keyword: what the browser may still do itself with a touch on an element. */
type TouchAction = 'auto' | 'none' | 'pan-x' | 'pan-y' | 'manipulation';

type PointerType = 'mouse' | 'touch' | 'pen';
interface PointerSample {
    id: number;
    type: PointerType;
    x: number;
    y: number;
    t: number;
    pressure: number;
    buttons: number;
    isPrimary: boolean;
    predicted?: boolean;
    native?: PointerEvent;
}
interface SessionOptions {
    element: Element;
    /** Attach the element's own pointerdown listener. Disable for handle-only controls. */
    listen?: boolean;
    /**
     * Take the pointer for the element (`setPointerCapture`), so that its events keep coming over an
     * iframe and nothing else reacts to them. Default `true`. A session made with
     * `createPointerSession` takes it on the press, and with it the click that follows, which then
     * never reaches a button inside the element. An arena or a binding waits until a gesture has been
     * recognized.
     */
    capture?: boolean;
    /**
     * The `touch-action` the element gets while the session exists. Default `'none'`: every touch is
     * the session's. `'inherit'` leaves the element's own value alone. Sessions that share an element
     * give it the most restrictive of their values, and it gets its own value back when the last of
     * them is disposed.
     */
    touchAction?: TouchAction | 'inherit';
    passive?: boolean;
    predict?: boolean;
    coalesce?: boolean;
    secondaryButtons?: boolean;
    onSample(sample: PointerSample, pointers: ReadonlyMap<number, PointerSample[]>): void;
    onEnd(sample: PointerSample, cancelled: boolean): void;
}
interface PointerSession {
    dispose(): void;
    pointers: ReadonlyMap<number, PointerSample[]>;
    preventScroll(active: boolean): void;
    /** Adopt a pointer that began on another element, such as a drag handle. */
    start(event: PointerEvent): void;
}
/**
 * Follow the pointers that go down on an element, from press to release, wherever they move in
 * between. This is the lowest layer: it decides nothing about what a press means. The recognizers
 * and the bindings are built on the same session, but take the pointer only once a gesture is
 * recognized, so that what is inside the element can still be clicked.
 */
declare function createPointerSession(options: SessionOptions): PointerSession;

interface VelocityEstimatorOptions {
    window?: number;
    maxSamples?: number;
    axes?: 1 | 2;
}
/** Windowed, exponentially weighted least-squares pointer velocity in px/ms. */
declare class VelocityEstimator {
    readonly window: number;
    readonly maxSamples: number;
    readonly axes: 1 | 2;
    private samples;
    constructor(options?: VelocityEstimatorOptions);
    push(x: number, y: number, t: number): this | undefined;
    /**
     * Velocity at `now` (default: the newest sample's time). A `now` that is not a number, or is
     * earlier than the newest sample, is read as that sample's time, so a caller without a current
     * clock still gets the latest estimate.
     */
    velocity(now?: number): {
        x: number;
        y: number;
    };
    reset(): void;
    private trim;
}

type Phase = 'possible' | 'began' | 'changed' | 'ended' | 'cancelled';
interface Point {
    x: number;
    y: number;
}
interface GestureEvent<K extends string = string> {
    kind: K;
    phase: Phase;
    time: number;
    pointerType: PointerType;
    origin: Point;
    point: Point;
    delta: Point;
    offset: Point;
    velocity: Point;
    pointers: number;
    scale?: number;
    rotation?: number;
    center?: Point;
    inertial?: boolean;
    count?: number;
    native: Event;
    preventDefault(): void;
}
interface RecognizerSession {
    pointers: ReadonlyMap<number, PointerSample[]>;
}
type ArenaVerdict = 'claim' | 'yield' | 'wait';
interface Recognizer<K extends string = string> {
    readonly kind: K;
    readonly priority: number;
    readonly preventsScroll: boolean;
    readonly propagate?: boolean;
    /**
     * What the browser may still do itself with a touch on the element while this recognizer is
     * attached. An arena gives its element the most restrictive value among its recognizers. Left
     * out, it is `'none'` when `preventsScroll` is set and `'manipulation'` (scrolling and
     * pinch-zoom stay, double-tap zoom goes) when it is not.
     */
    readonly touchAction?: TouchAction;
    state: Phase;
    onDown(sample: PointerSample, session: RecognizerSession): void;
    onMove(sample: PointerSample, session: RecognizerSession): ArenaVerdict;
    onUp(sample: PointerSample, session: RecognizerSession): void;
    cancel(): void;
    subscribe(listener: (event: GestureEvent<K>) => void): () => void;
    attach?(element: Element): () => void;
}
interface BaseOptions {
    priority?: number;
    preventsScroll?: boolean;
    propagate?: boolean;
}
interface TapOptions extends BaseOptions {
    maxDuration?: number;
    threshold?: number;
    count?: number;
}
interface LongPressOptions extends BaseOptions {
    duration?: number;
    threshold?: number;
}
interface PanOptions extends BaseOptions {
    axis?: 'x' | 'y' | 'any' | 'lock';
    threshold?: number;
}
interface SwipeOptions extends BaseOptions {
    /**
     * Count only swipes that travel mostly along this axis. Default `'any'`. On a touch screen this
     * also decides what still scrolls: with `'x'` the element scrolls vertically (`touch-action:
     * pan-y`), with `'y'` horizontally, and with `'any'` not at all, because a browser that is allowed
     * to pan in a direction takes every touch that moves that way and the swipe never sees it.
     * `preventsScroll: false` leaves scrolling alone in every direction, for a swipe that only a
     * mouse or pen needs to make.
     */
    axis?: 'x' | 'y' | 'any';
    /** The slowest release that still counts, in px/ms. Default 0.5. */
    minSpeed?: number;
    /** The shortest travel that still counts, in px. Default 30. */
    minDistance?: number;
}
interface WheelOptions extends BaseOptions {
    /**
     * Listen passively, so the wheel keeps scrolling on the browser's compositor thread. Default `true`.
     * Set `false` to be able to stop the scroll: `event.preventDefault()` does nothing in a passive listener.
     */
    passive?: boolean;
}
declare const tapRecognizer: (options?: TapOptions) => Recognizer<"tap">;
declare const longPressRecognizer: (options?: LongPressOptions) => Recognizer<"longPress">;
declare const pressRecognizer: (options?: BaseOptions) => Recognizer<"press">;
declare const panRecognizer: (options?: PanOptions) => Recognizer<"pan">;
declare const swipeRecognizer: (options?: SwipeOptions) => Recognizer<"swipe">;
declare const pinchRecognizer: (options?: BaseOptions & {
    threshold?: number;
}) => Recognizer<"pinch">;
declare const rotateRecognizer: (options?: BaseOptions & {
    threshold?: number;
}) => Recognizer<"rotate">;
declare const hoverRecognizer: (options?: BaseOptions) => Recognizer<"hover">;
declare const wheelRecognizer: (options?: WheelOptions) => Recognizer<"wheel">;

/**
 * Decides which of several recognizers on one element gets a gesture. The first to claim it wins,
 * and the others in the arena are cancelled.
 *
 * Between elements it is a matter of pointers. What has claimed one keeps it until it is let go of:
 * for the arenas on ancestors it is gone, unless the winner has `propagate` set, while a gesture
 * made there with other pointers goes on. A claim also calls off a tap or long press of the pointer
 * in any other arena on the element or inside it, because a drag is not a tap, and a gesture of two
 * fingers takes them from a drag inside that has not begun. Several arenas on one element run side
 * by side.
 *
 * Until something claims a pointer it is not captured, so buttons and links inside the element work
 * as they always do.
 */
declare class GestureArena {
    readonly element: Element;
    readonly recognizers: Recognizer[];
    readonly session: PointerSession;
    /** The same session with the controls that are not public. */
    private readonly owned;
    private winner?;
    /** Set when everything has been called off, for a loop over the recognizers whose handlers may do that. */
    private calledOff;
    private allowNativeDrag?;
    private disposed;
    private extras;
    /** `options.touchAction` overrides the value the recognizers would otherwise be given: see `touchActionFor`. */
    constructor(element: Element, recognizers: Recognizer[], options?: Omit<Partial<SessionOptions>, 'element' | 'onSample' | 'onEnd'>);
    /** Let a recognizer win now, without waiting for its claim. Does nothing while no pointer is down. */
    settle(recognizer: Recognizer): void;
    dispose(): void;
    cancel(except?: Recognizer): void;
    private handleSample;
    private handleEnd;
    private claim;
    /** These pointers turned out to be moving something else: they are no tap or long press here either. */
    private callOff;
    private engage;
    private disengage;
    /**
     * A pointer that has dragged something is let go of with a click all the same, on the element that
     * has captured it. Handlers get it, but by itself it does nothing: a link is not followed and a
     * form is not submitted.
     */
    private ignoreClick;
}
declare function createGestureArena(element: Element, recognizers: Recognizer[], options?: Omit<Partial<SessionOptions>, 'element' | 'onSample' | 'onEnd'>): GestureArena;
/**
 * Let a pan share an element with native scrolling: it claims only a drag that starts with
 * `scroller` at the given edge and pulls away from it (down from the top, up from the bottom), and
 * yields everything else to the scroll. Call this before the recognizer is given to an arena: a
 * cooperating pan asks for a `touch-action` that keeps the element scrollable, and the arena reads
 * that when it is created.
 */
declare function cooperateWithScroll(recognizer: Recognizer<'pan'>, scroller: Element, options: {
    edge: 'top' | 'bottom' | 'both';
}): Recognizer<"pan">;

interface KeyboardOptions {
    axis?: 'x' | 'y';
    /** Fixed limits for the value. */
    min?: number;
    max?: number;
    /**
     * Limits that can change, such as ones measured from layout. Called on every key press and
     * when the element receives focus, and used in place of `min` and `max`.
     */
    range?: () => readonly [min: number, max: number];
    /** Distance of one arrow press (Shift makes it ten). Default: 1% of a finite range, otherwise 10. */
    step?: number;
    label?: string;
    /** Called for Escape. Without it Escape is left alone. */
    onCancel?(): void;
    onChange?(value: number): void;
}
/**
 * Keyboard control and ARIA description for a one-dimensional draggable value. `drag()` installs
 * this only when asked to with `keyboard: true`.
 *
 * Arrow keys step the value (Shift: ten steps), Home and End go to a finite limit, Escape calls
 * `onCancel`. Nothing else is touched: Space and Enter keep doing what they do on the element, as
 * do keys pressed with Alt, Ctrl or Meta, keys another handler has already used, and typing in a
 * field inside the element.
 *
 * The element is made focusable if it is not. It becomes a `slider` only when it is nothing
 * already: an element with a `role` attribute, or a native control such as a `<button>`, keeps its
 * role and is given the key handling alone. Every attribute written is put back on dispose.
 */
declare function installDragKeyboard(element: Element, value: MotionValue<number>, options?: KeyboardOptions): () => void;

type Axis = 'x' | 'y' | 'any' | 'lock';
type Bounds = {
    min?: number;
    max?: number;
} | {
    x?: [number, number];
    y?: [number, number];
};
interface DragOptions {
    axis?: Axis;
    /**
     * Limits for the value. An `Element` keeps the dragged element inside that element's box, or,
     * when the dragged element is the larger of the two, keeps the box covered by it: a long track in
     * a short viewport can be dragged from its first item to its last. A function may return either,
     * or nothing while there is nothing to measure yet (an empty ref). Bounds are read each time a
     * drag starts and, with `keyboard`, on each key press.
     */
    bounds?: Bounds | Element | (() => Bounds | Element | null | undefined);
    elastic?: number | false;
    momentum?: boolean | InertiaOptions<number>;
    snap?: number[] | {
        step: number;
        offset?: number;
    } | ((projected: number) => number);
    snapTransition?: PhysicsSpringOptions<number>;
    threshold?: number;
    /** Let a drag of something around the element go on together with this one. Off by default: then only the inner one moves. */
    propagate?: boolean;
    capture?: boolean;
    touchAction?: SessionOptions['touchAction'];
    immediate?: boolean;
    predict?: boolean;
    cursor?: boolean;
    /**
     * Let the keyboard move a one-dimensional value while the element has focus (arrow keys, Home,
     * End, Escape to go back) and describe the element to assistive technology: see
     * `installDragKeyboard`. Off unless `true`, because it makes the element focusable and gives it
     * a role. `step` and `ariaLabel` apply only with it.
     */
    keyboard?: boolean;
    step?: number;
    ariaLabel?: string;
    /**
     * Whether to drop momentum, settling springs and rubberbanding. Left out, the
     * `prefers-reduced-motion` media query decides; a host that has its own setting passes it here.
     */
    reducedMotion?: boolean;
    /** Start when the draggable itself receives pointerdown. Set false for a separate handle. */
    dragListener?: boolean;
    cues?: {
        at: number | number[];
        name: string;
    }[];
    onStart?(event: GestureEvent<'pan'>): void;
    onMove?(event: GestureEvent<'pan'>): void;
    onEnd?(event: GestureEvent<'pan'>, outcome: {
        settled: Promise<unknown>;
        target: number;
    }): void;
}
interface DragControls {
    dispose(): void;
    /** Start from a `pointerdown` on another element, such as a handle. */
    start(nativeEvent: PointerEvent): void;
    /** Call off the drag in progress: the value springs back to where the drag began. Does nothing when there is none. */
    cancel(): void;
    isDragging: MotionValue<boolean>;
}
declare function drag(target: MotionValue<number> | {
    x: MotionValue<number>;
    y: MotionValue<number>;
}, element: Element, options?: DragOptions): DragControls;
interface TransformGestureOptions {
    scale?: MotionValue<number>;
    rotation?: MotionValue<number>;
    x?: MotionValue<number>;
    y?: MotionValue<number>;
    scaleBounds?: [number, number];
    elastic?: number;
    doubleTapZoom?: number | false;
}
/**
 * Zoom, turn and move something with two fingers, and zoom it with the wheel or a double click. The
 * point under the fingers or the cursor stays under them.
 *
 * The values describe one transform, `translate(x, y) rotate(rotation) scale(scale)`, which you
 * apply. Apply it to `element` itself, whatever its `transform-origin`, or to its content. In that
 * case `element` is a viewport that stands still, and the content has to start at the viewport's top
 * left corner and have `transform-origin: 0 0`.
 *
 * Only the values you pass take part: without `rotation`, turning the fingers turns nothing, and
 * without `scale` the wheel is left to the page. Content pinched past `scaleBounds` springs back
 * when the fingers lift.
 *
 * One finger is left to others: for a map, add a `drag` of the same `x` and `y` on the same element.
 * It lets go as soon as a second finger lands. Two fingers belong to this gesture, and neither a
 * drag around the element nor one inside it that has not begun gets them.
 */
declare function transformGesture(element: Element, options: TransformGestureOptions): {
    dispose(): void;
};
interface ScrubOptions {
    axis?: 'x' | 'y';
    pixelsPerFrame?: number;
    pixelsPerMs?: number;
    momentum?: boolean | InertiaOptions<number>;
    snapToMarkers?: boolean | {
        within: TimeInput;
    };
    snapToFrames?: boolean;
    cues?: 'fire' | 'skip';
    resumeAfter?: boolean;
    /** Whether to drop the fling after release. Left out, the `prefers-reduced-motion` media query decides. */
    reducedMotion?: boolean;
}
declare function scrub(transport: Transport, element: Element, options?: ScrubOptions): {
    dispose(): void;
};
declare function press(element: Element, options?: {
    onChange?(pressed: boolean): void;
}): {
    isPressed: MotionValue<boolean>;
    dispose(): void;
};
declare function hover(element: Element, options?: {
    onChange?(hovered: boolean): void;
}): {
    isHovered: MotionValue<boolean>;
    dispose(): void;
};

interface GestureSample {
    id: number;
    type: string;
    kind: 'down' | 'move' | 'up' | 'cancel';
    x: number;
    y: number;
    t: number;
    pressure?: number;
}
/**
 * The space a recording's `x` and `y` are in. `'client'`: viewport pixels, as on the pointer
 * events. `'normalized'`: fractions of the recorded element's box, 0 at its left or top edge and 1
 * at its right or bottom, so the recording fits an element of another size or position. Samples
 * outside the element are simply below 0 or above 1.
 */
type GestureCoordinates = 'normalized' | 'client';
interface RecordingData {
    frameRate?: FrameRateInput;
    element?: {
        width: number;
        height: number;
    };
    samples: GestureSample[];
}
/** What `record()` writes. */
interface GestureRecordingV2 extends RecordingData {
    $schema: 'dhaakon-motion/gesture/2';
    coordinates: GestureCoordinates;
}
/** The first format, which did not say what its coordinates were. Still read: see `coordinatesOf`. */
interface GestureRecordingV1 extends RecordingData {
    $schema: 'dhaakon-motion/gesture/1';
}
type GestureRecording = GestureRecordingV2 | GestureRecordingV1;
/**
 * Record the pointers on an element until `stop()` is called. One that goes down on the element is
 * recorded to its release, wherever it moves in between.
 */
declare function record(element: Element, options?: {
    normalize?: boolean;
    frameRate?: FrameRateInput;
}): {
    stop(): GestureRecordingV2;
};
declare function replay(recording: GestureRecording, element: Element, options?: {
    driver?: ManualDriver;
    speed?: number;
    from?: number;
    to?: number;
}): Promise<void>;
declare function gestureToTrack(recording: GestureRecording, options: {
    pointerId?: number;
    frameRate: FrameRateInput;
    axis?: 'x' | 'y' | 'both';
    simplify?: number;
}): Track<any>;

export { type ArenaVerdict, type DragControls, type DragOptions, GestureArena, type GestureCoordinates, type GestureEvent, type GestureRecording, type GestureRecordingV1, type GestureRecordingV2, type GestureSample, type KeyboardOptions, type LongPressOptions, type PanOptions, type Phase, type Point, type PointerSample, type PointerSession, type PointerType, type Recognizer, type RecognizerSession, type ScrubOptions, type SessionOptions, type SwipeOptions, type TapOptions, type TouchAction, type TransformGestureOptions, VelocityEstimator, type VelocityEstimatorOptions, type WheelOptions, cooperateWithScroll, createGestureArena, createPointerSession, drag, gestureToTrack, hover, hoverRecognizer, installDragKeyboard, longPressRecognizer, panRecognizer, pinchRecognizer, press, pressRecognizer, record, replay, rotateRecognizer, scrub, swipeRecognizer, tapRecognizer, transformGesture, wheelRecognizer };
