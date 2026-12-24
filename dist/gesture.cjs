"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/gesture/index.ts
var gesture_exports = {};
__export(gesture_exports, {
  GestureArena: () => GestureArena,
  VelocityEstimator: () => VelocityEstimator,
  cooperateWithScroll: () => cooperateWithScroll,
  createGestureArena: () => createGestureArena,
  createPointerSession: () => createPointerSession,
  drag: () => drag,
  gestureToTrack: () => gestureToTrack,
  hover: () => hover,
  hoverRecognizer: () => hoverRecognizer,
  installDragKeyboard: () => installDragKeyboard,
  longPressRecognizer: () => longPressRecognizer,
  panRecognizer: () => panRecognizer,
  pinchRecognizer: () => pinchRecognizer,
  press: () => press,
  pressRecognizer: () => pressRecognizer,
  record: () => record,
  replay: () => replay,
  rotateRecognizer: () => rotateRecognizer,
  scrub: () => scrub,
  swipeRecognizer: () => swipeRecognizer,
  tapRecognizer: () => tapRecognizer,
  transformGesture: () => transformGesture,
  wheelRecognizer: () => wheelRecognizer
});
module.exports = __toCommonJS(gesture_exports);

// src/gesture/element-style.ts
var PAN_X = 1;
var PAN_Y = 2;
var PINCH_ZOOM = 4;
var DOUBLE_TAP_ZOOM = 8;
var ALLOWED = {
  auto: PAN_X | PAN_Y | PINCH_ZOOM | DOUBLE_TAP_ZOOM,
  manipulation: PAN_X | PAN_Y | PINCH_ZOOM,
  "pan-x": PAN_X,
  "pan-y": PAN_Y,
  none: 0
};
function strictestTouchAction(values) {
  let bits = ALLOWED.auto;
  for (const value of values) bits &= ALLOWED[value];
  return Object.keys(ALLOWED).find((keyword) => ALLOWED[keyword] === bits) ?? "none";
}
var holds = /* @__PURE__ */ new WeakMap();
function share(node, property, owner, value, combine) {
  let properties = holds.get(node);
  let hold = properties?.[property];
  if (!hold && value === void 0) return;
  if (!properties) holds.set(node, properties = {});
  const current = node.style[property] ?? "";
  if (!hold) {
    hold = properties[property] = { original: current, applied: current, requests: /* @__PURE__ */ new Map() };
  } else if (current !== hold.applied) {
    hold.original = current;
  }
  if (value === void 0) hold.requests.delete(owner);
  else hold.requests.set(owner, value);
  if (hold.requests.size) hold.applied = combine([...hold.requests.values()]);
  else {
    hold.applied = hold.original;
    delete properties[property];
  }
  node.style[property] = hold.applied;
}
function requestTouchAction(node, owner, value) {
  share(
    node,
    "touchAction",
    owner,
    value,
    (values) => strictestTouchAction(values)
  );
}
function requestNoSelection(node, owner, suppressed) {
  share(node, "webkitUserSelect", owner, suppressed ? "none" : void 0, () => "none");
}

// src/gesture/session.ts
var contenders = /* @__PURE__ */ new Set();
var claims = /* @__PURE__ */ new Map();
function isAround(outer, inner) {
  let node = inner;
  while (node) {
    const root = node.getRootNode();
    node = node.assignedSlot ?? node.parentElement ?? // A document fragment has no host.
    (root.nodeType === 11 ? root.host ?? null : null);
    if (node === outer) return true;
  }
  return false;
}
var takesFrom = ({ by, reach }, other) => {
  if (other === by) return false;
  if (other.element === by.element) return reach.same;
  if (isAround(other.element, by.element)) return reach.around;
  return reach.inside && !other.joins && isAround(by.element, other.element);
};
function normalize(event, predicted = false) {
  const type = event.pointerType === "touch" || event.pointerType === "pen" ? event.pointerType : "mouse";
  return {
    id: event.pointerId,
    type,
    x: event.clientX,
    y: event.clientY,
    t: event.timeStamp,
    pressure: event.pressure ?? 0,
    buttons: event.buttons,
    isPrimary: event.isPrimary,
    predicted,
    native: event
  };
}
var captors = /* @__PURE__ */ new Map();
var isFrame = (node) => /^(?:i?frame|fencedframe|embed|object)$/.test(
  node?.localName ?? ""
);
function elementAt(root, x, y) {
  let node = root.elementFromPoint?.(x, y);
  for (; ; ) {
    const inner = node?.shadowRoot?.elementFromPoint(x, y);
    if (!inner || inner === node) return node;
    node = inner;
  }
}
function openSession(options) {
  const element = options.element;
  const pointers = /* @__PURE__ */ new Map();
  const contender = options.contest && {
    element,
    joins: options.contest.joins,
    lose(ids) {
      for (const id of ids) if (pointers.has(id)) end(pointers.get(id).at(-1), true);
    }
  };
  const followed = /* @__PURE__ */ new Map();
  const page = element.ownerDocument;
  const view = page.defaultView ?? globalThis;
  const coalesce = options.coalesce ?? true;
  const predict = options.predict ?? true;
  const styled = element.style ? element : void 0;
  const owner = {};
  const touchAction = options.touchAction ?? "none";
  if (styled && touchAction !== "inherit") requestTouchAction(styled, owner, touchAction);
  let scrollPrevented = false;
  let disposed = false;
  let finishing;
  const listenerOptions = { passive: options.passive ?? true };
  const touchBlocker = (event) => event.preventDefault();
  const preventScroll = (active) => {
    if (active === scrollPrevented || active && disposed) return;
    scrollPrevented = active;
    if (active) page.addEventListener("touchmove", touchBlocker, { passive: false });
    else page.removeEventListener("touchmove", touchBlocker);
    if (styled) requestNoSelection(styled, owner, active);
  };
  const push = (event, predicted = false) => {
    const sample = normalize(event, predicted);
    if (!predicted) {
      const history = pointers.get(sample.id) ?? [];
      history.push(sample);
      if (history.length > 32) history.splice(0, history.length - 32);
      pointers.set(sample.id, history);
    }
    options.onSample(sample, pointers);
    return sample;
  };
  const roots = () => /* @__PURE__ */ new Set([page, element.getRootNode()]);
  const follow = (id) => {
    const root = element.isConnected ? page : element.getRootNode();
    const own = (handle) => ((event) => {
      if (event.pointerId === id) handle(event);
    });
    const over = own(onOver);
    const events = [
      ...[...roots()].map((from) => [
        from,
        "pointerover",
        over
      ]),
      [root, "pointermove", own(onMove)],
      [root, "pointerup", own((event) => finish(event, false))],
      [root, "pointercancel", own((event) => finish(event, true))]
    ];
    const lost = own(onLost);
    const phase = { ...listenerOptions, capture: true };
    for (const [target, name, listener] of events) target.addEventListener(name, listener, phase);
    element.addEventListener("lostpointercapture", lost, listenerOptions);
    if (!followed.size) {
      if (contender) contenders.add(contender);
      view.addEventListener?.("blur", cancelAll);
      page.addEventListener("visibilitychange", onVisibility);
    }
    followed.set(id, () => {
      for (const [target, name, listener] of events)
        target.removeEventListener(name, listener, phase);
      element.removeEventListener("lostpointercapture", lost, listenerOptions);
    });
  };
  const forget = (id) => {
    pointers.delete(id);
    if (captors.get(id) === element) captors.delete(id);
    if (contender && claims.get(id)?.by === contender) claims.delete(id);
    followed.get(id)?.();
    if (!followed.delete(id) || followed.size) return;
    if (contender) contenders.delete(contender);
    view.removeEventListener?.("blur", cancelAll);
    page.removeEventListener("visibilitychange", onVisibility);
    preventScroll(false);
  };
  const end = (sample, cancelled) => {
    if (finishing === sample.id) return;
    const outer = finishing;
    finishing = sample.id;
    try {
      options.onEnd(sample, cancelled);
    } finally {
      finishing = outer;
      forget(sample.id);
    }
  };
  const finish = (event, cancelled) => {
    const id = event.pointerId;
    const history = pointers.get(id);
    if (!history) return;
    const captured = captors.get(id) === element;
    const last = cancelled ? history.at(-1) : push(event);
    if (pointers.has(id)) end(last, cancelled);
    if (captured && element.hasPointerCapture?.(id)) {
      try {
        element.releasePointerCapture(id);
      } catch {
      }
    }
  };
  const capture = (id) => {
    if (options.capture === false || !pointers.has(id)) return;
    const captor = captors.get(id);
    if (captor && captor !== element && captor.hasPointerCapture?.(id)) return;
    try {
      element.setPointerCapture?.(id);
      captors.set(id, element);
    } catch {
    }
  };
  const claim = (ids, reach) => {
    if (!contender) return;
    const own = { by: contender, reach };
    for (const id of ids) if (pointers.has(id)) claims.set(id, own);
    for (const other of [...contenders]) if (takesFrom(own, other)) other.lose(ids);
  };
  function begin(event) {
    if (disposed || pointers.has(event.pointerId) || !options.secondaryButtons && event.pointerType === "mouse" && event.button !== 0)
      return;
    if (contender) {
      for (const [id, claim2] of claims)
        if ((id === event.pointerId || claim2.by.element === element) && takesFrom(claim2, contender))
          return;
      if (!contender.joins)
        contender.lose(
          [...pointers.keys()].filter((id) => {
            const claim2 = claims.get(id);
            return claim2 && isAround(claim2.by.element, element);
          })
        );
      if (disposed) return;
    }
    follow(event.pointerId);
    push(event);
  }
  function onOver(event) {
    if (options.capture === false || !isFrame(event.composedPath()[0])) return;
    try {
      page.documentElement.setPointerCapture?.(event.pointerId);
    } catch {
    }
  }
  function onMove(event) {
    if (event.isTrusted && event.pointerType !== "touch" && event.buttons === 0) {
      finish(event, true);
      return;
    }
    const whole = page.documentElement;
    if (event.target === whole && whole.hasPointerCapture?.(event.pointerId) && ![...roots()].some((from) => isFrame(elementAt(from, event.clientX, event.clientY))))
      whole.releasePointerCapture(event.pointerId);
    const actual = coalesce && event.getCoalescedEvents ? event.getCoalescedEvents() : [];
    const predicted = predict && event.getPredictedEvents ? event.getPredictedEvents() : [];
    for (const sample of actual.length ? actual : [event])
      if (pointers.has(event.pointerId)) push(sample);
    for (const sample of predicted) if (pointers.has(event.pointerId)) push(sample, true);
  }
  function onLost(event) {
    const id = event.pointerId;
    if (event.target === element && captors.get(id) === element && !element.hasPointerCapture?.(id))
      finish(event, true);
  }
  function cancelAll() {
    for (const [id, history] of [...pointers]) if (pointers.has(id)) end(history.at(-1), true);
  }
  function onVisibility() {
    if (page.visibilityState === "hidden") cancelAll();
  }
  const onDown = begin;
  if (options.listen !== false) element.addEventListener("pointerdown", onDown, listenerOptions);
  return {
    pointers,
    preventScroll,
    capture,
    claim,
    start: begin,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAll();
      preventScroll(false);
      if (options.listen !== false)
        element.removeEventListener("pointerdown", onDown, listenerOptions);
      if (styled) requestTouchAction(styled, owner, void 0);
    }
  };
}

