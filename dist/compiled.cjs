"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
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
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/compiled.ts
var compiled_exports = {};
__export(compiled_exports, {
  MotionWasmError: () => MotionWasmError,
  compileTracks: () => compileTracks,
  createCompiledPlayer: () => createCompiledPlayer,
  loadWasmRuntime: () => loadWasmRuntime
});
module.exports = __toCommonJS(compiled_exports);

// src/backends/compiler.ts
var import_motion2 = require("@dhaakon/motion");

// src/backends/errors.ts
var KERNEL_CODES = /* @__PURE__ */ new Set([
  "RESOURCE_LIMIT",
  "VERSION_MISMATCH",
  "INVALID_BINARY",
  "INVALID_TRACK",
  "INVALID_TIME",
  "STALE_HANDLE",
  "REENTRANT_CALL"
]);
var MotionWasmError = class extends Error {
  code;
  constructor(code, message, options) {
    super(message, options);
    this.name = "MotionWasmError";
    this.code = code;
  }
};
function toWasmError(thrown) {
  if (thrown instanceof MotionWasmError) return thrown;
  if (typeof thrown === "string") {
    const separator = thrown.indexOf(": ");
    const code = separator > 0 ? thrown.slice(0, separator) : "";
    return KERNEL_CODES.has(code) ? new MotionWasmError(code, thrown.slice(separator + 2), {
      cause: thrown
    }) : new MotionWasmError("UNKNOWN", thrown, { cause: thrown });
  }
  if (typeof WebAssembly !== "undefined" && thrown instanceof WebAssembly.RuntimeError) {
    return new MotionWasmError("TRAP", `Wasm kernel trapped: ${thrown.message}`, { cause: thrown });
  }
  return new MotionWasmError("UNKNOWN", thrown instanceof Error ? thrown.message : String(thrown), {
    cause: thrown
  });
}

