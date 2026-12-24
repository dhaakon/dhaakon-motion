import * as React from 'react';
import React__default, { ReactNode } from 'react';
import { TimeInput, Direction, EasingInput, FrameRateInput, CueOptions, TimelinePosition, CueEvent, TimelineDirection, FillMode, MotionValueShape, TrackOptions, MotionValue, Keyframe, TransportOptions, Clock, TransportOutput, Transport as Transport$1, TransportState, TweenOptions, SceneState, ApplySceneOptions, Tween as Tween$1, MotionStyle, Timeline } from '@dhaakon/motion';
export { MotionStyle } from '@dhaakon/motion';
import { DragOptions, DragControls, GestureEvent, Recognizer, TransformGestureOptions, ScrubOptions } from '@dhaakon/motion/gesture';
import { CssMotionTokens, CssTarget, CssTransition, CssPlayback, CssPlaybackResult } from '@dhaakon/motion/css';

interface MotionTransition {
    duration?: TimeInput;
    delay?: TimeInput;
    repeat?: number;
    repeatDelay?: TimeInput;
    direction?: Direction;
    /** A name, a `['cubicBezier', ...]`-style tuple, or a function. A function may be written inline: its identity is not a dependency. */
    easing?: EasingInput;
    frameRate?: FrameRateInput;
}
interface MotionConfigValue {
    transition?: MotionTransition;
    reducedMotion?: 'user' | 'always' | 'never';
    frameRate?: FrameRateInput;
}
declare function MotionConfig({ children, ...value }: MotionConfigValue & {
    children: ReactNode;
}): React.JSX.Element;
declare function useReducedMotion(): boolean;

type CssVariants = Readonly<Record<string, CssTarget>>;
interface CssMotionProps {
    initial?: CssTarget | string | false;
    animate: CssTarget | string;
    variants?: CssVariants;
    transition?: CssTransition | string;
    onMotionStart?: (playback: CssPlayback) => void;
    onMotionComplete?: (result: CssPlaybackResult) => void;
}
declare function CssMotionConfig({ tokens, children, }: {
    tokens: CssMotionTokens;
    children: React__default.ReactNode;
}): React__default.JSX.Element;
/** Additive CSS-native API. Existing numeric motion/gesture semantics remain unchanged. */
declare function createCssMotionComponent<T extends React__default.ElementType>(tag: T): React__default.ForwardRefExoticComponent<React__default.PropsWithoutRef<Omit<React__default.PropsWithoutRef<React__default.ComponentProps<T>>, keyof CssMotionProps> & CssMotionProps> & React__default.RefAttributes<HTMLElement>>;
declare const cssMotion: {
    div: React__default.ForwardRefExoticComponent<Omit<Omit<React__default.DetailedHTMLProps<React__default.HTMLAttributes<HTMLDivElement>, HTMLDivElement>, "ref">, keyof CssMotionProps> & CssMotionProps & React__default.RefAttributes<HTMLElement>>;
    section: React__default.ForwardRefExoticComponent<Omit<Omit<React__default.DetailedHTMLProps<React__default.HTMLAttributes<HTMLElement>, HTMLElement>, "ref">, keyof CssMotionProps> & CssMotionProps & React__default.RefAttributes<HTMLElement>>;
    article: React__default.ForwardRefExoticComponent<Omit<Omit<React__default.DetailedHTMLProps<React__default.HTMLAttributes<HTMLElement>, HTMLElement>, "ref">, keyof CssMotionProps> & CssMotionProps & React__default.RefAttributes<HTMLElement>>;
    span: React__default.ForwardRefExoticComponent<Omit<Omit<React__default.DetailedHTMLProps<React__default.HTMLAttributes<HTMLSpanElement>, HTMLSpanElement>, "ref">, keyof CssMotionProps> & CssMotionProps & React__default.RefAttributes<HTMLElement>>;
    button: React__default.ForwardRefExoticComponent<Omit<Omit<React__default.DetailedHTMLProps<React__default.ButtonHTMLAttributes<HTMLButtonElement>, HTMLButtonElement>, "ref">, keyof CssMotionProps> & CssMotionProps & React__default.RefAttributes<HTMLElement>>;
};