// src/gesture/pointer.ts
function createPointerSession(options) {
  const { dispose, pointers, preventScroll, start, capture } = openSession({
    ...options,
    onSample(sample, pointers2) {
      options.onSample(sample, pointers2);
      if (!sample.predicted && pointers2.get(sample.id)?.length === 1) capture(sample.id);
    }
  });
  return { dispose, pointers, preventScroll, start };
}

// src/gesture/velocity.ts
var VelocityEstimator = class {
  window;
  maxSamples;
  axes;
  samples = [];
  constructor(options = {}) {
    this.window = options.window ?? 100;
    this.maxSamples = options.maxSamples ?? 20;
    this.axes = options.axes ?? 2;
  }
  push(x, y, t) {
    if (!Number.isFinite(t)) return;
    const last = this.samples.at(-1);
    if (last && t < last.t) return;
    this.samples.push({ x, y: this.axes === 1 ? 0 : y, t });
    if (this.samples.length > this.maxSamples)
      this.samples.splice(0, this.samples.length - this.maxSamples);
    this.trim(t);
    return this;
  }
  /**
   * Velocity at `now` (default: the newest sample's time). A `now` that is not a number, or is
   * earlier than the newest sample, is read as that sample's time, so a caller without a current
   * clock still gets the latest estimate.
   */
  velocity(now = this.samples.at(-1)?.t ?? 0) {
    const latest = this.samples.at(-1);
    if (!latest) return { x: 0, y: 0 };
    if (Number.isNaN(now) || now < latest.t) now = latest.t;
    if (now - latest.t > 60) return { x: 0, y: 0 };
    const previous = this.samples.at(-2);
    if (!previous || latest.t - previous.t > 60) return { x: 0, y: 0 };
    this.trim(now);
    if (this.samples.length < 2) return { x: 0, y: 0 };
    let weightSum = 0;
    let timeMean = 0;
    let xMean = 0;
    let yMean = 0;
    for (const sample of this.samples) {
      const weight = Math.exp(-(now - sample.t) / 40);
      weightSum += weight;
      timeMean += sample.t * weight;
      xMean += sample.x * weight;
      yMean += sample.y * weight;
    }
    timeMean /= weightSum;
    xMean /= weightSum;
    yMean /= weightSum;
    let denominator = 0;
    let xNumerator = 0;
    let yNumerator = 0;
    for (const sample of this.samples) {
      const weight = Math.exp(-(now - sample.t) / 40);
      const dt = sample.t - timeMean;
      denominator += weight * dt * dt;
      xNumerator += weight * dt * (sample.x - xMean);
      yNumerator += weight * dt * (sample.y - yMean);
    }
    if (denominator < 1e-9) return { x: 0, y: 0 };
    return { x: xNumerator / denominator, y: this.axes === 1 ? 0 : yNumerator / denominator };
  }
  reset() {
    this.samples.length = 0;
  }
  trim(now) {
    while (this.samples.length && now - this.samples[0].t > this.window) this.samples.shift();
  }
};

