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

// src/index.ts
var src_exports = {};
__export(src_exports, {
  CUE_SHEET_SCHEMA: () => CUE_SHEET_SCHEMA,
  DEFAULT_SHEET_LIMITS: () => DEFAULT_SHEET_LIMITS,
  Easing: () => Easing,
  FrameRates: () => FrameRates,
  FrameScheduler: () => FrameScheduler,
  InertiaItem: () => InertiaItem,
  Line: () => Line,
  MotionValue: () => MotionValue,
  OfflineTransport: () => OfflineTransport,
  SpringItem: () => SpringItem,
  Timeline: () => Timeline,
  Track: () => Track,
  Transport: () => Transport,
  Tween: () => Tween,
  activeDuration: () => activeDuration,
  addFrames: () => addFrames,
  animate: () => animate,
  applyScene: () => applyScene,
  assertRepeat: () => assertRepeat,
  assertTime: () => assertTime,
  captureScene: () => captureScene,
  clampWithRubberband: () => clampWithRubberband,
  createTrace: () => createTrace,
  cubicBezier: () => cubicBezier,
  defaultRenderContext: () => defaultRenderContext,
  drawOutput: () => drawOutput,
  formatTime: () => formatTime,
  formatTimecode: () => formatTimecode,
  frameRate: () => frameRate,
  frameToMs: () => frameToMs,
  frames: () => frames,
  framesToTimecode: () => framesToTimecode,
  interpolate: () => interpolate,
  lapIndex: () => lapIndex,
  loadSheet: () => loadSheet,
  migrateSheet: () => migrateSheet,
  mix: () => mix,
  msToFrame: () => msToFrame,
  msToTimecode: () => msToTimecode,
  parseTime: () => parseTime,
  parseTimecode: () => parseTimecode,
  projectFling: () => projectFling,
  readStyle: () => readStyle,
  registerEasing: () => registerEasing,
  renderFrames: () => renderFrames,
  resolveEasing: () => resolveEasing,
  rubberband: () => rubberband,
  sampleCycle: () => sampleCycle,
  saveSheet: () => saveSheet,
  sceneSheet: () => sceneSheet,
  sceneTransition: () => sceneTransition,
  scheduler: () => scheduler,
  serializeEasing: () => serializeEasing,
  signalOutput: () => signalOutput,
  snapTo: () => snapTo,
  snapToFrame: () => snapToFrame,
  spring: () => spring,
  springDuration: () => springDuration,
  stagger: () => stagger,
  steps: () => steps,
  stiffnessFor: () => stiffnessFor,
  styleFor: () => styleFor,
  styleTrack: () => styleTrack,
  timecodeToFrames: () => timecodeToFrames,
  timecodeToMs: () => timecodeToMs,
  totalDuration: () => totalDuration,
  track: () => track,
  validateSheet: () => validateSheet,
  writeStyle: () => writeStyle
});
module.exports = __toCommonJS(src_exports);

// src/easing.ts
var clamp = (n) => Math.min(1, Math.max(0, n));
var easingSource = /* @__PURE__ */ new WeakMap();
function finiteParameter(value, name) {
  if (!Number.isFinite(value)) throw new Error(`${name} must be a finite number`);
}
function cubicBezier(x1, y1, x2, y2) {
  for (const [name, value] of Object.entries({ x1, y1, x2, y2 }))
    finiteParameter(value, `cubicBezier ${name}`);
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1)
    throw new Error("cubicBezier x1 and x2 must be between 0 and 1");
  const sample = (a, b, t) => {
    const u = 1 - t;
    return 3 * a * (u * u) * t + 3 * b * u * (t * t) + t * t * t;
  };
  const fn = (progress) => {
    const x = clamp(progress);
    let low = 0;
    let high = 1;
    let t = x;
    for (let i = 0; i < 12; i += 1) {
      const estimate = sample(x1, x2, t);
      if (Math.abs(estimate - x) < 1e-4) break;
      if (estimate < x) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return sample(y1, y2, t);
  };
  easingSource.set(fn, ["cubicBezier", x1, y1, x2, y2]);
  return fn;
}
function spring(options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options))
    throw new Error("spring options must be an object");
  const { stiffness = 170, damping = 26, mass = 1 } = options;
  for (const [name, value] of Object.entries({ stiffness, damping, mass }))
    finiteParameter(value, `spring ${name}`);
  if (stiffness <= 0 || mass <= 0 || damping < 0)
    throw new Error("spring needs positive stiffness/mass and nonnegative damping");
  const omega = Math.sqrt(stiffness / mass);
  const ratio = damping / (2 * Math.sqrt(stiffness * mass));
  const duration = 1;
  const CRITICAL_BAND = 1e-7;
  const response = (t) => {
    if (ratio < 1 - CRITICAL_BAND) {
      const damped = omega * Math.sqrt(1 - ratio * ratio);
      return 1 - Math.exp(-ratio * omega * t) * (Math.cos(damped * t) + ratio * omega / damped * Math.sin(damped * t));
    }
    if (ratio > 1 + CRITICAL_BAND) {
      const root = Math.sqrt(ratio * ratio - 1);
      const slow = -omega / (ratio + root);
      const fast = -omega * (ratio + root);
      return 1 - (fast * Math.exp(slow * t) - slow * Math.exp(fast * t)) / (fast - slow);
    }
    return 1 - Math.exp(-omega * t) * (1 + omega * t);
  };
  const end = response(duration) || 1;
  const fn = (t) => response(clamp(t) * duration) / end;
  easingSource.set(fn, ["spring", { ...options }]);
  return fn;
}
function steps(count, position = "end") {
  finiteParameter(count, "steps count");
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`steps count must be a positive integer; got ${count}`);
  if (position !== "start" && position !== "end")
    throw new Error('steps position must be "start" or "end"');
  const fn = (t) => {
    const x = clamp(t);
    const step = position === "start" ? Math.ceil(x * count) : Math.floor(x * count);
    return Math.min(1, Math.max(0, step / count));
  };
  easingSource.set(fn, position === "start" ? ["steps", count, "start"] : ["steps", count]);
  return fn;
}
var Easing = {
  // Powers are written as multiplication chains, in this exact order, so every
  // runtime (JavaScript, compiled JavaScript, Rust/Wasm) produces the same bits.
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutQuad: (t) => t * (2 - t),
  easeInOutQuad: (t) => {
    if (t < 0.5) return 2 * t * t;
    const u = -2 * t + 2;
    return 1 - u * u / 2;
  },
  easeInCubic: (t) => t * t * t,
  easeOutCubic: (t) => {
    const u = 1 - t;
    return 1 - u * u * u;
  },
  easeInOutCubic: (t) => {
    if (t < 0.5) return 4 * t * t * t;
    const u = -2 * t + 2;
    return 1 - u * u * u / 2;
  },
  easeInQuart: (t) => t * t * t * t,
  easeOutQuart: (t) => {
    const u = 1 - t;
    return 1 - u * u * u * u;
  },
  easeInOutQuart: (t) => {
    if (t < 0.5) return 8 * t * t * t * t;
    const u = -2 * t + 2;
    return 1 - u * u * u * u / 2;
  },
  easeOutBack: (t) => {
    const u = t - 1;
    return 1 + 2.70158 * u * u * u + 1.70158 * u * u;
  },
  dhaakon: cubicBezier(0.16, 1, 0.3, 1)
};
var builtinNames = new Map(
  Object.entries(Easing).map(([name, fn]) => [fn, name])
);
var registry = /* @__PURE__ */ new Map();
function registerEasing(name, fn) {
  if (typeof fn !== "function") throw new Error("Registered easing must be a function");
  registry.set(name, fn);
  return fn;
}
function resolveEasing(easing) {
  if (easing == null || easing === "") return Easing.dhaakon;
  if (typeof easing === "function") return easing;
  if (typeof easing === "string") {
    if (Object.prototype.hasOwnProperty.call(Easing, easing)) return Easing[easing];
    const registered = registry.get(easing);
    if (registered) return registered;
    throw new Error(`Unknown easing: "${easing}"`);
  }
  if (!Array.isArray(easing)) throw new Error("Easing must be a name, function, or tuple");
  const [kind, ...args] = easing;
  if (kind === "cubicBezier" && args.length === 4)
    return cubicBezier(...args);
  if (kind === "spring" && args.length <= 1) return spring(args[0]);
  if (kind === "steps" && (args.length === 1 || args.length === 2))
    return steps(args[0], args[1]);
  throw new Error(`Unknown easing tuple: ${JSON.stringify(easing)}`);
}
function serializeEasing(input) {
  if (input == null) return void 0;
  if (typeof input !== "function") return input;
  const builtin = builtinNames.get(input);
  if (builtin) return builtin;
  for (const [name, fn] of registry)
    if (fn === input && !Object.prototype.hasOwnProperty.call(Easing, name)) return name;
  const source = easingSource.get(input);
  return source?.[0] === "spring" ? ["spring", { ...source[1] }] : source ? [...source] : void 0;
}