interface TransportProps {
    children?: React__default.ReactNode;
    /** Read once, when the transport is created. */
    frameRate?: FrameRateInput;
    /** Read once, when the transport is created. */
    snap?: boolean;
    /** Playback rate. Changing it retimes the running transport. */
    rate?: number;
    /** `true` loops the whole duration; `[from, to)` loops a region. Changing it takes effect at once. */
    loop?: TransportOptions['loop'];
    /** Start playing once mounted (and whenever `paused` isn't otherwise controlling it). */
    autoplay?: boolean;
    /** Controlled play/pause; overrides `autoplay` reactively. */
    paused?: boolean;
    /** Read once, when the transport is created. */
    clock?: Clock;
    /** Read once, when the transport is created. */
    scheduler?: TransportOptions['scheduler'];
    /** Attached by identity: replacing an output with another, even one of the same name, swaps it. */
    outputs?: TransportOutput[];
    /** Use this transport instead of creating one. Its lifecycle, rate and loop are then the caller's, not this component's. */
    transport?: Transport$1;
    /** When `false`, a reduced-motion preference does not park the transport at its end. Default `true`. */
    respectReducedMotion?: boolean;
    onStateChange?(state: TransportState): void;
    /** Called each time playback reaches the end. */
    onFinish?(): void;
}
/** Owns one `Transport` (unless `transport` is given) and provides it, plus a root item/cue registration table, to every `<Sequence>`/`<Track>`/`<Tween>`/`<Cue>`/`<Marker>`/`<Region>` beneath it. */
declare function Transport(props: TransportProps): React__default.ReactElement;
/** The nearest `<Transport>`'s live `Transport` instance. Throws outside one, naming which hook/component needs it. */
declare function useTransport(): Transport$1;
/** State/rate/duration/frameRate, updated when one of them changes (including a duration change from children mounting), not once per tick. */
declare function useTransportState(): {
    state: TransportState;
    rate: number;
    duration: number;
    frameRate: Transport$1['frameRate'];
};
/** The playhead, throttled to at most `fps` React updates per second (default 30) — for a scrubber or a timecode readout. */
declare function usePlayhead(options?: {
    fps?: number;
}): {
    time: number;
    frame: number;
    timecode: string;
    progress: number;
};
/** The playhead time as a `MotionValue`, updated every tick with no React render: `subscribe` to it and write what depends on it yourself. */
declare function usePlayheadValue(): MotionValue<number>;
/** Fire `handler` when the transport's playhead crosses `at`, forward or backward. Registers on the nearest `<Sequence>` (or `<Transport>`'s root). */
declare function useCue(at: TimelinePosition, handler: (e: CueEvent) => void, deps?: React__default.DependencyList): void;
interface TrackProps<T extends MotionValueShape> extends Omit<TrackOptions<T>, 'keyframes' | 'apply' | 'target'> {
    /** Where sampled values go. May change between renders: the track always writes to the current one. */
    target: MotionValue<T> | ((value: T) => void);
    keyframes: Keyframe<T>[];
    at?: TimelinePosition;
}
/** A `Track` (multi-keyframe animation) as a timeline item: writes to `target` (a `MotionValue` or a plain setter) as the transport plays. Renders nothing. */
declare function Track<T extends MotionValueShape>({ target, keyframes, at, ...options }: TrackProps<T>): null;
interface TweenElementProps<T extends MotionValueShape> extends Omit<TweenOptions<T>, 'from' | 'to' | 'onUpdate' | 'autoplay' | 'scheduler'> {
    /** Where sampled values go. May change between renders: the tween always writes to the current one. */
    target: MotionValue<T> | ((value: T) => void);
    from: T;
    to: T;
    at?: TimelinePosition;
}
/** A `Tween` as a timeline item: writes to `target` as the transport plays. Renders nothing. */
declare function Tween<T extends MotionValueShape>({ target, from, to, at, ...options }: TweenElementProps<T>): null;
interface MarkerElementProps {
    name: string;
    at: TimelinePosition;
    color?: string;
    payload?: unknown;
}
/** A named position on the nearest `<Sequence>`/`<Transport>` root. Anything after it in JSX order can be placed at it by name. Renders nothing. */
declare function Marker({ name, at, color, payload }: MarkerElementProps): null;
interface CueElementProps extends CueOptions {
    name: string;
    at: TimelinePosition;
    onFire: (e: CueEvent) => void;
}
/** A named cue point: `onFire` runs (forward or backward) whenever the playhead crosses `at`. Renders nothing. */
declare function Cue({ name, at, onFire, payload, once }: CueElementProps): null;
interface RegionElementProps extends Omit<CueOptions, 'onEnter' | 'onExit'> {
    name: string;
    from: TimelinePosition;
    to: TimelinePosition;
    onEnter?: (e: CueEvent) => void;
    onExit?: (e: CueEvent) => void;
}
/** A named span: `onEnter`/`onExit` run at its two boundaries, in either direction. Renders nothing. */
declare function Region({ name, from, to, onEnter, onExit, payload, once, }: RegionElementProps): null;
interface SequenceProps {
    name?: string;
    at?: TimelinePosition;
    repeat?: number;
    repeatDelay?: TimeInput;
    /** `'alternate'` plays every second lap backwards. */
    direction?: TimelineDirection;
    fill?: FillMode;
    /** Read once, when the sequence is created. */
    frameRate?: FrameRateInput;
    onComplete?(): void;
    children?: React__default.ReactNode;
}
/** A nested `Timeline`: everything inside registers into it instead of its parent, at `at` within the parent. */
declare function Sequence({ name, at, repeat, repeatDelay, direction, fill, frameRate, onComplete, children, ...others }: SequenceProps): React__default.ReactElement;
type SceneTargets = Record<string, MotionValue<any> | ((value: any) => void)>;
/** A React-visible copy of a set of `MotionValue`/setter targets, plus a setter that writes them back (optionally as a `transition`). */
declare function useSceneState(targets: SceneTargets): [SceneState, (next: SceneState, transition?: ApplySceneOptions['transition']) => void];