// src/gesture/recognizers.ts
var BaseRecognizer = class {
  priority;
  preventsScroll;
  propagate;
  state = "possible";
  /** The pointer this gesture belongs to. Others may land on the element meanwhile; what they do is not part of it. */
  pointer;
  listeners = /* @__PURE__ */ new Set();
  origin = { x: 0, y: 0 };
  last = { x: 0, y: 0 };
  estimator = new VelocityEstimator();
  pointerType = "mouse";
  native = new Event("gesture");
  /** Time of the newest sample seen or event emitted. A cancellation has no sample of its own, so it is stamped with this. */
  time = 0;
  constructor(options = {}) {
    this.priority = options.priority ?? 0;
    this.preventsScroll = options.preventsScroll ?? false;
    this.propagate = options.propagate ?? false;
  }
  get touchAction() {
    return this.preventsScroll ? "none" : "manipulation";
  }
  /** Whether a pointer is part of this gesture. Before one has been pressed, any may be. */
  follows(id) {
    return this.pointer === void 0 || this.pointer === id;
  }
  /** Whether this gesture already has a pointer, which is still down, so that another is not part of it. */
  isTaken(sample, session) {
    return this.pointer !== void 0 && this.pointer !== sample.id && session.pointers.has(this.pointer) && this.state !== "ended" && this.state !== "cancelled";
  }
  onDown(sample, _session) {
    this.state = "possible";
    this.pointer = sample.id;
    this.origin = this.last = { x: sample.x, y: sample.y };
    this.time = sample.t;
    this.pointerType = sample.type;
    this.native = sample.native ?? this.native;
    this.estimator.reset();
    this.estimator.push(sample.x, sample.y, sample.t);
  }
  onUp(_sample, _session) {
  }
  cancel() {
    if (this.state === "began" || this.state === "changed")
      this.emit(this.last, this.last, this.time, "cancelled", 1);
    this.state = "cancelled";
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  track(sample) {
    const previous = this.last;
    this.last = { x: sample.x, y: sample.y };
    this.time = sample.t;
    this.native = sample.native ?? this.native;
    if (!sample.predicted) this.estimator.push(sample.x, sample.y, sample.t);
    return previous;
  }
  emit(point, previous, time, phase, pointers, extra = {}) {
    this.state = phase;
    this.time = time;
    const velocity = this.estimator.velocity(time);
    const native = this.native;
    const event = {
      kind: this.kind,
      phase,
      time,
      pointerType: this.pointerType,
      origin: this.origin,
      point,
      delta: { x: point.x - previous.x, y: point.y - previous.y },
      offset: { x: point.x - this.origin.x, y: point.y - this.origin.y },
      velocity,
      pointers,
      native,
      preventDefault: () => native.preventDefault(),
      ...extra
    };
    for (const listener of this.listeners) listener(event);
  }
};
var TapRecognizer = class extends BaseRecognizer {
  constructor(options = {}) {
    super({ priority: options.priority ?? 20, ...options });
    this.options = options;
  }
  kind = "tap";
  started = 0;
  valid = true;
  taps = 0;
  lastTap = -Infinity;
  /** When a pointer last clicked here or was let go, which is when the browser may add clicks of its own. */
  released = -Infinity;
  attach(element) {
    const click = (native) => {
      if (native.detail !== 0) this.released = native.timeStamp;
      else if (native.timeStamp - this.released > 50) this.activate(element, native);
    };
    element.addEventListener("click", click, true);
    return () => element.removeEventListener("click", click, true);
  }
  activate(element, native) {
    const box = element.getBoundingClientRect();
    this.native = native;
    this.pointerType = "mouse";
    this.origin = this.last = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    this.estimator.reset();
    this.count(native.timeStamp, 0);
  }
  onDown(sample, session) {
    super.onDown(sample, session);
    this.started = sample.t;
    this.valid = true;
    if (session.pointers.size > 1) this.state = "cancelled";
  }
  onMove(sample) {
    this.track(sample);
    if (Math.hypot(sample.x - this.origin.x, sample.y - this.origin.y) > (this.options.threshold ?? 10)) {
      this.valid = false;
      return "yield";
    }
    return "wait";
  }
  onUp(sample) {
    this.track(sample);
    this.released = sample.t;
    if (!this.valid || sample.t - this.started > (this.options.maxDuration ?? 250)) {
      this.state = "cancelled";
      return;
    }
    this.count(sample.t, 1);
  }
  count(time, pointers) {
    this.taps = time - this.lastTap <= 300 ? this.taps + 1 : 1;
    this.lastTap = time;
    if (this.taps >= (this.options.count ?? 1)) {
      this.emit(this.last, this.last, time, "ended", pointers, { count: this.taps });
      this.taps = 0;
    }
  }
};
var LongPressRecognizer = class extends BaseRecognizer {
  constructor(options = {}) {
    super({ priority: options.priority ?? 15, ...options });
    this.options = options;
  }
  kind = "longPress";
  timer;
  sample;
  onDown(sample, session) {
    this.clear();
    super.onDown(sample, session);
    if (session.pointers.size > 1) {
      this.state = "cancelled";
      return;
    }
    this.sample = sample;
    this.timer = setTimeout(() => {
      if (this.state === "possible" && this.sample)
        this.emit(this.last, this.last, this.sample.t + (this.options.duration ?? 400), "began", 1);
    }, this.options.duration ?? 400);
  }
  onMove(sample) {
    if (!this.follows(sample.id)) return "wait";
    const previous = this.track(sample);
    if (Math.hypot(sample.x - this.origin.x, sample.y - this.origin.y) > (this.options.threshold ?? 10)) {
      this.clear();
      return "yield";
    }
    if (this.state === "began") {
      this.emit(this.last, previous, sample.t, "changed", 1);
      return "claim";
    }
    return "wait";
  }
  onUp(sample) {
    if (!this.follows(sample.id)) return;
    this.clear();
    if (this.state === "began" || this.state === "changed")
      this.emit(this.last, this.last, sample.t, "ended", 1);
    else this.state = "cancelled";
  }
  cancel() {
    this.clear();
    super.cancel();
  }
  clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = void 0;
  }
};
var PressRecognizer = class extends BaseRecognizer {
  kind = "press";
  constructor(options = {}) {
    super({ priority: -10, ...options });
  }
  onDown(sample, session) {
    if (this.isTaken(sample, session)) return;
    super.onDown(sample, session);
    this.emit(this.origin, this.origin, sample.t, "began", 1);
  }
  onMove(sample) {
    if (!this.follows(sample.id)) return "wait";
    const previous = this.track(sample);
    this.emit(this.last, previous, sample.t, "changed", 1);
    return "wait";
  }
  onUp(sample) {
    if (!this.follows(sample.id)) return;
    this.track(sample);
    this.emit(this.last, this.last, sample.t, "ended", 1);
  }
};
var PanRecognizer = class extends BaseRecognizer {
  constructor(options = {}) {
    super({
      priority: options.priority ?? 10,
      preventsScroll: options.preventsScroll ?? true,
      ...options
    });
    this.options = options;
  }
  kind = "pan";
  locked;
  /** When this attempt began: with the press that made the pan possible again. */
  since = 0;
  scrollGuard;
  /**
   * A pan along one axis leaves the other to the browser; one that may go anywhere takes both. One
   * that cooperates with a scroll container (`cooperateWithScroll`) takes neither: the container
   * has to stay scrollable, and the pan claims only where there is nothing left to scroll.
   */
  get touchAction() {
    if (!this.preventsScroll || this.scrollGuard) return "manipulation";
    return this.options.axis === "x" ? "pan-y" : this.options.axis === "y" ? "pan-x" : "none";
  }
  onDown(sample, session) {
    if (this.isTaken(sample, session)) return;
    super.onDown(sample, session);
    this.locked = void 0;
    this.since = sample.t;
  }
  onMove(sample, session) {
    if (!this.follows(sample.id)) {
      if (this.state !== "possible") return "wait";
      const history = session.pointers.get(sample.id) ?? [sample];
      const start = Math.max(0, history.filter((past) => past.t <= this.since).length - 1);
      super.onDown(history[start], session);
      history.slice(start + 1, -1).forEach((past) => this.track(past));
    }
    const previous = this.track(sample);
    const dx = sample.x - this.origin.x;
    const dy = sample.y - this.origin.y;
    const distance = Math.hypot(dx, dy);
    if (this.state === "possible") {
      const threshold = this.options.threshold ?? (sample.type === "mouse" ? 3 : 10);
      if (distance < threshold) return "wait";
      const dominant = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
      const axis = this.options.axis ?? "any";
      if ((axis === "x" || axis === "y") && dominant !== axis) return "yield";
      this.locked = axis === "lock" ? dominant : axis === "any" ? void 0 : axis;
      const event = this.makeEvent(sample.t, previous, "began", session.pointers.size);
      if (this.scrollGuard && !this.scrollGuard(event)) return "yield";
      this.dispatch(event);
      return "claim";
    }
    this.emitConstrained(sample, previous, "changed", session.pointers.size);
    return "claim";
  }
  onUp(sample, session) {
    if (!this.follows(sample.id)) return;
    const previous = this.track(sample);
    if (this.state === "began" || this.state === "changed")
      this.emitConstrained(sample, previous, "ended", session.pointers.size);
    else if (session.pointers.size <= 1) this.state = "cancelled";
  }
  /** A cancelled pan reports the same axis-constrained point as its other phases. */
  cancel() {
    if (this.state === "began" || this.state === "changed")
      this.dispatch(this.makeEvent(this.time, this.last, "cancelled", 1));
    this.state = "cancelled";
  }
  /** Keep a point on the locked axis: the other coordinate stays where the pan started. */
  constrain(point) {
    if (this.locked === "x") return { x: point.x, y: this.origin.y };
    if (this.locked === "y") return { x: this.origin.x, y: point.y };
    return point;
  }
  makeEvent(time, previous, phase, pointers) {
    const point = this.constrain(this.last);
    const from = this.constrain(previous);
    const velocity = this.estimator.velocity(time);
    if (this.locked === "x") velocity.y = 0;
    if (this.locked === "y") velocity.x = 0;
    const native = this.native;
    return {
      kind: this.kind,
      phase,
      time,
      pointerType: this.pointerType,
      origin: this.origin,
      point,
      delta: { x: point.x - from.x, y: point.y - from.y },
      offset: { x: point.x - this.origin.x, y: point.y - this.origin.y },
      velocity,
      pointers,
      native,
      preventDefault: () => native.preventDefault()
    };
  }
  dispatch(event) {
    this.state = event.phase;
    this.time = event.time;
    for (const listener of this.listeners) listener(event);
  }
  emitConstrained(sample, previous, phase, pointers) {
    this.dispatch(this.makeEvent(sample.t, previous, phase, pointers));
  }
};
var SwipeRecognizer = class extends BaseRecognizer {
  constructor(options = {}) {
    super({
      priority: options.priority ?? 11,
      preventsScroll: options.preventsScroll ?? true,
      ...options
    });
    this.options = options;
  }
  kind = "swipe";
  /** The swipe's own axis has to be kept from the browser; the other one can stay with it. */
  get touchAction() {
    if (!this.preventsScroll) return "manipulation";
    return this.options.axis === "x" ? "pan-y" : this.options.axis === "y" ? "pan-x" : "none";
  }
  onDown(sample, session) {
    super.onDown(sample, session);
    if (session.pointers.size > 1) this.state = "cancelled";
  }
  onMove(sample) {
    this.track(sample);
    return "wait";
  }
  onUp(sample) {
    this.track(sample);
    const velocity = this.estimator.velocity(sample.t);
    const dx = sample.x - this.origin.x;
    const dy = sample.y - this.origin.y;
    const axis = this.options.axis ?? "any";
    const alongAxis = axis === "any" || axis === (Math.abs(dx) >= Math.abs(dy) ? "x" : "y");
    const fastEnough = Math.hypot(velocity.x, velocity.y) >= (this.options.minSpeed ?? 0.5);
    const farEnough = Math.hypot(dx, dy) >= (this.options.minDistance ?? 30);
    if (alongAxis && fastEnough && farEnough) this.emit(this.last, this.last, sample.t, "ended", 1);
    else this.state = "cancelled";
  }
};
var MultiRecognizer = class extends BaseRecognizer {
  constructor(options, priority) {
    super({ priority, preventsScroll: true, ...options });
    this.options = options;
  }
  pair;
  span = 0;
  angle = 0;
  /** How far the fingers have turned, in radians, added up in small steps so it never jumps by a full turn. */
  turned = 0;
  latest = {};
  /** Two fingers on the element would otherwise be the browser's own pinch-zoom. */
  get touchAction() {
    return "none";
  }
  follows(id) {
    return this.pair ? this.pair.includes(id) : super.follows(id);
  }
  onDown(sample, session) {
    if (this.pair?.every((id) => session.pointers.has(id)) && !this.pair.includes(sample.id))
      return;
    super.onDown(sample, session);
    const [a, b] = session.pointers.keys();
    this.pair = b === void 0 ? void 0 : [a, b];
    const fingers = this.fingers(session);
    if (!fingers) return;
    this.span = span(fingers);
    this.angle = angle(fingers);
    this.turned = 0;
    this.origin = this.last = center(fingers);
    this.estimator.reset();
    this.estimator.push(this.origin.x, this.origin.y, sample.t);
  }
  onMove(sample, session) {
    const fingers = this.pair?.includes(sample.id) ? this.fingers(session) : void 0;
    if (!fingers) return "wait";
    const next = angle(fingers);
    this.turned += Math.atan2(Math.sin(next - this.angle), Math.cos(next - this.angle));
    this.angle = next;
    const middle = center(fingers);
    const previous = this.track({ ...sample, ...middle });
    if (this.state === "possible" && !this.isEnough(span(fingers), this.span, this.turned))
      return "wait";
    this.latest = { ...this.measure(span(fingers), this.span, this.turned), center: middle };
    const phase = this.state === "possible" ? "began" : "changed";
    this.emit(middle, previous, sample.t, phase, 2, this.latest);
    return "claim";
  }
  onUp(sample) {
    if (!this.pair?.includes(sample.id)) return;
    this.pair = void 0;
    if (this.state === "began" || this.state === "changed")
      this.emit(this.last, this.last, sample.t, "ended", 1, this.latest);
  }
  cancel() {
    if (this.state === "began" || this.state === "changed")
      this.emit(this.last, this.last, this.time, "cancelled", 1, this.latest);
    this.state = "cancelled";
  }
  fingers(session) {
    const [a, b] = (this.pair ?? []).map((id) => session.pointers.get(id)?.at(-1));
    return a && b ? [a, b] : void 0;
  }
};
var PinchRecognizer = class extends MultiRecognizer {
  kind = "pinch";
  constructor(options = {}) {
    super(options, 30);
  }
  isEnough(current, initial) {
    return initial > 0 && Math.abs(current - initial) >= (this.options.threshold ?? 5);
  }
  measure(current, initial) {
    return { scale: current / initial };
  }
};
var RotateRecognizer = class extends MultiRecognizer {
  kind = "rotate";
  constructor(options = {}) {
    super(options, 29);
  }
  isEnough(_current, _initial, turned) {
    return Math.abs(degrees(turned)) >= (this.options.threshold ?? 5);
  }
  measure(_current, _initial, turned) {
    return { rotation: degrees(turned) };
  }
};
var HoverRecognizer = class extends BaseRecognizer {
  kind = "hover";
  constructor(options = {}) {
    super(options);
  }
  /** Hover reads no touch, so it asks nothing of the element. */
  get touchAction() {
    return "auto";
  }
  onMove() {
    return "wait";
  }
  attach(element) {
    const enter = (native) => {
      if (native.pointerType === "touch") return;
      this.native = native;
      this.pointerType = native.pointerType;
      this.origin = this.last = { x: native.clientX, y: native.clientY };
      this.emit(this.last, this.last, native.timeStamp, "began", 1);
    };
    const leave = (native) => {
      if (native.pointerType === "touch") return;
      this.native = native;
      this.emit(this.last, this.last, native.timeStamp, "ended", 0);
    };
    element.addEventListener("pointerenter", enter);
    element.addEventListener("pointerleave", leave);
    return () => {
      element.removeEventListener("pointerenter", enter);
      element.removeEventListener("pointerleave", leave);
    };
  }
};
var WheelRecognizer = class extends BaseRecognizer {
  kind = "wheel";
  timer;
  previousMagnitude = Infinity;
  active = false;
  passive;
  constructor(options = {}) {
    super(options);
    this.passive = options.passive ?? true;
  }
  /** The wheel reads no touch, so it asks nothing of the element. */
  get touchAction() {
    return "auto";
  }
  onMove() {
    return "wait";
  }
  attach(element) {
    const listener = (native) => {
      const factor = native.deltaMode === 1 ? 16 : native.deltaMode === 2 ? globalThis.innerHeight || 800 : 1;
      const point = { x: native.clientX, y: native.clientY };
      const magnitude = Math.hypot(native.deltaX, native.deltaY);
      const inertial = this.active && magnitude < this.previousMagnitude * 0.92;
      this.native = native;
      this.pointerType = "mouse";
      this.origin = this.active ? this.origin : point;
      this.last = point;
      this.emit(
        point,
        { x: point.x - native.deltaX * factor, y: point.y - native.deltaY * factor },
        native.timeStamp,
        this.active ? "changed" : "began",
        0,
        { inertial }
      );
      this.active = true;
      this.previousMagnitude = magnitude;
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.emit(this.last, this.last, native.timeStamp + 150, "ended", 0, { inertial });
        this.active = false;
        this.previousMagnitude = Infinity;
      }, 150);
    };
    element.addEventListener("wheel", listener, { passive: this.passive });
    return () => {
      element.removeEventListener("wheel", listener);
      if (this.timer) clearTimeout(this.timer);
    };
  }
};
var degrees = (radians) => radians * 180 / Math.PI;
function span([a, b]) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
function angle([a, b]) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}
function center([a, b]) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
var tapRecognizer = (options) => new TapRecognizer(options);
var longPressRecognizer = (options) => new LongPressRecognizer(options);
var pressRecognizer = (options) => new PressRecognizer(options);
var panRecognizer = (options) => new PanRecognizer(options);
var swipeRecognizer = (options) => new SwipeRecognizer(options);
var pinchRecognizer = (options) => new PinchRecognizer(options);
var rotateRecognizer = (options) => new RotateRecognizer(options);
var hoverRecognizer = (options) => new HoverRecognizer(options);
var wheelRecognizer = (options) => new WheelRecognizer(options);