// src/backends/numeric.ts
var import_motion = require("@dhaakon/motion");
var NUMERIC_IR_VERSION = 2;
var numericLimits = Object.freeze({
  tracks: 1e5,
  keys: 4096,
  width: 64,
  scalars: 4e6,
  output: 1e6,
  idBytes: 256,
  time: 1e12,
  value: 1e100,
  repeat: 1e6
});
var EASING_KINDS = Object.freeze([
  ["linear", 0],
  ["easeInQuad", 0],
  ["easeOutQuad", 0],
  ["easeInOutQuad", 0],
  ["easeInCubic", 0],
  ["easeOutCubic", 0],
  ["easeInOutCubic", 0],
  ["easeInQuart", 0],
  ["easeOutQuart", 0],
  ["easeInOutQuart", 0],
  ["easeOutBack", 0],
  ["cubicBezier", 4],
  ["spring", 3],
  ["steps", 2]
]);
var easingTable = EASING_KINDS.map(([name, args]) => `${name}:${args}`).join(",");
var kindCodes = new Map(EASING_KINDS.map(([name], code) => [name, code]));
var kindArgs = new Map(EASING_KINDS);
var easingCode = (kind) => kindCodes.get(kind) ?? -1;
var polynomials = {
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
  }
};
var finite = (n, min, max) => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
var fail = (path, message) => {
  throw new Error(`Numeric IR ${path}: ${message}`);
};
function curveProblem(kind, a) {
  const count = kindArgs.get(kind);
  if (count === void 0) return `"${kind}" is not a numeric easing kind`;
  if (a.length !== count) return `${kind} takes ${count} arguments`;
  if (kind === "cubicBezier") {
    if (!finite(a[0], 0, 1) || !finite(a[2], 0, 1))
      return "cubicBezier x1 and x2 must be between 0 and 1";
    if (!finite(a[1], -100, 100) || !finite(a[3], -100, 100))
      return "cubicBezier y1 and y2 must be within \xB1100";
  } else if (kind === "spring") {
    if (!finite(a[0], 1e-6, 1e6) || !finite(a[2], 1e-6, 1e6))
      return "spring stiffness and mass must be within 1e-6..1e6";
    if (!finite(a[1], 0, 1e6)) return "spring damping must be within 0..1e6";
  } else if (kind === "steps") {
    if (!finite(a[0], 1, 1e6) || !Number.isInteger(a[0]))
      return "steps count must be an integer within 1..1e6";
    if (a[1] !== 0 && a[1] !== 1) return "steps position must be 0 (end) or 1 (start)";
  }
  return void 0;
}
function fields(value, names, path) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
    fail(path, "expected plain descriptor");
  if (Object.getOwnPropertySymbols(value).length) fail(path, "symbol properties are not supported");
  for (const key of Object.getOwnPropertyNames(value)) {
    if (!names.includes(key) || !("value" in Object.getOwnPropertyDescriptor(value, key)))
      fail(path, `unknown/accessor field ${key}`);
  }
}
function dense(value, path) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || Object.getOwnPropertySymbols(value).length)
    fail(path, "expected dense plain array");
  const keys = Object.getOwnPropertyNames(value);
  if (keys.length !== value.length + 1) fail(path, "sparse/custom-property array");
  for (let i = 0; i < value.length; i++)
    if (!Object.hasOwn(value, i) || !("value" in Object.getOwnPropertyDescriptor(value, i)))
      fail(path, "sparse/accessor array");
}
function validateCurve(curve2, path = "easing") {
  if (!curve2 || typeof curve2.kind !== "string" || !Array.isArray(curve2.args))
    fail(path, "invalid descriptor");
  fields(curve2, ["kind", "args"], path);
  dense(curve2.args, path + ".args");
  const problem = curveProblem(curve2.kind, curve2.args);
  if (problem) fail(path, problem);
}
var encoder = new TextEncoder();
var decoder = new TextDecoder();
function idIdentity(id) {
  let bytes = 0;
  let wellFormed = true;
  for (let i = 0; i < id.length; i++) {
    const unit2 = id.charCodeAt(i);
    if (unit2 < 128) bytes += 1;
    else if (unit2 < 2048) bytes += 2;
    else if (unit2 >= 55296 && unit2 <= 56319) {
      const next = id.charCodeAt(i + 1);
      if (next >= 56320 && next <= 57343) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
        wellFormed = false;
      }
    } else {
      if (unit2 >= 56320 && unit2 <= 57343) wellFormed = false;
      bytes += 3;
    }
  }
  return { bytes, key: wellFormed ? id : decoder.decode(encoder.encode(id)) };
}
var trusted = /* @__PURE__ */ new WeakSet();
function trustPlan(plan) {
  trusted.add(plan);
  return plan;
}
var outputWidth = (plan) => plan.tracks.reduce((sum, track) => sum + track.values[0].length, 0);
function ensureValidPlan(plan) {
  return trusted.has(plan) ? outputWidth(plan) : validateNumericPlan(plan);
}
function validateNumericPlan(plan) {
  if (!plan || plan.version !== NUMERIC_IR_VERSION || !Array.isArray(plan.tracks))
    fail("version", `expected version ${NUMERIC_IR_VERSION} tracks`);
  fields(plan, ["version", "tracks"], "plan");
  dense(plan.tracks, "tracks");
  if (plan.tracks.length > numericLimits.tracks) fail("tracks", "resource limit exceeded");
  const ids = /* @__PURE__ */ new Set();
  let scalars = 0;
  let output = 0;
  for (const [i, track] of plan.tracks.entries()) {
    const path = `tracks[${i}]`;
    fields(
      track,
      ["id", "delay", "times", "values", "easings", "repeat", "repeatDelay", "direction"],
      path
    );
    if (typeof track.id !== "string" || !track.id.length) fail(path, "invalid id");
    const identity = idIdentity(track.id);
    if (identity.bytes > numericLimits.idBytes || ids.has(identity.key))
      fail(path, "invalid or duplicate id");
    ids.add(identity.key);
    if (!Array.isArray(track.times) || !track.times.length || track.times.length > numericLimits.keys || !Array.isArray(track.values) || track.values.length !== track.times.length)
      fail(path, "invalid key arrays");
    dense(track.times, path + ".times");
    dense(track.values, path + ".values");
    const width = track.values[0]?.length;
    if (!width || width > numericLimits.width) fail(path, "invalid vector width");
    output += width;
    scalars += width * track.times.length;
    if (output > numericLimits.output || scalars > numericLimits.scalars)
      fail(path, "resource limit exceeded");
    for (let k = 0; k < track.times.length; k++) {
      if (!finite(track.times[k], 0, numericLimits.time) || k && track.times[k] < track.times[k - 1])
        fail(`${path}.times[${k}]`, "expected finite nondecreasing times");
      if (!Array.isArray(track.values[k]) || track.values[k].length !== width || Array.from(track.values[k]).some(
        (n) => !finite(n, -numericLimits.value, numericLimits.value)
      ))
        fail(`${path}.values[${k}]`, "invalid numeric vector");
      dense(track.values[k], `${path}.values[${k}]`);
    }
    if (!Array.isArray(track.easings) || track.easings.length !== track.times.length - 1)
      fail(path, "one easing per segment required");
    dense(track.easings, path + ".easings");
    for (let k = 0; k < track.easings.length; k++)
      validateCurve(track.easings[k], `${path}.easings[${k}]`);
    if (!(track.repeat === -1 || finite(track.repeat, 0, numericLimits.repeat) && Number.isInteger(track.repeat)) || !finite(track.repeatDelay, 0, numericLimits.time) || !finite(track.delay, 0, numericLimits.time))
      fail(path, "invalid repeat, repeatDelay or delay");
    if (!["normal", "reverse", "alternate", "alternate-reverse"].includes(track.direction))
      fail(path, "invalid direction");
  }
  return output;
}
function curveFunction(curve2) {
  if (curve2.kind === "cubicBezier")
    return (0, import_motion.resolveEasing)(["cubicBezier", ...curve2.args]);
  if (curve2.kind === "spring")
    return (0, import_motion.resolveEasing)([
      "spring",
      { stiffness: curve2.args[0], damping: curve2.args[1], mass: curve2.args[2] }
    ]);
  if (curve2.kind === "steps") {
    const [count, start] = curve2.args;
    return (t) => Math.min(1, Math.max(0, (start ? Math.ceil(t * count) : Math.floor(t * count)) / count));
  }
  return polynomials[curve2.kind];
}
function trackTiming(track) {
  const duration = track.times[track.times.length - 1];
  return {
    duration,
    cycle: duration + track.repeatDelay,
    delay: track.delay,
    repeat: track.repeat,
    alternate: track.direction === "alternate" || track.direction === "alternate-reverse",
    reverse: track.direction === "reverse" || track.direction === "alternate-reverse"
  };
}
function foldTime(timing, ms) {
  const { duration, cycle } = timing;
  if (duration === 0) return 0;
  const active = Math.max(0, ms - timing.delay);
  const lap = (0, import_motion.lapIndex)(active, cycle);
  const iteration = timing.repeat === -1 ? lap : Math.min(timing.repeat, lap);
  const local = Math.min(duration, Math.max(0, active - iteration * cycle));
  const progress = local / duration;
  const flipped = timing.reverse !== (timing.alternate && iteration % 2 === 1);
  return Math.min(1, Math.max(0, flipped ? 1 - progress : progress)) * duration;
}
function assertSampleTime(ms) {
  if (!Number.isFinite(ms) || Math.abs(ms) > 1e15)
    throw new RangeError("Compiled sample time must be finite and within \xB11e15ms");
}
function createJsEvaluator(plan) {
  const length = ensureValidPlan(plan);
  const tracks = plan.tracks.map((track) => {
    const width = track.values[0].length;
    const values = new Float64Array(track.values.length * width);
    for (let key = 0; key < track.values.length; key++) values.set(track.values[key], key * width);
    return {
      timing: trackTiming(track),
      times: Float64Array.from(track.times),
      values,
      curves: track.easings.map(curveFunction),
      width
    };
  });
  const output = new Float64Array(length);
  const contentTimes = new Float64Array(tracks.length);
  let disposed = false;
  return {
    engine: "js",
    length,
    contentTimes,
    sample(ms) {
      if (disposed) throw new Error("Compiled evaluator is disposed");
      assertSampleTime(ms);
      let offset = 0;
      for (let index = 0; index < tracks.length; index++) {
        const track = tracks[index];
        const time = foldTime(track.timing, ms);
        contentTimes[index] = time;
        const { times, values, width } = track;
        const last = times.length - 1;
        if (last === 0 || time <= times[0]) {
          for (let channel = 0; channel < width; channel++)
            output[offset + channel] = values[channel];
        } else if (time >= times[last]) {
          const from = last * width;
          for (let channel = 0; channel < width; channel++)
            output[offset + channel] = values[from + channel];
        } else {
          let low = 1, high = last;
          while (low < high) {
            const middle = low + high >>> 1;
            if (times[middle] < time) low = middle + 1;
            else high = middle;
          }
          const span = times[low] - times[low - 1];
          const p = track.curves[low - 1](
            span <= 0 ? 1 : Math.min(1, Math.max(0, (time - times[low - 1]) / span))
          );
          const from = (low - 1) * width, to = low * width;
          for (let channel = 0; channel < width; channel++) {
            const start = values[from + channel];
            output[offset + channel] = start + (values[to + channel] - start) * p;
          }
        }
        offset += width;
      }
      return output;
    },
    dispose() {
      disposed = true;
    }
  };
}