interface InViewOptions {
    once?: boolean;
    /** How much must be visible: a 0..1 fraction of the element, `'some'` (15%) or `'all'`. An element too tall to show that much counts once it fills the same fraction of the viewport. */
    amount?: number | 'some' | 'all';
    margin?: string;
    disabled?: boolean;
}
/** Returns `[ref, inView]`: attach `ref` to the element to watch. */
declare function useInView<T extends Element = HTMLElement>({ once, amount, margin, disabled, }?: InViewOptions): readonly [React__default.RefObject<T | null>, boolean];
/** A `MotionValue` that lives as long as the component. `useMotionValue(0)` is a `MotionValue<number>`. */
declare function useMotionValue(initial: number): MotionValue<number>;
declare function useMotionValue(initial: string): MotionValue<string>;
declare function useMotionValue(initial: boolean): MotionValue<boolean>;
declare function useMotionValue<T extends MotionValueShape>(initial: T): MotionValue<T>;
declare function useMotionValueState<T extends MotionValueShape>(value: MotionValue<T>): T;
/** Controls for the tween a hook is running. Safe to call at any time; they do nothing while no tween exists. */
interface TweenControls<T extends MotionValueShape> {
    play(): void;
    pause(): void;
    stop(): void;
    reverse(): void;
    /** `progress` is 0..1. */
    seek(progress: number): void;
    /** The running tween, or `null` before the first effect and under reduced motion. */
    readonly tween: Tween$1<T> | null;
}
type UseTweenOptions<T extends MotionValueShape> = Omit<TweenOptions<T>, 'from' | 'to' | 'onUpdate' | 'autoplay'>;
interface UseTweenResult<T extends MotionValueShape> {
    /** The current value, as React state: reading it re-renders on every frame. */
    value: T;
    /** The same value without the re-renders: `subscribe` to it, and read it with `get`. */
    motionValue: MotionValue<T>;
    controls: TweenControls<T>;
}
/**
 * Animate from `from` to `to` on mount and whenever either, or a timing option, changes.
 * Callbacks and an easing function may be written inline: their identity does not restart the tween.
 * Under reduced motion the value is set to `to` at once.
 */