// src/gesture/arena.ts
var engaged = /* @__PURE__ */ new Set();
var readsMovement = (recognizer) => recognizer.preventsScroll || recognizer.kind === "pan" || recognizer.kind === "swipe";
var needsStillness = (recognizer) => recognizer.kind === "tap" || recognizer.kind === "longPress";
var follows = (recognizer, id) => recognizer.follows?.(id) ?? true;
function touchActionFor(recognizers) {
  const needed = strictestTouchAction(
    recognizers.map(
      (recognizer) => recognizer.touchAction ?? (recognizer.preventsScroll ? "none" : "manipulation")
    )
  );
  return needed === "auto" ? "inherit" : needed;
}
var GestureArena = class {
  /** `options.touchAction` overrides the value the recognizers would otherwise be given: see `touchActionFor`. */
  constructor(element, recognizers, options = {}) {
    this.element = element;
    this.recognizers = recognizers;
    for (const recognizer of recognizers) {
      if (recognizer.attach) this.extras.push(recognizer.attach(element));
      if (recognizer.kind === "longPress")
        this.extras.push(
          recognizer.subscribe((event) => {
            if (event.phase === "began" && recognizer.state === "began" && !this.winner)
              this.claim(recognizer);
          })
        );
    }
    this.session = this.owned = openSession({
      element,
      ...options,
      touchAction: options.touchAction ?? touchActionFor(recognizers),
      contest: {
        joins: recognizers.some((recognizer) => recognizer.propagate && readsMovement(recognizer))
      },
      onSample: (sample, pointers) => this.handleSample(sample, { pointers }),
      onEnd: (sample, cancelled) => this.handleEnd(sample, cancelled)
    });
  }
  session;
  /** The same session with the controls that are not public. */
  owned;
  winner;
  /** Set when everything has been called off, for a loop over the recognizers whose handlers may do that. */
  calledOff = false;
  allowNativeDrag;
  disposed = false;
  extras = [];
  /** Let a recognizer win now, without waiting for its claim. Does nothing while no pointer is down. */
  settle(recognizer) {
    if (!this.recognizers.includes(recognizer))
      throw new Error("GestureArena.settle: recognizer is not in this arena");
    if (this.session.pointers.size) this.claim(recognizer);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.session.dispose();
    this.disengage();
    this.extras.forEach((dispose) => dispose());
    this.cancel();
  }
  cancel(except) {
    for (const recognizer of this.recognizers)
      if (recognizer !== except && recognizer.state !== "cancelled" && recognizer.state !== "ended")
        recognizer.cancel();
    if (except) return;
    this.winner = void 0;
    this.calledOff = true;
  }
  handleSample(sample, session) {
    if (sample.predicted) return;
    const history = session.pointers.get(sample.id) ?? [];
    if (history.length === 1) {
      this.engage();
      if (this.winner) return;
      this.calledOff = false;
      for (const recognizer of this.recognizers) {
        if (this.winner && this.winner !== recognizer) continue;
        recognizer.onDown(sample, session);
        if (this.calledOff) return;
      }
      return;
    }
    if (this.winner) {
      this.winner.onMove(sample, session);
      return;
    }
    const claims2 = [];
    for (const recognizer of this.recognizers)
      if (recognizer.state === "possible" || recognizer.state === "began" || recognizer.state === "changed") {
        const verdict = recognizer.onMove(sample, session);
        if (verdict === "claim") claims2.push(recognizer);
        else if (verdict === "yield") recognizer.cancel();
      }
    const [first] = claims2.filter((recognizer) => recognizer.state !== "cancelled").sort((a, b) => b.priority - a.priority);
    if (first) this.claim(first);
  }
  handleEnd(sample, cancelled) {
    const context = { pointers: this.session.pointers };
    const winner = this.winner;
    if (cancelled) {
      for (const recognizer of this.recognizers)
        if (follows(recognizer, sample.id) && !isOver(recognizer)) recognizer.cancel();
    } else if (winner) {
      winner.onUp(sample, context);
      if (isOver(winner) && readsMovement(winner)) this.ignoreClick();
    } else {
      const possible = this.recognizers.filter(
        (recognizer) => recognizer.state === "possible" || recognizer.state === "began" || recognizer.state === "changed"
      ).sort((a, b) => b.priority - a.priority);
      for (const recognizer of possible) if (!isOver(recognizer)) recognizer.onUp(sample, context);
      const ended = possible.find((recognizer) => recognizer.state === "ended");
      if (ended) {
        this.cancel(ended);
        if (readsMovement(ended)) this.ignoreClick();
      }
    }
    const last = this.session.pointers.size <= 1;
    if (this.winner && (last || isOver(this.winner))) this.winner = void 0;
    if (last) this.disengage();
  }
  claim(recognizer) {
    this.winner = recognizer;
    const all = [...this.session.pointers.keys()];
    const its = all.filter((id) => follows(recognizer, id));
    const ids = its.length ? its : all;
    if (recognizer.preventsScroll) this.session.preventScroll(true);
    this.owned.claim(ids, {
      around: !recognizer.propagate,
      inside: ids.length > 1,
      same: false
    });
    ids.forEach((id) => this.owned.capture(id));
    this.cancel(recognizer);
    for (const other of [...engaged])
      if (other !== this && !isAround(other.element, this.element)) other.callOff(ids);
    this.element.dispatchEvent(
      new CustomEvent("dhaakon-motion:arena", {
        bubbles: true,
        detail: { state: "claimed", kind: recognizer.kind, priority: recognizer.priority }
      })
    );
  }
  /** These pointers turned out to be moving something else: they are no tap or long press here either. */
  callOff(ids) {
    const mine = ids.filter((id) => this.session.pointers.has(id));
    for (const recognizer of this.recognizers)
      if (needsStillness(recognizer) && recognizer !== this.winner && !isOver(recognizer) && mine.some((id) => follows(recognizer, id)))
        recognizer.cancel();
  }
  engage() {
    if (engaged.has(this)) return;
    engaged.add(this);
    if (this.recognizers.some(readsMovement)) this.allowNativeDrag = refuseNativeDrag(this.element);
  }
  disengage() {
    if (!engaged.delete(this)) return;
    this.allowNativeDrag?.();
    this.allowNativeDrag = void 0;
  }
  /**
   * A pointer that has dragged something is let go of with a click all the same, on the element that
   * has captured it. Handlers get it, but by itself it does nothing: a link is not followed and a
   * form is not submitted.
   */
  ignoreClick() {
    const page = this.element.ownerDocument;
    const root = this.element.getRootNode();
    const ignore = (event) => {
      if (event.detail && event.composedPath().includes(this.element))
        event.preventDefault();
    };
    const stop = () => {
      root.removeEventListener("click", ignore, true);
      page.removeEventListener("pointerdown", stop, true);
    };
    root.addEventListener("click", ignore, true);
    page.addEventListener("pointerdown", stop, true);
    setTimeout(stop, 300);
  }
};
var isOver = (recognizer) => recognizer.state === "ended" || recognizer.state === "cancelled";
function refuseNativeDrag(element) {
  const page = element.ownerDocument;
  const root = element.getRootNode();
  const wanted = (node) => node.getAttribute?.("draggable") === "true";
  const refuse = (event) => {
    if (event.currentTarget !== root && event.target === root.host) return;
    if (!event.composedPath().some(wanted)) event.preventDefault();
  };
  for (const target of [page, root]) target.addEventListener("dragstart", refuse, true);
  return () => {
    for (const target of [page, root]) target.removeEventListener("dragstart", refuse, true);
  };
}
function createGestureArena(element, recognizers, options) {
  return new GestureArena(element, recognizers, options);
}
function cooperateWithScroll(recognizer, scroller, options) {
  const pan = recognizer;
  pan.scrollGuard = (event) => {
    const node = scroller;
    const atTop = node.scrollTop <= 0;
    const atBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
    const down = event.offset.y > 0;
    const up = event.offset.y < 0;
    return (options.edge === "top" || options.edge === "both") && atTop && down || (options.edge === "bottom" || options.edge === "both") && atBottom && up;
  };
  return recognizer;
}