// src/backends/shape.ts
var HostOnly = class extends Error {
};
var unit = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i;
function color(value) {
  const hex = value.trim().match(/^#([\da-f]{3,8})$/i)?.[1];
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
  const rgb = value.trim().match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] == null ? 1 : Number(rgb[4])] : void 0;
}
function snapshotValue(value, depth = 0, ancestors = /* @__PURE__ */ new Set(), budget = { nodes: 4e6, characters: 16e6 }) {
  if (--budget.nodes < 0) throw new Error("Authored value node budget exceeded");
  if (depth > 16) throw new Error("Value nesting limit exceeded");
  if (typeof value === "string" && (budget.characters -= value.length) < 0)
    throw new Error("Authored string budget exceeded");
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Value must be a finite number");
    return value;
  }
  if (typeof value === "string" || typeof value === "boolean" || value === void 0) return value;
  if (!value || typeof value !== "object" || ancestors.has(value))
    throw new Error("Value must be an acyclic motion value");
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
    throw new Error("Value must be a plain object");
  ancestors.add(value);
  if (Array.isArray(value) && value.length > Math.min(1024, budget.nodes))
    throw new Error("Value array resource limit exceeded");
  const out = Array.isArray(value) ? new Array(value.length) : {};
  if (Object.keys(value).length > 1024) throw new Error("Value property limit exceeded");
  for (const key of Object.keys(value)) {
    if (["__proto__", "constructor", "prototype"].includes(key))
      throw new Error(`Reserved value key: ${key}`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!("value" in descriptor)) throw new Error("Value accessors are not supported");
    out[key] = snapshotValue(
      descriptor.value,
      depth + 1,
      ancestors,
      budget
    );
  }
  ancestors.delete(value);
  return Object.freeze(out);
}
function cloneValue(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const out2 = new Array(value.length);
    for (const key of Object.keys(value))
      out2[key] = cloneValue(
        value[key]
      );
    return out2;
  }
  const out = {};
  for (const key of Object.keys(value)) {
    const entry = value[key];
    out[key] = entry === void 0 ? void 0 : cloneValue(entry);
  }
  return out;
}
function compileShape(first) {
  if (typeof first === "number")
    return {
      width: 1,
      flatten(value) {
        if (typeof value !== "number") throw new HostOnly("Changing value shape");
        return [value];
      },
      materialize(values, offset) {
        return values[offset];
      }
    };
  if (typeof first === "string") {
    if (color(first))
      return {
        width: 4,
        flatten(value) {
          const result = typeof value === "string" ? color(value) : void 0;
          if (!result) throw new HostOnly("Changing color shape");
          return result;
        },
        materialize(values, offset) {
          return `rgba(${Math.round(values[offset])}, ${Math.round(values[offset + 1])}, ${Math.round(values[offset + 2])}, ${Number(values[offset + 3].toFixed(3))})`;
        }
      };
    const parsed = first.match(unit);
    if (parsed)
      return {
        width: 1,
        flatten(value) {
          const result = typeof value === "string" ? value.match(unit) : null;
          if (!result || result[2] !== parsed[2]) throw new HostOnly("Changing CSS unit");
          return [Number(result[1])];
        },
        materialize(values, offset) {
          return `${Number(values[offset].toFixed(5))}${parsed[2]}`;
        }
      };
    throw new HostOnly("Discrete strings use host interpolation");
  }
  if (typeof first === "boolean" || first === void 0)
    throw new HostOnly("Discrete/optional values use host interpolation");
  const array = Array.isArray(first);
  const keys = Object.keys(first);
  if (array && (keys.length !== first.length || keys.some((key, i) => key !== String(i))))
    throw new HostOnly("Sparse/custom-property arrays use host interpolation");
  if (!keys.length) throw new HostOnly("Empty values use host interpolation");
  const parts = keys.map((key) => compileShape(first[key]));
  return {
    width: parts.reduce((sum, part) => sum + part.width, 0),
    flatten(value) {
      if (!value || typeof value !== "object" || Array.isArray(value) !== array || Object.keys(value).length !== keys.length || Array.isArray(value) && value.length !== keys.length || keys.some((key) => !Object.hasOwn(value, key)))
        throw new HostOnly("Changing compound shape");
      return parts.flatMap(
        (part, i) => part.flatten(value[keys[i]])
      );
    },
    materialize(values, offset) {
      const result = array ? [] : {};
      for (let i = 0; i < keys.length; i++) {
        result[keys[i]] = parts[i].materialize(
          values,
          offset
        );
        offset += parts[i].width;
      }
      return result;
    }
  };
}