// src/interpolate.ts
var unit = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i;
var TEMPLATE_TOKEN = /(--[^\s,;:()]+)|(#[\da-f]+(?![\w-]))|((?:rgb|hsl)a?\()|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
var OPAQUE = /url\(|["']/i;
function hslToRgb(h, s, l) {
  const hue = (h % 360 + 360) % 360 / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255];
}
function parseColor(value) {
  const text = value.trim();
  const hex = text.match(/^#([\da-f]{3,8})$/i)?.[1];
  if (hex) {
    const expanded = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
    if (expanded.length === 6 || expanded.length === 8)
      return [
        parseInt(expanded.slice(0, 2), 16),
        parseInt(expanded.slice(2, 4), 16),
        parseInt(expanded.slice(4, 6), 16),
        expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1
      ];
  }
  const rgb = text.match(
    /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i
  );
  if (rgb)
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] == null ? 1 : Number(rgb[4])];
  const hsl = text.match(
    /^hsla?\(\s*(-?[\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)$/i
  );
  if (hsl) {
    const alpha = hsl[4] == null ? 1 : Number(hsl[4]) / (hsl[5] ? 100 : 1);
    return [
      ...hslToRgb(
        Number(hsl[1]),
        Math.min(1, Number(hsl[2]) / 100),
        Math.min(1, Number(hsl[3]) / 100)
      ),
      alpha
    ];
  }
  return null;
}
var mix = (from, to, progress) => from + (to - from) * progress;
var formatNumber = (value) => Number(value.toFixed(5));
function mixColors(from, to, progress) {
  const [r, g, b, a] = from.map((v, i) => mix(v, to[i], progress));
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number(a.toFixed(3))})`;
}
function parseTemplate(value) {
  const template = { text: [], tokens: [] };
  let textStart = 0;
  const token = (start, end, parsed) => {
    template.text.push(value.slice(textStart, start));
    template.tokens.push({ source: value.slice(start, end), value: parsed });
    textStart = end;
  };
  const pattern = TEMPLATE_TOKEN;
  for (let match = pattern.exec(value); match; match = pattern.exec(value)) {
    const [source, customName, hex, colorFunction] = match;
    if (customName) continue;
    if (!hex && !colorFunction) {
      token(match.index, pattern.lastIndex, Number(source));
      continue;
    }
    const end = hex ? pattern.lastIndex : value.indexOf(")", pattern.lastIndex) + 1;
    const color = end > 0 ? parseColor(value.slice(match.index, end)) : null;
    if (!color) continue;
    token(match.index, end, color);
    pattern.lastIndex = end;
  }
  template.text.push(value.slice(textStart));
  return template;
}
function interpolateTemplate(from, to, progress) {
  if (OPAQUE.test(from) || OPAQUE.test(to)) return null;
  const a = parseTemplate(from);
  const b = parseTemplate(to);
  if (!a.tokens.length || a.tokens.length !== b.tokens.length || a.text.some((part, index) => part !== b.text[index]) || a.tokens.some((token, index) => typeof token.value !== typeof b.tokens[index].value))
    return null;
  if (progress === 0) return from;
  if (progress === 1) return to;
  let output = a.text[0];
  a.tokens.forEach((token, index) => {
    const target = b.tokens[index];
    output += token.source === target.source ? token.source : typeof token.value === "number" ? formatNumber(mix(token.value, target.value, progress)) : mixColors(token.value, target.value, progress);
    output += a.text[index + 1];
  });
  return output;
}
function interpolate(from, to, progress) {
  if (typeof from === "number" && typeof to === "number") return mix(from, to, progress);
  if (typeof from === "string" && typeof to === "string") {
    const fromColor = parseColor(from);
    const toColor = parseColor(to);
    if (fromColor && toColor) return mixColors(fromColor, toColor, progress);
    const a = from.match(unit);
    const b = to.match(unit);
    if (a && b) {
      const shared = a[2] === b[2] ? a[2] : !a[2] && Number(a[1]) === 0 ? b[2] : !b[2] && Number(b[1]) === 0 ? a[2] : null;
      if (shared != null)
        return `${formatNumber(mix(Number(a[1]), Number(b[1]), progress))}${shared}`;
    } else if (!fromColor && !toColor) {
      const mixed = interpolateTemplate(from, to, progress);
      if (mixed != null) return mixed;
    }
    return progress < 1 ? from : to;
  }
  if (typeof from === "string" && typeof to === "number") {
    const a = from.match(unit);
    if (a) return `${formatNumber(mix(Number(a[1]), to, progress))}${a[2]}`;
  }
  if (typeof from === "number" && typeof to === "string") {
    const b = to.match(unit);
    if (b) return `${formatNumber(mix(from, Number(b[1]), progress))}${b[2]}`;
  }
  if (Array.isArray(from) && Array.isArray(to)) {
    const length = Math.max(from.length, to.length);
    const output = new Array(length);
    for (let index = 0; index < length; index += 1) {
      const a = from[index];
      const b = to[index];
      output[index] = a === void 0 ? b : b === void 0 ? a : interpolate(a, b, progress);
    }
    return output;
  }
  if (from && to && typeof from === "object" && typeof to === "object" && !Array.isArray(from) && !Array.isArray(to)) {
    const output = {};
    for (const key of /* @__PURE__ */ new Set([...Object.keys(from), ...Object.keys(to)])) {
      if (key === "__proto__") continue;
      const a = from[key];
      const b = to[key];
      output[key] = a == null ? b : b == null ? a : interpolate(a, b, progress);
    }
    return output;
  }
  return progress < 1 ? from : to;
}

// src/scheduler.ts
var now = () => globalThis.performance?.now?.() ?? Date.now();
var driver = {
  request: typeof globalThis.requestAnimationFrame === "function" ? (callback) => globalThis.requestAnimationFrame(callback) : (callback) => globalThis.setTimeout(() => callback(now()), 16),
  cancel: typeof globalThis.cancelAnimationFrame === "function" ? (id) => globalThis.cancelAnimationFrame(id) : (id) => globalThis.clearTimeout(id),
  now
};
var FrameScheduler = class {
  constructor(driver2 = globalThisDriver) {
    this.driver = driver2;
  }
  tasks = /* @__PURE__ */ new Set();
  frame = null;
  lagThreshold = 0;
  lagFrame = 0;
  lagOffset = 0;
  /** The time the latest frame was given; `null` while nothing is running. */
  lastTime = null;
  /** The latest time `now()` has given out. */
  lastNow = -Infinity;
  /** `now()` has met a stall that the next frame has yet to absorb. */
  stalled = false;
  /** Failed tasks remain registered for the next frame; remove one here to opt out of retries. */
  onError = (error) => {
    console.error(error);
  };
  get size() {
    return this.tasks.size;
  }
  /**
   * Scheduler time: the driver's clock, minus any stall that lag smoothing has absorbed.
   * During a stall it already reads what the next frame will be given, so an animation
   * started at the end of a long task begins on that frame.
   */
  now() {
    let time = this.driver.now() - this.lagOffset;
    if (this.lastTime != null && this.isStall(time - this.lastTime)) {
      this.stalled = true;
      time = this.resumeTime(this.lastTime);
    }
    this.lastNow = Math.max(this.lastNow, time);
    return time;
  }
  /**
   * When more than `threshold` ms pass between two frames (a hidden tab, a long
   * task, a debugger pause), continue as if only `frame` ms had: animations pick
   * up where they were instead of jumping, and a playing transport does not replay
   * every cue it would have crossed in the gap. `0` turns it off. The shared
   * `scheduler` defaults to `(500, 33)`; a scheduler you construct defaults to off.
   * A transport on its own `clock` follows that clock and is not affected.
   */
  lagSmoothing(threshold, frame = 33) {
    if (!(threshold >= 0) || !(frame >= 0))
      throw new RangeError("lagSmoothing threshold and frame must be non-negative numbers");
    this.lagThreshold = threshold;
    this.lagFrame = Math.min(frame, threshold || frame);
    return this;
  }
  /** The current `[threshold, frame]` lag-smoothing setting; `[0, 0]` when off. */
  get lag() {
    return [this.lagThreshold, this.lagThreshold ? this.lagFrame : 0];
  }
  add(task) {
    this.tasks.add(task);
    this.wake();
    return () => this.delete(task);
  }
  delete(task) {
    this.tasks.delete(task);
    if (!this.tasks.size && this.frame != null) {
      this.driver.cancel(this.frame);
      this.frame = null;
      this.lastTime = null;
    }
  }
  flush(time = this.now()) {
    for (const task of [...this.tasks]) {
      if (!this.tasks.has(task)) continue;
      try {
        if (task(time) === false) this.tasks.delete(task);
      } catch (error) {
        try {
          this.onError(error, task);
        } catch (reportError) {
          try {
            console.error(reportError);
          } catch {
          }
        }
      }
    }
  }
  clear() {
    this.tasks.clear();
    if (this.frame != null) this.driver.cancel(this.frame);
    this.frame = null;
    this.lastTime = null;
  }
  /** Swap the underlying time/frame source (used by tests). Cancels any pending frame and re-wakes on the new driver if tasks are active. */
  setDriver(driver2) {
    if (this.frame != null) this.driver.cancel(this.frame);
    this.frame = null;
    this.driver = driver2;
    this.lagOffset = 0;
    this.lastTime = null;
    this.lastNow = -Infinity;
    if (this.tasks.size) this.wake();
  }
  wake() {
    if (this.frame == null) this.frame = this.driver.request(this.tick);
  }
  isStall(gap) {
    return this.lagThreshold > 0 && (this.stalled || gap > this.lagThreshold);
  }
  /** Where time carries on after a stall: one smoothed frame on, and never before a time already given out. */
  resumeTime(lastTime) {
    return Math.max(lastTime + this.lagFrame, this.lastNow);
  }
  tick = (time) => {
    this.frame = null;
    let now2 = time - this.lagOffset;
    if (this.lastTime == null) {
      now2 = Math.max(now2, this.lastNow);
    } else if (this.isStall(now2 - this.lastTime)) {
      now2 = this.resumeTime(this.lastTime);
      this.lagOffset = time - now2;
    } else {
      now2 = Math.max(now2, this.lastTime);
    }
    this.stalled = false;
    this.lastTime = now2;
    try {
      this.flush(now2);
    } finally {
      if (this.tasks.size) this.wake();
      else this.lastTime = null;
    }
  };
};
var globalThisDriver = driver;
var scheduler = new FrameScheduler(globalThisDriver).lagSmoothing(500, 33);

// src/cycle.ts
function activeDuration(spec) {
  if (spec.repeat === Infinity) return Infinity;
  return spec.duration * (spec.repeat + 1) + spec.repeatDelay * spec.repeat;
}
function totalDuration(spec) {
  return spec.delay + activeDuration(spec);
}
var LAP_EPSILON = 1e-9;
function lapIndex(active, cycleDuration) {
  const quotient = active / cycleDuration;
  const nearest = Math.round(quotient);
  return Math.abs(quotient - nearest) <= LAP_EPSILON * Math.max(1, nearest) ? nearest : Math.floor(quotient);
}
function assertRepeat(repeat, owner) {
  if (repeat !== Infinity && (!Number.isInteger(repeat) || repeat < 0))
    throw new RangeError(
      `${owner} repeat must be a non-negative integer or Infinity; got ${repeat}`
    );
}
function assertTime(value, owner, allowInfinity = false) {
  if (Number.isNaN(value) || value < 0 || !allowInfinity && value === Infinity)
    throw new RangeError(
      `${owner} must be a ${allowInfinity ? "" : "finite "}non-negative time; got ${value}`
    );
}
function sampleCycle(spec, milliseconds) {
  const active = Math.max(0, milliseconds - spec.delay);
  if (spec.duration === Infinity) return { iteration: 0, cycleTime: active, progress: 0, active };
  const cycleDuration = spec.duration + spec.repeatDelay;
  const waiting = milliseconds < spec.delay;
  const iteration = spec.duration === 0 ? waiting || spec.repeat === Infinity ? 0 : spec.repeat : Math.min(spec.repeat, lapIndex(active, cycleDuration));
  const cycleTime = spec.duration === 0 ? 0 : Math.min(spec.duration, Math.max(0, active - iteration * cycleDuration));
  let raw = spec.duration === 0 ? waiting ? 0 : 1 : cycleTime / spec.duration;
  const alternating = spec.direction === "alternate" || spec.direction === "alternate-reverse";
  const startsReverse = spec.direction === "reverse" || spec.direction === "alternate-reverse";
  if (startsReverse !== (alternating && iteration % 2 === 1) !== spec.reversed) raw = 1 - raw;
  const progress = Math.max(0, Math.min(1, raw));
  return { iteration, cycleTime, progress, active };
}

// src/timecode.ts
function dropCount(fpsRounded) {
  return fpsRounded / 15;
}
var TC_RE = /^(\d{1,2}):(\d{2}):(\d{2})([:;])(\d+)$/;
function parseTimecode(text, rate) {
  const match = text.trim().match(TC_RE);
  if (!match) throw new Error(`Invalid timecode: "${text}"`);
  const [, h, m, s, sep, f] = match;
  const dropFrame = sep === ";";
  if (dropFrame && !rate.dropFrame) {
    throw new Error(
      `Timecode "${text}" uses ';' (drop-frame) but the frame rate ${rate.label} is not drop-frame`
    );
  }
  const hours = Number(h);
  const minutes = Number(m);
  const seconds = Number(s);
  const frames2 = Number(f);
  const fpsRounded = Math.round(rate.fps);
  if (hours > 23)
    throw new Error(`Invalid timecode "${text}": hours must be 0-23 (timecode wraps at 24 hours)`);
  if (minutes > 59 || seconds > 59)
    throw new Error(`Invalid timecode "${text}": minutes and seconds must be 0-59`);
  if (frames2 >= fpsRounded)
    throw new Error(
      `Invalid timecode "${text}": frames must be 0-${fpsRounded - 1} at ${rate.label}`
    );
  if (rate.dropFrame) {
    const df = dropCount(fpsRounded);
    const isDroppedInstant = minutes % 10 !== 0 && seconds === 0 && frames2 < df;
    if (isDroppedInstant) {
      throw new Error(
        `Invalid drop-frame timecode "${text}": frame ${frames2} is dropped at the start of minute ${minutes}`
      );
    }
  }
  return { hours, minutes, seconds, frames: frames2, dropFrame };
}
function timecodeToFrames(tc, rate) {
  const fpsRounded = Math.round(rate.fps);
  const totalMinutes = 60 * tc.hours + tc.minutes;
  let frame = fpsRounded * 3600 * tc.hours + fpsRounded * 60 * tc.minutes + fpsRounded * tc.seconds + tc.frames;
  if (rate.dropFrame) {
    frame -= dropCount(fpsRounded) * (totalMinutes - Math.floor(totalMinutes / 10));
  }
  return frame;
}
function framesToTimecode(frame, rate) {
  const fpsRounded = Math.round(rate.fps);
  if (!rate.dropFrame) {
    const perDay = fpsRounded * 3600 * 24;
    const wrapped = (frame % perDay + perDay) % perDay;
    const framesPart2 = wrapped % fpsRounded;
    const totalSeconds2 = Math.floor(wrapped / fpsRounded);
    const secondsPart2 = totalSeconds2 % 60;
    const totalMinutes2 = Math.floor(totalSeconds2 / 60);
    const minutesPart2 = totalMinutes2 % 60;
    const hoursPart2 = Math.floor(totalMinutes2 / 60);
    return {
      hours: hoursPart2,
      minutes: minutesPart2,
      seconds: secondsPart2,
      frames: framesPart2,
      dropFrame: false
    };
  }
  const df = dropCount(fpsRounded);
  const framesPer10Minutes = Math.round(rate.fps * 60 * 10);
  const framesPer24Hours = framesPer10Minutes * 6 * 24;
  const framesPerMinute = fpsRounded * 60 - df;
  let f = (frame % framesPer24Hours + framesPer24Hours) % framesPer24Hours;
  const tenMinuteBlocks = Math.floor(f / framesPer10Minutes);
  const remainder = f % framesPer10Minutes;
  f += remainder > df ? df * 9 * tenMinuteBlocks + df * Math.floor((remainder - df) / framesPerMinute) : df * 9 * tenMinuteBlocks;
  const framesPart = f % fpsRounded;
  const totalSeconds = Math.floor(f / fpsRounded);
  const secondsPart = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutesPart = totalMinutes % 60;
  const hoursPart = Math.floor(totalMinutes / 60);
  return {
    hours: hoursPart,
    minutes: minutesPart,
    seconds: secondsPart,
    frames: framesPart,
    dropFrame: true
  };
}
function pad(n, width = 2) {
  return String(Math.trunc(n)).padStart(width, "0");
}
function formatTimecode(tc) {
  return `${pad(tc.hours)}:${pad(tc.minutes)}:${pad(tc.seconds)}${tc.dropFrame ? ";" : ":"}${pad(tc.frames)}`;
}
function msToTimecode(ms, rate) {
  return framesToTimecode(msToFrame(ms, rate), rate);
}
function timecodeToMs(input, rate) {
  const tc = typeof input === "string" ? parseTimecode(input, rate) : input;
  return frameToMs(timecodeToFrames(tc, rate), rate);
}
function addFrames(tc, frames2, rate) {
  return framesToTimecode(timecodeToFrames(tc, rate) + frames2, rate);
}

// src/time.ts
var gcd = (a, b) => b === 0 ? a : gcd(b, a % b);
function trimFps(fps) {
  return String(Math.round(fps * 1e3) / 1e3);
}
function buildFrameRate(num, den, dropFrame) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) {
    throw new Error(`Invalid frame rate: ${num}/${den}`);
  }
  if (!Number.isInteger(num) || !Number.isInteger(den))
    return frameRateFromNumber(num / den, dropFrame);
  const divisor = gcd(Math.round(num), Math.round(den)) || 1;
  const n = Math.round(num) / divisor;
  const d = Math.round(den) / divisor;
  if (dropFrame && !(n === 3e4 && d === 1001 || n === 6e4 && d === 1001)) {
    throw new Error(
      `Drop-frame timecode is only valid at 29.97 or 59.94 fps, got ${n}/${d} (${trimFps(n / d)} fps)`
    );
  }
  const fps = n / d;
  return { num: n, den: d, dropFrame, fps, label: dropFrame ? `${trimFps(fps)}df` : trimFps(fps) };
}
var NTSC_TABLE = [
  { fps: 24e3 / 1001, num: 24e3, den: 1001 },
  { fps: 3e4 / 1001, num: 3e4, den: 1001 },
  { fps: 48e3 / 1001, num: 48e3, den: 1001 },
  { fps: 6e4 / 1001, num: 6e4, den: 1001 },
  { fps: 12e4 / 1001, num: 12e4, den: 1001 }
];
var NTSC_TOLERANCE = 0.01;
function frameRateFromNumber(numeric, dropFrame) {
  if (!Number.isFinite(numeric) || numeric <= 0) throw new Error(`Invalid frame rate: ${numeric}`);
  const ntsc = NTSC_TABLE.find((entry) => Math.abs(entry.fps - numeric) < NTSC_TOLERANCE);
  if (ntsc) return buildFrameRate(ntsc.num, ntsc.den, dropFrame);
  if (Number.isInteger(numeric)) return buildFrameRate(numeric, 1, dropFrame);
  return buildFrameRate(Math.round(numeric * 1e3), 1e3, dropFrame);
}
function frameRateFromString(text) {
  const trimmed = text.trim();
  const dropFrame = /df$/i.test(trimmed);
  const numeric = Number(trimmed.replace(/df$/i, ""));
  return frameRateFromNumber(numeric, dropFrame);
}
var FrameRates = {
  "23.976": buildFrameRate(24e3, 1001, false),
  "24": buildFrameRate(24, 1, false),
  "25": buildFrameRate(25, 1, false),
  "29.97": buildFrameRate(3e4, 1001, false),
  "29.97df": buildFrameRate(3e4, 1001, true),
  "30": buildFrameRate(30, 1, false),
  "50": buildFrameRate(50, 1, false),
  "59.94": buildFrameRate(6e4, 1001, false),
  "59.94df": buildFrameRate(6e4, 1001, true),
  "60": buildFrameRate(60, 1, false)
};
function frameRate(input) {
  if (typeof input === "number") return frameRateFromNumber(input, false);
  if (typeof input === "string") return frameRateFromString(input);
  if (input && typeof input === "object" && "num" in input) {
    return buildFrameRate(input.num, input.den ?? 1, Boolean(input.dropFrame));
  }
  throw new Error(`Invalid frame rate: ${JSON.stringify(input)}`);
}
var FRAME_EPSILON = 1e-6;
function frameToMs(frame, rate) {
  return frame * 1e3 * rate.den / rate.num;
}
function msToFrame(ms, rate) {
  return Math.floor(ms * rate.num / (1e3 * rate.den) + FRAME_EPSILON);
}
function snapToFrame(ms, rate) {
  return frameToMs(msToFrame(ms, rate), rate);
}
var FRAMES_RE = /^(-?\d+(?:\.\d+)?)f$/i;
var SECONDS_RE = /^(-?\d+(?:\.\d+)?)s$/i;
var MS_RE = /^(-?\d+(?:\.\d+)?)ms$/i;
var TIMECODE_RE = /^\d{1,2}:\d{2}:\d{2}[:;]\d+$/;
function parseTime(input, rate) {
  if (typeof input === "number") return input;
  const text = input.trim();
  const framesMatch = text.match(FRAMES_RE);
  if (framesMatch) {
    if (rate == null)
      throw new Error(`parseTime: "${input}" is a frame value and needs a frameRate`);
    return frameToMs(Number(framesMatch[1]), frameRate(rate));
  }
  const secondsMatch = text.match(SECONDS_RE);
  if (secondsMatch) return Number(secondsMatch[1]) * 1e3;
  const msMatch = text.match(MS_RE);
  if (msMatch) return Number(msMatch[1]);
  if (TIMECODE_RE.test(text)) {
    if (rate == null) throw new Error(`parseTime: "${input}" is a timecode and needs a frameRate`);
    return timecodeToMs(text, frameRate(rate));
  }
  const plain = Number(text);
  if (text !== "" && Number.isFinite(plain)) return plain;
  throw new Error(`parseTime: unrecognized time value "${input}"`);
}
function formatTime(ms, rate, style = "ms") {
  if (style === "ms") return `${Math.round(ms)}ms`;
  if (style === "seconds") return `${(ms / 1e3).toFixed(3)}s`;
  if (rate == null) throw new Error(`formatTime: style "${style}" needs a frameRate`);
  const resolved = frameRate(rate);
  if (style === "frames") return `${msToFrame(ms, resolved)}f`;
  return formatTimecode(msToTimecode(ms, resolved));
}

// src/validate.ts
var DIRECTIONS = ["normal", "reverse", "alternate", "alternate-reverse"];
var FILL_MODES = ["none", "forwards", "backwards", "both"];
function assertDirection(direction, owner, allowed = DIRECTIONS) {
  if (!allowed.includes(direction))
    throw new Error(
      `${owner} direction must be one of ${allowed.join(", ")}; got ${String(direction)}`
    );
}
function assertFill(fill, owner) {
  if (!FILL_MODES.includes(fill))
    throw new Error(`${owner} fill must be one of ${FILL_MODES.join(", ")}; got ${String(fill)}`);
}
function rejectOptions(options, owner, replacements) {
  for (const [key, message] of Object.entries(replacements))
    if (options[key] !== void 0)
      throw new Error(`${owner} option "${key}" ${message}.`);
}

// src/track.ts
var Track = class {
  kind = "track";
  name;
  fill;
  /** The value most recently sampled; the first keyframe's value until then. */
  value;
  resolvedKeyframes = [];
  authoredKeyframes;
  segments = [];
  apply;
  repeat;
  repeatDelay;
  repeatDelayInput;
  delay = 0;
  delayInput;
  direction;
  explicitRateInput;
  inheritedRateInput;
  defaultEasing;
  constructor(options) {
    rejectOptions(options, "Track", {
      yoyo: "does not exist; use direction: 'alternate'",
      ease: "does not exist; use easing"
    });
    if (!options.apply && !options.target)
      throw new Error("Track needs either `apply` or `target`.");
    this.name = options.name;
    this.apply = options.apply ?? ((value) => options.target.set(value));
    this.repeat = options.repeat ?? 0;
    assertRepeat(this.repeat, "Track");
    this.repeatDelayInput = options.repeatDelay ?? 0;
    this.repeatDelay = 0;
    this.delayInput = options.delay ?? 0;
    this.fill = options.fill ?? "both";
    assertFill(this.fill, "Track");
    this.direction = options.direction ?? "normal";
    assertDirection(this.direction, "Track");
    this.explicitRateInput = options.frameRate;
    this.defaultEasing = options.easing;
    this.authoredKeyframes = options.keyframes.map((key) => ({ ...key }));
    if (!options.keyframes.length) throw new Error("Track needs at least one keyframe.");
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
        ...index ? { easing: serializeEasing(this.segments[index - 1].ease) } : {}
      })),
      ...this.delay ? { delay: this.delay } : {},
      repeat: this.repeat,
      repeatDelay: this.repeatDelay,
      direction: this.direction
    };
  }
  get frameRate() {
    const authored = [
      ...this.authoredKeyframes.map((keyframe) => keyframe.at),
      this.repeatDelayInput,
      this.delayInput
    ];
    const provisional = authored.some((input) => typeof input === "string" && input.includes(";")) ? "29.97df" : 60;
    return frameRate(this.explicitRateInput ?? this.inheritedRateInput ?? provisional);
  }
  bindFrameRate(rate) {
    this.inheritedRateInput = rate;
    this.resolveTiming();
  }
  resolveTiming() {
    const rate = this.frameRate;
    const resolved = this.authoredKeyframes.map((key) => ({ at: parseTime(key.at, rate), value: key.value, easing: key.easing })).sort((a, b) => a.at - b.at);
    for (const key of resolved) assertTime(key.at, "Track keyframe time");
    this.resolvedKeyframes = resolved.map(({ at, value }) => ({ at, value }));
    this.repeatDelay = parseTime(this.repeatDelayInput, rate);
    this.delay = parseTime(this.delayInput, rate);
    assertTime(this.repeatDelay, "Track repeatDelay");
    assertTime(this.delay, "Track delay");
    this.segments = [];
    for (let i = 1; i < resolved.length; i += 1) {
      this.segments.push({
        from: resolved[i - 1].at,
        to: resolved[i].at,
        ease: resolveEasing(resolved[i].easing ?? this.defaultEasing)
      });
    }
  }
  /** Content length: the last keyframe's time. */
  get duration() {
    return this.keyframes.at(-1)?.at ?? 0;
  }
  get totalDuration() {
    return totalDuration({
      duration: this.duration,
      delay: this.delay,
      repeat: this.repeat,
      repeatDelay: this.repeatDelay
    });
  }
  /** Pure: the interpolated value at a content-local time, without writing it anywhere. */
  valueAt(ms) {
    const first = this.keyframes[0];
    const last = this.keyframes.at(-1);
    if (this.keyframes.length === 1 || ms <= first.at) return first.value;
    if (ms >= last.at) return last.value;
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
  sampleAt(localMs, ctx) {
    const spec = {
      duration: this.duration,
      delay: this.delay,
      repeat: this.repeat,
      repeatDelay: this.repeatDelay,
      direction: this.direction,
      reversed: false
    };
    const { progress, cycleTime } = sampleCycle(spec, localMs);
    this.value = this.valueAt(
      Number.isFinite(this.duration) ? progress * this.duration : cycleTime
    );
    this.apply(this.value, ctx);
  }
};
function track(target, keyframes, options = {}) {
  return target instanceof MotionValue ? new Track({ ...options, keyframes, target }) : new Track({ ...options, keyframes, apply: target });
}

// src/physics.ts
function springMotion(options) {
  const mass = Math.max(1e-4, options.mass ?? 1);
  const duration = options.duration == null ? void 0 : Math.max(1, parseTime(options.duration, frameRate(options.frameRate ?? 60)));
  const stiffness = duration == null ? Math.max(1e-4, options.stiffness ?? 170) : stiffnessFor(duration, options.bounce, mass);
  const damping = options.damping ?? (duration == null ? 26 : 2 * dampingRatio(options.bounce) * Math.sqrt(stiffness * mass));
  return {
    omega0: Math.sqrt(stiffness / mass),
    alpha: Math.max(0, damping) / (2 * mass),
    duration: options.damping == null ? duration : void 0
  };
}
function scalarSpring(from, to, velocityMs, milliseconds, { omega0, alpha }) {
  const t = Math.max(0, milliseconds) / 1e3;
  const v0 = velocityMs * 1e3;
  const y0 = from - to;
  let y;
  let velocity;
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
  return { value: to + y, velocity: velocity / 1e3 };
}
function numericVelocity(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function mapSpring(from, to, velocity, time, motion) {
  if (typeof from === "number" && typeof to === "number")
    return scalarSpring(from, to, numericVelocity(velocity), time, motion);
  if (Array.isArray(from) && Array.isArray(to)) {
    const states = from.map(
      (item, index) => mapSpring(
        item,
        to[index] ?? item,
        Array.isArray(velocity) ? velocity[index] : 0,
        time,
        motion
      )
    );
    return {
      value: states.map((state) => state.value),
      velocity: states.map((state) => state.velocity)
    };
  }
  if (from && to && typeof from === "object" && typeof to === "object") {
    const values = {};
    const velocities = {};
    const v = velocity && typeof velocity === "object" ? velocity : {};
    for (const key of /* @__PURE__ */ new Set([...Object.keys(from), ...Object.keys(to)])) {
      const a = from[key];
      const b = to[key];
      if (a == null || b == null) {
        values[key] = b ?? a;
        velocities[key] = 0;
        continue;
      }
      const state = mapSpring(a, b, v[key], time, motion);
      values[key] = state.value;
      velocities[key] = state.velocity;
    }
    return { value: values, velocity: velocities };
  }
  return { value: time <= 0 ? from : to, velocity: 0 };
}
var PhysicsItem = class {
  constructor(apply, scheduler_) {
    this.apply = apply;
    this.frameLoop = scheduler_ ?? scheduler;
    this.finished = this.newFinishedPromise();
  }
  name;
  fill = "both";
  frameLoop;
  startedAt = 0;
  removeFrame;
  resolveFinished;
  /**
   * Resolves with this item whenever a run ends: it came to rest or was cancelled.
   * Read `state` to tell which. Playing again after a run has ended replaces this promise.
   */
  finished;
  elapsed = 0;
  isAnimating = false;
  state = "idle";
  runPending = false;
  runSettled = false;
  autoplayPending = false;
  /** Start on the next microtask unless `play()`, `pause()` or `cancel()` gets there first. */
  autoplay() {
    this.autoplayPending = true;
    queueMicrotask(() => {
      if (this.autoplayPending) this.play();
    });
  }
  play() {
    this.autoplayPending = false;
    if (this.isAnimating) return this;
    if (this.state === "finished" || this.state === "cancelled") this.elapsed = 0;
    if (this.runSettled) {
      this.finished = this.newFinishedPromise();
      this.runSettled = false;
    }
    this.runPending = true;
    this.isAnimating = true;
    this.state = "running";
    this.startedAt = this.frameLoop.now() - this.elapsed;
    this.removeFrame = this.frameLoop.add(this.advance);
    return this;
  }
  pause() {
    this.autoplayPending = false;
    this.removeFrame?.();
    if (this.isAnimating) this.state = "paused";
    this.isAnimating = false;
    return this;
  }
  /** Halt where it is. Settles `finished` if a run was in progress, and stops a pending autoplay from starting. */
  cancel() {
    this.autoplayPending = false;
    this.removeFrame?.();
    this.isAnimating = false;
    this.state = "cancelled";
    this.settleRun();
    return this;
  }
  seekTime(milliseconds) {
    this.elapsed = Math.max(0, Math.min(this.totalDuration, milliseconds));
    this.sampleAt(this.elapsed);
    if (this.isAnimating) this.startedAt = this.frameLoop.now() - this.elapsed;
    return this;
  }
  advance = (time) => {
    this.elapsed = Math.min(this.totalDuration, Math.max(0, time - this.startedAt));
    try {
      this.sampleAt(this.elapsed);
    } finally {
      if (this.isAnimating && this.elapsed >= this.totalDuration) {
        this.removeFrame?.();
        this.isAnimating = false;
        this.state = "finished";
        this.settleRun();
      }
    }
  };
  settleRun() {
    if (!this.runPending) return;
    this.runPending = false;
    this.runSettled = true;
    this.resolveFinished(this);
  }
  newFinishedPromise() {
    return new Promise((resolve) => {
      this.resolveFinished = resolve;
    });
  }
};
var SpringItem = class extends PhysicsItem {
  kind = "spring";
  from;
  to;
  initialVelocity;
  options;
  totalDuration;
  value;
  velocity;
  motion;
  constructor(options) {
    super(options.onUpdate, options.scheduler);
    this.name = options.name;
    this.from = options.from;
    this.to = options.to;
    this.initialVelocity = options.velocity ?? 0;
    this.options = options;
    this.value = this.from;
    this.velocity = this.initialVelocity;
    this.motion = springMotion(options);
    this.totalDuration = springDuration({
      ...options,
      from: this.from,
      to: this.to,
      velocity: this.initialVelocity
    });
    if (options.fill !== void 0) assertFill(options.fill, "Physics item");
    if (options.fill) this.fill = options.fill;
    if (options.autoplay) this.autoplay();
  }
  sampleAt(milliseconds) {
    const time = Math.max(0, Math.min(this.totalDuration, milliseconds));
    if (time >= this.totalDuration) {
      this.value = this.to;
      this.velocity = 0;
    } else {
      const state = mapSpring(this.from, this.to, this.initialVelocity, time, this.motion);
      this.value = state.value;
      this.velocity = state.velocity;
    }
    this.apply?.(this.value, this.velocity, time);
    return this.value;
  }
};
var InertiaItem = class extends PhysicsItem {
  kind = "inertia";
  from;
  initialVelocity;
  options;
  totalDuration;
  target;
  value;
  velocity;
  boundary;
  crossingTime = 0;
  settle;
  retargetedVelocity;
  decayTime = 0;
  hasTail = false;
  constructor(options) {
    super(options.onUpdate, options.scheduler);
    if (typeof options.from !== "number")
      throw new TypeError(
        "InertiaItem animates a single number; give each axis of a vector its own item."
      );
    this.name = options.name;
    this.from = options.from;
    this.initialVelocity = options.velocity ?? 0;
    this.options = options;
    this.value = this.from;
    this.velocity = this.initialVelocity;
    const tau = Math.max(1, options.timeConstant ?? 325);
    const power = options.power ?? 0.8;
    if (typeof this.from === "number") {
      const projected = projectFling(this.from, numericVelocity(this.initialVelocity) * power, tau);
      const modified = options.modifyTarget?.(projected) ?? projected;
      if (!Number.isFinite(modified)) throw new Error("Inertia target must be a finite number");
      if (modified !== projected) this.retargetedVelocity = (modified - this.from) / tau;
      this.target = modified;
      const bound = modified < (options.min ?? -Infinity) ? options.min : modified > (options.max ?? Infinity) ? options.max : void 0;
      if (bound != null) {
        this.boundary = bound;
        this.target = bound;
        const effectiveVelocity = this.retargetedVelocity ?? numericVelocity(this.initialVelocity) * power;
        const distance = bound - this.from;
        const full = effectiveVelocity * tau;
        const ratio = full === 0 ? 1 : Math.max(0, Math.min(0.999999, distance / full));
        this.crossingTime = Math.max(0, -tau * Math.log(1 - ratio));
        const crossingVelocity = effectiveVelocity * Math.exp(-this.crossingTime / tau);
        if (options.bounce !== false)
          this.settle = new SpringItem({
            from: bound,
            to: bound,
            velocity: crossingVelocity,
            ...typeof options.bounce === "object" ? options.bounce : {},
            scheduler: options.scheduler
          });
      }
    } else this.target = this.from;
    const rest = Math.max(1e-5, options.restDelta ?? 0.01);
    const v = Math.abs(this.retargetedVelocity ?? numericVelocity(this.initialVelocity) * power);
    this.decayTime = v <= rest ? 0 : Math.max(0, tau * Math.log(v / rest));
    this.hasTail = this.boundary === void 0 && v > 0;
    this.totalDuration = this.settle ? this.crossingTime + this.settle.totalDuration : this.boundary !== void 0 ? this.crossingTime : this.decayTime + (this.hasTail ? 2 * tau : 0);
    if (options.fill !== void 0) assertFill(options.fill, "Physics item");
    if (options.fill) this.fill = options.fill;
    if (options.autoplay) this.autoplay();
  }
  sampleAt(milliseconds) {
    const time = Math.max(0, Math.min(this.totalDuration, milliseconds));
    if (typeof this.from !== "number") {
      this.apply?.(this.value, this.velocity, time);
      return this.value;
    }
    if (time >= this.totalDuration) {
      this.value = this.target;
      this.velocity = 0;
    } else if (this.settle && this.boundary != null && time >= this.crossingTime) {
      this.value = this.settle.sampleAt(time - this.crossingTime);
      this.velocity = this.settle.velocity;
    } else {
      const tau = Math.max(1, this.options.timeConstant ?? 325);
      const v0 = this.retargetedVelocity ?? numericVelocity(this.initialVelocity) * (this.options.power ?? 0.8);
      if (this.hasTail && time >= this.decayTime) {
        const remaining = 1 - (time - this.decayTime) / (2 * tau);
        const tailVelocity = v0 * Math.exp(-this.decayTime / tau);
        this.value = this.target - tailVelocity * tau * remaining * remaining;
        this.velocity = tailVelocity * remaining;
      } else {
        this.value = this.from + v0 * tau * (1 - Math.exp(-time / tau));
        this.velocity = v0 * Math.exp(-time / tau);
      }
    }
    this.apply?.(this.value, this.velocity, time);
    return this.value;
  }
};
function springChannels(from, to, velocity, options, omega0) {
  if (typeof from === "number" && typeof to === "number") {
    const v0 = numericVelocity(velocity);
    const travel = Math.max(Math.abs(to - from), Math.abs(v0) * 1e3 / omega0);
    const noise = Math.max(Math.abs(from), Math.abs(to)) * 1e-9;
    const rest = Math.max(noise, Math.min(0.01, travel * 1e-4));
    return [
      {
        from,
        to,
        velocity: v0,
        restDelta: options.restDelta ?? rest,
        restSpeed: options.restSpeed ?? rest
      }
    ];
  }
  if (!from || !to || typeof from !== "object" || typeof to !== "object") return [];
  const at = (value, key) => value && typeof value === "object" ? value[key] : void 0;
  return Object.keys(from).flatMap((key) => {
    const a = at(from, key);
    const b = at(to, key);
    return a == null || b == null ? [] : springChannels(a, b, at(velocity, key), options, omega0);
  });
}
function springDuration(options = {}) {
  const motion = springMotion(options);
  if (motion.duration !== void 0) return motion.duration;
  const channels = springChannels(
    options.from ?? 0,
    options.to ?? 1,
    options.velocity ?? 0,
    options,
    motion.omega0
  );
  const atRest = (time) => channels.every((channel) => {
    const state = scalarSpring(channel.from, channel.to, channel.velocity, time, motion);
    return Math.abs(state.value - channel.to) <= channel.restDelta && Math.abs(state.velocity) <= channel.restSpeed;
  });
  const step = 4;
  const longest = 2e4;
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
var dampingRatio = (bounce = 0) => 1 - Math.max(0, Math.min(1, bounce)) * 0.82;
function stiffnessFor(duration, bounce = 0, mass = 1) {
  const seconds = Math.max(1e-3, duration / 1e3);
  const ratio = dampingRatio(bounce);
  const criticallyDamped = 9.233413476451586;
  const ringing = Math.log(1e3 / Math.sqrt(1 - ratio * ratio));
  return mass * (Math.min(criticallyDamped, ringing) / (ratio * seconds)) ** 2;
}
function rubberband(value, min, max, coefficient = 0.55, dimension = 300) {
  if (value >= min && value <= max) return value;
  const boundary = value < min ? min : max;
  const distance = Math.abs(value - boundary);
  const resisted = (1 - 1 / (distance * coefficient / Math.max(1, dimension) + 1)) * Math.max(1, dimension);
  return boundary + Math.sign(value - boundary) * resisted;
}
function clampWithRubberband(value, min, max, coefficient = 0.55, dimension = 300) {
  return coefficient === false ? Math.max(min, Math.min(max, value)) : rubberband(value, min, max, coefficient, dimension);
}
function projectFling(value, velocity, timeConstant = 325) {
  return value + velocity * timeConstant;
}
function snapTo(points, value, velocity, timeConstant = 325) {
  const projected = projectFling(value, velocity, timeConstant);
  if (typeof points === "function") return points(projected);
  if (!Array.isArray(points)) {
    const offset = points.offset ?? 0;
    return Math.round((projected - offset) / points.step) * points.step + offset;
  }
  return points.reduce(
    (nearest, point) => Math.abs(point - projected) < Math.abs(nearest - projected) ? point : nearest,
    points[0] ?? value
  );
}

// src/core.ts
var REMOVED_OPTIONS = {
  yoyo: "was removed in 1.0; use direction: 'alternate'",
  ease: "was removed in 1.0; use easing",
  onBegin: "was removed in 1.0; use onStart",
  onEnd: "was removed in 1.0; use onComplete"
};
var Line = class {
  curves;
  constructor(start, end) {
    if (start.length !== end.length)
      throw new Error(`Uneven amount of lines: ${start.length} != ${end.length}`);
    this.curves = [start.slice(), end.slice()];
  }
  value(progress) {
    return interpolate(this.curves[0], this.curves[1], progress);
  }
};
var Tween = class {
  static Line = Line;
  kind = "tween";
  name;
  duration = 300;
  delay = 0;
  repeat = 0;
  repeatDelay = 0;
  direction = "normal";
  fill = "both";
  state = "idle";
  isAnimating = false;
  isPaused = false;
  isReversed = false;
  node = null;
  properties;
  from = 0;
  toValue = 1;
  easing = resolveEasing();
  onStart;
  onUpdate;
  onComplete;
  value = this.from;
  progress = 0;
  elapsed = 0;
  /**
   * Resolves with this tween whenever a run ends: it finished, was cancelled, or was stopped.
   * Read `state` to tell which (`'finished'`, `'cancelled'`, or `'idle'` after `stop()`).
   * Playing again after a run has ended replaces this promise.
   */
  finished;
  sampledTime = 0;
  durationInput = 300;
  delayInput = 0;
  repeatDelayInput = 0;
  explicitRateInput;
  inheritedRateInput;
  frameLoop = scheduler;
  startedAt = 0;
  removeFrame;
  resolveFinished;
  runPending = false;
  runSettled = false;
  autoplayPending = false;
  constructor(options = {}) {
    this.finished = this.newFinishedPromise();
    this.configure(options);
    if (options.autoplay) {
      this.autoplayPending = true;
      queueMicrotask(() => {
        if (this.autoplayPending) this.play();
      });
    }
  }
  configure(options) {
    rejectOptions(options, "Tween", REMOVED_OPTIONS);
    if (options.name !== void 0) this.name = options.name;
    if (options.node !== void 0) this.node = options.node;
    if (options.repeat !== void 0) {
      assertRepeat(options.repeat, "Tween");
      this.repeat = options.repeat;
    }
    if (options.direction !== void 0) {
      assertDirection(options.direction, "Tween");
      this.direction = options.direction;
    }
    if (options.fill !== void 0) {
      assertFill(options.fill, "Tween");
      this.fill = options.fill;
    }
    if (options.onStart !== void 0) this.onStart = options.onStart;
    if (options.onUpdate !== void 0) this.onUpdate = options.onUpdate;
    if (options.onComplete !== void 0) this.onComplete = options.onComplete;
    if (options.duration !== void 0) this.durationInput = options.duration;
    if (options.delay !== void 0) this.delayInput = options.delay;
    if (options.repeatDelay !== void 0) this.repeatDelayInput = options.repeatDelay;
    if (options.frameRate !== void 0) this.explicitRateInput = options.frameRate;
    this.resolveTiming();
    if (options.scheduler) this.frameLoop = options.scheduler;
    if (options.easing !== void 0) this.easing = resolveEasing(options.easing);
    if (options.curve instanceof Line) {
      this.from = options.curve.curves[0];
      this.toValue = options.curve.curves[1];
    } else if (options.curve) [this.from, this.toValue] = options.curve;
    if (options.from !== void 0) this.from = options.from;
    if (options.to !== void 0) this.toValue = options.to;
    if (options.properties) {
      this.properties = options.properties;
      this.from = Object.fromEntries(
        Object.entries(options.properties).map(([key, range]) => [key, range.start])
      );
      this.toValue = Object.fromEntries(
        Object.entries(options.properties).map(([key, range]) => [key, range.end])
      );
    }
    this.value = this.from;
    return this;
  }
  /** Stop, then apply new options. The tween is left idle at its new start value. */
  to(options) {
    this.stop();
    return this.configure(options);
  }
  play(options) {
    this.autoplayPending = false;
    if (options) this.configure(options);
    if (this.isAnimating) return this;
    if (this.state === "finished" || this.state === "cancelled") this.elapsed = 0;
    if (this.runSettled) {
      this.finished = this.newFinishedPromise();
      this.runSettled = false;
    }
    this.runPending = true;
    this.isAnimating = true;
    this.isPaused = false;
    this.state = this.elapsed < this.delay ? "delayed" : "running";
    this.startedAt = this.frameLoop.now() - this.elapsed;
    this.removeFrame = this.frameLoop.add(this.advance);
    if (this.elapsed === 0) this.onStart?.(this);
    return this;
  }
  pause() {
    this.autoplayPending = false;
    if (!this.isAnimating) return this;
    this.removeFrame?.();
    this.isAnimating = false;
    this.isPaused = true;
    this.state = "paused";
    return this;
  }
  /** Halt and rewind to the start value. Settles `finished` if a run was in progress. */
  stop() {
    this.autoplayPending = false;
    this.removeFrame?.();
    this.isAnimating = false;
    this.isPaused = false;
    this.state = "idle";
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
    this.state = "cancelled";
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
      this.elapsed = this.delay + iteration * cycleDuration + Math.max(0, this.duration - cycleTime);
    } else this.elapsed = this.delay + Math.max(0, this.activeDuration - active);
    if (this.isAnimating) this.startedAt = this.frameLoop.now() - this.elapsed;
    this.sampleAt(this.elapsed);
    return this;
  }
  seek(progress) {
    const seekDuration = this.repeat === Infinity ? this.duration : this.activeDuration;
    return this.seekTime(this.delay + Math.max(0, Math.min(1, progress)) * seekDuration);
  }
  seekTime(milliseconds) {
    if (!Number.isFinite(milliseconds)) return this;
    this.elapsed = Math.max(0, Math.min(this.totalDuration, milliseconds));
    this.sampleAt(this.elapsed);
    if (this.isAnimating) this.startedAt = this.frameLoop.now() - this.elapsed;
    return this;
  }
  setDuration(duration, rate) {
    this.durationInput = duration;
    if (rate !== void 0) this.explicitRateInput = rate;
    this.resolveTiming();
    return this;
  }
  /** Effective timebase for authored frame/SMPTE fields. A standalone `;` timecode provisionally implies 29.97df until attached. */
  get frameRate() {
    const authored = [this.durationInput, this.delayInput, this.repeatDelayInput];
    const provisional = authored.some((input) => typeof input === "string" && input.includes(";")) ? "29.97df" : 60;
    return frameRate(this.explicitRateInput ?? this.inheritedRateInput ?? provisional);
  }
  /** Called by Timeline/Transport attachment. An explicit `frameRate` option is never overwritten. */
  bindFrameRate(rate) {
    this.inheritedRateInput = rate;
    this.resolveTiming();
  }
  /** The frame index the tween's active time falls in, at `rate` (default 60 fps). Floor-based: matches which frame is on screen. */
  frameAt(rate = 60) {
    return msToFrame(Math.max(0, this.elapsed - this.delay), frameRate(rate));
  }
  /** The SMPTE timecode for the tween's active time, at `rate`. */
  timecodeAt(rate) {
    return msToTimecode(Math.max(0, this.elapsed - this.delay), frameRate(rate));
  }
  /** A finite reversed run is the forward run read backwards, laps, directions and repeat delays included. */
  get mirrored() {
    return this.isReversed && this.duration > 0 && Number.isFinite(this.duration) && this.repeat !== Infinity;
  }
  cycleAt(milliseconds) {
    const mirrored = this.mirrored;
    return sampleCycle(
      {
        duration: this.duration,
        delay: this.delay,
        repeat: this.repeat,
        repeatDelay: this.repeatDelay,
        direction: this.direction,
        reversed: this.isReversed && !mirrored
      },
      mirrored ? this.totalDuration - Math.max(0, milliseconds - this.delay) : milliseconds
    );
  }
  /** Derivative for increasing sampled local time, in units/ms; stationary phases return zero. */
  instantaneousVelocity() {
    if (!(this.duration > 0) || !Number.isFinite(this.duration) || this.sampledTime < this.delay || this.sampledTime >= this.totalDuration)
      return 0;
    const { active, iteration } = this.cycleAt(this.sampledTime);
    const intoLap = active - iteration * (this.duration + this.repeatDelay);
    if (this.mirrored ? intoLap > this.duration * (1 + 1e-9) : intoLap >= this.duration) return 0;
    const alternating = this.direction === "alternate" || this.direction === "alternate-reverse";
    const startsReverse = this.direction === "reverse" || this.direction === "alternate-reverse";
    const reversed = startsReverse !== (alternating && iteration % 2 === 1) !== this.isReversed;
    const epsilon = 1e-4;
    const before = this.easing(Math.max(0, this.progress - epsilon));
    const after = this.easing(Math.min(1, this.progress + epsilon));
    const span = Math.min(1, this.progress + epsilon) - Math.max(0, this.progress - epsilon);
    const slope = span > 0 ? (after - before) / span : 0;
    return scaleVelocity(
      velocityBetween(this.from, this.toValue, this.duration),
      reversed ? -slope : slope
    );
  }
  /**
   * A two-keyframe `Track` with this tween's `from`/`to`/`duration`/`delay`/`easing`/`repeat`/`repeatDelay`/`direction`.
   * Its `apply` forwards sampled values to this tween's own `onUpdate` (progress is not recomputed — read `value` from the callback).
   */
  toTrack() {
    return new Track({
      name: this.name,
      keyframes: [
        { at: 0, value: this.from },
        { at: this.duration, value: this.toValue, easing: this.easing }
      ],
      delay: this.delay,
      repeat: this.repeat,
      repeatDelay: this.repeatDelay,
      direction: this.direction,
      fill: this.fill,
      apply: (value) => {
        this.value = value;
        this.onUpdate?.(value, this.progress, this);
      }
    });
  }
  get activeDuration() {
    return this.repeat === Infinity ? Infinity : this.duration * (this.repeat + 1) + this.repeatDelay * this.repeat;
  }
  get totalDuration() {
    return this.delay + this.activeDuration;
  }
  sampleAt(milliseconds, _ctx) {
    this.sampledTime = milliseconds;
    this.progress = this.cycleAt(milliseconds).progress;
    this.value = interpolate(this.from, this.toValue, this.easing(this.progress));
    if (this.node && this.properties && typeof this.value === "object" && !Array.isArray(this.value)) {
      for (const [key, value] of Object.entries(this.value))
        this.node.style.setProperty(key, `${value}${this.properties[key]?.unit ?? ""}`);
    }
    this.onUpdate?.(this.value, this.progress, this);
    return this.value;
  }
  // Never asks the scheduler to drop the task: `removeFrame` does, and a handler may have
  // added it again (to loop, or to restart) by the time this returns.
  advance = (time) => {
    this.elapsed = Math.min(this.totalDuration, Math.max(0, time - this.startedAt));
    this.state = this.elapsed < this.delay ? "delayed" : "running";
    try {
      this.sampleAt(this.elapsed);
    } finally {
      if (this.isAnimating && this.elapsed >= this.totalDuration) this.complete();
    }
  };
  complete() {
    this.removeFrame?.();
    this.isAnimating = false;
    this.isPaused = false;
    this.state = "finished";
    this.settle();
    this.onComplete?.(this);
  }
  resolveTiming() {
    const rate = this.frameRate;
    const duration = parseTime(this.durationInput, rate);
    const delay = parseTime(this.delayInput, rate);
    const repeatDelay = parseTime(this.repeatDelayInput, rate);
    assertTime(duration, "Tween duration", true);
    assertTime(delay, "Tween delay");
    assertTime(repeatDelay, "Tween repeatDelay");
    this.duration = duration;
    this.delay = delay;
    this.repeatDelay = repeatDelay;
  }
  settle() {
    if (!this.runPending) return;
    this.runPending = false;
    this.runSettled = true;
    this.resolveFinished(this);
  }
  newFinishedPromise() {
    return new Promise((resolve) => {
      this.resolveFinished = resolve;
    });
  }
};
var VELOCITY_WINDOW = 50;
var VELOCITY_SPAN = 8;
var MotionValueImpl = class {
  constructor(current) {
    this.current = current;
    this.writtenAt = scheduler.now();
    this.updatedAtValue = this.writtenAt;
  }
  listeners = /* @__PURE__ */ new Set();
  animation;
  /** The earlier write that velocity is measured from, and the one that takes its place next. */
  from;
  next;
  explicitVelocity;
  updatedAtValue;
  /** When the latest write was made on the scheduler's clock, whatever time it was given. */
  writtenAt;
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
  get velocity() {
    if (!this.animation?.isAnimating && scheduler.now() - this.writtenAt > VELOCITY_WINDOW)
      return 0;
    if (this.explicitVelocity !== void 0) return this.explicitVelocity;
    const elapsed = this.from ? this.updatedAt - this.from.at : 0;
    if (!(elapsed >= VELOCITY_SPAN)) return 0;
    return velocityBetween(this.from.value, this.current, elapsed);
  }
  set(value, time) {
    this.write(value, void 0, time);
  }
  setWithVelocity(value, velocity, time) {
    this.write(value, velocity, time);
  }
  write(value, velocity, time) {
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
  moveReference(at) {
    const last = { value: this.current, at: this.updatedAtValue };
    const gap = at - last.at;
    if (gap < 0 || gap > VELOCITY_WINDOW) this.from = this.next = void 0;
    else if (gap >= VELOCITY_SPAN) {
      this.from = last;
      this.next = void 0;
    } else if (this.next && at - this.next.at >= VELOCITY_SPAN) {
      this.from = this.next;
      this.next = last;
    } else this.next ??= last;
  }
  /** Listeners take no arguments; read the new value with `get()`. Returns an unsubscribe function. */
  subscribe = (listener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  animate(to, options = {}) {
    this.stop();
    const tween = new Tween({
      ...options,
      from: this.current,
      to,
      onUpdate: (value, _progress, active) => this.setWithVelocity(value, active.instantaneousVelocity())
    }).play();
    this.animation = tween;
    return tween;
  }
  spring(to, options = {}) {
    const velocity = options.velocity ?? this.velocity;
    this.stop();
    const item = new SpringItem({
      ...options,
      from: this.current,
      to,
      velocity,
      onUpdate: (value, velocity2) => this.setWithVelocity(value, velocity2),
      autoplay: true
    });
    this.animation = item;
    return item;
  }
  /** Exponential decay from the current velocity. Scalar values only: decay each axis of a vector with its own `MotionValue`. */
  decay(options = {}) {
    const velocity = options.velocity ?? this.velocity;
    this.stop();
    const item = new InertiaItem({
      ...options,
      from: this.current,
      velocity,
      onUpdate: (value, velocity2) => this.setWithVelocity(value, velocity2),
      autoplay: true
    });
    this.animation = item;
    return item;
  }
  stop() {
    this.animation?.cancel();
    this.animation = void 0;
  }
};
var MotionValue = MotionValueImpl;
function velocityBetween(from, to, milliseconds) {
  if (typeof from === "number" && typeof to === "number") return (to - from) / milliseconds;
  if (Array.isArray(from) && Array.isArray(to))
    return from.map(
      (value, index) => velocityBetween(value, to[index] ?? value, milliseconds)
    );
  if (from && to && typeof from === "object" && typeof to === "object") {
    const output = {};
    for (const key of /* @__PURE__ */ new Set([...Object.keys(from), ...Object.keys(to)])) {
      const a = from[key];
      const b = to[key];
      output[key] = a == null || b == null ? 0 : velocityBetween(a, b, milliseconds);
    }
    return output;
  }
  return 0;
}
function scaleVelocity(value, scale) {
  if (typeof value === "number") return value * scale;
  if (Array.isArray(value))
    return value.map((entry) => scaleVelocity(entry, scale));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, scaleVelocity(entry, scale)])
    );
  return 0;
}
function animate(from, to, options = {}) {
  return new Tween({ ...options, from, to }).play();
}
function stagger(interval = 60, { start = 0 } = {}) {
  return (index) => start + index * interval;
}

// src/items.ts
var defaultRenderContext = { direction: 1, fireCues: true };

// src/trace.ts
var wallNow = () => globalThis.performance?.now?.() ?? Date.now();
function createTrace(options = {}) {
  const capacity = Math.max(1, options.capacity ?? 200);
  let tickCount = 0;
  let state = "idle";
  let lastTickAt = null;
  const trace = {
    name: "trace",
    entries: [],
    onStateChange(next) {
      state = next;
    },
    onTick(info) {
      const now2 = wallNow();
      const durationMs = lastTickAt == null ? 0 : now2 - lastTickAt;
      lastTickAt = now2;
      const cues = (info.cues ?? []).map((cue) => cue.name);
      trace.entries.push({
        tick: tickCount,
        time: info.time,
        frame: info.frame,
        rate: info.rate,
        state,
        cues,
        durationMs
      });
      if (trace.entries.length > capacity) trace.entries.splice(0, trace.entries.length - capacity);
      tickCount += 1;
    },
    clear() {
      trace.entries.length = 0;
      tickCount = 0;
      lastTickAt = null;
    },
    toText() {
      return trace.entries.map((entry) => {
        const cues = entry.cues.length ? ` cues=[${entry.cues.join(", ")}]` : "";
        return `#${entry.tick} t=${entry.time.toFixed(1)}ms f=${entry.frame} rate=${entry.rate} state=${entry.state}${cues}`;
      }).join("\n");
    }
  };
  return trace;
}