// src/gesture/keyboard.ts
var NATIVE_CONTROLS = "a[href],button,input,select,textarea,summary";
var EDITABLE = 'input,select,textarea,[contenteditable]:not([contenteditable="false"])';
var RANGE_ROLES = /* @__PURE__ */ new Set(["slider", "scrollbar"]);
function focusable(element) {
  return element.matches("a[href],button,input,select,textarea,[tabindex]");
}
function installDragKeyboard(element, value, options = {}) {
  const range = () => options.range?.() ?? [options.min ?? -Infinity, options.max ?? Infinity];
  const authored = /* @__PURE__ */ new Map();
  const set = (name, next) => {
    if (!authored.has(name)) authored.set(name, element.getAttribute(name));
    if (element.getAttribute(name) !== next) element.setAttribute(name, next);
  };
  const restore = (name) => {
    if (!authored.has(name)) return;
    const previous = authored.get(name);
    if (previous == null) element.removeAttribute(name);
    else element.setAttribute(name, previous);
    authored.delete(name);
  };
  const adoptsRole = !element.hasAttribute("role") && !element.matches(NATIVE_CONTROLS);
  const describe = () => {
    const [min, max] = range();
    const finite = Number.isFinite(min) && Number.isFinite(max);
    if (adoptsRole) {
      if (finite) {
        restore("aria-roledescription");
        set("role", "slider");
      } else {
        restore("role");
        set("aria-roledescription", "draggable");
      }
    }
    if (finite && RANGE_ROLES.has(element.getAttribute("role") ?? "")) {
      set("aria-valuemin", String(min));
      set("aria-valuemax", String(max));
      set("aria-orientation", options.axis === "y" ? "vertical" : "horizontal");
    } else {
      restore("aria-valuemin");
      restore("aria-valuemax");
      restore("aria-orientation");
    }
    return [min, max];
  };
  const updateValue = () => {
    if (adoptsRole || RANGE_ROLES.has(element.getAttribute("role") ?? ""))
      set("aria-valuenow", String(Math.round(value.get() * 1e3) / 1e3));
  };
  if (!focusable(element)) set("tabindex", "0");
  if (options.label) set("aria-label", options.label);
  describe();
  updateValue();
  const unsubscribe = value.subscribe(updateValue);
  const onKey = (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target !== element && target instanceof Element && target.matches(EDITABLE)) return;
    if (event.key === "Escape") {
      if (!options.onCancel) return;
      options.onCancel();
      event.preventDefault();
      return;
    }
    const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
    if (!direction && event.key !== "Home" && event.key !== "End") return;
    const [min, max] = describe();
    const step = options.step ?? (Number.isFinite(min) && Number.isFinite(max) ? (max - min) * 0.01 : 10);
    let next;
    if (direction) next = value.get() + direction * step * (event.shiftKey ? 10 : 1);
    else if (event.key === "Home" && Number.isFinite(min)) next = min;
    else if (event.key === "End" && Number.isFinite(max)) next = max;
    if (next == null) return;
    const clamped = Math.max(min, Math.min(max, next));
    value.set(clamped);
    options.onChange?.(clamped);
    event.preventDefault();
  };
  element.addEventListener("keydown", onKey);
  element.addEventListener("focus", describe);
  return () => {
    unsubscribe();
    element.removeEventListener("keydown", onKey);
    element.removeEventListener("focus", describe);
    for (const name of [...authored.keys()]) restore(name);
  };
}

