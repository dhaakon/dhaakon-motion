'use client';
// Everything in this entry uses hooks, context or effects, so it is client-only. The directive lets a
// React Server Components build render the components exported by name (`Reveal`, `Transport`, ...)
// from a server file. `motion.div` is a property of an export, which a server file cannot reach into:
// it, `cssMotion.div` and the hooks need a file with a `'use client'` of its own.
import React, {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  MotionValue,
  Timeline,
  Tween as CoreTween,
  Transport as CoreTransport,
  scheduler,
  styleFor,
  type TweenOptions,
  type EasingInput,
  type MotionValueShape,
  type MotionStyle,
} from '@dhaakon/motion';
import {
  GestureArena,
  drag as bindDrag,
  hover as bindHover,
  longPressRecognizer,
  panRecognizer,
  pinchRecognizer,
  press as bindPress,
  scrub as bindScrub,
  tapRecognizer,
  transformGesture,
  type DragControls as CoreDragControls,
  type DragOptions,
  type GestureEvent,
  type Recognizer,
  type ScrubOptions,
  type TransformGestureOptions,
} from '@dhaakon/motion/gesture';

export type { MotionStyle };
// Note: this entry's `Transport`/`Tween`/`Track` exports are React components (JSX elements), not the
// core classes — import those from '@dhaakon/motion' when you need them imperatively.

import { MotionContext, useReducedMotion, type MotionTransition } from './react-config';
import { ElementMotion } from './react-element';
import { TransportContext } from './react-transport';
import { easingKey, identityOf, stableKey, useLatest } from './react-shared';
export { MotionConfig, useReducedMotion } from './react-config';
export type { MotionTransition, MotionConfigValue } from './react-config';
export { cssMotion, createCssMotionComponent, CssMotionConfig } from './react-css';
export type { CssMotionProps, CssVariants } from './react-css';
export {
  Transport,
  Sequence,
  Track,
  Tween,
  Marker,
  Cue,
  Region,
  useTransport,
  useTransportState,
  usePlayhead,
  usePlayheadValue,
  useCue,
  useSceneState,
} from './react-transport';
export type {
  TransportProps,
  SequenceProps,
  TrackProps,
  TweenElementProps,
  MarkerElementProps,
  CueElementProps,
  RegionElementProps,
} from './react-transport';

export interface InViewOptions {
  once?: boolean;
  /** How much must be visible: a 0..1 fraction of the element, `'some'` (15%) or `'all'`. An element too tall to show that much counts once it fills the same fraction of the viewport. */
  amount?: number | 'some' | 'all';
  margin?: string;
  disabled?: boolean;
}

