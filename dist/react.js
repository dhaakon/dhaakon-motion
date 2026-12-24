"use client";

// src/react.tsx
import React3, {
  forwardRef as forwardRef2,
  useCallback,
  useContext as useContext4,
  useEffect as useEffect3,
  useImperativeHandle,
  useLayoutEffect as useLayoutEffect3,
  useMemo as useMemo4,
  useRef as useRef4,
  useState as useState2,
  useSyncExternalStore as useSyncExternalStore3
} from "react";
import {
  MotionValue as MotionValue3,
  scheduler,
  styleFor as styleFor2
} from "@dhaakon/motion";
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
  transformGesture
} from "@dhaakon/motion/gesture";

// src/react-config.tsx
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { jsx } from "react/jsx-runtime";
var MotionContext = createContext({ reducedMotion: "user" });
function MotionConfig({ children, ...value }) {
  const parent = useContext(MotionContext);
  const { transition, reducedMotion, frameRate } = value;
  const merged = useMemo(() => {
    const own = {};
    if (transition !== void 0) own.transition = transition;
    if (reducedMotion !== void 0) own.reducedMotion = reducedMotion;
    if (frameRate !== void 0) own.frameRate = frameRate;
    return { ...parent, ...own, transition: { ...parent.transition, ...transition } };
  }, [parent, transition, reducedMotion, frameRate]);
  return /* @__PURE__ */ jsx(MotionContext.Provider, { value: merged, children });
}
function useReducedMotion() {
  const setting = useContext(MotionContext).reducedMotion;
  const query = useMemo(
    () => typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null,
    []
  );
  const system = useSyncExternalStore(
    (listener) => {
      query?.addEventListener("change", listener);
      return () => query?.removeEventListener("change", listener);
    },
    () => query?.matches ?? false,
    () => false
  );
  return setting === "always" || setting !== "never" && system;
}