declare function useTween(from: number, to: number, options?: UseTweenOptions<number>): UseTweenResult<number>;
declare function useTween(from: string, to: string, options?: UseTweenOptions<string>): UseTweenResult<string>;
declare function useTween<T extends MotionValueShape>(from: T, to: T, options?: UseTweenOptions<T>): UseTweenResult<T>;
/**
 * Build a timeline in an effect and tear it down with the component. Returns the timeline, or
 * `null` until the effect has run (the factory usually needs mounted elements).
 */
declare function useTimeline(factory: () => Timeline, dependencies?: React__default.DependencyList): Timeline | null;
interface MotionRenderProps<T extends MotionValueShape> extends UseTweenOptions<T> {
    from: T;
    to: T;
    children: (value: T, controls: TweenControls<T>) => React__default.ReactNode;
}
declare function Motion<T extends MotionValueShape>({ from, to, children, ...options }: MotionRenderProps<T>): React__default.JSX.Element;
type NativeProps<T extends React__default.ElementType> = Omit<React__default.ComponentPropsWithoutRef<T>, 'style' | 'onDrag' | 'onDragStart' | 'onDragEnd'>;
type MotionElementProps<T extends React__default.ElementType> = NativeProps<T> & {
    /** The first state. Rendered into the element's markup, so a server-rendered page starts in it; `false` starts from wherever the element is. */
    initial?: MotionStyle | false;
    animate?: MotionStyle;
    transition?: MotionTransition;
    style?: React__default.CSSProperties;
    whileInView?: MotionStyle;
    viewport?: InViewOptions;
    /**
     * What to show while the pointer is over the element. This and the three below set only the keys
     * they name, ahead of `animate`, and let them go back when they end. Where two of them name the
     * same key, a drag comes before a tap, a tap before focus and focus before hover.
     */
    whileHover?: MotionStyle;
    whileTap?: MotionStyle;
    whileDrag?: MotionStyle;
    whileFocus?: MotionStyle;
    /** Let the pointer move the element, from wherever it is. A `while...` state cannot set an axis that can be dragged. */
    drag?: boolean | 'x' | 'y';
    dragAxis?: DragOptions['axis'];
    dragBounds?: DragOptions['bounds'];
    dragElastic?: number | false;
    dragMomentum?: DragOptions['momentum'];
    dragSnap?: DragOptions['snap'];
    dragPropagation?: boolean;
    dragListener?: boolean;
    /** Arrow keys move the value and the element gains slider semantics. Off unless set: see `DragOptions.keyboard`. */
    dragKeyboard?: boolean;
    dragControls?: ReturnType<typeof useDragControls>;
    onTap?: (event: GestureEvent<'tap'>) => void;
    onLongPress?: (event: GestureEvent<'longPress'>) => void;
    onPanStart?: (event: GestureEvent<'pan'>) => void;
    onPan?: (event: GestureEvent<'pan'>) => void;
    onPanEnd?: (event: GestureEvent<'pan'>) => void;
    onPinch?: (event: GestureEvent<'pinch'>) => void;
    onDragStart?: (event: GestureEvent<'pan'>) => void;
    onDrag?: (event: GestureEvent<'pan'>) => void;
    onDragEnd?: (event: GestureEvent<'pan'>) => void;
    onMotionStart?: () => void;
    onMotionComplete?: () => void;
    as?: React__default.ElementType;
};
type MotionComponent<T extends React__default.ElementType> = React__default.ForwardRefExoticComponent<MotionElementProps<T> & React__default.RefAttributes<HTMLElement>>;
declare function createMotionComponent<T extends React__default.ElementType>(tag: T): MotionComponent<T>;
type MotionFactory = {
    [K in keyof React__default.JSX.IntrinsicElements]: MotionComponent<K>;
};
/** `motion.div`, `motion.button`, `motion.path`, ...: one animated component for every element React knows. */
declare const motion: MotionFactory;
/**
 * Bind recognizers to an element. Pass a function that creates them, with dependencies, and
 * subscribe to them inside it: they are created once per dependency change, so a re-render in
 * the middle of a gesture cannot replace them. Dependencies are compared as in `useEffect`, so a
 * callback among them has to be memoized. An array of recognizers is also accepted; it is rebound
 * when one of them changes identity, so memoize it.
 */