// src/gesture/bind.ts
var import_motion = require("@dhaakon/motion");
function reduced(override) {
  return override ?? (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
}
function isMotionValue(value) {
  if (!value || typeof value !== "object") return false;
  const candidate = value;
  return typeof candidate.get === "function" && typeof candidate.set === "function" && typeof candidate.subscribe === "function" && typeof candidate.stop === "function" && typeof candidate.spring === "function" && typeof candidate.decay === "function";
}
function measureBounds(bounds, element, at) {
  const open = [-Infinity, Infinity];
  const resolved = typeof bounds === "function" ? bounds() : bounds;
  if (!resolved) return { x: open, y: open };
  if (resolved instanceof Element) {
    const container = resolved.getBoundingClientRect();
    const item = element.getBoundingClientRect();
    const between = (from, to) => [
      Math.min(from, to),
      Math.max(from, to)
    ];
    return {
      x: between(at.x + container.left - item.left, at.x + container.right - item.right),
      y: between(at.y + container.top - item.top, at.y + container.bottom - item.bottom)
    };
  }
  if ("min" in resolved || "max" in resolved) {
    const both = [resolved.min ?? -Infinity, resolved.max ?? Infinity];
    return { x: both, y: both };
  }
  const perAxis = resolved;
  return { x: perAxis.x ?? open, y: perAxis.y ?? open };
}
function cueThresholds(options) {
  return (options.cues ?? []).flatMap(
    (cue) => (Array.isArray(cue.at) ? cue.at : [cue.at]).map((at) => ({ at, name: cue.name }))
  );
}
function drag(target, element, options = {}) {
  const scalarTarget = isMotionValue(target) ? target : void 0;
  const axesTarget = scalarTarget ? void 0 : target;
  const axis = options.axis ?? (scalarTarget ? "x" : "any");
  const pan = panRecognizer({ axis, threshold: options.threshold, propagate: options.propagate });
  const arena = new GestureArena(element, [pan], {
    listen: options.dragListener,
    capture: options.capture,
    touchAction: options.touchAction ?? (axis === "x" ? "pan-y" : axis === "y" ? "pan-x" : "none"),
    predict: options.predict
  });
  const isDragging = new import_motion.MotionValue(false);
  const values = scalarTarget ? { [axis === "y" ? "y" : "x"]: scalarTarget } : axesTarget;
  const readValues = () => ({ x: values.x?.get() ?? 0, y: values.y?.get() ?? 0 });
  const noMotion = () => reduced(options.reducedMotion);
  let start = readValues();
  let origin = start;
  let bounds = { x: [-Infinity, Infinity], y: [-Infinity, Infinity] };
  const follow = (key, offset) => (0, import_motion.clampWithRubberband)(
    start[key] + offset,
    ...bounds[key],
    noMotion() ? false : options.elastic ?? 0.55,
    Math.max(1, element[key === "x" ? "offsetWidth" : "offsetHeight"] || 300)
  );
  let pending = null;
  let removeFrame;
  let last = start;
  const flush = () => {
    if (!pending) return false;
    if (pending.x != null) values.x?.set(pending.x);
    if (pending.y != null) values.y?.set(pending.y);
    pending = null;
    return false;
  };
  const write = (next) => {
    pending = { ...pending, ...next };
    if (options.immediate) flush();
    else if (!removeFrame)
      removeFrame = import_motion.scheduler.add(() => {
        removeFrame = void 0;
        return flush();
      });
  };
  const crossCues = (previous, current) => {
    for (const cue of cueThresholds(options))
      if (previous < cue.at && current >= cue.at || previous > cue.at && current <= cue.at)
        element.dispatchEvent(
          new CustomEvent("dhaakon-motion:cue", {
            detail: { ...cue, direction: current >= previous ? 1 : -1 }
          })
        );
  };
  const settleAxis = (key, event) => {
    const velocity = event.velocity[key];
    const value = values[key];
    if (!value) return { target: 0, settled: Promise.resolve() };
    const [min, max] = bounds[key];
    const still = noMotion();
    const momentum = still ? false : options.momentum ?? true;
    const projectedTarget = options.snap ? (0, import_motion.snapTo)(
      options.snap,
      value.get(),
      velocity,
      typeof momentum === "object" ? momentum.timeConstant : void 0
    ) : Math.max(min, Math.min(max, value.get()));
    if (options.snap || value.get() < min || value.get() > max) {
      const target_ = Math.max(min, Math.min(max, projectedTarget));
      if (still) {
        value.set(target_);
        return { target: target_, settled: Promise.resolve() };
      }
      const offset = event.offset[key];
      const spring = value.spring(target_, {
        velocity: follow(key, offset) - follow(key, offset - velocity),
        ...options.snapTransition
      });
      return { target: target_, settled: spring.finished };
    }
    if (momentum) {
      const item = value.decay({
        ...typeof momentum === "object" ? momentum : {},
        velocity,
        min,
        max
      });
      return { target: item.target, settled: item.finished };
    }
    return { target: value.get(), settled: Promise.resolve() };
  };
  const unsubscribe = pan.subscribe((event) => {
    if (event.phase === "began") {
      values.x?.stop();
      values.y?.stop();
      start = readValues();
      origin = start;
      last = start;
      bounds = measureBounds(options.bounds, element, start);
      isDragging.set(true);
      if (options.cursor) element.style.cursor = "grabbing";
      options.onStart?.(event);
      if (pan.state === "cancelled") return;
    }
    if (event.phase === "began" || event.phase === "changed") {
      const next = {};
      if (values.x) next.x = follow("x", event.offset.x);
      if (values.y) next.y = follow("y", event.offset.y);
      if (next.x != null) crossCues(last.x, next.x);
      if (next.y != null) crossCues(last.y, next.y);
      last = { x: next.x ?? last.x, y: next.y ?? last.y };
      write(next);
      options.onMove?.(event);
    }
    if (event.phase === "ended" || event.phase === "cancelled") {
      flush();
      isDragging.set(false);
      if (options.cursor) element.style.cursor = "grab";
      if (event.phase === "cancelled") {
        values.x?.spring(origin.x, options.snapTransition);
        values.y?.spring(origin.y, options.snapTransition);
        return;
      }
      const key = values.y && !values.x ? "y" : "x";
      const outcome = settleAxis(key, event);
      options.onEnd?.(event, outcome);
      if (values.x && values.y) settleAxis("y", event);
    }
  });
  if (options.cursor) element.style.cursor = "grab";
  const keyboardAxis = axis === "y" ? "y" : "x";
  const oneDimensional = values[keyboardAxis];
  const keyboardDispose = options.keyboard !== true || !oneDimensional ? () => {
  } : installDragKeyboard(element, oneDimensional, {
    axis: keyboardAxis,
    // Measured on each key press, like a drag measures on each start.
    range: () => measureBounds(options.bounds, element, readValues())[keyboardAxis],
    step: options.step,
    label: options.ariaLabel,
    onCancel: () => {
      oneDimensional.spring(origin[keyboardAxis], options.snapTransition);
    }
  });
  return {
    isDragging,
    start(nativeEvent) {
      arena.session.start(nativeEvent);
    },
    cancel() {
      arena.cancel();
    },
    dispose() {
      unsubscribe();
      keyboardDispose();
      arena.dispose();
      removeFrame?.();
      if (options.cursor) element.style.cursor = "";
    }
  };
}
var SETTLING_TIME = 100;
var turnBetween = (from, to) => ((to - from) % 360 + 540) % 360 - 180;
var isClose = (a, b) => Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(b));
function matrixOf(element) {
  const [name, list = ""] = (getComputedStyle(element).transform ?? "").split("(");
  const values = list.split(",").map(parseFloat);
  if (name === "matrix" && values.length === 6) return values;
  if (name === "matrix3d" && values.length === 16)
    return [0, 1, 4, 5, 12, 13].map((index) => values[index]);
  return [1, 0, 0, 1, 0, 0];
}
var isAt = ([, , , , e, f], { x, y }) => isClose(e, x) && isClose(f, y);
function shows(matrix, placement) {
  const [a, b, , , e, f] = matrix;
  const angle2 = placement.rotation * Math.PI / 180;
  const cos = placement.scale * Math.cos(angle2);
  const sin = placement.scale * Math.sin(angle2);
  if (!(isClose(a, 1) && isClose(b, 0) && isClose(cos, 1) && isClose(sin, 0)))
    return isClose(a, cos) && isClose(b, sin);
  if (!e && !f) return placement.x || placement.y ? false : void 0;
  return isAt(matrix, placement) || void 0;
}
function transformGesture(element, options) {
  const scale = options.scale ?? new import_motion.MotionValue(1);
  const rotation = options.rotation ?? new import_motion.MotionValue(0);
  const x = options.x ?? new import_motion.MotionValue(0);
  const y = options.y ?? new import_motion.MotionValue(0);
  const withinBounds = (value) => {
    const [min, max] = options.scaleBounds ?? [1, 4];
    return Math.max(min, Math.min(max, value));
  };
  let onElement = false;
  let known = false;
  const placement = () => ({
    x: x.get(),
    y: y.get(),
    scale: scale.get(),
    rotation: rotation.get()
  });
  let latest = placement();
  let replaced = [];
  const recent = () => {
    const since = import_motion.scheduler.now() - SETTLING_TIME;
    replaced = replaced.filter(({ at }) => at > since);
    return [latest, ...replaced.map((entry) => entry.placement)];
  };
  const subscriptions = [x, y, scale, rotation].map(
    (value) => value.subscribe(() => {
      recent();
      replaced.unshift({ placement: latest, at: import_motion.scheduler.now() });
      latest = placement();
    })
  );
  const originOf = ({ box, matrix, shown }) => {
    const { clientLeft, clientTop, clientWidth, clientHeight } = element;
    if (!onElement) return { x: box.left + clientLeft, y: box.top + clientTop };
    const { offsetWidth = clientWidth, offsetHeight = clientHeight } = element;
    const [originX, originY] = getComputedStyle(element).transformOrigin.split(" ").map(parseFloat);
    const dx = Number.isFinite(originX) ? offsetWidth / 2 - originX : 0;
    const dy = Number.isFinite(originY) ? offsetHeight / 2 - originY : 0;
    const [a, b, c, d] = matrix;
    return {
      x: box.left + box.width / 2 - shown.x - (a * dx + c * dy),
      y: box.top + box.height / 2 - shown.y - (b * dx + d * dy)
    };
  };
  let held;
  let release;
  const grab = (point) => {
    release?.();
    release = void 0;
    for (const value of [x, y, scale, rotation]) value.stop();
    const matrix = matrixOf(element);
    const candidates = recent();
    const seen = candidates.filter((candidate) => shows(matrix, candidate));
    const isSettled = candidates.length === 1;
    known = seen.length > 0 || isSettled && shows(matrix, latest) === false;
    if (known) onElement = seen.length > 0;
    held = {
      ...latest,
      from: point,
      to: point,
      shown: (seen.length ? seen : candidates).find((candidate) => isAt(matrix, candidate)) ?? seen[0] ?? latest,
      box: element.getBoundingClientRect(),
      matrix
    };
    return held;
  };
  const hasFollowed = (hold) => {
    const matrix = matrixOf(element);
    return matrix.some((part, index) => !isClose(part, hold.matrix[index])) && recent().some((candidate) => shows(matrix, candidate));
  };
  const place = (hold) => {
    if (!known && hasFollowed(hold)) onElement = known = true;
    const origin = originOf(hold);
    const ratio = scale.get() / hold.scale;
    const angle2 = (rotation.get() - hold.rotation) * Math.PI / 180;
    const cos = Math.cos(angle2) * ratio;
    const sin = Math.sin(angle2) * ratio;
    const dx = hold.from.x - origin.x - hold.x;
    const dy = hold.from.y - origin.y - hold.y;
    x.set(hold.to.x - origin.x - (cos * dx - sin * dy));
    y.set(hold.to.y - origin.y - (sin * dx + cos * dy));
  };
  const follow = (hold) => {
    place(hold);
    if (known) return;
    const look = () => {
      if (held === hold && !known && hasFollowed(hold)) place(hold);
      return held === hold && !known;
    };
    queueMicrotask(look);
    let frames = 0;
    import_motion.scheduler.add(() => look() && ++frames < 3);
  };
  const zoomTo = (target, point) => {
    const hold = grab(point);
    if (reduced()) {
      scale.set(target);
      follow(hold);
      return;
    }
    const zoom = scale.spring(target);
    release = scale.subscribe(() => follow(hold));
    void zoom.finished.then(release);
  };
  let grip;
  const session = openSession({
    element,
    touchAction: "none",
    contest: { joins: false },
    onSample: (sample, pointers) => {
      if (sample.predicted) return;
      const [a, b] = [...pointers.values()].map((history) => history.at(-1));
      if (!b) return;
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const span2 = Math.hypot(b.x - a.x, b.y - a.y);
      const angle2 = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      if (grip?.fingers[0] !== a.id || grip.fingers[1] !== b.id) {
        session.claim([a.id, b.id], {
          around: true,
          inside: true,
          same: Boolean(options.x || options.y)
        });
        session.capture(a.id);
        session.capture(b.id);
        grip = { hold: grab(middle), fingers: [a.id, b.id], span: span2, angle: angle2, turned: 0 };
        return;
      }
      grip.turned += turnBetween(grip.angle, angle2);
      grip.angle = angle2;
      if (options.scale)
        scale.set(
          (0, import_motion.clampWithRubberband)(
            grip.hold.scale * span2 / Math.max(1, grip.span),
            ...options.scaleBounds ?? [1, 4],
            reduced() ? false : options.elastic ?? 0.35,
            2
          )
        );
      if (options.rotation) rotation.set(grip.hold.rotation + grip.turned);
      grip.hold.to = middle;
      follow(grip.hold);
    },
    onEnd: (sample) => {
      if (!grip?.fingers.includes(sample.id)) return;
      const { to } = grip.hold;
      grip = void 0;
      const target = withinBounds(scale.get());
      if (target !== scale.get()) zoomTo(target, to);
    }
  });
  const onWheel = (event) => {
    if (!options.scale) return;
    event.preventDefault();
    const hold = grab({ x: event.clientX, y: event.clientY });
    scale.set(withinBounds(scale.get() * Math.exp(-event.deltaY * 2e-3)));
    follow(hold);
  };
  const onDouble = (event) => {
    if (options.doubleTapZoom === false || !options.scale) return;
    const target = Math.abs(scale.get() - 1) < 0.01 ? options.doubleTapZoom ?? 2 : 1;
    zoomTo(withinBounds(target), { x: event.clientX, y: event.clientY });
  };
  element.addEventListener("wheel", onWheel, { passive: false });
  element.addEventListener("dblclick", onDouble);
  return {
    dispose() {
      grip = void 0;
      session.dispose();
      for (const unsubscribe of subscriptions) unsubscribe();
      element.removeEventListener("wheel", onWheel);
      element.removeEventListener("dblclick", onDouble);
    }
  };
}
function scrub(transport, element, options = {}) {
  const axis = options.axis ?? "x";
  const playhead = new import_motion.MotionValue(transport.time);
  const dragValue = new import_motion.MotionValue(0);
  let start = transport.time;
  let wasPlaying = false;
  let coasting;
  const toMs = (pixels) => options.pixelsPerMs ? pixels / options.pixelsPerMs : (0, import_motion.frameToMs)(pixels / (options.pixelsPerFrame ?? 10), transport.frameRate);
  const seek = (time) => {
    playhead.set(time);
    transport.seek(time, { cues: options.cues });
  };
  const settle = () => {
    let target = playhead.get();
    if (options.snapToFrames)
      target = (0, import_motion.frameToMs)(
        Math.round(target / (0, import_motion.frameToMs)(1, transport.frameRate)),
        transport.frameRate
      );
    if (options.snapToMarkers) {
      const within = typeof options.snapToMarkers === "object" ? (0, import_motion.parseTime)(options.snapToMarkers.within, transport.frameRate) : Infinity;
      const marker = transport.root.markers.reduce(
        (best, item) => !best || Math.abs(item.time - target) < Math.abs(best.time - target) ? item : best,
        void 0
      );
      if (marker && Math.abs(marker.time - target) <= within) target = marker.time;
    }
    transport.seek(target, { cues: options.cues });
    if (wasPlaying && options.resumeAfter) transport.play();
  };
  const control = drag(dragValue, element, {
    axis,
    momentum: false,
    touchAction: axis === "x" ? "pan-y" : "pan-x",
    reducedMotion: options.reducedMotion,
    onStart: () => {
      const caught = coasting !== void 0;
      coasting?.cancel();
      coasting = void 0;
      wasPlaying = transport.state === "playing" || caught && wasPlaying;
      start = transport.time;
      dragValue.set(0);
      transport.pause();
    },
    onMove: (event) => {
      seek(start + toMs(event.offset[axis]));
    },
    onEnd: (event) => {
      const momentum = reduced(options.reducedMotion) ? false : options.momentum ?? true;
      if (!momentum) {
        settle();
        return;
      }
      const fling = new import_motion.InertiaItem({
        ...typeof momentum === "object" ? momentum : {},
        from: playhead.get(),
        velocity: toMs(event.velocity[axis]),
        min: 0,
        max: transport.duration,
        onUpdate: seek,
        autoplay: true
      });
      coasting = fling;
      void fling.finished.then(() => {
        if (coasting !== fling) return;
        coasting = void 0;
        if (fling.state === "finished") settle();
      });
    }
  });
  return {
    dispose() {
      coasting?.cancel();
      coasting = void 0;
      control.dispose();
    }
  };
}
function press(element, options = {}) {
  const recognizer = pressRecognizer();
  const isPressed = new import_motion.MotionValue(false);
  const unsubscribe = recognizer.subscribe((event) => {
    const value = event.phase === "began" || event.phase === "changed";
    isPressed.set(value);
    options.onChange?.(value);
  });
  const arena = new GestureArena(element, [recognizer], { touchAction: "manipulation" });
  return {
    isPressed,
    dispose() {
      unsubscribe();
      arena.dispose();
    }
  };
}
function hover(element, options = {}) {
  const recognizer = hoverRecognizer();
  const isHovered = new import_motion.MotionValue(false);
  const unsubscribe = recognizer.subscribe((event) => {
    const value = event.phase === "began" || event.phase === "changed";
    isHovered.set(value);
    options.onChange?.(value);
  });
  const arena = new GestureArena(element, [recognizer], { touchAction: "inherit" });
  return {
    isHovered,
    dispose() {
      unsubscribe();
      arena.dispose();
    }
  };
}