// src/backends/binary.ts
var directions = ["normal", "reverse", "alternate", "alternate-reverse"];
var NUMERIC_BINARY_VERSION = 2;
var MAX_BYTES = 64 * 1024 * 1024;
function encodeNumericPlan(plan) {
  ensureValidPlan(plan);
  const encoder2 = new TextEncoder();
  const ids = plan.tracks.map((track) => encoder2.encode(track.id));
  let size = 12;
  for (let i = 0; i < plan.tracks.length; i++) {
    const track = plan.tracks[i];
    size += 4 + ids[i].length + 4 + 4 + 4 + 8 + 8 + 1;
    size += track.times.length * 8 + track.times.length * track.values[0].length * 8;
    for (const curve2 of track.easings) size += 2 + curve2.args.length * 8;
    if (size > MAX_BYTES)
      throw new MotionWasmError(
        "RESOURCE_LIMIT",
        "plan exceeds the 64 MiB binary descriptor limit"
      );
  }
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const u8 = (value) => {
    view.setUint8(offset, value);
    offset++;
  };
  const u32 = (value) => {
    view.setUint32(offset, value, true);
    offset += 4;
  };
  const i32 = (value) => {
    view.setInt32(offset, value, true);
    offset += 4;
  };
  const f64 = (value) => {
    view.setFloat64(offset, value, true);
    offset += 8;
  };
  bytes.set([68, 72, 77, 50]);
  offset = 4;
  u32(NUMERIC_BINARY_VERSION);
  u32(plan.tracks.length);
  for (let i = 0; i < plan.tracks.length; i++) {
    const track = plan.tracks[i];
    u32(ids[i].length);
    bytes.set(ids[i], offset);
    offset += ids[i].length;
    u32(track.values[0].length);
    u32(track.times.length);
    i32(track.repeat);
    f64(track.delay);
    f64(track.repeatDelay);
    u8(directions.indexOf(track.direction));
    for (const time of track.times) f64(time);
    for (const value of track.values) for (const channel of value) f64(channel);
    for (const curve2 of track.easings) {
      u8(easingCode(curve2.kind));
      u8(curve2.args.length);
      for (const arg of curve2.args) f64(arg);
    }
  }
  return bytes;
}

