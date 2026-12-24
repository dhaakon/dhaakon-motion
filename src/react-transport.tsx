import React, {
  createContext,
  useContext,
  useEffect,
  useId,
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
  Track as CoreTrack,
  Transport as CoreTransport,
  captureScene,
  applyScene,
  type TweenOptions,
  type TrackOptions,
  type Keyframe,
  type EasingInput,
  type FillMode,
  type MotionValueShape,
  type TimelineItem,
  type TimelinePosition,
  type TimelineDirection,
  type CueEvent,
  type CueOptions,
  type TransportOptions,
  type TransportOutput,
  type TransportState,
  type Clock,
  type FrameRateInput,
  type TimeInput,
  type SceneState,
  type ApplySceneOptions,
} from '@dhaakon/motion';
import { useReducedMotion } from './react-config';
import { stableKey, useLatest } from './react-shared';
import { rejectOptions } from './validate';

// ============================================================================
// Transport composition: <Transport>, <Sequence>, and the item/cue components
// that register into whichever is nearest. Registrations replay in the order
// they were made (JSX order), on a microtask, so many changes in one render
// pass become one rebuild and a marker can be referred to by what follows it.
// ============================================================================

type Registration =
  | { kind: 'item'; item: TimelineItem; at?: TimelinePosition }
  | {
      kind: 'marker';
      name: string;
      at: TimelinePosition;
      options?: { color?: string; payload?: unknown };
    }
  | {
      kind: 'cue';
      name: string;
      at: TimelinePosition;
      handler: (e: CueEvent) => void;
      options?: CueOptions;
    }
  | {
      kind: 'region';
      name: string;
      from: TimelinePosition;
      to: TimelinePosition;
      options?: CueOptions;
    };

interface SequenceContextValue {
  timeline: Timeline;
  register(key: string, registration: Registration): void;
  unregister(key: string): void;
  invalidate(): void;
  /** Surface a rebuild failure through the owning component, so an error boundary sees it. */
  reportError(error: unknown): void;
  suspend(): void;
  resume(): void;
}

interface Emitter {
  subscribe(listener: () => void): () => void;
  emit(): void;
}
function createEmitter(): Emitter {
  const listeners = new Set<() => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit() {
      for (const listener of [...listeners]) listener();
    },
  };
}

const SequenceContext = createContext<SequenceContextValue | null>(null);
/** The nearest `<Transport>`'s live instance. Exported for hooks in this package that accept an inherited transport. */
export const TransportContext = createContext<CoreTransport | null>(null);
/** Fires after a declarative rebuild: the transport's duration may have changed without its state changing. */
const RevisionContext = createContext<Emitter | null>(null);

function useSequence(componentName: string): SequenceContextValue {
  const value = useContext(SequenceContext);
  if (!value)
    throw new Error(
      `<${componentName}> (or use${componentName}()) must be used inside <Transport>, directly or nested inside a <Sequence>.`,
    );
  return value;
}