// src/react-element.ts
import {
  MotionValue,
  Tween,
  readStyle,
  styleFor,
  writeStyle
} from "@dhaakon/motion";
var STATES = ["hover", "focus", "tap", "drag"];
var AXES = ["x", "y"];
var pick = (source, keys) => Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
var isTransform = (key) => "transform" in styleFor({ [key]: 1 });
var cssName = (key) => key.startsWith("--") ? key : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
var inlineOf = ({ style }) => new Map(
  Array.from(style, (name) => [
    name,
    [style.getPropertyValue(name), style.getPropertyPriority(name)]
  ])
);
var ElementMotion = class {
  node = null;
  /** The latest render's. Read when something happens, so nothing goes to a target that has changed since. */
  props;
  /** Every value written to the element and not taken off again. */
  shown = {};
  writers = /* @__PURE__ */ new Map();
  on = /* @__PURE__ */ new Set();
  /** What the states that are on ask for together. */
  held = {};
  /** What the keys a state has were before it, until the way back is finished. */
  before = {};
  /**
   * Those of them that are the page's: nothing else here had set them. With each, what was inline on
   * the element without it, and what this last wrote there.
   */
  borrowed = /* @__PURE__ */ new Map();
  running = /* @__PURE__ */ new Set();
  values = {};
  /** The values of the axes that can be dragged now. */
  drags = {};
  /** Put the element in its first state. */
  place() {
    const { initial } = this.props;
    if (initial) this.show(pick(initial, this.free(initial)));
  }
  /** Animate to the target from wherever the element is. Returns what calls it off. */
  animate() {
    const { node, props } = this;
    const { target } = props;
    if (!node || !target) return;
    const keys = Object.keys(target);
    const from = { ...readStyle(node, target), ...pick(this.shown, keys) };
    const writer = {};
    for (const key of this.free(target)) {
      this.writers.set(key, writer);
      this.borrowed.delete(key);
      delete this.before[key];
      if (key === "x" || key === "y") this.drags[key]?.stop();
    }
    if (props.reduced) {
      this.write(writer, target);
      props.onComplete();
      return;
    }
    const tween = new Tween({
      ...props.transition(),
      from,
      to: target,
      onStart: () => this.props.onStart(),
      onUpdate: (value) => this.write(writer, value),
      onComplete: () => this.props.onComplete()
    }).play();
    return () => {
      tween.cancel();
    };
  }
  set(state, on) {
    if (this.on.has(state) === on) return;
    if (on) this.on.add(state);
    else this.on.delete(state);
    if (state === "drag" && on) {
      for (const axis of AXES) if (this.drags[axis]) this.writers.set(axis, this.drags);
    }
    this.update();
  }
  /** Bring the element in line with the states that are on and what they ask for now. */
  update() {
    const { node, props } = this;
    if (!node) return;
    const held = {};
    for (const state of STATES) if (this.on.has(state)) Object.assign(held, props.states[state]);
    for (const axis of AXES) if (this.drags[axis]) delete held[axis];
    const to = {};
    for (const [key, value] of Object.entries(held)) {
      if (this.held[key] === value) continue;
      this.hold(node, key, value);
      to[key] = value;
    }
    const released = Object.keys(this.held).filter((key) => !(key in held));
    for (const key of released) to[key] = this.restOf(node, key);
    this.held = held;
    const keys = Object.keys(to);
    if (!keys.length) return;
    const writer = {};
    for (const key of keys) this.writers.set(key, writer);
    const finish = () => {
      for (const key of released) if (this.writers.get(key) === writer) this.giveBack(key);
    };
    if (props.reduced) {
      this.write(writer, to);
      finish();
      return;
    }
    const tween = new Tween({
      ...props.transition(),
      // A change of state happens once, and forwards.
      repeat: 0,
      direction: "normal",
      from: pick(this.shown, keys),
      to,
      onUpdate: (value) => this.write(writer, value),
      onComplete: () => {
        this.running.delete(tween);
        finish();
      }
    });
    this.running.add(tween);
    tween.play();
  }
  /**
   * Connect the values a drag along `axes` moves the element with, and return them. They follow
   * whatever else moves it, so a drag starts from where the element is.
   */
  connect(axes) {
    const disposers = axes.map((axis) => {
      const value = this.values[axis] ??= new MotionValue(0);
      const shown = this.shown[axis] ?? (this.node && readStyle(this.node, { [axis]: 0 })[axis]);
      const at = Number(shown) || 0;
      if (value.get() !== at) {
        value.stop();
        value.set(at);
      }
      this.drags[axis] = value;
      return value.subscribe(() => {
        if (value.get() !== this.shown[axis]) this.show({ [axis]: value.get() });
      });
    });
    const { x, y } = this.drags;
    return {
      x,
      y,
      disconnect: () => {
        disposers.forEach((dispose) => dispose());
        this.drags = {};
      }
    };
  }
  dispose() {
    for (const tween of this.running) tween.cancel();
    this.running.clear();
    this.values.x?.stop();
    this.values.y?.stop();
  }
  /** The keys of `values` that no state and no drag in progress has hold of. */
  free(values) {
    const dragging = this.on.has("drag");
    return Object.keys(values).filter(
      (key) => !(key in this.held) && !(dragging && key in this.drags)
    );
  }
  write(writer, values) {
    this.show(
      pick(
        values,
        Object.keys(values).filter((key) => this.writers.get(key) === writer)
      )
    );
  }
  show(values) {
    Object.assign(this.shown, values);
    const { node } = this;
    if (node) {
      const loans = Object.keys(values).filter((key) => this.borrowed.has(key));
      for (const key of loans) this.notice(node, key);
      writeStyle(node, values);
      for (const key of loans)
        this.borrowed.get(key).wrote = node.style.getPropertyValue(cssName(key));
    }
    for (const axis of AXES) {
      const value = values[axis];
      const drag = this.drags[axis];
      if (drag && typeof value === "number" && drag.get() !== value) drag.set(value);
    }
  }
  /** Remember what a key was when a state first takes it. */
  hold(node, key, value) {
    if (!(key in this.shown)) {
      Object.assign(this.shown, readStyle(node, { [key]: value }));
      if (!isTransform(key)) this.borrowed.set(key, { page: inlineOf(node) });
    }
    if (!(key in this.before)) this.before[key] = this.shown[key];
  }
  /** Where a key goes when no state has it any more. */
  restOf(node, key) {
    const { target } = this.props;
    if (target && key in target) return target[key];
    if (!this.borrowed.has(key)) return this.before[key];
    this.uncover(node, key);
    const rest = readStyle(node, { [key]: this.held[key] })[key];
    writeStyle(node, { [key]: this.shown[key] });
    return rest;
  }
  /** The way back is finished: a borrowed key is the page's again. */
  giveBack(key) {
    const { target } = this.props;
    this.writers.delete(key);
    delete this.before[key];
    if (!this.borrowed.has(key)) return;
    if (!(target && key in target)) {
      delete this.shown[key];
      if (this.node) this.uncover(this.node, key);
    }
    this.borrowed.delete(key);
  }
  /** Anything but what was written here last: the page has set it since, and that is what it goes back to. */
  notice(node, key) {
    const loan = this.borrowed.get(key);
    if (loan.wrote !== void 0 && loan.wrote !== node.style.getPropertyValue(cssName(key)))
      loan.page = inlineOf(node);
  }
  /** Take a borrowed key off the element, and put back what the page had there. */
  uncover(node, key) {
    this.notice(node, key);
    const { style } = node;
    const names = Array.from(style);
    style.removeProperty(cssName(key));
    for (const name of names) {
      const declared = this.borrowed.get(key).page.get(name);
      if (declared && !style.getPropertyValue(name)) style.setProperty(name, ...declared);
    }
  }
};

// src/react-transport.tsx
import {
  createContext as createContext2,
  useContext as useContext2,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo as useMemo2,
  useRef as useRef2,
  useState,
  useSyncExternalStore as useSyncExternalStore2
} from "react";
import {
  MotionValue as MotionValue2,
  Timeline,
  Tween as CoreTween,
  Track as CoreTrack,
  Transport as CoreTransport,
  captureScene,
  applyScene
} from "@dhaakon/motion";

// src/react-shared.ts
import { useRef } from "react";
function stableKey(value) {
  try {
    return JSON.stringify(value) ?? "undefined";
  } catch {
    return String(value);
  }
}
function useLatest(value) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
var identities = /* @__PURE__ */ new WeakMap();
var nextIdentity = 1;
function identityOf(value) {
  let id = identities.get(value);
  if (!id) {
    id = nextIdentity++;
    identities.set(value, id);
  }
  return id;
}
function easingKey(easing) {
  return typeof easing === "function" ? "function" : easing;
}