// src/transport.ts
var Transport = class {
  frameRate;
  root;
  /** Receives anything thrown by an item, an output, a listener or a cue handler; the tick carries on. */
  onError = (err) => {
    console.error(err);
  };
  schedulerRef;
  clock;
  /** The time last rendered: `position`, quantized when `snap` is set. */
  _time = 0;
  /** The playhead as of the latest tick, never quantized. */
  position = 0;
  /** The clock value of that tick. */
  positionClock = 0;
  lastRenderedTime = 0;
  /** Counts renders. A handler that moves the playhead starts another one, and the tick it interrupted gives way. */
  renders = 0;
  /** `play()` was called with the playhead at the end of the current run: start over once it has finished. */
  replay = false;
  _rate;
  _state = "idle";
  snap;
  anchorClock = 0;
  anchorTime = 0;
  loopSetting = null;
  touched = false;
  runPending = false;
  runSettled = false;
  explicitDuration;
  removeFrame;
  outputs = /* @__PURE__ */ new Set();
  offlineActive = false;
  offlineFirstFrame = false;
  offlineInvalidated = false;
  pendingCues = null;
  listeners = /* @__PURE__ */ new Set();
  loopListeners = /* @__PURE__ */ new Set();
  resolveFinished;
  /**
   * Resolves with this transport whenever a run ends: it reached the end, was stopped, or was disposed.
   * Read `state` to tell which (`'finished'`, or `'idle'` after `stop()`). Playing again replaces this promise.
   */
  finished;
  constructor(options = {}) {
    this.schedulerRef = options.scheduler ?? scheduler;
    this.clock = options.clock ?? { now: () => this.schedulerRef.now() };
    this.frameRate = frameRate(options.frameRate ?? 60);
    this._rate = options.rate ?? 1;
    if (!Number.isFinite(this._rate))
      throw new RangeError(`Transport rate must be a finite number; got ${this._rate}`);
    this.snap = options.snap ?? false;
    this.root = options.root ?? new Timeline({ scheduler: options.scheduler });
    this.root.bindTransport(this);
    if (options.duration != null) {
      this.explicitDuration = parseTime(options.duration, this.frameRate);
      assertTime(this.explicitDuration, "Transport duration", true);
    }
    this.finished = this.newFinished();
    if (options.loop) this.setLoop(options.loop);
  }
  get time() {
    return this._time;
  }
  get rate() {
    return this._rate;
  }
  get state() {
    return this._state;
  }
  get duration() {
    return this.explicitDuration ?? this.root.totalDuration;
  }
  get frame() {
    return msToFrame(this._time, this.frameRate);
  }
  get timecode() {
    return formatTimecode(msToTimecode(this._time, this.frameRate));
  }
  get progress() {
    const d = this.duration;
    return d && Number.isFinite(d) ? this._time / d : 0;
  }
  /** The playhead is where a run in the current direction ends. An empty root is waiting for contents: it has no end yet. */
  get atEnd() {
    if (this.loopSetting) return false;
    const duration = this.duration;
    if (!Number.isFinite(duration) || duration === 0 && this.root["isEmpty"]) return false;
    return this._rate >= 0 ? this.position >= duration : this.position <= 0;
  }
  /** False until the transport has been played, sought, stopped, ticked or rendered offline. */
  get used() {
    return this.touched;
  }
  /** The active loop region in milliseconds, or `null`. `loop: true` follows the current duration. */
  get loop() {
    if (this.loopSetting !== "all") return this.loopSetting;
    const duration = this.duration;
    return Number.isFinite(duration) && duration > 0 ? [0, duration] : null;
  }
  add(item, at) {
    this.root.add(item, at);
    return this;
  }
  attach(output) {
    if (this.offlineActive && output.supportsOffline === false)
      throw new Error("Cannot attach a live output during offline rendering.");
    this.outputs.add(output);
    output.onAttach?.(this);
    return () => {
      if (this.outputs.delete(output)) output.onDetach?.();
    };
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  /** Notified once per lap when a loop region wraps. */
  onLoop(listener) {
    this.loopListeners.add(listener);
    return () => {
      this.loopListeners.delete(listener);
    };
  }
  /** Attach a ring-buffer trace output that records every tick (and the cues that fired during it). */
  trace(options = {}) {
    const trace = createTrace(options);
    this.attach(trace);
    return trace;
  }
  play() {
    if (this.offlineActive)
      throw new Error("Cannot play a transport while an offline render is active.");
    if (this._state === "playing") {
      this.replay = this.atEnd;
      return this;
    }
    this.touched = true;
    if (this.atEnd) {
      this.moveTo(this._rate >= 0 ? 0 : this.duration);
      this._time = this.position;
      this.lastRenderedTime = this._time;
      this.root.reset?.();
    }
    if (this.runSettled) {
      this.finished = this.newFinished();
      this.runSettled = false;
    }
    this.runPending = true;
    this._state = "playing";
    this.moveTo(this.position);
    this.removeFrame = this.schedulerRef.add(this.onFrame);
    this.emitStateChange();
    return this;
  }
  pause() {
    if (this._state !== "playing") return this;
    this.removeFrame?.();
    this.replay = false;
    this._state = "paused";
    this.emitStateChange();
    return this;
  }
  stop() {
    this.touched = true;
    this.removeFrame?.();
    this._state = "idle";
    this.moveTo(0);
    this.root.reset?.();
    this.renderAt(0, false);
    this.emitStateChange();
    this.settle();
    return this;
  }
  toggle() {
    return this._state === "playing" ? this.pause() : this.play();
  }
  seek(to, options = {}) {
    if (this.offlineActive && this.offlineInvalidated)
      throw new Error("The transport was disposed during offline rendering.");
    this.touched = true;
    let target = Math.max(0, Math.min(this.duration, parseTime(to, this.frameRate)));
    if (!Number.isFinite(target)) return this;
    if (this._state === "playing" && this.root["completing"] && this.atEnd) this.finish();
    if (this._state === "finished") {
      this._state = "paused";
      this.emitStateChange();
    }
    const loop = this.offlineActive ? null : this.loop;
    if (loop && target === loop[1]) {
      const [a, b] = loop;
      const carriedCues = this.renderAt(b, options.cues !== "skip", { emit: false, direction: 1 });
      if (!carriedCues || !this.fireLoop()) return this;
      if (!this.renderAt(a, false, { emit: false, direction: 1, lapStart: true })) return this;
      target = a;
      this.moveTo(target);
      if (this.renderAt(target, false, { direction: 1, carriedCues })) this.emitSeek();
      return this;
    }
    this.moveTo(target);
    if (this.renderAt(target, options.cues !== "skip")) this.emitSeek();
    return this;
  }
  /** Put the playhead somewhere. While playing, time runs on from there as of now. */
  moveTo(position) {
    this.position = position;
    this.replay = false;
    if (this._state !== "playing") return;
    this.positionClock = this.clock.now();
    this.anchorClock = this.positionClock;
    this.anchorTime = position;
  }
  seekFrame(frame) {
    return this.seek(frameToMs(frame, this.frameRate));
  }
  seekTimecode(tc) {
    return this.seek(tc);
  }
  step(frames2 = 1) {
    this.pause();
    return this.seekFrame(this.frame + frames2);
  }
  setRate(rate) {
    this.applyRate(rate);
    this.notify((output) => output.onRateChange?.(rate));
    return this;
  }
  applyRate(rate) {
    if (!Number.isFinite(rate))
      throw new RangeError(`Transport rate must be a finite number; got ${rate}`);
    if (this._state === "playing") {
      this.anchorTime = this.currentPosition;
      this.anchorClock = Math.max(this.positionClock, this.clock.now());
    }
    this._rate = rate;
  }
  /** Where the playhead is by now, which while playing is past the latest tick. */
  get currentPosition() {
    if (this._state !== "playing") return this.position;
    const now2 = Math.max(this.positionClock, this.clock.now());
    return this.anchorTime + (now2 - this.anchorClock) * this._rate;
  }
  reverse() {
    return this.setRate(-this._rate);
  }
  setLoop(loop) {
    if (!loop) {
      this.loopSetting = null;
      return this;
    }
    if (loop === true) {
      if (this.duration === Infinity)
        throw new Error(
          "Transport.setLoop(true) needs a finite duration; pass an explicit duration or a [from, to] region."
        );
      this.loopSetting = "all";
      return this;
    }
    const from = parseTime(loop[0], this.frameRate);
    const to = parseTime(loop[1], this.frameRate);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from)
      throw new RangeError(
        `Transport loop region must be [from, to) with 0 <= from < to; got [${from}, ${to}]`
      );
    this.loopSetting = [from, to];
    return this;
  }
  /** Follow an external clock (an LTC/MTC decoder, an OSC message, another transport). Hard-seeks past `threshold`; otherwise nudges rate to converge. */
  chase(externalMs, options = {}) {
    const smoothingWindow = (options.smoothing ?? 0.1) * 1e3;
    const threshold = options.threshold ?? 40;
    if (this._state !== "playing") {
      const inside = this._rate >= 0 ? this.position - externalMs : externalMs - this.position;
      if (this.atEnd && inside <= threshold) return this;
      this.play();
    }
    const diff = externalMs - this.currentPosition;
    if (Math.abs(diff) > threshold) {
      const direction = this._rate >= 0 ? 1 : -1;
      this.seek(externalMs);
      this.setRate(direction);
      return this;
    }
    this.applyRate(1 + diff / smoothingWindow);
    return this;
  }
  /** Manually drive the transport from an absolute clock value. Used by offline rendering and tests. */
  tick(now2) {
    if (this.offlineActive)
      throw new Error("Cannot tick a transport while an offline render is active.");
    this.touched = true;
    this.advance(now2);
  }
  /** Acquire exclusive offline clock ownership. Release in finally; capture may
   * await, but playback and another export cannot restart this clock meanwhile.
   * Callers must still avoid mutating/explicitly seeking the graph during capture.
   */
  beginOffline() {
    if (this._state === "playing")
      throw new Error("Pause the playing transport before offline rendering.");
    if (this.offlineActive)
      throw new Error("An offline render is already active on this transport.");
    if ([...this.outputs].some((output) => output.supportsOffline === false))
      throw new Error("Detach live outputs before offline rendering.");
    this.touched = true;
    this.offlineActive = true;
    this.offlineFirstFrame = true;
    this.offlineInvalidated = false;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.offlineActive = false;
      }
    };
  }
  dispose() {
    if (this.offlineActive) this.offlineInvalidated = true;
    this.removeFrame?.();
    this.removeFrame = void 0;
    if (this._state === "playing") this._state = "paused";
    this.notify((output) => output.onDetach?.());
    this.outputs.clear();
    this.listeners.clear();
    this.loopListeners.clear();
    this.root.releaseTransport(this);
    this.settle();
  }
  // The scheduler is only a tick source; the time source is `this.clock` (which may
  // differ, e.g. an AudioContext clock), so the scheduler's own `now` is ignored here.
  onFrame = () => {
    this.advance(this.clock.now());
    return this._state === "playing";
  };
  advance(now2) {
    this.positionClock = now2;
    this.advanceTo(this.anchorTime + (now2 - this.anchorClock) * this._rate);
  }
  advanceTo(rawTime) {
    const loop = this.loop;
    if (loop) {
      const [a, b] = loop;
      const len = b - a;
      let remaining = rawTime;
      let guard = 0;
      const carriedCues = [];
      while (len > 0 && guard++ < 1e4) {
        const forward = this._rate >= 0;
        if (forward ? remaining < b : remaining >= a) break;
        const [end, start] = forward ? [b, a] : [a, b];
        const direction = forward ? 1 : -1;
        const cues = this.renderAt(end, true, { emit: false, direction });
        if (!cues || !this.fireLoop()) return;
        carriedCues.push(...cues);
        remaining = start + (remaining - end);
        if (!this.renderAt(start, false, { emit: false, direction, lapStart: forward })) return;
      }
      this.anchorTime += remaining - rawTime;
      this.position = Math.max(
        0,
        this._rate >= 0 ? Math.min(b, remaining) : Math.max(a, remaining)
      );
      this.renderAt(this.position, true, { direction: this._rate >= 0 ? 1 : -1, carriedCues });
      return;
    }
    this.position = Math.max(0, Math.min(this.duration, rawTime));
    if (!this.renderAt(this.position, true) || this._state !== "playing") return;
    if (this.atEnd) this.finish();
    else this.replay = false;
  }
  /** Render one instant. Returns the cues that fired, or nothing if a handler moved the playhead: the later render stands. */
  renderAt(time, fireCues, options = {}) {
    this.renders += 1;
    const render = this.renders;
    if (this.root.rootTransport !== this) this.root.bindTransport(this);
    const quantized = this.snap ? this.frameSnap(time) : time;
    const direction = options.direction ?? (this.offlineActive || quantized >= this.lastRenderedTime ? 1 : -1);
    const delta = this.offlineActive && this.offlineFirstFrame ? 0 : quantized - this.lastRenderedTime;
    this.offlineFirstFrame = false;
    this._time = quantized;
    this.lastRenderedTime = quantized;
    const rate = this.frameRate;
    let timecode;
    const info = {
      time: quantized,
      frame: msToFrame(quantized, rate),
      // Formatted on first read: most ticks never ask for it.
      get timecode() {
        return timecode ??= formatTimecode(msToTimecode(quantized, rate));
      },
      delta,
      rate: this._rate,
      direction,
      frameRate: rate
    };
    this.pendingCues = options.carriedCues?.length ? options.carriedCues.slice() : null;
    this.root.sampleAt(
      quantized,
      options.lapStart ? { direction, fireCues, frame: info, transport: this, lapStart: true } : { direction, fireCues, frame: info, transport: this }
    );
    if (this.renders !== render) return void 0;
    if (this.pendingCues) info.cues = this.pendingCues;
    if (options.emit !== false) {
      for (const output of this.outputs) {
        this.guard(() => output.onTick?.(info));
        if (this.renders !== render) return void 0;
      }
      for (const listener of this.listeners) {
        this.guard(() => listener(info, this));
        if (this.renders !== render) return void 0;
      }
    }
    return info.cues ?? [];
  }
  /** Records that a cue fired during the current tick (called by `Timeline`). Not usually called directly. */
  noteCue(event) {
    (this.pendingCues ??= []).push(event);
  }
  frameSnap(ms) {
    return frameToMs(msToFrame(ms, this.frameRate), this.frameRate);
  }
  emitSeek() {
    const info = {
      time: this._time,
      frame: this.frame,
      timecode: this.timecode,
      delta: 0,
      rate: this._rate,
      direction: 1,
      frameRate: this.frameRate
    };
    this.notify((output) => output.onSeek?.(info));
  }
  emitStateChange() {
    this.notify((output) => output.onStateChange?.(this._state, this));
  }
  /** Returns whether playback goes on from here: false if a listener moved the playhead. */
  fireLoop() {
    const render = this.renders;
    for (const listener of this.loopListeners) this.guard(listener);
    return this.renders === render;
  }
  /** Tell every output something. */
  notify(tell) {
    for (const output of this.outputs) this.guard(() => tell(output));
  }
  /** One output or listener that throws must not keep the others from hearing, nor the transport from finishing. */
  guard(call) {
    try {
      call();
    } catch (err) {
      this.onError(err);
    }
  }
  finish() {
    const { replay } = this;
    this.replay = false;
    this.removeFrame?.();
    this._state = "finished";
    this.settle();
    this.emitStateChange();
    if (replay && this._state === "finished") this.play();
  }
  settle() {
    if (!this.runPending) return;
    this.runPending = false;
    this.runSettled = true;
    this.resolveFinished(this);
  }
  newFinished() {
    return new Promise((resolve) => {
      this.resolveFinished = resolve;
    });
  }
};