/** One registration table for one `Timeline`. Shared by `<Transport>`'s root and every `<Sequence>`. */
function createSequenceValue(
  timeline: Timeline,
  onRebuilt: () => void,
  reportError: (error: unknown) => void,
): SequenceContextValue {
  const owner = {};
  const registrations = new Map<string, Registration & { order: number }>();
  // A component keeps its place in the order when a prop change makes it unregister and
  // register again in the same commit; places are forgotten once a rebuild finds them unused.
  const orders = new Map<string, number>();
  let orderCounter = 0;
  let scheduled = false;
  let suspended = true;
  let dirty = false;

  const rebuild = () => {
    if (suspended) {
      dirty = true;
      return;
    }
    dirty = false;
    try {
      // Only this table's own placements are replaced. An audio clip or note cue that
      // was added to the timeline by hand stays exactly where it was.
      timeline.replaceOwned(owner, () => {
        for (const entry of [...registrations.values()].sort((a, b) => a.order - b.order)) {
          if (entry.kind === 'item') timeline.add(entry.item, entry.at);
          else if (entry.kind === 'marker') timeline.marker(entry.name, entry.at, entry.options);
          else if (entry.kind === 'cue')
            timeline.cue(entry.name, entry.at, entry.handler, entry.options);
          else timeline.region(entry.name, entry.from, entry.to, entry.options);
        }
      });
    } catch (error) {
      reportError(error);
      return;
    }
    for (const key of orders.keys()) if (!registrations.has(key)) orders.delete(key);
    onRebuilt();
  };
  const invalidate = () => {
    if (suspended) {
      dirty = true;
      return;
    }
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      rebuild();
    });
  };

  return {
    timeline,
    register(key, registration) {
      const order = orders.get(key) ?? orderCounter++;
      orders.set(key, order);
      registrations.set(key, { ...registration, order });
      invalidate();
    },
    unregister(key) {
      if (registrations.delete(key)) invalidate();
    },
    invalidate,
    reportError,
    // The owning component is unmounting (or between StrictMode passes). Take this table's
    // placements off the timeline, which may outlive the component when the transport was passed
    // in, and make no further changes until `resume`.
    suspend() {
      suspended = true;
      try {
        timeline.replaceOwned(owner, () => {});
      } catch (error) {
        reportError(error);
      }
      dirty = registrations.size > 0;
    },
    resume() {
      suspended = false;
      if (dirty) invalidate();
    },
  };
}

/** Rethrow an error from outside React's render (a microtask rebuild) inside it, where error boundaries can catch it. */
function useRaise(): (error: unknown) => void {
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  if (failure) throw failure.error;
  return useRef((error: unknown) => setFailure({ error })).current;
}

export interface TransportProps {
  children?: React.ReactNode;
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
  transport?: CoreTransport;
  /** When `false`, a reduced-motion preference does not park the transport at its end. Default `true`. */
  respectReducedMotion?: boolean;
  onStateChange?(state: TransportState): void;
  /** Called each time playback reaches the end. */
  onFinish?(): void;
}

function parkAtEnd(transport: CoreTransport) {
  const duration = transport.duration;
  if (!Number.isFinite(duration)) return;
  // The end of a loop is the first instant of its next lap, so an exact seek there would show
  // the start. Nothing is going to play here: lift the loop, and leave it as it was.
  const loop = transport['loopSetting'];
  transport['loopSetting'] = null;
  try {
    transport.seek(duration);
  } finally {
    transport['loopSetting'] = loop;
  }
}