// src/validate.ts
function rejectOptions(options, owner, replacements) {
  for (const [key, message] of Object.entries(replacements))
    if (options[key] !== void 0)
      throw new Error(`${owner} option "${key}" ${message}.`);
}

// src/react-transport.tsx
import { jsx as jsx2 } from "react/jsx-runtime";
function createEmitter() {
  const listeners = /* @__PURE__ */ new Set();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit() {
      for (const listener of [...listeners]) listener();
    }
  };
}
var SequenceContext = createContext2(null);
var TransportContext = createContext2(null);
var RevisionContext = createContext2(null);
function useSequence(componentName) {
  const value = useContext2(SequenceContext);
  if (!value)
    throw new Error(
      `<${componentName}> (or use${componentName}()) must be used inside <Transport>, directly or nested inside a <Sequence>.`
    );
  return value;
}
function createSequenceValue(timeline, onRebuilt, reportError) {
  const owner = {};
  const registrations = /* @__PURE__ */ new Map();
  const orders = /* @__PURE__ */ new Map();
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
      timeline.replaceOwned(owner, () => {
        for (const entry of [...registrations.values()].sort((a, b) => a.order - b.order)) {
          if (entry.kind === "item") timeline.add(entry.item, entry.at);
          else if (entry.kind === "marker") timeline.marker(entry.name, entry.at, entry.options);
          else if (entry.kind === "cue")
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
        timeline.replaceOwned(owner, () => {
        });
      } catch (error) {
        reportError(error);
      }
      dirty = registrations.size > 0;
    },
    resume() {
      suspended = false;
      if (dirty) invalidate();
    }
  };
}
function useRaise() {
  const [failure, setFailure] = useState(null);
  if (failure) throw failure.error;
  return useRef2((error) => setFailure({ error })).current;
}
function parkAtEnd(transport) {
  const duration = transport.duration;
  if (!Number.isFinite(duration)) return;
  const loop = transport["loopSetting"];
  transport["loopSetting"] = null;
  try {
    transport.seek(duration);
  } finally {
    transport["loopSetting"] = loop;
  }
}
function Transport(props) {
  const reduced = useReducedMotion();
  const raise = useRaise();
  const respect = props.respectReducedMotion !== false;
  const ownsInstance = useRef2(false);
  const instanceRef = useRef2(null);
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
        scheduler: props.scheduler
      });
      ownsInstance.current = true;
    }
  }
  const transport = instanceRef.current;
  const controlled = props.paused !== void 0;
  const drives = Boolean(props.autoplay) || controlled;
  const parked = drives && respect && reduced;
  const shouldRun = drives && props.paused !== true && !parked;
  const latest = useLatest({
    onStateChange: props.onStateChange,
    onFinish: props.onFinish,
    parked
  });
  useEffect(
    () => () => {
      if (ownsInstance.current) transport.dispose();
    },
    [transport]
  );
  const attached = useRef2(/* @__PURE__ */ new Map()).current;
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
    [transport, attached]
  );
  useEffect(
    () => transport.attach({
      name: "react",
      onStateChange: (state) => {
        latest.current.onStateChange?.(state);
        if (state === "finished") latest.current.onFinish?.();
      }
    }),
    [transport, latest]
  );
  useEffect(() => {
    if (ownsInstance.current && props.rate !== void 0 && props.rate !== transport.rate)
      transport.setRate(props.rate);
  }, [transport, props.rate]);
  const loopKey = stableKey(props.loop);
  useEffect(() => {
    if (ownsInstance.current) transport.setLoop(props.loop);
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
        output.unlock?.();
      transport.play();
    } else {
      transport.pause();
    }
  }, [transport, drives, parked, shouldRun]);
  const revision = useMemo2(createEmitter, []);
  const sequenceValue = useMemo2(
    () => createSequenceValue(
      transport.root,
      () => {
        if (latest.current.parked) parkAtEnd(transport);
        else transport.seek(transport.time, { cues: "skip" });
        revision.emit();
      },
      raise
    ),
    [transport, latest, revision, raise]
  );
  useLayoutEffect(() => {
    sequenceValue.resume();
    return () => sequenceValue.suspend();
  }, [sequenceValue]);
  return /* @__PURE__ */ jsx2(TransportContext.Provider, { value: transport, children: /* @__PURE__ */ jsx2(RevisionContext.Provider, { value: revision, children: /* @__PURE__ */ jsx2(SequenceContext.Provider, { value: sequenceValue, children: props.children }) }) });
}
function useTransport() {
  const transport = useContext2(TransportContext);
  if (!transport) throw new Error("useTransport() must be called inside <Transport>.");
  return transport;
}
function useTransportState() {
  const transport = useTransport();
  const revision = useContext2(RevisionContext);
  const snapshotRef = useRef2({
    state: transport.state,
    rate: transport.rate,
    duration: transport.duration,
    frameRate: transport.frameRate
  });
  const getSnapshot = () => {
    const prev = snapshotRef.current;
    if (prev.state !== transport.state || prev.rate !== transport.rate || prev.duration !== transport.duration || prev.frameRate !== transport.frameRate) {
      snapshotRef.current = {
        state: transport.state,
        rate: transport.rate,
        duration: transport.duration,
        frameRate: transport.frameRate
      };
    }
    return snapshotRef.current;
  };
  const subscribe = useMemo2(
    () => (listener) => {
      const detach = transport.attach({
        onStateChange: () => listener(),
        onRateChange: () => listener()
      });
      const unsubscribe = revision?.subscribe(listener);
      return () => {
        detach();
        unsubscribe?.();
      };
    },
    [transport, revision]
  );
  return useSyncExternalStore2(subscribe, getSnapshot, getSnapshot);
}
function usePlayhead(options = {}) {
  const transport = useTransport();
  const fps = Math.max(1, options.fps ?? 30);
  const [snapshot, setSnapshot] = useState(() => ({
    time: transport.time,
    frame: transport.frame,
    timecode: transport.timecode,
    progress: transport.progress
  }));
  useEffect(() => {
    const minInterval = 1e3 / fps;
    let last = 0;
    let trailing;
    const publish = () => {
      trailing = void 0;
      last = globalThis.performance?.now?.() ?? Date.now();
      setSnapshot({
        time: transport.time,
        frame: transport.frame,
        timecode: transport.timecode,
        progress: transport.progress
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
function usePlayheadValue() {
  const transport = useTransport();
  const ref = useRef2(null);
  if (!ref.current) ref.current = new MotionValue2(transport.time);
  const motionValue = ref.current;
  useEffect(
    () => transport.subscribe((info) => motionValue.set(info.time)),
    [transport, motionValue]
  );
  return motionValue;
}
function useCue(at, handler, deps = []) {
  const parent = useSequence("Cue");
  const id = useId();
  const handlerRef = useLatest(handler);
  const stableHandler = useRef2((e) => handlerRef.current(e)).current;
  useLayoutEffect(() => {
    parent.register(id, { kind: "cue", name: id, at, handler: stableHandler });
    return () => parent.unregister(id);
  }, [parent, id, stableKey(at), ...deps]);
}
function indirectEasing(easing, latest) {
  if (typeof easing !== "function") return easing;
  return (progress) => {
    const current = latest();
    return typeof current === "function" ? current(progress) : progress;
  };
}
var withoutFunctions = (value) => Object.fromEntries(Object.entries(value).filter(([, entry]) => typeof entry !== "function"));
function Track({
  target,
  keyframes,
  at,
  ...options
}) {
  const parent = useSequence("Track");
  const id = useId();
  const latest = useLatest({ target, keyframes, easing: options.easing });
  const key = `${stableKey(keyframes.map((keyframe) => withoutFunctions(keyframe)))}:${stableKey(withoutFunctions(options))}:${keyframes.map((keyframe) => typeof keyframe.easing).join()}:${typeof options.easing}`;
  const built = useRef2(null);
  if (!built.current || built.current.key !== key) {
    const item = new CoreTrack({
      ...options,
      easing: indirectEasing(options.easing, () => latest.current.easing),
      keyframes: keyframes.map((keyframe, index) => ({
        ...keyframe,
        easing: indirectEasing(keyframe.easing, () => latest.current.keyframes[index]?.easing)
      })),
      apply: (value) => {
        const current = latest.current.target;
        if (current instanceof MotionValue2) current.set(value);
        else current(value);
      }
    });
    built.current = { item, key };
  }
  useLayoutEffect(() => {
    parent.register(id, { kind: "item", item: built.current.item, at });
    return () => parent.unregister(id);
  }, [parent, id, stableKey(at), key]);
  return null;
}
function Tween2({
  target,
  from,
  to,
  at,
  ...options
}) {
  const parent = useSequence("Tween");
  const id = useId();
  const latest = useLatest({
    target,
    easing: options.easing,
    onStart: options.onStart,
    onComplete: options.onComplete
  });
  const key = `${stableKey(from)}:${stableKey(to)}:${stableKey(withoutFunctions(options))}:${typeof options.easing}`;
  const built = useRef2(null);
  if (!built.current || built.current.key !== key) {
    built.current = {
      key,
      item: new CoreTween({
        ...options,
        from,
        to,
        easing: indirectEasing(options.easing, () => latest.current.easing),
        onStart: (tween) => latest.current.onStart?.(tween),
        onComplete: (tween) => latest.current.onComplete?.(tween),
        onUpdate: (value) => {
          const current = latest.current.target;
          if (current instanceof MotionValue2) current.set(value);
          else current(value);
        }
      })
    };
  }
  useLayoutEffect(() => {
    parent.register(id, { kind: "item", item: built.current.item, at });
    return () => parent.unregister(id);
  }, [parent, id, stableKey(at), key]);
  return null;
}
function Marker({ name, at, color, payload }) {
  const parent = useSequence("Marker");
  const id = useId();
  useLayoutEffect(() => {
    parent.register(id, { kind: "marker", name, at, options: { color, payload } });
    return () => parent.unregister(id);
  }, [parent, id, name, stableKey(at), color, stableKey(payload)]);
  return null;
}
function Cue({ name, at, onFire, payload, once }) {
  const parent = useSequence("Cue");
  const id = useId();
  const handlerRef = useLatest(onFire);
  const stableHandler = useRef2((e) => handlerRef.current(e)).current;
  useLayoutEffect(() => {
    parent.register(id, {
      kind: "cue",
      name,
      at,
      handler: stableHandler,
      options: { payload, once }
    });
    return () => parent.unregister(id);
  }, [parent, id, name, stableKey(at), stableKey(payload), once]);
  return null;
}
function Region({
  name,
  from,
  to,
  onEnter,
  onExit,
  payload,
  once
}) {
  const parent = useSequence("Region");
  const id = useId();
  const handlers = useLatest({ onEnter, onExit });
  const stableEnter = useRef2((e) => handlers.current.onEnter?.(e)).current;
  const stableExit = useRef2((e) => handlers.current.onExit?.(e)).current;
  useLayoutEffect(() => {
    parent.register(id, {
      kind: "region",
      name,
      from,
      to,
      options: { payload, once, onEnter: stableEnter, onExit: stableExit }
    });
    return () => parent.unregister(id);
  }, [parent, id, name, stableKey(from), stableKey(to), stableKey(payload), once]);
  return null;
}
function Sequence({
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
}) {
  rejectOptions(others, "Sequence", { yoyo: "was removed in 1.0; use direction: 'alternate'" });
  const parent = useSequence("Sequence");
  const id = useId();
  const latest = useLatest({ onComplete });
  const timelineRef = useRef2(null);
  if (!timelineRef.current)
    timelineRef.current = new Timeline({
      name,
      repeat,
      repeatDelay,
      direction,
      fill,
      frameRate,
      onComplete: () => latest.current.onComplete?.()
    });
  const timeline = timelineRef.current;
  const valueRef = useRef2(null);
  if (!valueRef.current)
    valueRef.current = createSequenceValue(timeline, () => parent.invalidate(), parent.reportError);
  const value = valueRef.current;
  useLayoutEffect(() => {
    value.resume();
    return () => value.suspend();
  }, [value]);
  const optionsKey = stableKey([name, repeat, repeatDelay, direction, fill]);
  const configured = useRef2(optionsKey);
  useLayoutEffect(() => {
    if (configured.current === optionsKey) return;
    configured.current = optionsKey;
    try {
      timeline.configure({ name, repeat, repeatDelay, direction, fill });
    } catch (error) {
      parent.reportError(error);
      return;
    }
    parent.invalidate();
  }, [optionsKey]);
  useLayoutEffect(() => {
    parent.register(id, { kind: "item", item: timeline, at });
    return () => parent.unregister(id);
  }, [parent, id, stableKey(at)]);
  return /* @__PURE__ */ jsx2(SequenceContext.Provider, { value, children });
}
function useSceneState(targets) {
  const [state, setState] = useState(() => captureScene(targets));
  const targetsRef = useLatest(targets);
  const set = (next, transition) => {
    applyScene(next, targetsRef.current, transition ? { transition } : void 0);
    setState((prev) => ({ ...prev, ...next }));
  };
  return [state, set];
}

// src/react-css.tsx
import React2, {
  createContext as createContext3,
  forwardRef,
  useContext as useContext3,
  useEffect as useEffect2,
  useLayoutEffect as useLayoutEffect2,
  useMemo as useMemo3,
  useRef as useRef3
} from "react";
import {
  createCssAnimator,
  defaultCssMotionTokens
} from "@dhaakon/motion/css";
import { jsx as jsx3 } from "react/jsx-runtime";
var CssContext = createContext3(defaultCssMotionTokens);
function CssMotionConfig({
  tokens,
  children
}) {
  const parent = useContext3(CssContext);
  const value = useMemo3(() => ({ ...parent, ...tokens }), [parent, tokens]);
  return /* @__PURE__ */ jsx3(CssContext.Provider, { value, children });
}
var useOwnedLayoutEffect = typeof window === "undefined" ? useEffect2 : useLayoutEffect2;
function resolveVariant(value, variants) {
  if (typeof value !== "string") return value;
  if (!variants || !Object.hasOwn(variants, value))
    throw new Error(`Unknown CSS variant: ${value}`);
  return variants[value];
}
function createCssMotionComponent(tag) {
  const Component = forwardRef(
    function CssMotionElement(rawProps, forwardedRef) {
      const {
        initial,
        animate,
        variants,
        transition,
        onMotionStart,
        onMotionComplete,
        style,
        ...props
      } = rawProps;
      const tokens = useContext3(CssContext);
      const reduced = useReducedMotion();
      const target = resolveVariant(animate, variants);
      const timing = typeof transition === "string" ? Object.hasOwn(tokens, transition) ? tokens[transition] : (() => {
        throw new Error(`Unknown CSS motion token: ${transition}`);
      })() : transition ?? tokens.feedback;
      const first = useRef3({
        value: !reduced && initial ? { ...resolveVariant(initial, variants) } : { ...target },
        shouldAnimate: initial !== void 0 && initial !== false
      });
      const node = useRef3(null);
      const owner = useRef3(null);
      const fresh = useRef3(true);
      const callbacks = useRef3({ onMotionStart, onMotionComplete });
      callbacks.current = { onMotionStart, onMotionComplete };
      const targetKey = JSON.stringify(target);
      useOwnedLayoutEffect(() => {
        if (!node.current) return;
        const animator = createCssAnimator(node.current);
        owner.current = animator;
        fresh.current = true;
        try {
          animator.set(first.current.value);
        } catch (error) {
          owner.current = null;
          animator.dispose();
          throw error;
        }
        return () => {
          owner.current = null;
          animator.dispose();
        };
      }, []);
      useOwnedLayoutEffect(() => {
        const animator = owner.current;
        if (!animator) return;
        let valid = true;
        const skipEntry = fresh.current && !first.current.shouldAnimate;
        fresh.current = false;
        const playback = animator.animate(target, {
          ...timing,
          duration: skipEntry ? 0 : timing.duration,
          reducedMotion: reduced
        });
        callbacks.current.onMotionStart?.(playback);
        void playback.finished.then((result) => {
          if (valid && result.status === "finished") callbacks.current.onMotionComplete?.(result);
        });
        return () => {
          valid = false;
        };
      }, [targetKey, timing.duration, timing.delay, timing.easing, reduced]);
      const ref = useMemo3(
        () => (element) => {
          node.current = element;
          if (typeof forwardedRef === "function") forwardedRef(element);
          else if (forwardedRef) forwardedRef.current = element;
        },
        [forwardedRef]
      );
      return React2.createElement(tag, {
        ...props,
        ref,
        style: { ...style, ...first.current.value }
      });
    }
  );
  Component.displayName = `CssMotion(${typeof tag === "string" ? tag : "Component"})`;
  return Component;
}
var cssMotion = {
  div: createCssMotionComponent("div"),
  section: createCssMotionComponent("section"),
  article: createCssMotionComponent("article"),
  span: createCssMotionComponent("span"),
  button: createCssMotionComponent("button")
};

// src/react.tsx
import { Fragment, jsx as jsx4 } from "react/jsx-runtime";
function useInView({
  once = true,
  amount = "some",
  margin = "0px",
  disabled = false
} = {}) {
  const ref = useRef4(null);
  const reduced = useReducedMotion();
  const [inView, setInView] = useState2(disabled || reduced);
  useEffect3(() => {
    if (disabled || reduced || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const threshold = amount === "all" ? 1 : amount === "some" ? 0.15 : Math.max(0, Math.min(1, amount));
    const thresholds = [
      ...new Set([0, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].map((step) => step * threshold))
    ];
    const observer = new IntersectionObserver(
      ([entry]) => {
        const rootHeight = entry.rootBounds?.height ?? globalThis.innerHeight ?? 0;
        const fillsViewport = rootHeight > 0 && entry.intersectionRect.height >= rootHeight * threshold - 0.5;
        const visible = entry.isIntersecting && (entry.intersectionRatio >= threshold || fillsViewport);
        if (visible) {
          setInView(true);
          if (once) observer.disconnect();
        } else if (!once) setInView(false);
      },
      { rootMargin: margin, threshold: thresholds }
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [once, amount, margin, disabled, reduced]);
  return [ref, inView];
}
function useMotionValue(initial) {
  const ref = useRef4(null);
  if (!ref.current) ref.current = new MotionValue3(initial);
  useEffect3(() => () => ref.current?.stop(), []);
  return ref.current;
}
function useMotionValueState(value) {
  return useSyncExternalStore3(
    value.subscribe,
    () => value.get(),
    () => value.get()
  );
}
function indirectEasing2(easing, latest) {
  if (typeof easing !== "function") return easing;
  return (progress) => {
    const current = latest();
    return typeof current === "function" ? current(progress) : progress;
  };
}
function useTween(from, to, options = {}) {
  const motionValue = useMotionValue(from);
  const tween = useRef4(null);
  const reduced = useReducedMotion();
  const config = useContext4(MotionContext);
  const merged = {
    frameRate: config.frameRate,
    ...config.transition,
    ...options
  };
  const latest = useLatest(merged);
  const key = stableKey({ ...merged, easing: easingKey(merged.easing), scheduler: void 0 });
  const fromKey = stableKey(from);
  const toKey = stableKey(to);
  useEffect3(() => {
    motionValue.set(from);
    if (reduced) {
      motionValue.set(to);
      return;
    }
    const { onStart: _onStart, onComplete: _onComplete, easing, ...timing } = latest.current;
    tween.current = motionValue.animate(to, {
      ...timing,
      easing: indirectEasing2(easing, () => latest.current.easing),
      onStart: (active) => latest.current.onStart?.(active),
      onComplete: (active) => latest.current.onComplete?.(active)
    });
    return () => {
      tween.current?.cancel();
      tween.current = null;
    };
  }, [motionValue, fromKey, toKey, reduced, key]);
  const controls = useMemo4(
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
      }
    }),
    []
  );
  return { value: useMotionValueState(motionValue), motionValue, controls };
}
function useTimeline(factory, dependencies = []) {
  const [timeline, setTimeline] = useState2(null);
  useEffect3(() => {
    const created = factory();
    setTimeline(created);
    return () => {
      const transport = created.parent ? void 0 : created.rootTransport;
      transport?.pause();
      transport?.dispose();
      setTimeline(null);
    };
  }, dependencies);
  return timeline;
}
function Motion({
  from,
  to,
  children,
  ...options
}) {
  const result = useTween(from, to, options);
  return /* @__PURE__ */ jsx4(Fragment, { children: children(result.value, result.controls) });
}
function createMotionComponent(tag) {
  const Component = forwardRef2(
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
      } = rawProps;
      const localRef = useRef4(null);
      const config = useContext4(MotionContext);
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
        onMotionComplete
      });
      const [inViewRef, inView] = useInView({ ...viewport, disabled: !whileInView });
      useImperativeHandle(forwardedRef, () => localRef.current);
      const merged = {
        frameRate: config.frameRate,
        ...config.transition,
        ...transition
      };
      const transitionRef = useLatest(merged);
      const [element] = useState2(() => new ElementMotion());
      element.props = {
        initial,
        target: whileInView ? inView ? whileInView : initial || void 0 : target,
        states: { hover: whileHover, focus: whileFocus, tap: whileTap, drag: whileDrag },
        reduced,
        transition: () => ({
          ...transitionRef.current,
          easing: indirectEasing2(transitionRef.current.easing, () => transitionRef.current.easing)
        }),
        onStart: () => handlers.current.onMotionStart?.(),
        onComplete: () => handlers.current.onMotionComplete?.()
      };
      const firstStyle = useRef4(initial ? styleFor2(initial) : void 0).current;
      const initialKey = stableKey(initial);
      const targetKey = stableKey(target);
      const viewKey = stableKey(whileInView);
      const transitionKey = stableKey({ ...merged, easing: easingKey(merged.easing) });
      useLayoutEffect3(() => element.place(), [element, initialKey]);
      useEffect3(
        () => element.animate(),
        [element, initialKey, targetKey, viewKey, inView, reduced, transitionKey]
      );
      const statesKey = stableKey([whileHover, whileFocus, whileTap, whileDrag]);
      useEffect3(() => element.update(), [element, statesKey]);
      useEffect3(() => () => element.dispose(), [element]);
      const hovers = Boolean(whileHover);
      useEffect3(() => {
        const node = localRef.current;
        if (!node || !hovers) return;
        const binding = bindHover(node, { onChange: (value) => element.set("hover", value) });
        return () => {
          binding.dispose();
          element.set("hover", false);
        };
      }, [element, hovers]);
      const presses = Boolean(whileTap);
      useEffect3(() => {
        const node = localRef.current;
        if (!node || !presses) return;
        const binding = bindPress(node, { onChange: (value) => element.set("tap", value) });
        return () => {
          binding.dispose();
          element.set("tap", false);
        };
      }, [element, presses]);
      const focuses = Boolean(whileFocus);
      useEffect3(() => {
        const node = localRef.current;
        if (!node || !focuses) return;
        const focus = () => element.set("focus", true);
        const blur = () => element.set("focus", false);
        node.addEventListener("focus", focus);
        node.addEventListener("blur", blur);
        if (node.ownerDocument.activeElement === node) focus();
        return () => {
          node.removeEventListener("focus", focus);
          node.removeEventListener("blur", blur);
          blur();
        };
      }, [element, focuses]);
      const taps = Boolean(onTap);
      const longPresses = Boolean(onLongPress);
      const pans = Boolean(onPanStart || onPan || onPanEnd);
      const pinches = Boolean(onPinch);
      useEffect3(() => {
        const node = localRef.current;
        if (!node) return;
        const recognizers = [];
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
            if (event.phase === "began") handlers.current.onPanStart?.(event);
            else if (event.phase === "changed") handlers.current.onPan?.(event);
            else if (event.phase === "ended") handlers.current.onPanEnd?.(event);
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
      const axis = drag ? dragAxis ?? (drag === true ? "any" : drag) : void 0;
      const dragOptions = useLatest({ dragBounds, dragElastic, dragMomentum, dragSnap, reduced });
      const boundsKey = dragKeyboard ? stableKey(dragBounds) : void 0;
      useEffect3(() => {
        const node = localRef.current;
        if (!node || !axis) return;
        const { x, y, disconnect } = element.connect(
          axis === "x" || axis === "y" ? [axis] : ["x", "y"]
        );
        const binding = bindDrag(x && y ? { x, y } : x ?? y, node, {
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
          onEnd: (event) => handlers.current.onDragEnd?.(event)
        });
        const unsubscribe = binding.isDragging.subscribe(
          () => element.set("drag", binding.isDragging.get())
        );
        dragControls?._bind(binding);
        return () => {
          unsubscribe();
          dragControls?._unbind(binding);
          binding.dispose();
          element.set("drag", false);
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
        dragControls
      ]);
      const setRef = useCallback(
        (node) => {
          localRef.current = node;
          inViewRef.current = node;
          element.node = node;
        },
        [inViewRef, element]
      );
      return React3.createElement(as || tag, {
        ...props,
        style: firstStyle ? { ...style, ...firstStyle } : style,
        ref: setRef
      });
    }
  );
  return Component;
}
var cache = /* @__PURE__ */ new Map();
var motion = new Proxy({}, {
  get: (_, tag) => {
    if (typeof tag !== "string" || tag === "then" || tag.startsWith("$$") || tag.startsWith("__"))
      return void 0;
    if (!cache.has(tag)) cache.set(tag, createMotionComponent(tag));
    return cache.get(tag);
  }
});
function useVersion(values) {
  const seen = useRef4({ values, version: 0 });
  const { values: before, version } = seen.current;
  if (before.length !== values.length || values.some((value, index) => !Object.is(value, before[index])))
    seen.current = { values, version: version + 1 };
  return seen.current.version;
}
function useGesture(ref, recognizers, dependencies = []) {
  const latest = useLatest(recognizers);
  const version = useVersion(typeof recognizers === "function" ? dependencies : recognizers);
  useEffect3(() => {
    if (!ref.current) return;
    const current = latest.current;
    const arena = new GestureArena(
      ref.current,
      typeof current === "function" ? current() : current
    );
    return () => arena.dispose();
  }, [ref, version]);
}
function useDrag(ref, target, options = {}) {
  const latest = useLatest(options);
  const binding = useRef4(null);
  const isDragging = useMotionValue(false);
  const reduced = useReducedMotion();
  const key = stableKey({
    ...options,
    bounds: (
      // There is no `Element` where a server renders this.
      typeof Element === "function" && options.bounds instanceof Element ? identityOf(options.bounds) : typeof options.bounds === "function" ? "function" : options.bounds
    ),
    snap: typeof options.snap === "function" ? "function" : options.snap
  });
  useEffect3(() => {
    if (!ref.current) return;
    const current = latest.current;
    const control = bindDrag(target, ref.current, {
      reducedMotion: reduced,
      ...current,
      bounds: typeof current.bounds === "function" ? (() => {
        const bounds = latest.current.bounds;
        return typeof bounds === "function" ? bounds() : bounds;
      }) : current.bounds,
      snap: typeof current.snap === "function" ? (projected) => {
        const snap = latest.current.snap;
        return typeof snap === "function" ? snap(projected) : projected;
      } : current.snap,
      onStart: (event) => latest.current.onStart?.(event),
      onMove: (event) => latest.current.onMove?.(event),
      onEnd: (event, outcome) => latest.current.onEnd?.(event, outcome)
    });
    binding.current = control;
    const unsubscribe = control.isDragging.subscribe(
      () => isDragging.set(control.isDragging.get())
    );
    return () => {
      unsubscribe();
      control.dispose();
      binding.current = null;
      isDragging.set(false);
    };
  }, [ref, target, key, reduced]);
  return useMemo4(
    () => ({
      start: (event) => binding.current?.start(event),
      cancel: () => binding.current?.cancel(),
      isDragging
    }),
    [isDragging]
  );
}
function usePinch(ref, options) {
  const latest = useLatest(options);
  const key = stableKey([options.scaleBounds, options.elastic, options.doubleTapZoom]);
  useEffect3(() => {
    if (!ref.current) return;
    const binding = transformGesture(ref.current, latest.current);
    return binding.dispose;
  }, [ref, options.scale, options.rotation, options.x, options.y, key]);
}
function useScrub(ref, transport, options = {}) {
  const inherited = useContext4(TransportContext);
  const active = transport ?? inherited;
  const latest = useLatest(options);
  const key = stableKey(options);
  const reduced = useReducedMotion();
  useEffect3(() => {
    if (!ref.current || !active) return;
    const binding = bindScrub(active, ref.current, { reducedMotion: reduced, ...latest.current });
    return binding.dispose;
  }, [ref, active, key, reduced]);
}
function useDragControls() {
  const active = useRef4(null);
  return useMemo4(
    () => ({
      start: (event) => active.current?.start(event),
      cancel: () => active.current?.cancel(),
      _bind: (control) => {
        active.current = control;
      },
      _unbind: (control) => {
        if (active.current === control) active.current = null;
      }
    }),
    []
  );
}
function useVelocity(value) {
  const output = useMotionValue(value.velocity);
  useEffect3(() => {
    let watch;
    const read = () => {
      output.set(value.velocity);
      if (output.get() !== 0) return true;
      watch = void 0;
      return false;
    };
    const unsubscribe = value.subscribe(() => {
      output.set(value.velocity);
      watch ??= scheduler.add(read);
    });
    return () => {
      unsubscribe();
      watch?.();
    };
  }, [value, output]);
  return output;
}
function useIsPressed(ref) {
  const state = useMotionValue(false);
  useEffect3(() => {
    if (!ref.current) return;
    const binding = bindPress(ref.current, { onChange: (value) => state.set(value) });
    return binding.dispose;
  }, [ref, state]);
  return useMotionValueState(state);
}
function useIsHovered(ref) {
  const state = useMotionValue(false);
  useEffect3(() => {
    if (!ref.current) return;
    const binding = bindHover(ref.current, { onChange: (value) => state.set(value) });
    return binding.dispose;
  }, [ref, state]);
  return useMotionValueState(state);
}
function Reveal({
  from = { y: 28, opacity: 0 },
  to = { y: 0, opacity: 1 },
  once = true,
  amount = "some",
  margin = "0px 0px -8% 0px",
  ...props
}) {
  return /* @__PURE__ */ jsx4(motion.div, { ...props, initial: from, whileInView: to, viewport: { once, amount, margin } });
}
export {
  CssMotionConfig,
  Cue,
  Marker,
  Motion,
  MotionConfig,
  Region,
  Reveal,
  Sequence,
  Track,
  Transport,
  Tween2 as Tween,
  createCssMotionComponent,
  createMotionComponent,
  cssMotion,
  motion,
  useCue,
  useDrag,
  useDragControls,
  useGesture,
  useInView,
  useIsHovered,
  useIsPressed,
  useMotionValue,
  useMotionValueState,
  usePinch,
  usePlayhead,
  usePlayheadValue,
  useReducedMotion,
  useSceneState,
  useScrub,
  useTimeline,
  useTransport,
  useTransportState,
  useTween,
  useVelocity
};
//# sourceMappingURL=react.js.map