// src/backends/wasm.ts
var WASM_ABI_VERSION = 2;
var internals = /* @__PURE__ */ new WeakMap();
function call(operation) {
  try {
    return operation();
  } catch (error) {
    throw toWasmError(error);
  }
}
function createWasmRuntime(kernel) {
  if (!kernel || typeof kernel.memory?.buffer?.byteLength !== "number" || typeof kernel.abi_version !== "function")
    throw new MotionWasmError("ABI_MISMATCH", "Expected an initialized Motion Wasm kernel");
  const reported = call(() => ({
    abi: kernel.abi_version(),
    ir: kernel.ir_version(),
    binary: kernel.binary_version(),
    easings: kernel.easing_kinds()
  }));
  if (reported.abi !== WASM_ABI_VERSION || reported.ir !== NUMERIC_IR_VERSION || reported.binary !== NUMERIC_BINARY_VERSION)
    throw new MotionWasmError(
      "ABI_MISMATCH",
      `Motion Wasm kernel reports ABI ${reported.abi}, IR ${reported.ir}, binary ${reported.binary}; this package needs ABI ${WASM_ABI_VERSION}, IR ${NUMERIC_IR_VERSION}, binary ${NUMERIC_BINARY_VERSION}`
    );
  if (reported.easings !== easingTable)
    throw new MotionWasmError(
      "ABI_MISMATCH",
      "Motion Wasm kernel has a different easing table than this package"
    );
  const { memory } = kernel;
  const evaluators = /* @__PURE__ */ new Set();
  let disposed = false;
  const createEvaluator = (plan) => {
    if (disposed) throw new Error("Motion Wasm runtime is disposed");
    const bytes = encodeNumericPlan(plan);
    const length = plan.tracks.reduce((sum, track) => sum + track.values[0].length, 0);
    const timings = plan.tracks.map(trackTiming);
    const contentTimes = new Float64Array(timings.length);
    const handle = call(() => kernel.create(bytes));
    let pointer, count;
    try {
      pointer = call(() => kernel.values_ptr(handle));
      count = call(() => kernel.values_len(handle));
      if (count !== length || !Number.isSafeInteger(pointer) || pointer < 0 || pointer % 8 || pointer + count * 8 > memory.buffer.byteLength)
        throw new MotionWasmError(
          "INVALID_OUTPUT",
          "Motion Wasm returned an invalid output buffer"
        );
    } catch (error) {
      try {
        kernel.free(handle);
      } catch {
      }
      throw error;
    }
    let freed = false;
    let view;
    const evaluator = {
      engine: "wasm",
      length,
      contentTimes,
      sample(ms) {
        if (freed || disposed) throw new Error("Compiled evaluator is disposed");
        assertSampleTime(ms);
        call(() => kernel.sample(handle, ms));
        for (let index = 0; index < timings.length; index++)
          contentTimes[index] = foldTime(timings[index], ms);
        if (!view || view.buffer !== memory.buffer) {
          if (pointer + count * 8 > memory.buffer.byteLength)
            throw new MotionWasmError(
              "INVALID_OUTPUT",
              "Motion Wasm returned an invalid output buffer"
            );
          view = new Float64Array(memory.buffer, pointer, count);
        }
        return view;
      },
      dispose() {
        if (freed) return;
        freed = true;
        view = void 0;
        evaluators.delete(evaluator);
        call(() => kernel.free(handle));
      }
    };
    evaluators.add(evaluator);
    return evaluator;
  };
  const runtime = {
    get disposed() {
      return disposed;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const errors = [];
      for (const evaluator of [...evaluators]) {
        try {
          evaluator.dispose();
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length) throw new AggregateError(errors, "Motion Wasm runtime cleanup failed");
    }
  };
  internals.set(runtime, createEvaluator);
  return Object.freeze(runtime);
}
function createWasmEvaluator(runtime, plan) {
  const create = internals.get(runtime);
  if (!create) throw new TypeError("Expected a runtime from loadWasmRuntime()");
  return create(plan);
}
async function loadWasmRuntime(source) {
  let kernel;
  try {
    const loader = await import("@dhaakon/motion/wasm");
    kernel = await loader.loadMotionWasm(source);
  } catch (error) {
    throw new MotionWasmError(
      "LOAD_FAILED",
      `Motion Wasm kernel failed to load: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  return createWasmRuntime(kernel);
}

// src/backends/compiler.ts
var prepared = /* @__PURE__ */ new WeakMap();
var TRACK_KEYS = /* @__PURE__ */ new Set([
  "id",
  "name",
  "keyframes",
  "frameRate",
  "delay",
  "repeat",
  "repeatDelay",
  "direction",
  "easing"
]);
var KEYFRAME_KEYS = /* @__PURE__ */ new Set(["at", "value", "easing"]);
var DIRECTIONS = ["normal", "reverse", "alternate", "alternate-reverse"];
var MOVED_TRACK_KEYS = {
  apply: "pass setters to createCompiledPlayer({ targets })",
  target: "pass setters to createCompiledPlayer({ targets })",
  fill: "a compiled group is one timeline item; pass fill to createCompiledPlayer({ fill })",
  yoyo: "removed in 1.0; use direction: 'alternate'"
};
function curve(input) {
  const resolved = (0, import_motion2.resolveEasing)(input);
  const description = (0, import_motion2.serializeEasing)(resolved);
  let result;
  if (description == null || typeof description === "function")
    throw new HostOnly("easing is a JavaScript function");
  if (typeof description === "string") {
    if ((0, import_motion2.resolveEasing)(description) !== resolved)
      throw new HostOnly("easing name does not identify the supplied function");
    if (description === "dhaakon") result = { kind: "cubicBezier", args: [0.16, 1, 0.3, 1] };
    else if (easingCode(description) >= 0) result = { kind: description, args: [] };
    else throw new HostOnly(`easing "${description}" is a registered JavaScript function`);
  } else if (description[0] === "spring") {
    const options = description[1] ?? {};
    result = {
      kind: "spring",
      args: [options.stiffness ?? 170, options.damping ?? 26, options.mass ?? 1]
    };
  } else if (description[0] === "steps") {
    result = { kind: "steps", args: [description[1], description[2] === "start" ? 1 : 0] };
  } else result = { kind: description[0], args: description.slice(1) };
  const problem = curveProblem(result.kind, result.args);
  if (problem) throw new HostOnly(`${problem} for numeric execution`);
  return Object.freeze({ kind: result.kind, args: Object.freeze([...result.args]) });
}
function snapshotEasing(input) {
  if (!Array.isArray(input)) return input;
  if (input[0] === "spring")
    return Object.freeze(["spring", Object.freeze({ ...input[1] })]);
  return Object.freeze([...input]);
}
function forTrack(label, work) {
  try {
    return work();
  } catch (error) {
    if (error instanceof Error && !(error instanceof HostOnly) && !error.message.startsWith(label))
      error.message = `${label}: ${error.message}`;
    throw error;
  }
}
function compileTracks(inputs, options = {}) {
  if (!Array.isArray(inputs))
    throw new TypeError("compileTracks expects an array of track descriptions");
  if (inputs.length > numericLimits.tracks)
    throw new RangeError(
      `compileTracks accepts at most ${numericLimits.tracks} tracks; got ${inputs.length}`
    );
  const diagnostics = [];
  const entries = [];
  const tracks = [];
  const ids = /* @__PURE__ */ new Set();
  const budget = { nodes: 4e6, characters: 16e6 };
  const curves = /* @__PURE__ */ new Map();
  const describe = (easing) => {
    let known = curves.get(easing);
    if (known === void 0) {
      try {
        known = curve(easing);
      } catch (error) {
        if (!(error instanceof HostOnly)) throw error;
        known = error;
      }
      curves.set(easing, known);
    }
    if (known instanceof HostOnly) throw known;
    return known;
  };
  let offset = 0, total = 0, keyScalars = 0;
  for (const [index, input] of inputs.entries()) {
    if (!input || typeof input !== "object" || typeof input.id !== "string" || !input.id.length)
      throw new TypeError(`compileTracks: track ${index} needs a non-empty string id`);
    const label = `compileTracks "${input.id}"`;
    forTrack(label, () => {
      const identity = idIdentity(input.id);
      if (identity.bytes > numericLimits.idBytes)
        throw new RangeError(
          `id is ${identity.bytes} UTF-8 bytes; the limit is ${numericLimits.idBytes}`
        );
      if (ids.has(identity.key)) throw new Error("duplicate id; ids must be unique in a plan");
      ids.add(identity.key);
      for (const key of Object.keys(input)) {
        if (TRACK_KEYS.has(key)) continue;
        throw new TypeError(
          `unknown option "${key}"${MOVED_TRACK_KEYS[key] ? ` (${MOVED_TRACK_KEYS[key]})` : ""}`
        );
      }
      if (!Array.isArray(input.keyframes) || !input.keyframes.length)
        throw new TypeError("needs at least one keyframe");
      for (const key of input.keyframes) {
        if (!key || typeof key !== "object")
          throw new TypeError("every keyframe must be an object with `at` and `value`");
        if (typeof key.at !== "number" && typeof key.at !== "string")
          throw new TypeError("every keyframe needs a number or string `at`");
        for (const name of Object.keys(key))
          if (!KEYFRAME_KEYS.has(name)) throw new TypeError(`unknown keyframe option "${name}"`);
      }
      const direction = input.direction ?? "normal";
      if (!DIRECTIONS.includes(direction))
        throw new TypeError(
          `direction must be one of ${DIRECTIONS.join(", ")}; got ${String(direction)}`
        );
      const repeat = input.repeat ?? 0;
      (0, import_motion2.assertRepeat)(repeat, label);
      const literals = [
        ...input.keyframes.map((key) => key.at),
        input.repeatDelay ?? 0,
        input.delay ?? 0
      ];
      const rate = (0, import_motion2.frameRate)(
        input.frameRate ?? (literals.some((literal) => typeof literal === "string" && literal.includes(";")) ? "29.97df" : 60)
      );
      const repeatDelay = (0, import_motion2.parseTime)(input.repeatDelay ?? 0, rate);
      (0, import_motion2.assertTime)(repeatDelay, `${label} repeatDelay`);
      const delay = (0, import_motion2.parseTime)(input.delay ?? 0, rate);
      (0, import_motion2.assertTime)(delay, `${label} delay`);
      const authored = Object.freeze({
        ...input,
        frameRate: input.frameRate && typeof input.frameRate === "object" ? Object.freeze({ ...input.frameRate }) : input.frameRate,
        easing: snapshotEasing(input.easing),
        keyframes: Object.freeze(
          input.keyframes.map(
            (key) => Object.freeze({
              ...key,
              value: snapshotValue(key.value, 0, /* @__PURE__ */ new Set(), budget),
              easing: snapshotEasing(key.easing)
            })
          )
        )
      });
      const keys = authored.keyframes.map((key) => ({ ...key, time: (0, import_motion2.parseTime)(key.at, rate) })).sort((a, b) => a.time - b.time);
      for (const key of keys) (0, import_motion2.assertTime)(key.time, `${label} keyframe time`);
      const duration = keys[keys.length - 1].time;
      total = Math.max(total, (0, import_motion2.totalDuration)({ duration, delay, repeat, repeatDelay }));
      let shape;
      try {
        if (keys.length > numericLimits.keys)
          throw new HostOnly(
            `${keys.length} keyframes; the numeric limit is ${numericLimits.keys}`
          );
        if (duration > numericLimits.time || delay > numericLimits.time || repeatDelay > numericLimits.time)
          throw new HostOnly(`a time beyond the numeric limit of ${numericLimits.time} ms`);
        if (repeat !== Infinity && repeat > numericLimits.repeat)
          throw new HostOnly(`repeat ${repeat}; the numeric limit is ${numericLimits.repeat}`);
        shape = compileShape(keys[0].value);
        if (shape.width > numericLimits.width)
          throw new HostOnly(
            `${shape.width} numeric channels; the limit is ${numericLimits.width}`
          );
        const values = keys.map((key) => {
          const flat = shape.flatten(key.value);
          for (const number of flat)
            if (!Number.isFinite(number) || Math.abs(number) > numericLimits.value)
              throw new HostOnly(`a value beyond the numeric limit of \xB1${numericLimits.value}`);
          return Object.freeze(flat);
        });
        const easings = keys.slice(1).map((key) => describe(key.easing ?? input.easing));
        if (keyScalars + shape.width * keys.length > numericLimits.scalars || offset + shape.width > numericLimits.output)
          throw new HostOnly(
            `the plan exceeds ${numericLimits.scalars} key values or ${numericLimits.output} output values`
          );
        tracks.push(
          Object.freeze({
            id: input.id,
            delay,
            times: Object.freeze(keys.map((key) => key.time)),
            values: Object.freeze(values),
            easings: Object.freeze(easings),
            repeat: repeat === Infinity ? -1 : repeat,
            repeatDelay,
            direction
          })
        );
      } catch (error) {
        if (!(error instanceof HostOnly)) throw error;
        shape = void 0;
        for (const key of keys.slice(1)) (0, import_motion2.resolveEasing)(key.easing ?? input.easing);
        diagnostics.push(Object.freeze({ id: input.id, reason: error.message }));
      }
      entries.push({ authored, sortedValues: keys.map((key) => key.value), shape, offset });
      if (shape) {
        keyScalars += shape.width * keys.length;
        offset += shape.width;
      }
    });
  }
  if (options.requirePortable && diagnostics.length)
    throw new Error(
      `Portable compilation unavailable: ${diagnostics.map((item) => `${item.id}: ${item.reason}`).join("; ")}`
    );
  const ir = trustPlan(Object.freeze({ version: 2, tracks: Object.freeze(tracks) }));
  const plan = Object.freeze({
    portable: diagnostics.length === 0,
    diagnostics: Object.freeze(diagnostics),
    authored: Object.freeze(entries.map((entry) => entry.authored)),
    totalDuration: total
  });
  prepared.set(plan, { entries, ir });
  return plan;
}
function preparedPlan(plan) {
  const found = prepared.get(plan);
  if (!found)
    throw new TypeError("Expected a plan from compileTracks(); compile the authored inputs again");
  return found;
}
var PLAYER_KEYS = /* @__PURE__ */ new Set(["engine", "runtime", "targets", "fill", "name"]);
var RENAMED_PLAYER_KEYS = { backend: "engine", bindings: "targets" };
var detach = (value) => value !== null && typeof value === "object" && Object.isFrozen(value) ? cloneValue(value) : value;
function createCompiledPlayer(plan, options = {}) {
  const { entries, ir } = preparedPlan(plan);
  for (const key of Object.keys(options)) {
    if (!PLAYER_KEYS.has(key))
      throw new TypeError(
        `createCompiledPlayer: unknown option "${key}"${RENAMED_PLAYER_KEYS[key] ? ` (renamed "${RENAMED_PLAYER_KEYS[key]}")` : ""}`
      );
  }
  const requested = options.engine ?? "auto";
  if (requested !== "auto" && requested !== "js" && requested !== "wasm")
    throw new TypeError(
      `createCompiledPlayer: engine must be 'auto', 'js' or 'wasm'; got ${String(requested)}`
    );
  const known = new Set(entries.map((entry) => entry.authored.id));
  for (const id of Object.keys(options.targets ?? {})) {
    if (!known.has(id)) throw new TypeError(`createCompiledPlayer: targets has no track "${id}"`);
    if (typeof options.targets[id] !== "function")
      throw new TypeError(`createCompiledPlayer: target "${id}" must be a function`);
  }
  if (options.runtime?.disposed && requested !== "js")
    throw new Error("createCompiledPlayer: the supplied Wasm runtime is disposed");
  if (requested === "wasm") {
    if (!options.runtime)
      throw new Error("createCompiledPlayer: engine 'wasm' needs a runtime from loadWasmRuntime()");
    if (!plan.portable)
      throw new Error(
        `createCompiledPlayer: engine 'wasm' needs a portable plan; ${plan.diagnostics.map((item) => `${item.id}: ${item.reason}`).join("; ")}`
      );
  }
  const diagnostics = [...plan.diagnostics];
  let evaluator;
  if (plan.portable) {
    if (options.runtime && requested !== "js") {
      try {
        evaluator = createWasmEvaluator(options.runtime, ir);
      } catch (error) {
        if (requested === "wasm" || error instanceof TypeError) throw error;
        const failure = toWasmError(error);
        diagnostics.push(
          Object.freeze({
            id: "*",
            reason: `Wasm kernel could not create this plan (${failure.code}: ${failure.message}); compiled JavaScript selected`
          })
        );
      }
    }
    evaluator ??= createJsEvaluator(ir);
  } else if (options.runtime && requested !== "js") {
    diagnostics.push(
      Object.freeze({
        id: "*",
        reason: "the plan is not portable; the supplied Wasm runtime is not used"
      })
    );
  }
  const values = /* @__PURE__ */ new Map();
  for (const entry of entries) values.set(entry.authored.id, cloneValue(entry.sortedValues[0]));
  const targets = entries.map(
    (entry) => Object.hasOwn(options.targets ?? {}, entry.authored.id) ? options.targets[entry.authored.id] : void 0
  );
  let disposed = false, sampling = false;
  const host = evaluator ? [] : entries.map((entry, i) => {
    const { id, ...description } = entry.authored;
    return new import_motion2.Track({
      ...description,
      apply(value, ctx) {
        if (disposed) return;
        const sampled = detach(value);
        values.set(id, sampled);
        targets[i]?.(sampled, ctx);
      }
    });
  });
  return {
    kind: "compiled",
    name: options.name,
    fill: options.fill,
    totalDuration: plan.totalDuration,
    engine: evaluator?.engine ?? "host",
    diagnostics: Object.freeze(diagnostics),
    sampleAt(ms, context) {
      if (disposed) throw new Error("Compiled player is disposed");
      if (sampling)
        throw new Error(
          "Reentrant compiled sampling is not supported; use ordinary Track and Timeline objects for that"
        );
      assertSampleTime(ms);
      sampling = true;
      try {
        if (!evaluator) {
          for (const track of host) {
            if (disposed) break;
            track.sampleAt(ms, context);
          }
          return;
        }
        const numeric = evaluator.sample(ms);
        const times = evaluator.contentTimes;
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const keyTimes = ir.tracks[i].times;
          const time = times[i];
          const value = time <= keyTimes[0] ? cloneValue(entry.sortedValues[0]) : time >= keyTimes[keyTimes.length - 1] ? cloneValue(entry.sortedValues[keyTimes.length - 1]) : entry.shape.materialize(numeric, entry.offset);
          values.set(entry.authored.id, value);
        }
        for (let i = 0; i < entries.length && !disposed; i++)
          targets[i]?.(values.get(entries[i].authored.id), context);
      } finally {
        sampling = false;
      }
    },
    get(id) {
      return values.get(id);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        evaluator?.dispose();
      } finally {
        values.clear();
      }
    }
  };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MotionWasmError,
  compileTracks,
  createCompiledPlayer,
  loadWasmRuntime
});
//# sourceMappingURL=compiled.cjs.map