/** Owns one `Transport` (unless `transport` is given) and provides it, plus a root item/cue registration table, to every `<Sequence>`/`<Track>`/`<Tween>`/`<Cue>`/`<Marker>`/`<Region>` beneath it. */
export function Transport(props: TransportProps): React.ReactElement {
  const reduced = useReducedMotion();
  const raise = useRaise();
  const respect = props.respectReducedMotion !== false;
  const ownsInstance = useRef(false);
  const instanceRef = useRef<CoreTransport | null>(null);
  if (!instanceRef.current) {
    if (props.transport) {
      instanceRef.current = props.transport;
      ownsInstance.current = false;
    } else {
      instanceRef.current = new CoreTransport({
        frameRate: props.frameRate,
        snap: props.snap,
        rate: props.rate,
        loop: props.loop,
        clock: props.clock,
        scheduler: props.scheduler,
      });
      ownsInstance.current = true;
    }
  }
  const transport = instanceRef.current;

  const controlled = props.paused !== undefined;
  const drives = Boolean(props.autoplay) || controlled;
  // Reduced motion: show the finished state instead of the journey to it.
  const parked = drives && respect && reduced;
  const shouldRun = drives && props.paused !== true && !parked;
  const latest = useLatest({
    onStateChange: props.onStateChange,
    onFinish: props.onFinish,
    parked,
  });

  useEffect(
    () => () => {
      if (ownsInstance.current) transport.dispose();
    },
    [transport],
  );

  // Outputs are matched by identity on every render, not by name: a replacement
  // output is attached and the one it replaced is detached.
  const attached = useRef(new Map<TransportOutput, () => void>()).current;
  useEffect(() => {
    const next = new Set(props.outputs ?? []);
    for (const [output, detach] of attached)
      if (!next.has(output)) {
        detach();
        attached.delete(output);
      }
    for (const output of next)
      if (!attached.has(output)) attached.set(output, transport.attach(output));
  });
  useEffect(
    () => () => {
      for (const detach of attached.values()) detach();
      attached.clear();
    },
    [transport, attached],
  );

  useEffect(
    () =>
      transport.attach({
        name: 'react',
        onStateChange: (state) => {
          latest.current.onStateChange?.(state);
          if (state === 'finished') latest.current.onFinish?.();
        },
      }),
    [transport, latest],
  );

  useEffect(() => {
    if (ownsInstance.current && props.rate !== undefined && props.rate !== transport.rate)
      transport.setRate(props.rate);
  }, [transport, props.rate]);
  const loopKey = stableKey(props.loop);
  useEffect(() => {
    if (ownsInstance.current) transport.setLoop(props.loop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, loopKey]);

  useEffect(() => {
    if (!drives) return;
    if (parked) {
      transport.pause();
      parkAtEnd(transport);
      return;
    }
    if (shouldRun) {
      for (const output of props.outputs ?? [])
        (output as { unlock?: () => Promise<void> }).unlock?.();
      transport.play();
    } else {
      transport.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, drives, parked, shouldRun]);

  const revision = useMemo(createEmitter, []);
  const sequenceValue = useMemo(
    () =>
      createSequenceValue(
        transport.root,
        () => {
          // Children register after this component's first effects have run, so the end
          // is only known now: park there again, or else hold the playhead where it was.
          if (latest.current.parked) parkAtEnd(transport);
          else transport.seek(transport.time, { cues: 'skip' });
          revision.emit();
        },
        raise,
      ),
    [transport, latest, revision, raise],
  );
  useLayoutEffect(() => {
    sequenceValue.resume();
    return () => sequenceValue.suspend();
  }, [sequenceValue]);

  return (
    <TransportContext.Provider value={transport}>
      <RevisionContext.Provider value={revision}>
        <SequenceContext.Provider value={sequenceValue}>{props.children}</SequenceContext.Provider>
      </RevisionContext.Provider>
    </TransportContext.Provider>
  );
}

/** The nearest `<Transport>`'s live `Transport` instance. Throws outside one, naming which hook/component needs it. */
export function useTransport(): CoreTransport {
  const transport = useContext(TransportContext);
  if (!transport) throw new Error('useTransport() must be called inside <Transport>.');
  return transport;
}

/** State/rate/duration/frameRate, updated when one of them changes (including a duration change from children mounting), not once per tick. */
export function useTransportState(): {
  state: TransportState;
  rate: number;
  duration: number;
  frameRate: CoreTransport['frameRate'];
} {
  const transport = useTransport();
  const revision = useContext(RevisionContext);
  const snapshotRef = useRef({
    state: transport.state,
    rate: transport.rate,
    duration: transport.duration,
    frameRate: transport.frameRate,
  });
  const getSnapshot = () => {
    const prev = snapshotRef.current;
    if (
      prev.state !== transport.state ||
      prev.rate !== transport.rate ||
      prev.duration !== transport.duration ||
      prev.frameRate !== transport.frameRate
    ) {
      snapshotRef.current = {
        state: transport.state,
        rate: transport.rate,
        duration: transport.duration,
        frameRate: transport.frameRate,
      };
    }
    return snapshotRef.current;
  };
  const subscribe = useMemo(
    () => (listener: () => void) => {
      const detach = transport.attach({
        onStateChange: () => listener(),
        onRateChange: () => listener(),
      });
      const unsubscribe = revision?.subscribe(listener);
      return () => {
        detach();
        unsubscribe?.();
      };
    },
    [transport, revision],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** The playhead, throttled to at most `fps` React updates per second (default 30) — for a scrubber or a timecode readout. */
export function usePlayhead(options: { fps?: number } = {}): {
  time: number;
  frame: number;
  timecode: string;
  progress: number;
} {
  const transport = useTransport();
  const fps = Math.max(1, options.fps ?? 30);
  const [snapshot, setSnapshot] = useState(() => ({
    time: transport.time,
    frame: transport.frame,
    timecode: transport.timecode,
    progress: transport.progress,
  }));
  useEffect(() => {
    const minInterval = 1000 / fps;
    let last = 0;
    let trailing: ReturnType<typeof setTimeout> | undefined;
    const publish = () => {
      trailing = undefined;
      last = globalThis.performance?.now?.() ?? Date.now();
      setSnapshot({
        time: transport.time,
        frame: transport.frame,
        timecode: transport.timecode,
        progress: transport.progress,
      });
    };
    const unsubscribe = transport.subscribe(() => {
      const now = globalThis.performance?.now?.() ?? Date.now();
      const remaining = minInterval - (now - last);
      if (remaining <= 0) {
        if (trailing) clearTimeout(trailing);
        publish();
        return;
      }
      if (!trailing) trailing = setTimeout(publish, remaining);
    });
    return () => {
      unsubscribe();
      if (trailing) clearTimeout(trailing);
    };
  }, [transport, fps]);
  return snapshot;
}

/** The playhead time as a `MotionValue`, updated every tick with no React render: `subscribe` to it and write what depends on it yourself. */
export function usePlayheadValue(): MotionValue<number> {
  const transport = useTransport();
  const ref = useRef<MotionValue<number> | null>(null);
  if (!ref.current) ref.current = new MotionValue(transport.time);
  const motionValue = ref.current;
  useEffect(
    () => transport.subscribe((info) => motionValue.set(info.time)),
    [transport, motionValue],
  );
  return motionValue;
}

/** Fire `handler` when the transport's playhead crosses `at`, forward or backward. Registers on the nearest `<Sequence>` (or `<Transport>`'s root). */
export function useCue(
  at: TimelinePosition,
  handler: (e: CueEvent) => void,
  deps: React.DependencyList = [],
): void {
  const parent = useSequence('Cue');
  const id = useId();
  const handlerRef = useLatest(handler);
  const stableHandler = useRef((e: CueEvent) => handlerRef.current(e)).current;
  useLayoutEffect(() => {
    parent.register(id, { kind: 'cue', name: id, at, handler: stableHandler });
    return () => parent.unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent, id, stableKey(at), ...deps]);
}

/** An easing given as a function is called through the latest render's function, so an inline one never forces a rebuild. */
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
const withoutFunctions = (value: object) =>
  Object.fromEntries(Object.entries(value).filter(([, entry]) => typeof entry !== 'function'));

export interface TrackProps<T extends MotionValueShape> extends Omit<
  TrackOptions<T>,
  'keyframes' | 'apply' | 'target'
> {
  /** Where sampled values go. May change between renders: the track always writes to the current one. */
  target: MotionValue<T> | ((value: T) => void);
  keyframes: Keyframe<T>[];
  at?: TimelinePosition;
}
/** A `Track` (multi-keyframe animation) as a timeline item: writes to `target` (a `MotionValue` or a plain setter) as the transport plays. Renders nothing. */
export function Track<T extends MotionValueShape>({
  target,
  keyframes,
  at,
  ...options
}: TrackProps<T>): null {
  const parent = useSequence('Track');
  const id = useId();
  const latest = useLatest({ target, keyframes, easing: options.easing });
  const key = `${stableKey(keyframes.map((keyframe) => withoutFunctions(keyframe)))}:${stableKey(withoutFunctions(options))}:${keyframes.map((keyframe) => typeof keyframe.easing).join()}:${typeof options.easing}`;
  const built = useRef<{ item: CoreTrack<T>; key: string } | null>(null);
  if (!built.current || built.current.key !== key) {
    const item = new CoreTrack<T>({
      ...options,
      easing: indirectEasing(options.easing, () => latest.current.easing),
      keyframes: keyframes.map((keyframe, index) => ({
        ...keyframe,
        easing: indirectEasing(keyframe.easing, () => latest.current.keyframes[index]?.easing),
      })),
      apply: (value) => {
        const current = latest.current.target;
        if (current instanceof MotionValue) current.set(value);
        else current(value);
      },
    });
    built.current = { item, key };
  }
  useLayoutEffect(() => {
    parent.register(id, { kind: 'item', item: built.current!.item, at });
    return () => parent.unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent, id, stableKey(at), key]);
  return null;
}

export interface TweenElementProps<T extends MotionValueShape> extends Omit<
  TweenOptions<T>,
  'from' | 'to' | 'onUpdate' | 'autoplay' | 'scheduler'
> {
  /** Where sampled values go. May change between renders: the tween always writes to the current one. */
  target: MotionValue<T> | ((value: T) => void);
  from: T;
  to: T;
  at?: TimelinePosition;
}
/** A `Tween` as a timeline item: writes to `target` as the transport plays. Renders nothing. */
export function Tween<T extends MotionValueShape>({
  target,
  from,
  to,
  at,
  ...options
}: TweenElementProps<T>): null {
  const parent = useSequence('Tween');
  const id = useId();
  const latest = useLatest({
    target,
    easing: options.easing,
    onStart: options.onStart,
    onComplete: options.onComplete,
  });
  const key = `${stableKey(from)}:${stableKey(to)}:${stableKey(withoutFunctions(options))}:${typeof options.easing}`;
  const built = useRef<{ item: CoreTween<T>; key: string } | null>(null);
  if (!built.current || built.current.key !== key) {
    built.current = {
      key,
      item: new CoreTween<T>({
        ...options,
        from,
        to,
        easing: indirectEasing(options.easing, () => latest.current.easing),
        onStart: (tween) => latest.current.onStart?.(tween),
        onComplete: (tween) => latest.current.onComplete?.(tween),
        onUpdate: (value) => {
          const current = latest.current.target;
          if (current instanceof MotionValue) current.set(value);
          else current(value);
        },
      }),
    };
  }
  useLayoutEffect(() => {
    parent.register(id, { kind: 'item', item: built.current!.item, at });
    return () => parent.unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent, id, stableKey(at), key]);
  return null;
}

export interface MarkerElementProps {
  name: string;
  at: TimelinePosition;
  color?: string;
  payload?: unknown;
}
/** A named position on the nearest `<Sequence>`/`<Transport>` root. Anything after it in JSX order can be placed at it by name. Renders nothing. */
export function Marker({ name, at, color, payload }: MarkerElementProps): null {
  const parent = useSequence('Marker');
  const id = useId();
  useLayoutEffect(() => {
    parent.register(id, { kind: 'marker', name, at, options: { color, payload } });
    return () => parent.unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent, id, name, stableKey(at), color, stableKey(payload)]);
  return null;
}

export interface CueElementProps extends CueOptions {
  name: string;
  at: TimelinePosition;
  onFire: (e: CueEvent) => void;
}
/** A named cue point: `onFire` runs (forward or backward) whenever the playhead crosses `at`. Renders nothing. */
export function Cue({ name, at, onFire, payload, once }: CueElementProps): null {
  const parent = useSequence('Cue');
  const id = useId();
  const handlerRef = useLatest(onFire);
  const stableHandler = useRef((e: CueEvent) => handlerRef.current(e)).current;
  useLayoutEffect(() => {
    parent.register(id, {
      kind: 'cue',
      name,
      at,
      handler: stableHandler,
      options: { payload, once },
    });
    return () => parent.unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent, id, name, stableKey(at), stableKey(payload), once]);
  return null;
}

export interface RegionElementProps extends Omit<CueOptions, 'onEnter' | 'onExit'> {
  name: string;
  from: TimelinePosition;
  to: TimelinePosition;
  onEnter?: (e: CueEvent) => void;
  onExit?: (e: CueEvent) => void;
}
/** A named span: `onEnter`/`onExit` run at its two boundaries, in either direction. Renders nothing. */
export function Region({
  name,
  from,
  to,
  onEnter,
  onExit,
  payload,
  once,
}: RegionElementProps): null {
  const parent = useSequence('Region');
  const id = useId();
  const handlers = useLatest({ onEnter, onExit });
  const stableEnter = useRef((e: CueEvent) => handlers.current.onEnter?.(e)).current;
  const stableExit = useRef((e: CueEvent) => handlers.current.onExit?.(e)).current;
  useLayoutEffect(() => {
    parent.register(id, {
      kind: 'region',
      name,
      from,
      to,
      options: { payload, once, onEnter: stableEnter, onExit: stableExit },
    });
    return () => parent.unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent, id, name, stableKey(from), stableKey(to), stableKey(payload), once]);
  return null;
}

export interface SequenceProps {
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
  children?: React.ReactNode;
}
/** A nested `Timeline`: everything inside registers into it instead of its parent, at `at` within the parent. */
export function Sequence({
  name,
  at,
  repeat,
  repeatDelay,
  direction,
  fill,
  frameRate,
  onComplete,
  children,
  ...others
}: SequenceProps): React.ReactElement {
  rejectOptions(others, 'Sequence', { yoyo: "was removed in 1.0; use direction: 'alternate'" });
  const parent = useSequence('Sequence');
  const id = useId();
  const latest = useLatest({ onComplete });
  const timelineRef = useRef<Timeline | null>(null);
  if (!timelineRef.current)
    timelineRef.current = new Timeline({
      name,
      repeat,
      repeatDelay,
      direction,
      fill,
      frameRate,
      onComplete: () => latest.current.onComplete?.(),
    });
  const timeline = timelineRef.current;
  const valueRef = useRef<SequenceContextValue | null>(null);
  if (!valueRef.current)
    valueRef.current = createSequenceValue(timeline, () => parent.invalidate(), parent.reportError);
  const value = valueRef.current;

  useLayoutEffect(() => {
    value.resume();
    return () => value.suspend();
  }, [value]);

  const optionsKey = stableKey([name, repeat, repeatDelay, direction, fill]);
  const configured = useRef(optionsKey);
  useLayoutEffect(() => {
    if (configured.current === optionsKey) return;
    configured.current = optionsKey;
    try {
      timeline.configure({ name, repeat, repeatDelay, direction, fill });
    } catch (error) {
      parent.reportError(error);
      return;
    }
    // The parent measured this sequence when it was added: have it measure again.
    parent.invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey]);

  useLayoutEffect(() => {
    parent.register(id, { kind: 'item', item: timeline, at });
    return () => parent.unregister(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent, id, stableKey(at)]);

  return <SequenceContext.Provider value={value}>{children}</SequenceContext.Provider>;
}

// ---- scene state hook -------------------------------------------------------

type SceneTargets = Record<string, MotionValue<any> | ((value: any) => void)>;

/** A React-visible copy of a set of `MotionValue`/setter targets, plus a setter that writes them back (optionally as a `transition`). */
export function useSceneState(
  targets: SceneTargets,
): [SceneState, (next: SceneState, transition?: ApplySceneOptions['transition']) => void] {
  const [state, setState] = useState<SceneState>(() => captureScene(targets));
  const targetsRef = useLatest(targets);
  const set = (next: SceneState, transition?: ApplySceneOptions['transition']) => {
    applyScene(next, targetsRef.current, transition ? { transition } : undefined);
    setState((prev) => ({ ...prev, ...next }));
  };
  return [state, set];
}