// src/gesture/record.ts
var import_motion2 = require("@dhaakon/motion");
function record(element, options = {}) {
  const samples = [];
  let firstTime;
  let rect;
  const measure = () => rect ??= element.getBoundingClientRect();
  const root = element.isConnected ? element.ownerDocument : element.getRootNode();
  const pressed = /* @__PURE__ */ new Set();
  let latest;
  const removers = [];
  const add = (name, kind) => {
    const take = (event) => {
      if (event === latest) return;
      latest = event;
      if (kind === "down") pressed.add(event.pointerId);
      else if (kind !== "move") pressed.delete(event.pointerId);
      firstTime ??= event.timeStamp;
      const box = measure();
      const width = Math.max(1, box.width);
      const height = Math.max(1, box.height);
      samples.push({
        id: event.pointerId,
        type: event.pointerType || "mouse",
        kind,
        x: options.normalize ? (event.clientX - box.left) / width : event.clientX,
        y: options.normalize ? (event.clientY - box.top) / height : event.clientY,
        t: event.timeStamp - firstTime,
        ...event.pressure ? { pressure: event.pressure } : {}
      });
    };
    const onElement = take;
    const onPage = ((event) => {
      if (kind !== "down" && pressed.has(event.pointerId)) take(event);
    });
    root.addEventListener(name, onPage, true);
    element.addEventListener(name, onElement, true);
    removers.push(() => {
      root.removeEventListener(name, onPage, true);
      element.removeEventListener(name, onElement, true);
    });
  };
  add("pointerdown", "down");
  add("pointermove", "move");
  add("pointerup", "up");
  add("pointercancel", "cancel");
  return {
    stop() {
      for (const remove of removers) remove();
      const box = measure();
      return {
        $schema: "dhaakon-motion/gesture/2",
        coordinates: options.normalize ? "normalized" : "client",
        ...options.frameRate ? { frameRate: options.frameRate } : {},
        element: { width: box.width, height: box.height },
        samples: samples.slice()
      };
    }
  };
}
var inUnitSquare = (sample) => sample.x >= 0 && sample.x <= 1 && sample.y >= 0 && sample.y <= 1;
function coordinatesOf(recording) {
  const schema = recording.$schema;
  if (recording.$schema === "dhaakon-motion/gesture/2") {
    if (recording.coordinates !== "normalized" && recording.coordinates !== "client")
      throw new TypeError(
        `Gesture recording: "coordinates" must be 'normalized' or 'client', not ${JSON.stringify(recording.coordinates)}.`
      );
    return recording.coordinates;
  }
  if (schema !== "dhaakon-motion/gesture/1")
    throw new TypeError(`Gesture recording: unsupported $schema ${JSON.stringify(schema)}.`);
  if (!recording.element) return "client";
  const downs = recording.samples.filter((sample) => sample.kind === "down");
  const judged = downs.length ? downs : recording.samples;
  return judged.filter(inUnitSquare).length * 2 > judged.length ? "normalized" : "client";
}
function dispatchSample(sample, element, place) {
  const { x, y } = place(sample);
  const event = new PointerEvent(`pointer${sample.kind === "cancel" ? "cancel" : sample.kind}`, {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerId: sample.id,
    pointerType: sample.type,
    clientX: x,
    clientY: y,
    pressure: sample.pressure ?? 0,
    button: 0,
    buttons: sample.kind === "up" || sample.kind === "cancel" ? 0 : 1
  });
  Object.defineProperty(event, "timeStamp", { value: sample.t });
  element.dispatchEvent(event);
}
async function replay(recording, element, options = {}) {
  const speed = Math.max(1e-4, options.speed ?? 1);
  const from = options.from ?? -Infinity;
  const to = options.to ?? Infinity;
  const samples = recording.samples.filter((sample) => sample.t >= from && sample.t <= to);
  let previous = samples[0]?.t ?? 0;
  const normalized = coordinatesOf(recording) === "normalized";
  const box = normalized ? element.getBoundingClientRect() : void 0;
  const place = (sample) => box ? { x: box.left + sample.x * box.width, y: box.top + sample.y * box.height } : { x: sample.x, y: sample.y };
  for (const sample of samples) {
    const delay = (sample.t - previous) / speed;
    if (options.driver) options.driver.advance(delay);
    else if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    dispatchSample(sample, element, place);
    previous = sample.t;
  }
}
function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const u = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy))
  );
  return Math.hypot(point.x - (a.x + u * dx), point.y - (a.y + u * dy));
}
function rdp(points, tolerance) {
  if (points.length <= 2) return points;
  let max = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = distanceToSegment(points[i], points[0], points.at(-1));
    if (distance > max) {
      max = distance;
      index = i;
    }
  }
  if (max <= tolerance) return [points[0], points.at(-1)];
  const left = rdp(points.slice(0, index + 1), tolerance);
  const right = rdp(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}