// src/timeline.ts
var TIME_LITERAL_RE = /^-?\d+(?:\.\d+)?(?:f|s|ms)$|^\d{1,2}:\d{2}:\d{2}[:;]\d+$/i;
var ANCHOR_RE = /^([<>])(?:([+-]=)(.+))?$/;
var LABEL_OFFSET_RE = /^(.+?)([+-]=)(.+)$/;
var fillsBackwards = (fill) => fill === void 0 || fill === "both" || fill === "backwards";
var fillsForwards = (fill) => fill === void 0 || fill === "both" || fill === "forwards";
function playbackOf(item) {
  const { repeat, direction } = item;
  return {
    repeat: typeof repeat === "number" ? repeat : 0,
    direction: typeof direction === "string" ? direction : "normal"
  };
}
var justBefore = (time) => time - Math.max(1e-9, Math.abs(time) * 1e-12);
var localTime = (entry, time, total = entry.item.totalDuration) => time === entry.end && entry.end === entry.start + total ? total : time - entry.start;
var phaseAt = (entry, time) => {
  const total = entry.item.totalDuration;
  const local = localTime(entry, time, total);
  return local < 0 ? "before" : local > total ? "after" : "active";
};
var reachedAt = (entry, time) => {
  const total = entry.item.totalDuration;
  const local = localTime(entry, time, total);
  return local < 0 ? "before" : local >= total ? "after" : "active";
};
var MAX_LAPS = 2e3;
var REJECTED_OPTIONS = {
  yoyo: "was removed in 1.0; use direction: 'alternate'",
  ease: "does not exist; ease the items in the timeline",
  onBegin: "does not exist; add a cue at 0",
  onEnd: "does not exist; use onComplete"
};
var Timeline = class _Timeline {
  kind = "timeline";
  name;
  options;
  entries = [];
  authoredPlacements = [];
  labels = /* @__PURE__ */ new Map();
  cursor = 0;
  /** The furthest a marker/cue/region reaches; a cue-only timeline (no content) still has a real, sampleable duration. */
  markerCursor = 0;
  explicitRateInput;
  inheritedRateInput;
  points = [];
  markerMeta = /* @__PURE__ */ new Map();
  /** Content time and lap of the latest visit; `null` until there is one and again before the start. */
  lastCycleTime = null;
  lastIteration = 0;
  /** The local time of that visit, and the revision of the contents that the two above follow from. */
  lastLocal = 0;
  placedRevision = 0;
  completed = false;
  /** The local time values were last written for. */
  lastSampleMs = null;
  /** Contents changed since values were last written, here or in a nested timeline. */
  changed = true;
  /** Counts visits. A handler that moves the playhead starts another one, and the visit it interrupted gives way. */
  visits = 0;
  /** `onComplete` is running. */
  completing = false;
  autoplayPending = false;
  /** Tags placements made inside `replaceOwned`, so a later call can tell them from everyone else's. */
  placingFor;
  revisionCount = 0;
  parentTimeline;
  ownTransport;
  /** True while `ownTransport` is one this timeline created for itself, rather than one that adopted it as `root`. */
  ownTransportIsPrivate = false;
  constructor(options = {}) {
    this.options = { ...options };
    this.name = options.name;
    this.explicitRateInput = options.frameRate;
    this.checkOptions(options);
    if (options.autoplay) {
      this.autoplayPending = true;
      queueMicrotask(() => {
        if (this.autoplayPending) this.play();
      });
    }
  }
  checkOptions(options) {
    rejectOptions(options, "Timeline", REJECTED_OPTIONS);
    if (options.repeat !== void 0) assertRepeat(options.repeat, "Timeline");
    if (options.direction !== void 0)
      assertDirection(options.direction, "Timeline", ["normal", "alternate"]);
    if (options.fill !== void 0) assertFill(options.fill, "Timeline");
    if (options.repeatDelay !== void 0) this.resolveRepeatDelay(options.repeatDelay);
  }
  get fill() {
    return this.options.fill ?? "both";
  }
  /**
   * Increases whenever this timeline's contents or layout change, or those of any timeline nested
   * in it. An output that caches something derived from the tree (the audio output's clip list,
   * say) compares it to know when to look again.
   */
  get revision() {
    return this.revisionCount;
  }
  touch() {
    for (let node = this; node; node = node.parentTimeline) {
      node.revisionCount += 1;
      node.changed = true;
    }
  }
  /** Change playback options after construction. A containing timeline needs `refresh()` afterwards if the length changed. */
  configure(options) {
    this.checkOptions(options);
    for (const key of [
      "name",
      "repeat",
      "repeatDelay",
      "direction",
      "fill",
      "onUpdate",
      "onComplete"
    ]) {
      if (key in options) this.options[key] = options[key];
    }
    if ("name" in options) this.name = options.name;
    this.touch();
    return this;
  }
  // ---- content length vs. playback length -------------------------------
  /** Content length: the furthest a child, marker, cue, or region reaches, without this timeline's own `repeat`. */
  get duration() {
    return Math.max(this.cursor, this.markerCursor);
  }
  /** Content length including this timeline's own repeat/repeatDelay. `Infinity` when `repeat` is `Infinity`. */
  get totalDuration() {
    return totalDuration({
      duration: this.duration,
      delay: 0,
      repeat: this.options.repeat ?? 0,
      repeatDelay: this.repeatDelay
    });
  }
  get frameRate() {
    return frameRate(this.explicitRateInput ?? this.inheritedRateInput ?? 60);
  }
  get repeatDelay() {
    return this.resolveRepeatDelay(this.options.repeatDelay ?? 0);
  }
  resolveRepeatDelay(input) {
    const provisional = typeof input === "string" && input.includes(";") ? "29.97df" : 60;
    const delay = parseTime(
      input,
      frameRate(this.explicitRateInput ?? this.inheritedRateInput ?? provisional)
    );
    assertTime(delay, "Timeline repeatDelay");
    return delay;
  }
  get frames() {
    return msToFrame(this.duration, this.frameRate);
  }
  timecode(ms = this.duration) {
    return msToTimecode(ms, this.frameRate);
  }
  // ---- tree ---------------------------------------------------------------
  get parent() {
    return this.parentTimeline;
  }
  get items() {
    return this.entries;
  }
  /** Walks up to the outermost timeline and returns its private transport, if it has been played. */
  get rootTransport() {
    let node = this;
    while (node.parentTimeline) node = node.parentTimeline;
    return node.ownTransport;
  }
  /** Called by a `Transport`'s constructor when it adopts this timeline as its `root` (including its own default root). Not usually called directly. */
  bindTransport(transport) {
    if (this.parentTimeline) throw new Error(this.nestedError());
    if (this.ownTransport && this.ownTransport !== transport) {
      if (!this.discardUnusedPrivateTransport())
        throw new Error(
          `Timeline${this.name ? ` "${this.name}"` : ""} already has its own transport (it was played directly, or is already another transport's root).`
        );
    }
    this.bindFrameRate(transport.frameRate);
    this.ownTransport = transport;
    this.ownTransportIsPrivate = false;
  }
  /** Called by `Transport.dispose()`, so a timeline can be nested or given to another transport afterwards. */
  releaseTransport(transport) {
    if (this.ownTransport === transport) {
      this.ownTransport = void 0;
      this.ownTransportIsPrivate = false;
    }
  }
  /** A transport this timeline made for itself but never used (for example by reading `finished`) does not claim it. */
  discardUnusedPrivateTransport() {
    if (!this.ownTransport || !this.ownTransportIsPrivate || this.ownTransport.used) return false;
    this.ownTransport.dispose();
    return true;
  }
  /** Adopt a containing timeline/transport timebase and remeasure every descendant item. Explicit timeline rates still win. */
  bindFrameRate(rate) {
    this.inheritedRateInput = rate;
    this.refresh();
  }
  /**
   * Re-run the authored placements against the children's current durations.
   * Called for you on a frame-rate change and on `remove()`; call it yourself
   * after changing a child's duration once it has been added.
   */
  refresh() {
    const labels = /* @__PURE__ */ new Map();
    const latest = /* @__PURE__ */ new Map();
    let cursor = 0;
    let markerCursor = 0;
    for (const operation of this.authoredPlacements) {
      const previous = latest.get(operation.owner);
      if (operation.kind === "item") {
        const { entry } = operation;
        if (this.explicitRateInput !== void 0 || this.inheritedRateInput !== void 0)
          entry.item.bindFrameRate?.(this.frameRate);
        const start = this.resolvePosition(operation.at, previous, labels);
        if (start !== entry.start) entry.reached = void 0;
        entry.start = start;
        entry.end = entry.start + entry.item.totalDuration;
        cursor = Math.max(cursor, entry.end);
        latest.set(operation.owner, entry);
      } else if (operation.kind === "marker") {
        const time = this.resolvePosition(operation.at ?? cursor, previous, labels);
        labels.set(operation.name, time);
        markerCursor = Math.max(markerCursor, time);
      } else if (operation.kind === "cue") {
        operation.point.time = this.resolvePosition(operation.at, previous, labels);
        markerCursor = Math.max(markerCursor, operation.point.time);
      } else {
        operation.start.time = this.resolvePosition(operation.from, previous, labels);
        operation.end.time = this.resolvePosition(operation.to, previous, labels);
        markerCursor = Math.max(markerCursor, operation.start.time, operation.end.time);
      }
    }
    this.labels = labels;
    this.cursor = cursor;
    this.markerCursor = markerCursor;
    this.points = this.authoredPlacements.flatMap(
      (entry) => entry.kind === "cue" ? [entry.point] : entry.kind === "region" ? [entry.start, entry.end] : []
    );
    this.points.sort((a, b) => a.time - b.time);
    this.touch();
    return this;
  }
  label(name, at) {
    return this.marker(name, at);
  }
  add(item, at) {
    if (item instanceof _Timeline) {
      for (let ancestor = this; ancestor; ancestor = ancestor.parentTimeline) {
        if (ancestor === item) throw new Error("A timeline cannot contain itself or an ancestor.");
      }
      if (item.parentTimeline)
        throw new Error(
          `Timeline${item.name ? ` "${item.name}"` : ""} is already attached to another timeline.`
        );
      if (item.ownTransport && !item.discardUnusedPrivateTransport())
        throw new Error(
          `Timeline${item.name ? ` "${item.name}"` : ""} already has its own transport (it was played directly); nest it before playing it.`
        );
    }
    assertTime(
      item.totalDuration,
      `Timeline item${item.name ? ` "${item.name}"` : ""} duration`,
      true
    );
    const previous = this.previousEntry();
    assertPosition(at);
    const start = this.resolvePosition(at, previous);
    if (this.explicitRateInput !== void 0 || this.inheritedRateInput !== void 0)
      item.bindFrameRate?.(this.frameRate);
    const end = start + item.totalDuration;
    const entry = { item, start, end };
    if (item instanceof _Timeline) {
      item.parentTimeline = this;
      item.autoplayPending = false;
    }
    this.entries.push(entry);
    this.authoredPlacements.push({ kind: "item", entry, at, owner: this.placingFor });
    this.cursor = Math.max(this.cursor, end);
    this.touch();
    return this;
  }
  remove(item) {
    const index = this.entries.findIndex((entry) => entry.item === item);
    if (index === -1) return this;
    const [removed] = this.entries.splice(index, 1);
    this.authoredPlacements = this.authoredPlacements.filter(
      (operation) => operation.kind !== "item" || operation.entry !== removed
    );
    if (item instanceof _Timeline && item.parentTimeline === this) item.parentTimeline = void 0;
    return this.refresh();
  }
  clear() {
    for (const entry of this.entries)
      if (entry.item instanceof _Timeline && entry.item.parentTimeline === this)
        entry.item.parentTimeline = void 0;
    this.entries = [];
    this.authoredPlacements = [];
    this.labels.clear();
    this.markerMeta.clear();
    this.points = [];
    this.cursor = 0;
    this.markerCursor = 0;
    this.touch();
    return this;
  }
  /**
   * Replace everything a previous call with the same `owner` placed, by running `build`, and
   * keep what anyone else placed exactly where it resolved to. This is how a declarative layer
   * rebuilds its own items without discarding an audio clip or note cue added by hand.
   * `<`, `>` and unpositioned items inside `build` follow the owner's own items only; labels
   * placed by anyone are visible to everyone.
   */
  replaceOwned(owner, build) {
    const kept = [];
    const labels = /* @__PURE__ */ new Map();
    const meta = /* @__PURE__ */ new Map();
    for (const placement of this.authoredPlacements) {
      if (placement.owner === owner) {
        if (placement.kind === "item" && placement.entry.item instanceof _Timeline && placement.entry.item.parentTimeline === this)
          placement.entry.item.parentTimeline = void 0;
        continue;
      }
      if (placement.kind === "item") kept.push({ ...placement, at: placement.entry.start });
      else if (placement.kind === "cue") kept.push({ ...placement, at: placement.point.time });
      else if (placement.kind === "region")
        kept.push({ ...placement, from: placement.start.time, to: placement.end.time });
      else {
        const time = this.labels.get(placement.name) ?? 0;
        kept.push({ ...placement, at: time });
        labels.set(placement.name, time);
        const options = this.markerMeta.get(placement.name);
        if (options) meta.set(placement.name, options);
      }
    }
    this.authoredPlacements = kept;
    this.entries = kept.flatMap(
      (placement) => placement.kind === "item" ? [placement.entry] : []
    );
    this.labels = labels;
    this.markerMeta = meta;
    this.points = kept.flatMap(
      (placement) => placement.kind === "cue" ? [placement.point] : placement.kind === "region" ? [placement.start, placement.end] : []
    ).sort((a, b) => a.time - b.time);
    this.cursor = this.entries.reduce((max, entry) => Math.max(max, entry.end), 0);
    this.markerCursor = Math.max(0, ...labels.values(), ...this.points.map((point) => point.time));
    this.placingFor = owner;
    try {
      build();
    } finally {
      this.placingFor = void 0;
      this.refresh();
    }
    return this;
  }
  /** The item a relative position (`<`, `>`, or none) is measured from: the latest one placed by the same owner. */
  previousEntry() {
    for (let index = this.authoredPlacements.length - 1; index >= 0; index -= 1) {
      const placement = this.authoredPlacements[index];
      if (placement.kind === "item" && placement.owner === this.placingFor) return placement.entry;
    }
    return void 0;
  }
  // ---- markers, cues, regions ---------------------------------------------
  get markers() {
    return [...this.labels.entries()].map(([name, time]) => ({
      kind: "marker",
      name,
      time,
      ...this.markerMeta.get(name)
    })).sort((a, b) => a.time - b.time);
  }
  get cues() {
    return this.points.map((p) => ({ name: p.name, time: p.time })).sort((a, b) => a.time - b.time);
  }
  marker(name, at, options = {}) {
    assertPosition(at);
    const time = this.resolvePosition(at ?? this.cursor, this.previousEntry());
    this.labels.set(name, time);
    this.markerCursor = Math.max(this.markerCursor, time);
    if (options.color != null || options.payload !== void 0) this.markerMeta.set(name, options);
    else this.markerMeta.delete(name);
    this.authoredPlacements.push({ kind: "marker", name, at, owner: this.placingFor });
    this.touch();
    return this;
  }
  cue(name, at, handler, options = {}) {
    assertPosition(at);
    const time = this.resolvePosition(at, this.previousEntry());
    const point = {
      name,
      time,
      payload: options.payload,
      once: options.once ?? false,
      fired: false,
      onForward: handler,
      onBackward: handler
    };
    this.insertPoint(point);
    this.authoredPlacements.push({ kind: "cue", point, at, owner: this.placingFor });
    this.touch();
    return this;
  }
  region(name, from, to, options = {}) {
    assertPosition(from);
    assertPosition(to);
    const previous = this.previousEntry();
    const fromTime = this.resolvePosition(from, previous);
    const toTime = this.resolvePosition(to, previous);
    const payload = options.payload;
    const once = options.once ?? false;
    const start = {
      name,
      time: fromTime,
      payload,
      once,
      fired: false,
      onForward: options.onEnter,
      onBackward: options.onExit
    };
    const end = {
      name,
      time: toTime,
      payload,
      once,
      fired: false,
      onForward: options.onExit,
      onBackward: options.onEnter
    };
    this.insertPoint(start);
    this.insertPoint(end);
    this.authoredPlacements.push({ kind: "region", start, end, from, to, owner: this.placingFor });
    this.touch();
    return this;
  }
  /** Serializable cue/region metadata without flattening regions into two cues. Handlers are deliberately excluded. */
  serializationMetadata() {
    const payload = (point) => ({
      ...point.once ? { once: true } : {},
      ...point.payload !== void 0 ? { payload: point.payload } : {}
    });
    return {
      cues: this.authoredPlacements.flatMap(
        (entry) => entry.kind === "cue" ? [{ name: entry.point.name, at: entry.point.time, ...payload(entry.point) }] : []
      ),
      regions: this.authoredPlacements.flatMap(
        (entry) => entry.kind === "region" ? [
          {
            name: entry.start.name,
            from: entry.start.time,
            to: entry.end.time,
            ...payload(entry.start)
          }
        ] : []
      )
    };
  }
  insertPoint(point) {
    const index = this.points.findIndex((existing) => existing.time > point.time);
    if (index === -1) this.points.push(point);
    else this.points.splice(index, 0, point);
    this.markerCursor = Math.max(this.markerCursor, point.time);
  }
  seekToMarker(name) {
    const time = this.labels.get(name);
    if (time == null) throw new Error(`Unknown timeline label: ${name}`);
    this.transport.seek(time);
    return this;
  }
  nextMarker(fromMs = this.lastCycleTime ?? 0) {
    return this.markers.find((marker) => marker.time > fromMs);
  }
  previousMarker(fromMs = this.lastCycleTime ?? 0) {
    return [...this.markers].reverse().find((marker) => marker.time < fromMs);
  }
  // ---- inspection -----------------------------------------------------------
  inspect() {
    return this.inspectAsChild(0, this.totalDuration);
  }
  inspectAsChild(start, end) {
    return {
      kind: this.kind,
      name: this.name,
      start,
      end,
      duration: this.duration,
      totalDuration: this.totalDuration,
      repeat: this.options.repeat ?? 0,
      direction: this.options.direction ?? "normal",
      startTimecode: formatTimecode(msToTimecode(start, this.frameRate)),
      children: this.entries.map(
        (entry) => entry.item instanceof _Timeline ? entry.item.inspectAsChild(entry.start, entry.end) : {
          kind: entry.item.kind,
          name: entry.item.name,
          start: entry.start,
          end: entry.end,
          duration: entry.item.totalDuration,
          totalDuration: entry.item.totalDuration,
          repeat: playbackOf(entry.item).repeat,
          direction: playbackOf(entry.item).direction,
          children: [],
          markers: [],
          cues: []
        }
      ),
      markers: this.markers,
      cues: this.cues
    };
  }
  /** A stable, human-readable rendering of the tree, its markers, and its cues. */
  toAscii(options = {}) {
    const width = Math.max(10, options.width ?? 60);
    const root = this.inspect();
    const total = Math.max(
      1,
      Number.isFinite(root.totalDuration) ? root.totalDuration : root.duration
    );
    const scale = (t) => Math.max(0, Math.min(width, Math.round(Math.min(t, total) / total * width)));
    const lines = [`${this.name ?? "timeline"}  0 .. ${Math.round(total)}ms`];
    const renderNode = (node, depth, isLast, prefix) => {
      const connector = depth === 0 ? "" : isLast ? "\u2514 " : "\u251C ";
      const barStart = scale(node.start);
      const barEnd = Math.max(barStart + 1, scale(node.end));
      const bar = `${" ".repeat(barStart)}${"\u2588".repeat(Math.min(width, barEnd) - barStart)}`;
      const label = (node.name ?? node.kind).padEnd(10);
      lines.push(`${prefix}${connector}${label} ${node.kind.padEnd(8)} ${bar}`);
      const childPrefix = depth === 0 ? "" : `${prefix}${isLast ? "  " : "\u2502 "}`;
      node.children.forEach(
        (child, index) => renderNode(child, depth + 1, index === node.children.length - 1, childPrefix)
      );
    };
    root.children.forEach(
      (child, index) => renderNode(child, 1, index === root.children.length - 1, "")
    );
    if (options.labels !== false) {
      const markerText = this.markers.map((marker) => `\u25C6 ${marker.name} @ ${Math.round(marker.time)}`).join("   ");
      const cueText = this.cues.map((cue) => `\u25CF ${cue.name} @ ${Math.round(cue.time)}`).join("   ");
      if (markerText) lines.push(markerText);
      if (cueText) lines.push(cueText);
    }
    return lines.join("\n");
  }
  /** How a position string resolved: its absolute time, and (for a label/anchor form) the base it was measured from. */
  explain(position) {
    const previous = this.previousEntry();
    const ms = this.resolvePosition(position, previous);
    const result = {
      ms,
      frame: msToFrame(ms, this.frameRate),
      timecode: formatTimecode(msToTimecode(ms, this.frameRate))
    };
    if (typeof position === "string") {
      const text = position.trim();
      const anchorMatch = text.match(ANCHOR_RE);
      if (anchorMatch) {
        result.base = anchorMatch[1];
        if (anchorMatch[3])
          result.offset = parseTime(anchorMatch[3], this.frameRate) * (anchorMatch[2] === "+=" ? 1 : -1);
      } else {
        const labelMatch = text.match(LABEL_OFFSET_RE);
        if (labelMatch) {
          result.base = labelMatch[1];
          result.offset = parseTime(labelMatch[3], this.frameRate) * (labelMatch[2] === "+=" ? 1 : -1);
        }
      }
    }
    return result;
  }
  // ---- playback (root timelines only) --------------------------------------
  nestedError() {
    return `Timeline${this.name ? ` "${this.name}"` : ""} is nested; control its root transport instead.`;
  }
  get transport() {
    if (this.parentTimeline) throw new Error(this.nestedError());
    if (!this.ownTransport) {
      const transport = new Transport({
        root: this,
        scheduler: this.options.scheduler,
        frameRate: this.frameRate,
        snap: this.options.snap
      });
      this.ownTransport = transport;
      this.ownTransportIsPrivate = true;
    }
    return this.ownTransport;
  }
  /** The state of whichever transport drives this timeline; `'idle'` if none does yet. Reading it has no side effects. */
  get state() {
    return this.rootTransport?.state ?? "idle";
  }
  /** Resolves when this root timeline's transport next stops running. See `Transport.finished`. */
  get finished() {
    return this.transport.finished;
  }
  play() {
    this.autoplayPending = false;
    this.transport.play();
    return this;
  }
  pause() {
    this.autoplayPending = false;
    this.transport.pause();
    return this;
  }
  stop() {
    this.autoplayPending = false;
    this.transport.stop();
    return this;
  }
  reverse() {
    this.transport.reverse();
    return this;
  }
  /** `progress` is a 0..1 fraction of finite total duration; an infinite repeat addresses one authored content cycle. */
  seek(progress) {
    this.transport.seek(Math.max(0, Math.min(1, progress)) * this.seekDuration);
    return this;
  }
  /** Infinite repeats seek within one authored content cycle, like `Tween.seek()`. */
  get seekDuration() {
    const total = this.totalDuration;
    return Number.isFinite(total) ? total : Number.isFinite(this.duration) ? this.duration : 0;
  }
  loop(value = true) {
    return this.configure({ repeat: value ? Infinity : 0 });
  }
  // ---- sampling -------------------------------------------------------------
  sampleAt(localMs, ctx = defaultRenderContext) {
    return this.visit(localMs, ctx, "write");
  }
  get cycle() {
    return {
      duration: this.duration,
      delay: 0,
      repeat: this.options.repeat ?? 0,
      repeatDelay: this.repeatDelay,
      direction: this.options.direction ?? "normal",
      reversed: false
    };
  }
  /**
   * `sampleCycle` measures a lap forwards. Children and cues need the direction-adjusted
   * content clock instead, so an alternate lap runs from the end back to the start.
   */
  contentPosition(localMs) {
    const { cycleTime, iteration, progress } = sampleCycle(this.cycle, localMs);
    const contentTime = this.iterationReversed(iteration) && Number.isFinite(this.duration) ? this.duration - cycleTime : cycleTime;
    return { contentTime, iteration, progress };
  }
  /** Move to a local time: announce what is crossed on the way (cues, `onStart`, `onComplete`), and write values as `pass` says. */
  visit(localMs, ctx, pass) {
    this.visits += 1;
    const visit = this.visits;
    const before = ctx.phase === "before";
    this.followEdits();
    const { contentTime, iteration, progress } = this.contentPosition(localMs);
    const reversed = this.iterationReversed(iteration);
    const total = this.totalDuration;
    const unvisited = this.lastCycleTime == null;
    const looking = unvisited && (before || !ctx.fireCues && localMs <= 0);
    const announcing = ctx.fireCues && !looking;
    const lapStart = !ctx.phase && !reversed && ctx.lapStart;
    const childCtx = ctx.phase || looking || lapStart !== ctx.lapStart ? { ...ctx, phase: void 0, lapStart: lapStart && !looking, fireCues: announcing } : ctx;
    const fromEnd = unvisited && !this.parentTimeline && ctx.direction < 0;
    if (unvisited)
      this.lastIteration = !fromEnd ? 0 : Number.isFinite(total) ? this.cycle.repeat : iteration;
    let from = this.lastCycleTime ?? this.approach(this.lastIteration, fromEnd ? -1 : 1);
    if (announcing) {
      if (iteration !== this.lastIteration) {
        const entrance = this.crossLaps(from, iteration, childCtx);
        if (this.visits !== visit) return contentTime;
        from = entrance;
      }
      this.fireSegment(from, contentTime, ctx);
      if (this.visits !== visit) return contentTime;
    }
    this.lastIteration = iteration;
    this.lastLocal = localMs;
    this.lastCycleTime = before || looking ? null : lapStart ? justBefore(contentTime) : contentTime;
    const previousSample = this.lastSampleMs;
    const unchanged = pass === "write" && !this.changed && previousSample != null && (ctx.phase !== void 0 ? previousSample === localMs : Number.isFinite(total) && localMs > total && previousSample >= total);
    const fills = before ? fillsBackwards(this.options.fill) : ctx.phase !== "after" || fillsForwards(this.options.fill);
    if (pass === "write") {
      this.lastSampleMs = before ? null : localMs;
      this.changed = false;
    }
    if (!unchanged) {
      this.sampleEntries(contentTime, childCtx, from, fills ? pass : "announce");
      if (this.visits !== visit) return contentTime;
      if (!fills) for (const entry of this.entries) entry.phase = void 0;
      if (fills && pass === "write" && this.options.onUpdate) {
        try {
          this.options.onUpdate(contentTime, progress);
        } catch (error) {
          this.report(error, ctx);
        }
        if (this.visits !== visit) return contentTime;
      }
    }
    if (this.lastCycleTime == null) for (const entry of this.entries) entry.reached = void 0;
    if (looking || before || localMs < total || !Number.isFinite(total) || this.nothingToComplete)
      this.completed = false;
    else if (!this.completed) {
      this.completed = true;
      if (announcing && !fromEnd) this.complete(ctx);
    }
    return contentTime;
  }
  complete(ctx) {
    this.completing = true;
    try {
      this.options.onComplete?.();
    } catch (error) {
      this.report(error, ctx);
    } finally {
      this.completing = false;
    }
  }
  /** A root without contents is waiting for them, not finished. */
  get nothingToComplete() {
    return this.isEmpty && !this.parentTimeline;
  }
  get isEmpty() {
    return !this.entries.length && !this.points.length && !this.labels.size;
  }
  /**
   * An item or a callback that throws must not keep its siblings from being sampled, nor the
   * transport from finishing. An offline render has no use for the frames after an error, and a
   * direct `sampleAt()` has a caller to tell: both get the error itself.
   */
  report(error, ctx) {
    if (!ctx.transport || ctx.transport["offlineActive"]) throw error;
    ctx.transport.onError(error);
  }
  /** Where a visit without history enters a lap: outside it, on the side its content moves away from. */
  approach(iteration, direction) {
    return direction >= 0 !== this.iterationReversed(iteration) ? -Infinity : Infinity;
  }
  /** Finish the lap at hand and every whole one before `iteration`. Returns where in that lap the movement continues from. */
  crossLaps(position, iteration, ctx) {
    const visit = this.visits;
    const step = iteration > this.lastIteration ? 1 : -1;
    const listening = this.entries.some(({ item }) => announces(item));
    let from = position;
    let lap = this.lastIteration;
    for (let laps = 1; lap !== iteration; laps += 1) {
      const end = step > 0 !== this.iterationReversed(lap) ? this.duration : 0;
      this.fireSegment(from, end, ctx);
      if (this.visits !== visit) return from;
      if (listening) this.sampleEntries(end, ctx, from, "lap");
      if (this.visits !== visit) return from;
      lap = laps < MAX_LAPS ? lap + step : iteration;
      from = step > 0 !== this.iterationReversed(lap) ? -Infinity : this.duration;
      for (const entry of this.entries) entry.reached = void 0;
    }
    return from;
  }
  /**
   * Bring children to one content time. An item is sampled on every call while
   * the playhead is inside it, and once as the playhead leaves it (its start
   * state when leaving backwards, its end state when leaving forwards), subject to
   * its `fill`. Items that are merely holding a value are written before the ones
   * that are playing, so two items on one target do not fight: the active one wins.
   */
  sampleEntries(contentTime, ctx, from, pass) {
    const visit = this.visits;
    let enteringBefore;
    let enteringAfter;
    let active = 0;
    for (const entry of this.entries) {
      const phase = phaseAt(entry, contentTime);
      if (phase === "active") {
        active += 1;
        continue;
      }
      if (entry.reached === phase && !(pass === "write" && needsWriting(entry, phase))) continue;
      if (phase === "before") (enteringBefore ??= []).push(entry);
      else (enteringAfter ??= []).push(entry);
    }
    if (enteringBefore) {
      enteringBefore.sort((a, b) => b.start - a.start);
      const outside = { ...ctx, phase: "before" };
      for (const entry of enteringBefore) {
        this.sampleEntry(entry, "before", 0, outside, contentTime, from, pass);
        if (this.visits !== visit) return;
      }
    }
    if (enteringAfter) {
      enteringAfter.sort((a, b) => a.end - b.end);
      const outside = { ...ctx, phase: "after" };
      for (const entry of enteringAfter) {
        const end = entry.item.totalDuration;
        this.sampleEntry(entry, "after", end, outside, contentTime, from, pass);
        if (this.visits !== visit) return;
      }
    }
    if (!active) return;
    for (const entry of this.entries) {
      if (phaseAt(entry, contentTime) !== "active") continue;
      const local = localTime(entry, contentTime);
      this.sampleEntry(entry, "active", local, ctx, contentTime, from, pass);
      if (this.visits !== visit) return;
    }
  }
  sampleEntry(entry, phase, local, ctx, contentTime, from, pass) {
    const visit = this.visits;
    const { item } = entry;
    const stale = phase === "active" || needsWriting(entry, phase);
    const ended = phase === "after" || phase === "active" && local >= item.totalDuration;
    const previous = entry.reached ?? reachedAt(entry, from);
    if (item instanceof _Timeline) {
      if (entry.reached === void 0) item.placeAt(localTime(entry, from));
      entry.reached = phase;
      if (pass === "write" && stale) {
        entry.phase = phase;
        entry.sampledAt = phase === "active" ? local : void 0;
      }
      item.visit(local, ctx, pass === "write" && !stale ? "announce" : pass);
      return;
    }
    entry.reached = ctx.lapStart && local === 0 ? "before" : ended ? "after" : phase;
    const announcing = ctx.fireCues && contentTime >= from;
    const completes = announcing && ended && previous !== "after" && Boolean(item.onComplete);
    if (announcing && previous === "before" && phase !== "before" && item.onStart) {
      this.announce(item, item.onStart, ctx);
      if (this.visits !== visit) return;
    }
    if (stale && (pass === "write" || pass === "lap" && completes)) {
      const held = phase !== "active" && (entry.sampledAt === local || !(phase === "before" ? fillsBackwards(item.fill) : fillsForwards(item.fill)));
      entry.phase = phase;
      entry.sampledAt = phase === "active" ? local : void 0;
      if (!held) {
        try {
          item.sampleAt(local, ctx);
        } catch (error) {
          this.report(error, ctx);
        }
        if (this.visits !== visit) return;
      }
    }
    if (completes) this.announce(item, item.onComplete, ctx);
  }
  announce(item, handler, ctx) {
    try {
      handler.call(item, item);
    } catch (error) {
      this.report(error, ctx);
    }
  }
  reset() {
    this.visits += 1;
    this.forgetHistory();
    this.lastSampleMs = null;
    for (const point of this.points) point.fired = false;
    for (const entry of this.entries) {
      entry.phase = void 0;
      entry.sampledAt = void 0;
      entry.item.reset?.();
    }
  }
  /** Nothing has been crossed yet. What has been written still stands. */
  forgetHistory() {
    this.lastCycleTime = null;
    this.lastIteration = 0;
    this.completed = false;
    for (const entry of this.entries) entry.reached = void 0;
  }
  /** Reset cue state for a fresh inclusive offline range without sampling values
   * or invoking update/completion handlers during crossing-history preparation.
   */
  resetBefore(localMs) {
    this.reset();
    if (localMs > 0) this.placeAt(localMs - Math.max(1e-6, localMs * 4e-9));
  }
  /**
   * An edit is not a movement: whatever it puts behind the playhead counts as crossed. When the laps
   * now fold differently, the same local time lies elsewhere in the contents, so take that up first.
   */
  followEdits() {
    if (this.placedRevision === this.revisionCount) return;
    this.placedRevision = this.revisionCount;
    if (this.lastCycleTime == null) return;
    const { contentTime, iteration } = this.contentPosition(this.lastLocal);
    if (iteration === this.lastIteration && Math.abs(contentTime - this.lastCycleTime) < 1e-6)
      return;
    const { completed } = this;
    this.placeAt(this.lastLocal);
    this.completed &&= completed;
  }
  /** Take up a position silently: everything up to it counts as crossed. Children follow when they are next visited. */
  placeAt(localMs) {
    this.forgetHistory();
    const time = Math.min(localMs, this.totalDuration);
    if (localMs < 0 || !Number.isFinite(time)) return;
    const { contentTime, iteration } = this.contentPosition(time);
    this.lastLocal = time;
    this.lastCycleTime = contentTime;
    this.lastIteration = iteration;
    this.completed = localMs >= this.totalDuration;
  }
  iterationReversed(iteration) {
    return this.options.direction === "alternate" && iteration % 2 === 1;
  }
  fireSegment(fromT, toT, ctx) {
    if (toT === fromT || !this.points.length) return;
    const visit = this.visits;
    const forward = toT > fromT;
    const ordered = forward ? this.points : [...this.points].reverse();
    for (const point of ordered) {
      const crossed = forward ? point.time > fromT && point.time <= toT : point.time <= fromT && point.time > toT;
      if (!crossed) continue;
      if (point.once && point.fired) continue;
      const handler = forward ? point.onForward : point.onBackward;
      if (!handler) continue;
      point.fired = true;
      const event = {
        name: point.name,
        time: point.time,
        direction: forward ? 1 : -1,
        payload: point.payload,
        timeline: this,
        frame: ctx.frame
      };
      try {
        handler(event);
        this.rootTransport?.noteCue(event);
      } catch (err) {
        (this.rootTransport?.onError ?? defaultOnError)(err);
      }
      if (this.visits !== visit) return;
    }
  }
  // ---- positions --------------------------------------------------------
  resolvePosition(at, previous, labels = this.labels) {
    if (at == null) return previous?.end ?? 0;
    if (typeof at === "number") return Math.max(0, at);
    const text = at.trim();
    const anchorMatch = text.match(ANCHOR_RE);
    if (anchorMatch) {
      const [, anchor, op, offsetText] = anchorMatch;
      const base2 = anchor === "<" ? previous?.start ?? 0 : previous?.end ?? 0;
      if (!op) return Math.max(0, base2);
      return Math.max(0, base2 + parseTime(offsetText, this.frameRate) * (op === "+=" ? 1 : -1));
    }
    if (TIME_LITERAL_RE.test(text)) return Math.max(0, parseTime(text, this.frameRate));
    if (!labels.has(text) && text !== "" && Number.isFinite(Number(text)))
      return Math.max(0, Number(text));
    const labelMatch = text.match(LABEL_OFFSET_RE);
    const labelName = labelMatch ? labelMatch[1] : text;
    const base = labels.get(labelName);
    if (base == null) throw new Error(`Unknown timeline label: ${at}`);
    if (!labelMatch) return Math.max(0, base);
    return Math.max(
      0,
      base + parseTime(labelMatch[3], this.frameRate) * (labelMatch[2] === "+=" ? 1 : -1)
    );
  }
};
function assertPosition(at) {
  if (typeof at === "number" && !Number.isFinite(at))
    throw new RangeError(
      `Timeline position must be a finite number, a time, a label or an anchor; got ${at}`
    );
}
function needsWriting(entry, phase) {
  return entry.phase !== phase || entry.item instanceof Timeline && entry.item["changed"];
}
function announces(item) {
  if (!(item instanceof Timeline)) return Boolean(item.onStart || item.onComplete);
  return item["points"].length > 0 || Boolean(item.options.onComplete) || item["entries"].some((entry) => announces(entry.item));
}
function defaultOnError(err) {
  console.error(err);
}