declare function useGesture<T extends Element>(ref: React__default.RefObject<T | null>, recognizers: Recognizer[] | (() => Recognizer[]), dependencies?: React__default.DependencyList): void;
/** What a drag hook hands back: stable for the life of the component. */
interface DragHandle {
    start(event: PointerEvent): void;
    cancel(): void;
    isDragging: MotionValue<boolean>;
}
/** Make `ref`'s element drag `target`. Callbacks in `options` may be written inline: the binding always calls the latest ones. */
declare function useDrag<T extends Element>(ref: React__default.RefObject<T | null>, target: MotionValue<number> | {
    x: MotionValue<number>;
    y: MotionValue<number>;
}, options?: DragOptions): DragHandle;
declare function usePinch<T extends Element>(ref: React__default.RefObject<T | null>, options: TransformGestureOptions): void;
declare function useScrub<T extends Element>(ref: React__default.RefObject<T | null>, transport?: Transport$1, options?: ScrubOptions): void;
interface ReactDragControls {
    start(event: PointerEvent): void;
    cancel(): void;
    _bind(control: DragControls): void;
    _unbind(control: DragControls): void;
}
declare function useDragControls(): ReactDragControls;
/** The velocity of a value, in units per millisecond, as a value of its own. It goes to 0 when the value stands still. */
declare function useVelocity<T extends MotionValueShape>(value: MotionValue<T>): MotionValue<number | T>;
declare function useIsPressed<T extends Element>(ref: React__default.RefObject<T | null>): boolean;
declare function useIsHovered<T extends Element>(ref: React__default.RefObject<T | null>): boolean;
interface RevealProps extends Omit<MotionElementProps<'div'>, 'initial' | 'animate' | 'whileInView' | 'viewport'> {
    from?: MotionStyle;
    to?: MotionStyle;
    once?: boolean;
    amount?: InViewOptions['amount'];
    margin?: string;
}
declare function Reveal({ from, to, once, amount, margin, ...props }: RevealProps): React__default.JSX.Element;

export { CssMotionConfig, type CssMotionProps, type CssVariants, Cue, type CueElementProps, type DragHandle, type InViewOptions, Marker, type MarkerElementProps, Motion, type MotionComponent, MotionConfig, type MotionConfigValue, type MotionElementProps, type MotionRenderProps, type MotionTransition, type ReactDragControls, Region, type RegionElementProps, Reveal, type RevealProps, Sequence, type SequenceProps, Track, type TrackProps, Transport, type TransportProps, Tween, type TweenControls, type TweenElementProps, type UseTweenOptions, type UseTweenResult, createCssMotionComponent, createMotionComponent, cssMotion, motion, useCue, useDrag, useDragControls, useGesture, useInView, useIsHovered, useIsPressed, useMotionValue, useMotionValueState, usePinch, usePlayhead, usePlayheadValue, useReducedMotion, useSceneState, useScrub, useTimeline, useTransport, useTransportState, useTween, useVelocity };