/** Returns `[ref, inView]`: attach `ref` to the element to watch. */
export function useInView<T extends Element = HTMLElement>({
  once = true,
  amount = 'some',
  margin = '0px',
  disabled = false,
}: InViewOptions = {}) {
  const ref = useRef<T | null>(null);
  const reduced = useReducedMotion();
  const [inView, setInView] = useState(disabled || reduced);
  useEffect(() => {
    if (disabled || reduced || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const threshold =
      amount === 'all' ? 1 : amount === 'some' ? 0.15 : Math.max(0, Math.min(1, amount));
    // The extra, smaller thresholds give a callback while only a sliver of a very tall
    // element is on screen: its own ratio may never reach `threshold` at all.
    const thresholds = [
      ...new Set([0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].map((step) => step * threshold)),
    ];
    const observer = new IntersectionObserver(
      ([entry]) => {
        const rootHeight = entry.rootBounds?.height ?? globalThis.innerHeight ?? 0;
        const fillsViewport =
          rootHeight > 0 && entry.intersectionRect.height >= rootHeight * threshold - 0.5;
        const visible =
          entry.isIntersecting && (entry.intersectionRatio >= threshold || fillsViewport);
        if (visible) {
          setInView(true);
          if (once) observer.disconnect();
        } else if (!once) setInView(false);
      },
      { rootMargin: margin, threshold: thresholds },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [once, amount, margin, disabled, reduced]);
  return [ref, inView] as const;
}

/** A `MotionValue` that lives as long as the component. `useMotionValue(0)` is a `MotionValue<number>`. */
export function useMotionValue(initial: number): MotionValue<number>;
export function useMotionValue(initial: string): MotionValue<string>;
export function useMotionValue(initial: boolean): MotionValue<boolean>;
export function useMotionValue<T extends MotionValueShape>(initial: T): MotionValue<T>;
export function useMotionValue<T extends MotionValueShape>(initial: T): MotionValue<T> {
  const ref = useRef<MotionValue<T> | null>(null);
  if (!ref.current) ref.current = new MotionValue<T>(initial);
  useEffect(() => () => ref.current?.stop(), []);
  return ref.current;
}

export function useMotionValueState<T extends MotionValueShape>(value: MotionValue<T>) {
  return useSyncExternalStore(
    value.subscribe,
    () => value.get(),
    () => value.get(),
  );
}

function indirectEasing(
  easing: EasingInput | undefined,
  latest: () => EasingInput | undefined,
): EasingInput | undefined {
  if (typeof easing !== 'function') return easing;
  return (progress: number) => {
    const current = latest();
    return typeof current === 'function' ? current(progress) : progress;
  };
}

/** Controls for the tween a hook is running. Safe to call at any time; they do nothing while no tween exists. */
export interface TweenControls<T extends MotionValueShape> {
  play(): void;
  pause(): void;
  stop(): void;
  reverse(): void;
  /** `progress` is 0..1. */
  seek(progress: number): void;
  /** The running tween, or `null` before the first effect and under reduced motion. */
  readonly tween: CoreTween<T> | null;
}
export type UseTweenOptions<T extends MotionValueShape> = Omit<
  TweenOptions<T>,
  'from' | 'to' | 'onUpdate' | 'autoplay'
>;
export interface UseTweenResult<T extends MotionValueShape> {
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
export function useTween(
  from: number,
  to: number,
  options?: UseTweenOptions<number>,
): UseTweenResult<number>;
export function useTween(
  from: string,
  to: string,
  options?: UseTweenOptions<string>,
): UseTweenResult<string>;
export function useTween<T extends MotionValueShape>(
  from: T,
  to: T,
  options?: UseTweenOptions<T>,
): UseTweenResult<T>;
export function useTween<T extends MotionValueShape>(
  from: T,
  to: T,
  options: UseTweenOptions<T> = {},
): UseTweenResult<T> {
  const motionValue = useMotionValue<T>(from);
  const tween = useRef<CoreTween<T> | null>(null);
  const reduced = useReducedMotion();
  const config = useContext(MotionContext);
  const merged = {
    frameRate: config.frameRate,
    ...config.transition,
    ...options,
  } as UseTweenOptions<T>;
  const latest = useLatest(merged);
  const key = stableKey({ ...merged, easing: easingKey(merged.easing), scheduler: undefined });
  const fromKey = stableKey(from);
  const toKey = stableKey(to);
  useEffect(() => {
    motionValue.set(from);
    if (reduced) {
      motionValue.set(to);
      return;
    }
    const { onStart: _onStart, onComplete: _onComplete, easing, ...timing } = latest.current;
    tween.current = motionValue.animate(to, {
      ...timing,
      easing: indirectEasing(easing, () => latest.current.easing),
      onStart: (active) => latest.current.onStart?.(active),
      onComplete: (active) => latest.current.onComplete?.(active),
    });
    return () => {
      tween.current?.cancel();
      tween.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [motionValue, fromKey, toKey, reduced, key]);
  const controls = useMemo<TweenControls<T>>(
    () => ({
      play() {
        tween.current?.play();
      },
      pause() {
        tween.current?.pause();
      },
      stop() {
        tween.current?.stop();
      },
      reverse() {
        tween.current?.reverse();
      },
      seek(progress) {
        tween.current?.seek(progress);
      },
      get tween() {
        return tween.current;
      },
    }),
    [],
  );
  return { value: useMotionValueState(motionValue), motionValue, controls };
}

/**
 * Build a timeline in an effect and tear it down with the component. Returns the timeline, or
 * `null` until the effect has run (the factory usually needs mounted elements).
 */
export function useTimeline(
  factory: () => Timeline,
  dependencies: React.DependencyList = [],
): Timeline | null {
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  useEffect(() => {
    const created = factory();
    setTimeline(created);
    return () => {
      // Halt without rewinding: the elements it was writing to are on their way out.
      const transport = created.parent ? undefined : created.rootTransport;
      transport?.pause();
      transport?.dispose();
      setTimeline(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencies);
  return timeline;
}

export interface MotionRenderProps<T extends MotionValueShape> extends UseTweenOptions<T> {
  from: T;
  to: T;
  children: (value: T, controls: TweenControls<T>) => React.ReactNode;
}
export function Motion<T extends MotionValueShape>({
  from,
  to,
  children,
  ...options
}: MotionRenderProps<T>) {
  const result = useTween<T>(from, to, options);
  return <>{children(result.value, result.controls)}</>;
}

// The gesture props below replace the browser's HTML drag-and-drop handlers of the same name.
type NativeProps<T extends React.ElementType> = Omit<
  React.ComponentPropsWithoutRef<T>,
  'style' | 'onDrag' | 'onDragStart' | 'onDragEnd'
>;
export type MotionElementProps<T extends React.ElementType> = NativeProps<T> & {
  /** The first state. Rendered into the element's markup, so a server-rendered page starts in it; `false` starts from wherever the element is. */
  initial?: MotionStyle | false;
  animate?: MotionStyle;
  transition?: MotionTransition;
  style?: React.CSSProperties;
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
  as?: React.ElementType;
};
export type MotionComponent<T extends React.ElementType> = React.ForwardRefExoticComponent<
  MotionElementProps<T> & React.RefAttributes<HTMLElement>
>;

export function createMotionComponent<T extends React.ElementType>(tag: T): MotionComponent<T> {
  const Component = forwardRef<HTMLElement, MotionElementProps<any>>(
    function DhaakonMotionElement(rawProps, forwardedRef) {
      const {
        as,
        initial,
        animate: target,
        whileInView,
        viewport,
        transition,
        style,
        whileHover,
        whileTap,
        whileDrag,
        whileFocus,
        drag,
        dragAxis,
        dragBounds,
        dragElastic,
        dragMomentum,
        dragSnap,
        dragPropagation,
        dragListener,
        dragKeyboard,
        dragControls,
        onTap,
        onLongPress,
        onPanStart,
        onPan,
        onPanEnd,
        onPinch,
        onDragStart,
        onDrag,
        onDragEnd,
        onMotionStart,
        onMotionComplete,
        ...props
      } = rawProps as MotionElementProps<T>;
      const localRef = useRef<HTMLElement | null>(null);
      const config = useContext(MotionContext);
      const reduced = useReducedMotion();
      const handlers = useLatest({
        onTap,
        onLongPress,
        onPanStart,
        onPan,
        onPanEnd,
        onPinch,
        onDragStart,
        onDrag,
        onDragEnd,
        onMotionStart,
        onMotionComplete,
      });
      const [inViewRef, inView] = useInView<HTMLElement>({ ...viewport, disabled: !whileInView });
      useImperativeHandle(forwardedRef, () => localRef.current as HTMLElement);
      const merged: MotionTransition = {
        frameRate: config.frameRate,
        ...config.transition,
        ...transition,
      };
      const transitionRef = useLatest(merged);
      const [element] = useState(() => new ElementMotion());
      element.props = {
        initial,
        target: whileInView ? (inView ? whileInView : initial || undefined) : target,
        states: { hover: whileHover, focus: whileFocus, tap: whileTap, drag: whileDrag },
        reduced,
        transition: () => ({
          ...transitionRef.current,
          easing: indirectEasing(transitionRef.current.easing, () => transitionRef.current.easing),
        }),
        onStart: () => handlers.current.onMotionStart?.(),
        onComplete: () => handlers.current.onMotionComplete?.(),
      };
      // The first state goes into the markup itself, and never changes there: React leaves a
      // style property alone while its authored value is the same, so the frames written
      // imperatively below are not overwritten by a re-render.
      const firstStyle = useRef(initial ? styleFor(initial) : undefined).current;
      // Styles are compared by value, because one written inline is a new object on every render. An
      // easing function takes part by presence, for the same reason.
      const initialKey = stableKey(initial);
      const targetKey = stableKey(target);
      const viewKey = stableKey(whileInView);
      const transitionKey = stableKey({ ...merged, easing: easingKey(merged.easing) });
      useLayoutEffect(() => element.place(), [element, initialKey]);
      useEffect(
        () => element.animate(),
        [element, initialKey, targetKey, viewKey, inView, reduced, transitionKey],
      );
      const statesKey = stableKey([whileHover, whileFocus, whileTap, whileDrag]);
      useEffect(() => element.update(), [element, statesKey]);
      useEffect(() => () => element.dispose(), [element]);

      // Each gesture is bound for as long as it is wanted at all. What it does is read when it
      // happens, so a render in the middle of one does not cut it off.
      const hovers = Boolean(whileHover);
      useEffect(() => {
        const node = localRef.current;
        if (!node || !hovers) return;
        const binding = bindHover(node, { onChange: (value) => element.set('hover', value) });
        return () => {
          binding.dispose();
          element.set('hover', false);
        };
      }, [element, hovers]);
      const presses = Boolean(whileTap);
      useEffect(() => {
        const node = localRef.current;
        if (!node || !presses) return;
        const binding = bindPress(node, { onChange: (value) => element.set('tap', value) });
        return () => {
          binding.dispose();
          element.set('tap', false);
        };
      }, [element, presses]);
      const focuses = Boolean(whileFocus);
      useEffect(() => {
        const node = localRef.current;
        if (!node || !focuses) return;
        const focus = () => element.set('focus', true);
        const blur = () => element.set('focus', false);
        node.addEventListener('focus', focus);
        node.addEventListener('blur', blur);
        // `autoFocus` has been and gone by now.
        if (node.ownerDocument.activeElement === node) focus();
        return () => {
          node.removeEventListener('focus', focus);
          node.removeEventListener('blur', blur);
          blur();
        };
      }, [element, focuses]);
      const taps = Boolean(onTap);
      const longPresses = Boolean(onLongPress);
      const pans = Boolean(onPanStart || onPan || onPanEnd);
      const pinches = Boolean(onPinch);
      useEffect(() => {
        const node = localRef.current;
        if (!node) return;
        const recognizers: Recognizer[] = [];
        if (taps) {
          const recognizer = tapRecognizer();
          recognizer.subscribe((event) => handlers.current.onTap?.(event));
          recognizers.push(recognizer);
        }
        if (longPresses) {
          const recognizer = longPressRecognizer();
          recognizer.subscribe((event) => handlers.current.onLongPress?.(event));
          recognizers.push(recognizer);
        }
        if (pans) {
          const recognizer = panRecognizer({ axis: dragAxis });
          recognizer.subscribe((event) => {
            if (event.phase === 'began') handlers.current.onPanStart?.(event);
            else if (event.phase === 'changed') handlers.current.onPan?.(event);
            else if (event.phase === 'ended') handlers.current.onPanEnd?.(event);
          });
          recognizers.push(recognizer);
        }
        if (pinches) {
          const recognizer = pinchRecognizer();
          recognizer.subscribe((event) => handlers.current.onPinch?.(event));
          recognizers.push(recognizer);
        }
        if (!recognizers.length) return;
        const arena = new GestureArena(node, recognizers);
        return () => arena.dispose();
      }, [handlers, taps, longPresses, pans, pinches, dragAxis]);
      const axis = drag ? (dragAxis ?? (drag === true ? 'any' : drag)) : undefined;
      const dragOptions = useLatest({ dragBounds, dragElastic, dragMomentum, dragSnap, reduced });
      // The limits a slider announces are written when it is bound.
      const boundsKey = dragKeyboard ? stableKey(dragBounds) : undefined;
      useEffect(() => {
        const node = localRef.current;
        if (!node || !axis) return;
        const { x, y, disconnect } = element.connect(
          axis === 'x' || axis === 'y' ? [axis] : ['x', 'y'],
        );
        const binding = bindDrag(x && y ? { x, y } : (x ?? y)!, node, {
          axis,
          propagate: dragPropagation,
          dragListener,
          keyboard: dragKeyboard,
          get bounds() {
            return dragOptions.current.dragBounds;
          },
          get elastic() {
            return dragOptions.current.dragElastic;
          },
          get momentum() {
            return dragOptions.current.dragMomentum;
          },
          get snap() {
            return dragOptions.current.dragSnap;
          },
          get reducedMotion() {
            return dragOptions.current.reduced;
          },
          onStart: (event) => handlers.current.onDragStart?.(event),
          onMove: (event) => handlers.current.onDrag?.(event),
          onEnd: (event) => handlers.current.onDragEnd?.(event),
        });
        const unsubscribe = binding.isDragging.subscribe(() =>
          element.set('drag', binding.isDragging.get()),
        );
        dragControls?._bind(binding);
        return () => {
          unsubscribe();
          dragControls?._unbind(binding);
          binding.dispose();
          element.set('drag', false);
          disconnect();
        };
      }, [
        element,
        handlers,
        dragOptions,
        axis,
        boundsKey,
        dragPropagation,
        dragListener,
        dragKeyboard,
        dragControls,
      ]);
      const setRef = useCallback(
        (node: HTMLElement | null) => {
          localRef.current = node;
          inViewRef.current = node;
          element.node = node;
        },
        [inViewRef, element],
      );
      return React.createElement(as || tag, {
        ...props,
        style: firstStyle ? { ...style, ...firstStyle } : style,
        ref: setRef,
      });
    },
  );
  return Component as MotionComponent<T>;
}

type MotionFactory = { [K in keyof React.JSX.IntrinsicElements]: MotionComponent<K> };
const cache = new Map<string, React.ComponentType<any>>();
/** `motion.div`, `motion.button`, `motion.path`, ...: one animated component for every element React knows. */
export const motion = new Proxy({} as MotionFactory, {
  get: (_, tag) => {
    // Only element names make components: a promise check (`then`) or a debugger's symbol probe gets nothing.
    if (typeof tag !== 'string' || tag === 'then' || tag.startsWith('$$') || tag.startsWith('__'))
      return undefined;
    if (!cache.has(tag)) cache.set(tag, createMotionComponent(tag as React.ElementType));
    return cache.get(tag);
  },
});

/** A number that changes when one of `values` does, compared as React compares dependencies. The list may change length. */
function useVersion(values: readonly unknown[]): number {
  const seen = useRef({ values, version: 0 });
  const { values: before, version } = seen.current;
  if (
    before.length !== values.length ||
    values.some((value, index) => !Object.is(value, before[index]))
  )
    seen.current = { values, version: version + 1 };
  return seen.current.version;
}

/**
 * Bind recognizers to an element. Pass a function that creates them, with dependencies, and
 * subscribe to them inside it: they are created once per dependency change, so a re-render in
 * the middle of a gesture cannot replace them. Dependencies are compared as in `useEffect`, so a
 * callback among them has to be memoized. An array of recognizers is also accepted; it is rebound
 * when one of them changes identity, so memoize it.
 */
export function useGesture<T extends Element>(
  ref: React.RefObject<T | null>,
  recognizers: Recognizer[] | (() => Recognizer[]),
  dependencies: React.DependencyList = [],
) {
  const latest = useLatest(recognizers);
  const version = useVersion(typeof recognizers === 'function' ? dependencies : recognizers);
  useEffect(() => {
    if (!ref.current) return;
    const current = latest.current;
    const arena = new GestureArena(
      ref.current,
      typeof current === 'function' ? current() : current,
    );
    return () => arena.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, version]);
}

/** What a drag hook hands back: stable for the life of the component. */
export interface DragHandle {
  start(event: PointerEvent): void;
  cancel(): void;
  isDragging: MotionValue<boolean>;
}

/** Make `ref`'s element drag `target`. Callbacks in `options` may be written inline: the binding always calls the latest ones. */
export function useDrag<T extends Element>(
  ref: React.RefObject<T | null>,
  target: MotionValue<number> | { x: MotionValue<number>; y: MotionValue<number> },
  options: DragOptions = {},
): DragHandle {
  const latest = useLatest(options);
  const binding = useRef<CoreDragControls | null>(null);
  const isDragging = useMotionValue<boolean>(false);
  // The MotionConfig setting, not just the system one, unless the caller says otherwise.
  const reduced = useReducedMotion();
  const key = stableKey({
    ...options,
    bounds:
      // There is no `Element` where a server renders this.
      typeof Element === 'function' && options.bounds instanceof Element
        ? identityOf(options.bounds)
        : typeof options.bounds === 'function'
          ? 'function'
          : options.bounds,
    snap: typeof options.snap === 'function' ? 'function' : options.snap,
  });
  useEffect(() => {
    if (!ref.current) return;
    const current = latest.current;
    const control = bindDrag(target, ref.current, {
      reducedMotion: reduced,
      ...current,
      bounds:
        typeof current.bounds === 'function'
          ? ((() => {
              const bounds = latest.current.bounds;
              return typeof bounds === 'function' ? bounds() : bounds;
            }) as DragOptions['bounds'])
          : current.bounds,
      snap:
        typeof current.snap === 'function'
          ? (projected: number) => {
              const snap = latest.current.snap;
              return typeof snap === 'function' ? snap(projected) : projected;
            }
          : current.snap,
      onStart: (event) => latest.current.onStart?.(event),
      onMove: (event) => latest.current.onMove?.(event),
      onEnd: (event, outcome) => latest.current.onEnd?.(event, outcome),
    });
    binding.current = control;
    const unsubscribe = control.isDragging.subscribe(() =>
      isDragging.set(control.isDragging.get()),
    );
    return () => {
      unsubscribe();
      control.dispose();
      binding.current = null;
      isDragging.set(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, target, key, reduced]);
  return useMemo(
    () => ({
      start: (event: PointerEvent) => binding.current?.start(event),
      cancel: () => binding.current?.cancel(),
      isDragging,
    }),
    [isDragging],
  );
}

export function usePinch<T extends Element>(
  ref: React.RefObject<T | null>,
  options: TransformGestureOptions,
) {
  const latest = useLatest(options);
  // The motion values are dependencies by identity; their changing contents are not.
  const key = stableKey([options.scaleBounds, options.elastic, options.doubleTapZoom]);
  useEffect(() => {
    if (!ref.current) return;
    const binding = transformGesture(ref.current, latest.current);
    return binding.dispose;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, options.scale, options.rotation, options.x, options.y, key]);
}
export function useScrub<T extends Element>(
  ref: React.RefObject<T | null>,
  transport?: CoreTransport,
  options: ScrubOptions = {},
) {
  const inherited = useContext(TransportContext);
  const active = transport ?? inherited;
  const latest = useLatest(options);
  const key = stableKey(options);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!ref.current || !active) return;
    const binding = bindScrub(active, ref.current, { reducedMotion: reduced, ...latest.current });
    return binding.dispose;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, active, key, reduced]);
}

export interface ReactDragControls {
  start(event: PointerEvent): void;
  cancel(): void;
  _bind(control: CoreDragControls): void;
  _unbind(control: CoreDragControls): void;
}
export function useDragControls(): ReactDragControls {
  const active = useRef<CoreDragControls | null>(null);
  return useMemo(
    () => ({
      start: (event: PointerEvent) => active.current?.start(event),
      cancel: () => active.current?.cancel(),
      _bind: (control: CoreDragControls) => {
        active.current = control;
      },
      _unbind: (control: CoreDragControls) => {
        if (active.current === control) active.current = null;
      },
    }),
    [],
  );
}

/** The velocity of a value, in units per millisecond, as a value of its own. It goes to 0 when the value stands still. */
export function useVelocity<T extends MotionValueShape>(value: MotionValue<T>) {
  const output = useMotionValue<T | number>(value.velocity as T | number);
  useEffect(() => {
    let watch: (() => void) | undefined;
    // Nothing is written when a value stops, so once it moves it is looked at until it has.
    const read = () => {
      output.set(value.velocity as T | number);
      if (output.get() !== 0) return true;
      watch = undefined;
      return false;
    };
    const unsubscribe = value.subscribe(() => {
      output.set(value.velocity as T | number);
      watch ??= scheduler.add(read);
    });
    return () => {
      unsubscribe();
      watch?.();
    };
  }, [value, output]);
  return output;
}
export function useIsPressed<T extends Element>(ref: React.RefObject<T | null>) {
  const state = useMotionValue<boolean>(false);
  useEffect(() => {
    if (!ref.current) return;
    const binding = bindPress(ref.current, { onChange: (value) => state.set(value) });
    return binding.dispose;
  }, [ref, state]);
  return useMotionValueState(state);
}
export function useIsHovered<T extends Element>(ref: React.RefObject<T | null>) {
  const state = useMotionValue<boolean>(false);
  useEffect(() => {
    if (!ref.current) return;
    const binding = bindHover(ref.current, { onChange: (value) => state.set(value) });
    return binding.dispose;
  }, [ref, state]);
  return useMotionValueState(state);
}

export interface RevealProps extends Omit<
  MotionElementProps<'div'>,
  'initial' | 'animate' | 'whileInView' | 'viewport'
> {
  from?: MotionStyle;
  to?: MotionStyle;
  once?: boolean;
  amount?: InViewOptions['amount'];
  margin?: string;
}
export function Reveal({
  from = { y: 28, opacity: 0 },
  to = { y: 0, opacity: 1 },
  once = true,
  amount = 'some',
  margin = '0px 0px -8% 0px',
  ...props
}: RevealProps) {
  return (
    <motion.div {...props} initial={from} whileInView={to} viewport={{ once, amount, margin }} />
  );
}