// src/offline.ts
var OfflineTransport = class extends Transport {
  attach(output) {
    return attachForOffline(this, output, (o) => super.attach(o));
  }
};
function resolveOfflineTransport(source, options) {
  if (source instanceof Timeline && source.parent)
    throw new Error("Offline rendering requires a root timeline, not a nested child.");
  const transport = source instanceof Transport ? source : source.rootTransport ?? new OfflineTransport({ root: source, frameRate: options.frameRate ?? source.frameRate });
  if (options.frameRate !== void 0) {
    const rate = frameRate(options.frameRate);
    if (rate.num !== transport.frameRate.num || rate.den !== transport.frameRate.den || rate.dropFrame !== transport.frameRate.dropFrame)
      throw new Error(
        "Offline frame rate must match the owning transport frame rate. Create a fresh source to export at another rate."
      );
  }
  return transport;
}
var warnedOffline = /* @__PURE__ */ new WeakSet();
function attachForOffline(transport, output, doAttach = (o) => transport.attach(o)) {
  if (output.supportsOffline === false) {
    if (!warnedOffline.has(output)) {
      warnedOffline.add(output);
      console.warn(
        `renderFrames/frames: output${output.name ? ` "${output.name}"` : ""} does not support offline rendering and was skipped.`
      );
    }
    return () => {
    };
  }
  return doAttach(output);
}
function resolveRange(transport, rate, options) {
  const from = options.from != null ? parseTime(options.from, rate) : 0;
  const to = options.to != null ? parseTime(options.to, rate) : transport.duration;
  if (!Number.isFinite(to))
    throw new Error(
      "renderFrames/frames: the transport has an infinite duration; pass an explicit `to`."
    );
  if (!Number.isFinite(from) || from < 0 || to < from || to > transport.duration)
    throw new Error(
      "renderFrames/frames: range must be finite, non-negative, ordered, and within the transport duration."
    );
  if (!Number.isSafeInteger(msToFrame(from, rate)) || !Number.isSafeInteger(msToFrame(to, rate) + 1))
    throw new Error("renderFrames/frames: range exceeds safe integer frame indices.");
  return { from, to };
}
var sampledOffline = /* @__PURE__ */ new WeakSet();
function prepareRange(transport, from, startTime) {
  if (from <= 0 || !sampledOffline.has(transport)) {
    transport.root.resetBefore(startTime);
  }
  sampledOffline.add(transport);
}
function frameCeil(ms, rate) {
  const frame = msToFrame(ms, rate);
  return frameToMs(frame, rate) < ms - 1e-6 ? frame + 1 : frame;
}
async function renderFrames(source, onFrame, options = {}) {
  const transport = resolveOfflineTransport(source, options);
  const rate = options.frameRate ? frameRate(options.frameRate) : transport.frameRate;
  const { from, to } = resolveRange(transport, rate, options);
  const release = transport.beginOffline();
  const detachers = [];
  let latest;
  const unsubscribe = transport.subscribe((info) => {
    latest = info;
  });
  let count = 0;
  let failure;
  try {
    for (const output of options.outputs ?? []) detachers.push(attachForOffline(transport, output));
    const startFrame = msToFrame(from, rate);
    const endFrame = frameCeil(to, rate) + (options.includeEnd ? 1 : 0);
    prepareRange(transport, from, frameToMs(startFrame, rate));
    for (let frame = startFrame; frame < endFrame; frame += 1) {
      if (options.signal?.aborted) break;
      transport.seek(frameToMs(frame, rate), { cues: "fire" });
      const result = onFrame(latest);
      if (result) await result;
      count += 1;
      if (options.yieldEvery && count % options.yieldEvery === 0)
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
    }
  } catch (error) {
    failure = { error };
  }
  unsubscribe();
  const cleanupErrors = [];
  for (const detach of detachers) {
    try {
      detach();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  release();
  if (failure) throw failure.error;
  if (cleanupErrors.length === 1) throw cleanupErrors[0];
  if (cleanupErrors.length > 1)
    throw new AggregateError(cleanupErrors, "Offline output cleanup failed.");
  return { frames: count, from, to };
}
function* frames(source, options = {}) {
  const transport = resolveOfflineTransport(source, options);
  const rate = options.frameRate ? frameRate(options.frameRate) : transport.frameRate;
  const { from, to } = resolveRange(transport, rate, options);
  const release = transport.beginOffline();
  let latest;
  const unsubscribe = transport.subscribe((info) => {
    latest = info;
  });
  try {
    const startFrame = msToFrame(from, rate);
    const endFrame = frameCeil(to, rate) + (options.includeEnd ? 1 : 0);
    prepareRange(transport, from, frameToMs(startFrame, rate));
    for (let frame = startFrame; frame < endFrame; frame += 1) {
      transport.seek(frameToMs(frame, rate), { cues: "fire" });
      yield latest;
    }
  } finally {
    unsubscribe();
    release();
  }
}

// src/dom.ts
var TRANSFORM_ORDER = [
  "x",
  "y",
  "z",
  "rotate",
  "rotateX",
  "rotateY",
  "skewX",
  "skewY",
  "scale",
  "scaleX",
  "scaleY"
];
var transformKeys = new Set(TRANSFORM_ORDER);
var transformFunctions = {
  translateX: "x",
  translateY: "y",
  translateZ: "z"
};
var unitless = /* @__PURE__ */ new Set([
  "animationIterationCount",
  "aspectRatio",
  "borderImageOutset",
  "borderImageSlice",
  "borderImageWidth",
  "boxFlex",
  "boxFlexGroup",
  "boxOrdinalGroup",
  "columnCount",
  "columns",
  "fillOpacity",
  "flex",
  "flexGrow",
  "flexNegative",
  "flexOrder",
  "flexPositive",
  "flexShrink",
  "floodOpacity",
  "fontSizeAdjust",
  "fontWeight",
  "gridArea",
  "gridColumn",
  "gridColumnEnd",
  "gridColumnSpan",
  "gridColumnStart",
  "gridRow",
  "gridRowEnd",
  "gridRowSpan",
  "gridRowStart",
  "lineClamp",
  "lineHeight",
  "opacity",
  "order",
  "orphans",
  "scale",
  "scaleX",
  "scaleY",
  "stopOpacity",
  "strokeDasharray",
  "strokeDashoffset",
  "strokeMiterlimit",
  "strokeOpacity",
  "strokeWidth",
  "tabSize",
  "widows",
  "zIndex",
  "zoom"
]);
var cssName = (key) => key.startsWith("--") ? key : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
function transformFunction(key, value) {
  const unit2 = key.startsWith("rotate") || key.startsWith("skew") ? "deg" : key.startsWith("scale") ? "" : "px";
  const name = key === "x" ? "translateX" : key === "y" ? "translateY" : key === "z" ? "translateZ" : key;
  return `${name}(${typeof value === "number" ? `${value}${unit2}` : value})`;
}
var transformList = (values) => TRANSFORM_ORDER.filter((key) => values[key] !== void 0).map((key) => transformFunction(key, values[key])).join(" ");
var cssValue = (key, value) => typeof value !== "number" || key.startsWith("--") || unitless.has(key) ? String(value) : `${value}px`;
var written = /* @__PURE__ */ new WeakMap();
function transformValues(node) {
  const record = written.get(node);
  return record && record.inline === node.style?.transform ? record.values : readInlineTransform(node);
}
function writeStyle(node, values) {
  let transform;
  for (const [key, value] of Object.entries(values)) {
    if (transformKeys.has(key)) (transform ??= { ...transformValues(node) })[key] = value;
    else node.style.setProperty(cssName(key), cssValue(key, value));
  }
  if (!transform) return;
  node.style.transform = transformList(transform);
  written.set(node, { values: transform, inline: node.style.transform });
}
function styleFor(values) {
  const style = {};
  for (const [key, value] of Object.entries(values))
    if (!transformKeys.has(key)) style[key] = cssValue(key, value);
  const transform = transformList(values);
  if (transform) style.transform = transform;
  return style;
}
function readInlineTransform(node) {
  const values = {};
  const inline = node.style?.transform;
  if (!inline) return values;
  for (const match of inline.matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const key = transformFunctions[match[1]] ?? match[1];
    if (!transformKeys.has(key)) continue;
    const text = match[2].trim();
    const numeric = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(px|deg)?$/i.exec(text);
    values[key] = numeric ? Number(numeric[1]) : text;
  }
  return values;
}
function readStyle(node, target) {
  const computed = getComputedStyle(node);
  const inline = transformValues(node);
  const values = {};
  for (const key of Object.keys(target)) {
    if (transformKeys.has(key)) {
      values[key] = inline[key] ?? (key.startsWith("scale") ? 1 : 0);
      continue;
    }
    const value = computed.getPropertyValue(cssName(key));
    const trimmed = value.trim();
    if (trimmed !== "" && !Number.isNaN(Number(trimmed))) values[key] = Number(trimmed);
    else if (typeof target[key] === "number" && /^-?(?:\d+\.?\d*|\.\d+)px$/i.test(trimmed))
      values[key] = parseFloat(trimmed);
    else values[key] = value;
  }
  return values;
}
function styleTrack(node, keyframes, options = {}) {
  return new Track({
    ...options,
    keyframes,
    apply: (value) => writeStyle(node, value)
  });
}

// src/outputs.ts
function drawOutput(draw, options = {}) {
  return { name: options.name ?? "draw", onTick: draw };
}
function signalOutput(send, options = {}) {
  return {
    name: options.name ?? "signal",
    onTick(info) {
      for (const cue of info.cues ?? []) {
        if (options.filter && !options.filter(cue)) continue;
        const signal = cue.payload && typeof cue.payload === "object" && "signal" in cue.payload ? cue.payload.signal : cue.payload;
        send(signal, cue, info);
      }
    }
  };
}

// src/sheet.ts
var CUE_SHEET_SCHEMA = "dhaakon-motion/cue-sheet/2";
var CUE_SHEET_SCHEMA_V1 = "dhaakon-motion/cue-sheet/1";
var targetKeys = /* @__PURE__ */ new WeakMap();
var toRepeat = (repeat) => repeat === "infinite" ? Infinity : repeat;
var fromRepeat = (repeat) => repeat === Infinity ? "infinite" : repeat;
var PLACEMENT_KEYS = ["type", "name", "at"];
var SHEET_KEYS = {
  $: [
    "$schema",
    "name",
    "frameRate",
    "repeat",
    "repeatDelay",
    "direction",
    "markers",
    "cues",
    "regions",
    "items"
  ],
  timeline: [
    ...PLACEMENT_KEYS,
    "frameRate",
    "repeat",
    "repeatDelay",
    "direction",
    "fill",
    "markers",
    "cues",
    "regions",
    "items"
  ],
  tween: [
    ...PLACEMENT_KEYS,
    "target",
    "from",
    "to",
    "duration",
    "delay",
    "repeat",
    "repeatDelay",
    "direction",
    "easing",
    "fill"
  ],
  track: [
    ...PLACEMENT_KEYS,
    "target",
    "delay",
    "repeat",
    "repeatDelay",
    "direction",
    "easing",
    "fill",
    "keyframes"
  ],
  spring: [
    ...PLACEMENT_KEYS,
    "target",
    "from",
    "to",
    "velocity",
    "stiffness",
    "damping",
    "mass",
    "restDelta",
    "restSpeed",
    "bounce",
    "duration",
    "fill"
  ],
  inertia: [
    ...PLACEMENT_KEYS,
    "target",
    "from",
    "velocity",
    "power",
    "timeConstant",
    "min",
    "max",
    "restDelta",
    "bounce",
    "fill"
  ],
  keyframe: ["at", "value", "easing"],
  markers: ["name", "at", "color", "payload"],
  cues: ["name", "at", "payload", "once"],
  regions: ["name", "from", "to", "payload", "once"],
  bounce: ["stiffness", "damping", "mass", "restDelta", "restSpeed"]
};
var FRAME_RATE_KEYS = ["num", "den", "dropFrame", "fps", "label"];
var SPRING_EASING_KEYS = ["stiffness", "damping", "mass"];
function migrateSheet(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) || input.$schema !== CUE_SHEET_SCHEMA_V1)
    return input;
  const pick = (source, keys) => Object.fromEntries(Object.entries(source).filter(([key]) => keys.includes(key)));
  const isRecord = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
  const list = (value, keys) => Array.isArray(value) ? value.map((entry) => isRecord(entry) ? withParts(pick(entry, keys)) : entry) : value;
  const withParts = (output) => {
    if (isRecord(output.frameRate)) output.frameRate = pick(output.frameRate, FRAME_RATE_KEYS);
    const { easing } = output;
    if (Array.isArray(easing) && easing[0] === "spring")
      output.easing = easing.map(
        (part) => isRecord(part) ? pick(part, SPRING_EASING_KEYS) : part
      );
    return output;
  };
  const timeline = (source, keys) => {
    const output = withParts(pick(source, keys));
    for (const field of ["markers", "cues", "regions"])
      if (output[field] !== void 0) output[field] = list(output[field], SHEET_KEYS[field]);
    if (Array.isArray(output.items)) output.items = output.items.map(item);
    return output;
  };
  const item = (source) => {
    if (!isRecord(source)) return source;
    if (source.type === "timeline") return timeline(source, SHEET_KEYS.timeline);
    const keys = typeof source.type === "string" && Object.hasOwn(SHEET_KEYS, source.type) ? SHEET_KEYS[source.type] : void 0;
    if (!keys || source.type === "$") return source;
    const output = withParts(pick(source, keys));
    if (source.type === "tween" && source.yoyo === true && output.direction === void 0)
      output.direction = "alternate";
    if (source.type === "track" && Array.isArray(output.keyframes))
      output.keyframes = list(output.keyframes, SHEET_KEYS.keyframe);
    return output;
  };
  return { ...timeline(input, SHEET_KEYS.$), $schema: CUE_SHEET_SCHEMA };
}
var authoredSheets = /* @__PURE__ */ new WeakMap();
function cloneAuthored(value, freeze = false) {
  if (!value || typeof value !== "object") return value;
  const copy = Array.isArray(value) ? value.map((entry) => cloneAuthored(entry, freeze)) : Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, cloneAuthored(entry, freeze)])
  );
  return freeze ? Object.freeze(copy) : copy;
}
function resolveEasingWithBindings(input, easings) {
  if (input == null) return void 0;
  if (typeof input === "string" && easings && Object.hasOwn(easings, input)) return easings[input];
  return resolveEasing(input);
}
function resolveTarget(key, bindings, strict, path) {
  if (key == null) return void 0;
  const target = bindings.targets && Object.hasOwn(bindings.targets, key) ? bindings.targets[key] : void 0;
  if (target == null) {
    const message = `${path}: unknown target "${key}"`;
    if (strict) throw new Error(message);
    console.warn(`loadSheet: ${message}; skipping the write.`);
    return void 0;
  }
  return target instanceof MotionValue ? (value) => target.set(value) : target;
}
function buildItem(item, bindings, strict, path, rate) {
  if (item.type === "tween") {
    const tween_ = item;
    const write = resolveTarget(tween_.target, bindings, strict, path);
    const tween = new Tween({
      name: tween_.name,
      from: tween_.from,
      to: tween_.to,
      duration: tween_.duration,
      delay: tween_.delay,
      repeat: toRepeat(tween_.repeat),
      repeatDelay: tween_.repeatDelay,
      frameRate: rate,
      direction: tween_.direction,
      fill: tween_.fill,
      easing: resolveEasingWithBindings(tween_.easing, bindings.easings),
      onUpdate: write ? (value) => write(value) : void 0
    });
    if (tween_.target) targetKeys.set(tween, tween_.target);
    return tween;
  }
  if (item.type === "track") {
    const track_ = item;
    const write = resolveTarget(track_.target, bindings, strict, path);
    const track2 = new Track({
      name: track_.name,
      frameRate: rate,
      keyframes: track_.keyframes.map((k) => ({
        at: k.at,
        value: k.value,
        easing: resolveEasingWithBindings(k.easing, bindings.easings)
      })),
      delay: track_.delay,
      repeat: toRepeat(track_.repeat),
      repeatDelay: track_.repeatDelay,
      direction: track_.direction ?? "normal",
      fill: track_.fill,
      easing: resolveEasingWithBindings(track_.easing, bindings.easings),
      apply: write ?? (() => {
      })
    });
    if (track_.target) targetKeys.set(track2, track_.target);
    return track2;
  }
  if (item.type === "timeline") {
    return buildTimeline(item, bindings, strict, path, rate);
  }
  if (item.type === "spring") {
    const spring_ = item;
    const write = resolveTarget(spring_.target, bindings, strict, path);
    const spring2 = new SpringItem({
      name: spring_.name,
      from: spring_.from,
      to: spring_.to,
      velocity: spring_.velocity,
      stiffness: spring_.stiffness,
      damping: spring_.damping,
      mass: spring_.mass,
      restDelta: spring_.restDelta,
      restSpeed: spring_.restSpeed,
      bounce: spring_.bounce,
      duration: spring_.duration,
      fill: spring_.fill,
      frameRate: rate,
      onUpdate: write ? (value) => write(value) : void 0
    });
    if (spring_.target) targetKeys.set(spring2, spring_.target);
    return spring2;
  }
  if (item.type === "inertia") {
    const inertia_ = item;
    const write = resolveTarget(inertia_.target, bindings, strict, path);
    const inertia = new InertiaItem({
      name: inertia_.name,
      from: inertia_.from,
      velocity: inertia_.velocity,
      power: inertia_.power,
      timeConstant: inertia_.timeConstant,
      min: inertia_.min,
      max: inertia_.max,
      restDelta: inertia_.restDelta,
      bounce: inertia_.bounce === false ? false : inertia_.bounce ? { ...inertia_.bounce } : void 0,
      fill: inertia_.fill,
      onUpdate: write ? (value) => write(value) : void 0
    });
    if (inertia_.target) targetKeys.set(inertia, inertia_.target);
    return inertia;
  }
  const built = bindings.createItem?.(item, { bindings, strict });
  if (built) return built;
  const message = `${path}: unknown item type "${item.type}"`;
  if (strict) throw new Error(message);
  console.warn(`loadSheet: ${message}; skipping it. Pass bindings.createItem to handle it.`);
  return void 0;
}
function applyMarkersCuesRegions(timeline, sheet, bindings) {
  for (const marker of sheet.markers ?? [])
    timeline.marker(marker.name, marker.at, { color: marker.color, payload: marker.payload });
  for (const cue of sheet.cues ?? []) {
    const handler = (bindings.cues && Object.hasOwn(bindings.cues, cue.name) ? bindings.cues[cue.name] : void 0) ?? (() => {
    });
    const options = { payload: cue.payload, once: cue.once };
    timeline.cue(cue.name, cue.at, handler, options);
  }
  for (const region of sheet.regions ?? []) {
    timeline.region(region.name, region.from, region.to, {
      payload: region.payload,
      once: region.once,
      onEnter: bindings.cues?.[`${region.name}:enter`],
      onExit: bindings.cues?.[`${region.name}:exit`]
    });
  }
}
function buildTimeline(sheet, bindings, strict, path, inheritedRate) {
  const rate = sheet.frameRate ?? inheritedRate;
  const options = {
    name: sheet.name,
    frameRate: rate,
    repeat: toRepeat(sheet.repeat),
    repeatDelay: sheet.repeatDelay,
    direction: sheet.direction,
    fill: sheet.fill
  };
  const timeline = new Timeline(options);
  applyMarkersCuesRegions(timeline, sheet, bindings);
  sheet.items.forEach((item, index) => {
    const item_ = item;
    const built = buildItem(item, bindings, strict, `${path}.items[${index}]`, rate);
    if (built) timeline.add(built, item_.at);
  });
  return timeline;
}
function loadSheet(sheet, bindings = {}, options = {}) {
  if (typeof sheet === "string" && sheet.length > (options.limits?.maxStringLength ?? DEFAULT_SHEET_LIMITS.maxStringLength))
    throw new Error("loadSheet: input exceeds maxStringLength");
  const parsed = typeof sheet === "string" ? JSON.parse(sheet) : sheet;
  const strict = options.strict ?? true;
  const validated = validateSheet(parsed, {
    limits: options.limits,
    easings: bindings.easings,
    allowExtensions: Boolean(bindings.createItem) || !strict
  });
  if (!validated.ok) {
    const message = validated.errors.map((e) => `${e.path}: ${e.message}`).join("\n");
    throw new Error(`loadSheet: invalid cue sheet:
${message}`);
  }
  const snapshot = cloneAuthored(validated.sheet, true);
  const timeline = buildTimeline(cloneAuthored(snapshot), bindings, strict, "$", void 0);
  authoredSheets.set(timeline, snapshot);
  return timeline;
}
function saveSheet(timeline, options = {}) {
  const authored = authoredSheets.get(timeline);
  if (options.source !== "runtime" && authored) return cloneAuthored(authored);
  const metadata = timeline.serializationMetadata();
  return {
    $schema: CUE_SHEET_SCHEMA,
    ...timeline.name ? { name: timeline.name } : {},
    frameRate: timeline.frameRate,
    ...timeline.options.repeat ? { repeat: fromRepeat(timeline.options.repeat) } : {},
    ...timeline.options.repeatDelay ? { repeatDelay: timeline.options.repeatDelay } : {},
    ...timeline.options.direction === "alternate" ? { direction: "alternate" } : {},
    ...timeline.markers.length ? {
      markers: timeline.markers.map((m) => ({
        name: m.name,
        at: m.time,
        ...m.color ? { color: m.color } : {},
        ...m.payload !== void 0 ? { payload: m.payload } : {}
      }))
    } : {},
    ...metadata.cues.length ? { cues: metadata.cues } : {},
    ...metadata.regions.length ? { regions: metadata.regions } : {},
    items: timeline.items.map(({ item, start }) => saveItem(item, start))
  };
}
function saveItem(item, at) {
  const target = targetKeys.get(item);
  if (item instanceof Timeline) {
    const { $schema: _, ...nested } = saveSheet(item, { source: "runtime" });
    return {
      ...nested,
      type: "timeline",
      at,
      ...item.fill !== "both" ? { fill: item.fill } : {}
    };
  }
  if (item instanceof Tween) {
    return {
      type: "tween",
      ...item.name ? { name: item.name } : {},
      at,
      ...target ? { target } : {},
      from: item.from,
      to: item.toValue,
      duration: item.duration,
      ...item.delay ? { delay: item.delay } : {},
      ...item.repeat ? { repeat: fromRepeat(item.repeat) } : {},
      ...item.repeatDelay ? { repeatDelay: item.repeatDelay } : {},
      ...item.direction !== "normal" ? { direction: item.direction } : {},
      ...item.fill !== "both" ? { fill: item.fill } : {},
      ...serializeEasing(item.easing) !== void 0 ? { easing: serializeEasing(item.easing) } : {}
    };
  }
  if (item instanceof Track) {
    const { repeat, ...options } = item.serializationOptions();
    return {
      type: "track",
      ...item.name ? { name: item.name } : {},
      at,
      ...target ? { target } : {},
      ...options,
      repeat: fromRepeat(repeat),
      ...item.fill !== "both" ? { fill: item.fill } : {}
    };
  }
  if (item instanceof SpringItem) {
    const options = item.options;
    return {
      type: "spring",
      ...item.name ? { name: item.name } : {},
      at,
      ...target ? { target } : {},
      from: item.from,
      to: item.to,
      velocity: item.initialVelocity,
      ...options.stiffness != null ? { stiffness: options.stiffness } : {},
      ...options.damping != null ? { damping: options.damping } : {},
      ...options.mass != null ? { mass: options.mass } : {},
      ...options.restDelta != null ? { restDelta: options.restDelta } : {},
      ...options.restSpeed != null ? { restSpeed: options.restSpeed } : {},
      ...options.bounce != null ? { bounce: options.bounce } : {},
      ...options.duration != null ? { duration: options.duration } : {},
      ...item.fill !== "both" ? { fill: item.fill } : {}
    };
  }
  if (item instanceof InertiaItem) {
    const options = item.options;
    return {
      type: "inertia",
      ...item.name ? { name: item.name } : {},
      at,
      ...target ? { target } : {},
      from: item.from,
      velocity: item.initialVelocity,
      ...options.power != null ? { power: options.power } : {},
      ...options.timeConstant != null ? { timeConstant: options.timeConstant } : {},
      ...options.min != null ? { min: options.min } : {},
      ...options.max != null ? { max: options.max } : {},
      ...options.restDelta != null ? { restDelta: options.restDelta } : {},
      ...options.bounce === false ? { bounce: false } : options.bounce ? {
        bounce: Object.fromEntries(
          Object.entries(options.bounce).filter(
            ([key, value]) => SHEET_KEYS.bounce.includes(key) && typeof value === "number"
          )
        )
      } : {},
      ...item.fill !== "both" ? { fill: item.fill } : {}
    };
  }
  return { type: item.kind, ...item.name ? { name: item.name } : {}, at };
}
var DEFAULT_SHEET_LIMITS = Object.freeze({
  maxDepth: 32,
  maxNodes: 2e5,
  maxItems: 1e4,
  maxKeyframes: 1e5,
  maxStringLength: 1e6
});
function validateSheet(input, options = {}) {
  const errors = [];
  const push = (path, message) => {
    if (errors.length < 50) errors.push({ path, message });
  };
  const limits = { ...DEFAULT_SHEET_LIMITS, ...options.limits };
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 1)
      push(`$.limits.${name}`, "must be a positive safe integer");
  }
  if (errors.length) return { ok: false, errors };
  const isRecord = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));
  const ancestors = /* @__PURE__ */ new Set();
  let nodes = 0;
  let characters = 0;
  const preflight = (value, path, depth) => {
    if (errors.length) return;
    if (++nodes > limits.maxNodes || depth > limits.maxDepth) {
      push(path, "exceeds maxNodes or maxDepth");
      return;
    }
    if (typeof value === "string") {
      characters += value.length;
      if (characters > limits.maxStringLength) push(path, "exceeds maxStringLength");
      return;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value) && !(/^\$(?:\.items\[\d+\])*\.repeat$/.test(path) && value === Infinity))
        push(path, "must be finite");
      return;
    }
    if (typeof value === "function") {
      if (!path.endsWith(".easing")) push(path, "functions are only supported as host easings");
      return;
    }
    if (typeof value === "bigint" || typeof value === "symbol") {
      push(path, "must be JSON-compatible data");
      return;
    }
    if (!value || typeof value !== "object") return;
    if (ancestors.has(value)) {
      push(path, "cyclic data is not supported");
      return;
    }
    if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
      push(path, "must be a plain data object");
      return;
    }
    if (Array.isArray(value) && value.length > limits.maxNodes - nodes) {
      push(path, "exceeds maxNodes");
      return;
    }
    const keys = Reflect.ownKeys(value).filter(
      (key) => !(Array.isArray(value) && key === "length")
    );
    if (keys.length > limits.maxNodes - nodes) {
      push(path, "exceeds maxNodes");
      return;
    }
    ancestors.add(value);
    for (const key of keys) {
      if (typeof key !== "string") {
        push(path, "symbol keys are not supported");
        break;
      }
      if (["__proto__", "prototype", "constructor"].includes(key)) {
        push(`${path}.${key}`, "reserved property is not supported");
        break;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!("value" in descriptor)) {
        push(`${path}.${key}`, "accessors are not supported");
        break;
      }
      if (!descriptor.enumerable) {
        push(`${path}.${key}`, "non-enumerable fields are not supported");
        break;
      }
      preflight(
        descriptor.value,
        Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`,
        depth + 1
      );
      if (errors.length) break;
    }
    ancestors.delete(value);
  };
  preflight(input, "$", 0);
  if (errors.length) return { ok: false, errors };
  if (!isRecord(input)) return { ok: false, errors: [{ path: "$", message: "must be an object" }] };
  input = migrateSheet(input);
  if (!isRecord(input)) return { ok: false, errors: [{ path: "$", message: "must be an object" }] };
  if (input.$schema !== CUE_SHEET_SCHEMA)
    push(
      "$.$schema",
      `must be "${CUE_SHEET_SCHEMA}" (version 1 sheets are upgraded automatically)`
    );
  const known = (value, path, keys) => {
    for (const key of Object.keys(value))
      if (!keys.includes(key)) push(`${path}.${key}`, `unknown property "${key}"`);
  };
  const string = (value, path, required = false) => {
    if ((required || value !== void 0) && (typeof value !== "string" || !value))
      push(path, "must be a non-empty string");
  };
  const number = (value, path, minimum = -Infinity) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < minimum)
      push(path, `must be a finite number >= ${minimum}`);
  };
  const valueShape = (value, path, optional = false) => {
    if (value === void 0 && optional) return;
    if (typeof value === "number" || typeof value === "string" || typeof value === "boolean")
      return;
    if (Array.isArray(value)) {
      value.forEach((entry, index) => valueShape(entry, `${path}[${index}]`));
      return;
    }
    if (isRecord(value)) {
      Object.entries(value).forEach(([key, entry]) => valueShape(entry, `${path}.${key}`, true));
      return;
    }
    push(path, "must be a motion value (number, string, boolean, array or object)");
  };
  const easing = (value, path) => {
    if (value === void 0) return;
    if (!(typeof value === "function" || typeof value === "string" && value.length || Array.isArray(value))) {
      push(path, "must be an easing name, function or descriptor");
      return;
    }
    if (Array.isArray(value) && value[0] === "spring" && isRecord(value[1]))
      known(value[1], `${path}[1]`, SPRING_EASING_KEYS);
    if (typeof value === "string" && options.easings && Object.hasOwn(options.easings, value)) {
      if (typeof options.easings[value] !== "function")
        push(path, "bound easing must be a function");
      return;
    }
    try {
      resolveEasing(value);
    } catch (error) {
      push(path, error.message);
    }
  };
  const time = (value, path, rate) => {
    try {
      if (typeof value !== "number" && typeof value !== "string")
        throw new Error("must be a time value");
      const resolved = parseTime(value, rate);
      if (!Number.isFinite(resolved) || resolved < 0)
        throw new Error("must be a finite non-negative time");
      return resolved;
    } catch (error) {
      push(path, error.message);
      return 0;
    }
  };
  let itemCount = 0;
  let keyCount = 0;
  const timeline = (sheet, path, inherited) => {
    known(sheet, path, path === "$" ? SHEET_KEYS.$ : SHEET_KEYS.timeline);
    let rate = frameRate(inherited);
    if (sheet.frameRate !== void 0) {
      if (isRecord(sheet.frameRate)) known(sheet.frameRate, `${path}.frameRate`, FRAME_RATE_KEYS);
      try {
        if (isRecord(sheet.frameRate) && sheet.frameRate.dropFrame !== void 0 && typeof sheet.frameRate.dropFrame !== "boolean")
          throw new Error("dropFrame must be boolean");
        const candidate = frameRate(sheet.frameRate);
        if (!Number.isFinite(candidate.fps) || candidate.fps <= 0 || !Number.isSafeInteger(candidate.num) || !Number.isSafeInteger(candidate.den) || candidate.num <= 0 || candidate.den <= 0)
          throw new Error("invalid frame rate");
        rate = candidate;
      } catch (error) {
        push(`${path}.frameRate`, error.message);
      }
    }
    common(sheet, path, rate, ["normal", "alternate"]);
    const labels = /* @__PURE__ */ new Map();
    const position = (value, at) => {
      if (typeof value !== "string") return time(value, at, rate);
      try {
        return timeLiteral(value, rate);
      } catch {
      }
      const match = /^(.+?)(?:([+-]=)(.+))?$/.exec(value.trim());
      if (!match || !["<", ">"].includes(match[1]) && !labels.has(match[1])) {
        push(at, `unknown position or label "${value}"`);
        return 0;
      }
      const offset = match[3] ? time(match[3], at, rate) * (match[2] === "-=" ? -1 : 1) : 0;
      return Math.max(0, (labels.get(match[1]) ?? 0) + offset);
    };
    for (const field of ["markers", "cues", "regions"]) {
      if (sheet[field] === void 0) continue;
      if (!Array.isArray(sheet[field])) {
        push(`${path}.${field}`, "must be an array");
        continue;
      }
      sheet[field].forEach((entry, index) => {
        const at = `${path}.${field}[${index}]`;
        if (!isRecord(entry)) {
          push(at, "must be an object");
          return;
        }
        known(entry, at, SHEET_KEYS[field]);
        string(entry.name, `${at}.name`, true);
        if (entry.once !== void 0 && typeof entry.once !== "boolean")
          push(`${at}.once`, "must be boolean");
        if (entry.color !== void 0) string(entry.color, `${at}.color`);
        if (field === "regions") {
          const from = position(entry.from, `${at}.from`);
          const to = position(entry.to, `${at}.to`);
          if (to < from) push(at, "region end must not precede its start");
        } else {
          const resolved = position(entry.at, `${at}.at`);
          if (field === "markers" && typeof entry.name === "string")
            labels.set(entry.name, resolved);
        }
      });
    }
    if (!Array.isArray(sheet.items)) {
      push(`${path}.items`, "must be an array");
      return;
    }
    for (let index = 0; index < sheet.items.length; index++) {
      const item = sheet.items[index];
      const at = `${path}.items[${index}]`;
      if (++itemCount > limits.maxItems) {
        push(at, "exceeds maxItems");
        break;
      }
      if (!isRecord(item)) {
        push(at, "must be an object");
        continue;
      }
      string(item.type, `${at}.type`, true);
      if (item.at !== void 0) position(item.at, `${at}.at`);
      if (item.type === "timeline") {
        timeline(item, at, rate);
        continue;
      }
      if (Object.hasOwn(SHEET_KEYS, item.type) && item.type !== "$")
        known(item, at, SHEET_KEYS[item.type]);
      common(item, at, rate, ["normal", "reverse", "alternate", "alternate-reverse"]);
      if (item.type === "tween" || item.type === "spring") {
        valueShape(item.from, `${at}.from`);
        valueShape(item.to, `${at}.to`);
        if (item.type === "spring") valueShape(item.velocity, `${at}.velocity`, true);
      } else if (item.type === "track") {
        if (!Array.isArray(item.keyframes) || !item.keyframes.length) {
          push(`${at}.keyframes`, "must be a non-empty array");
          continue;
        }
        let previous = -Infinity;
        for (let k = 0; k < item.keyframes.length; k++) {
          const key = item.keyframes[k];
          const keyPath = `${at}.keyframes[${k}]`;
          if (++keyCount > limits.maxKeyframes) {
            push(keyPath, "exceeds maxKeyframes");
            break;
          }
          if (!isRecord(key)) {
            push(keyPath, "must be an object");
            continue;
          }
          known(key, keyPath, SHEET_KEYS.keyframe);
          const resolved = time(key.at, `${keyPath}.at`, rate);
          if (resolved < previous)
            push(`${keyPath}.at`, "keyframes must be in non-decreasing time order");
          previous = resolved;
          valueShape(key.value, `${keyPath}.value`);
          easing(key.easing, `${keyPath}.easing`);
        }
      } else if (item.type === "inertia") {
        number(item.from, `${at}.from`);
        number(item.velocity, `${at}.velocity`);
      } else if (!options.allowExtensions)
        push(
          `${at}.type`,
          `unknown item type "${item.type}"; extensions require allowExtensions or a loadSheet factory`
        );
      for (const field of ["stiffness", "mass", "timeConstant", "restDelta", "restSpeed"])
        if (item[field] !== void 0) {
          number(item[field], `${at}.${field}`, Number.MIN_VALUE);
        }
      for (const field of ["damping", "power"])
        if (item[field] !== void 0) number(item[field], `${at}.${field}`, 0);
      for (const field of ["min", "max"])
        if (item[field] !== void 0) number(item[field], `${at}.${field}`);
      if (item.bounce !== void 0) {
        if (item.type !== "inertia") number(item.bounce, `${at}.bounce`);
        else if (item.bounce !== false) {
          if (!isRecord(item.bounce)) push(`${at}.bounce`, "must be false or a spring description");
          else {
            known(item.bounce, `${at}.bounce`, SHEET_KEYS.bounce);
            for (const [key, value] of Object.entries(item.bounce))
              number(value, `${at}.bounce.${key}`, key === "damping" ? 0 : Number.MIN_VALUE);
          }
        }
      }
      if (typeof item.min === "number" && typeof item.max === "number" && item.min > item.max)
        push(at, "min must not exceed max");
    }
  };
  function timeLiteral(value, rate) {
    if (typeof value !== "number" && typeof value !== "string") throw new Error("not a time");
    const resolved = parseTime(value, rate);
    if (!Number.isFinite(resolved) || resolved < 0) throw new Error("invalid time");
    return resolved;
  }
  function common(value, path, rate, directions) {
    string(value.name, `${path}.name`);
    string(value.target, `${path}.target`);
    for (const field of ["duration", "delay", "repeatDelay"])
      if (value[field] !== void 0) time(value[field], `${path}.${field}`, rate);
    if (value.repeat !== void 0 && value.repeat !== "infinite" && value.repeat !== Infinity && (!Number.isSafeInteger(value.repeat) || value.repeat < 0))
      push(`${path}.repeat`, 'must be a non-negative integer or "infinite"');
    if (value.direction !== void 0 && !directions.includes(value.direction))
      push(`${path}.direction`, `must be one of ${directions.join(", ")}`);
    if (value.fill !== void 0 && !["none", "forwards", "backwards", "both"].includes(value.fill))
      push(`${path}.fill`, "must be one of none, forwards, backwards, both");
    easing(value.easing, `${path}.easing`);
  }
  timeline(input, "$", 60);
  return errors.length ? { ok: false, errors } : { ok: true, sheet: input };
}
function writerFor(target) {
  return target instanceof MotionValue ? (value) => target.set(value) : target;
}
function captureScene(targets) {
  const state = {};
  for (const [key, target] of Object.entries(targets ?? {}))
    if (target instanceof MotionValue) state[key] = target.get();
  return state;
}
function applyScene(state, targets, options = {}) {
  const entries = Object.entries(state).filter(([key]) => targets?.[key] != null);
  if (!options.transition) {
    for (const [key, value] of entries) writerFor(targets[key])(value);
    return;
  }
  const { stagger: stagger2, ...transitionOptions } = options.transition;
  const timeline = new Timeline();
  entries.forEach(([key, value], index) => {
    const target = targets[key];
    const from = target instanceof MotionValue ? target.get() : value;
    const staggerDelay = typeof stagger2 === "function" ? stagger2(key, index) : (stagger2 ?? 0) * index;
    timeline.add(
      new Tween({
        ...transitionOptions,
        from,
        to: value,
        onUpdate: (value2) => writerFor(target)(value2)
      }),
      staggerDelay
    );
  });
  timeline.play();
  return timeline;
}
function sceneTransition(from, to, targets, options = {}) {
  const timeline = new Timeline();
  const keys = [.../* @__PURE__ */ new Set([...Object.keys(from), ...Object.keys(to)])];
  keys.forEach((key, index) => {
    const target = targets?.[key];
    if (!target) return;
    const staggerDelay = typeof options.stagger === "function" ? options.stagger(key, index) : (options.stagger ?? 0) * index;
    timeline.add(
      new Tween({
        from: from[key] ?? to[key],
        to: to[key] ?? from[key],
        duration: options.duration,
        delay: options.delay,
        easing: options.easing != null ? resolveEasing(options.easing) : void 0,
        onUpdate: (value) => writerFor(target)(value)
      }),
      staggerDelay
    );
  });
  return timeline;
}
function sceneSheet(states, order, options = {}) {
  const holdMs = options.hold != null ? parseTime(options.hold) : 1e3;
  const transitionMs = options.transition != null ? parseTime(options.transition) : 500;
  const stepMs = holdMs + transitionMs;
  const endMs = Math.max(0, order.length - 1) * stepMs + holdMs;
  const keys = /* @__PURE__ */ new Set();
  for (const name of order) for (const key of Object.keys(states[name] ?? {})) keys.add(key);
  const items = [];
  for (const key of keys) {
    const keyframes = [];
    let latest;
    const holdUntil = (at) => {
      if (latest && at > latest.at) keyframes.push({ at, value: latest.value });
    };
    order.forEach((name, index) => {
      const state = states[name];
      if (!state || !(key in state)) return;
      const next = { at: index * stepMs, value: state[key] };
      if (!latest) keyframes.push(next);
      else if (transitionMs > 0) {
        holdUntil(next.at - transitionMs);
        keyframes.push({ ...next, easing: options.easing });
      } else keyframes.push({ ...next, easing: ["steps", 1] });
      latest = next;
    });
    holdUntil(endMs);
    if (keyframes.length) items.push({ type: "track", target: key, at: 0, keyframes });
  }
  const markers = order.map((name, index) => ({ name, at: index * stepMs }));
  return { $schema: CUE_SHEET_SCHEMA, markers, items };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CUE_SHEET_SCHEMA,
  DEFAULT_SHEET_LIMITS,
  Easing,
  FrameRates,
  FrameScheduler,
  InertiaItem,
  Line,
  MotionValue,
  OfflineTransport,
  SpringItem,
  Timeline,
  Track,
  Transport,
  Tween,
  activeDuration,
  addFrames,
  animate,
  applyScene,
  assertRepeat,
  assertTime,
  captureScene,
  clampWithRubberband,
  createTrace,
  cubicBezier,
  defaultRenderContext,
  drawOutput,
  formatTime,
  formatTimecode,
  frameRate,
  frameToMs,
  frames,
  framesToTimecode,
  interpolate,
  lapIndex,
  loadSheet,
  migrateSheet,
  mix,
  msToFrame,
  msToTimecode,
  parseTime,
  parseTimecode,
  projectFling,
  readStyle,
  registerEasing,
  renderFrames,
  resolveEasing,
  rubberband,
  sampleCycle,
  saveSheet,
  sceneSheet,
  sceneTransition,
  scheduler,
  serializeEasing,
  signalOutput,
  snapTo,
  snapToFrame,
  spring,
  springDuration,
  stagger,
  steps,
  stiffnessFor,
  styleFor,
  styleTrack,
  timecodeToFrames,
  timecodeToMs,
  totalDuration,
  track,
  validateSheet,
  writeStyle
});
//# sourceMappingURL=index.cjs.map