function gestureToTrack(recording, options) {
  const pointerId = options.pointerId ?? recording.samples[0]?.id;
  const rate = (0, import_motion2.frameRate)(options.frameRate);
  const axis = options.axis ?? "x";
  const raw = recording.samples.filter((sample) => sample.id === pointerId && sample.kind !== "cancel").map(({ x, y, t }) => ({ x, y, t }));
  const simplified = rdp(raw, options.simplify ?? 0);
  const byFrame = /* @__PURE__ */ new Map();
  for (const point of simplified) byFrame.set((0, import_motion2.msToFrame)(point.t, rate), point);
  const keyframes = [...byFrame.entries()].sort(([a], [b]) => a - b).map(([frame, point]) => ({
    at: (0, import_motion2.frameToMs)(frame, rate),
    value: axis === "both" ? { x: point.x, y: point.y } : axis === "x" ? point.x : point.y
  }));
  if (!keyframes.length) keyframes.push({ at: 0, value: axis === "both" ? { x: 0, y: 0 } : 0 });
  return new import_motion2.Track({ frameRate: rate, keyframes, apply: () => {
  } });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  GestureArena,
  VelocityEstimator,
  cooperateWithScroll,
  createGestureArena,
  createPointerSession,
  drag,
  gestureToTrack,
  hover,
  hoverRecognizer,
  installDragKeyboard,
  longPressRecognizer,
  panRecognizer,
  pinchRecognizer,
  press,
  pressRecognizer,
  record,
  replay,
  rotateRecognizer,
  scrub,
  swipeRecognizer,
  tapRecognizer,
  transformGesture,
  wheelRecognizer
});
//# sourceMappingURL=gesture.cjs.map