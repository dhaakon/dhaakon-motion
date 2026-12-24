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

// src/midi.ts
var midi_exports = {};
__export(midi_exports, {
  midi: () => midi,
  midiOutput: () => midiOutput,
  noteCue: () => noteCue
});
module.exports = __toCommonJS(midi_exports);
var import_motion = require("@dhaakon/motion");
var midi = {
  noteOn(note, velocity = 100, channel = 0) {
    return [144 | channel & 15, note & 127, velocity & 127];
  },
  noteOff(note, channel = 0) {
    return [128 | channel & 15, note & 127, 0];
  },
  cc(controller, value, channel = 0) {
    return [176 | channel & 15, controller & 127, value & 127];
  },
  programChange(program, channel = 0) {
    return [192 | channel & 15, program & 127];
  }
};
var NOTE_OFF = 128;
var NOTE_ON = 144;
var CONTROL_CHANGE = 176;
function splitMessages(bytes) {
  const messages = [];
  for (let index = 0; index < bytes.length; ) {
    const kind = bytes[index] & 240;
    const size = kind < 128 || kind === 240 ? bytes.length - index : kind === 192 || kind === 208 ? 2 : 3;
    messages.push(Array.prototype.slice.call(bytes, index, index + size));
    index += size;
  }
  return messages;
}
function midiOutput(port, options = {}) {
  const sounding = /* @__PURE__ */ new Map();
  const fresh = /* @__PURE__ */ new Set();
  let owner;
  let stopListening;
  let wrapped = false;
  const send = (message) => {
    const kind = message[0] & 240;
    const channel = message[0] & 15;
    const key = channel << 7 | message[1] & 127;
    if (kind === NOTE_ON && message[2] > 0) {
      sounding.set(key, (sounding.get(key) ?? 0) + 1);
      fresh.add(key);
    } else if (kind === NOTE_ON || kind === NOTE_OFF) {
      const left = (sounding.get(key) ?? 0) - 1;
      if (left > 0) sounding.set(key, left);
      else sounding.delete(key);
    } else if (kind === CONTROL_CHANGE && (message[1] === 120 || message[1] >= 123)) {
      for (const held of [...sounding.keys()]) if (held >> 7 === channel) sounding.delete(held);
    }
    port.send(message, globalThis.performance?.now?.());
  };
  const release = (keep) => {
    for (const [key, count] of [...sounding]) {
      if (keep?.has(key)) continue;
      for (let sent = 0; sent < count; sent += 1) send(midi.noteOff(key & 127, key >> 7));
    }
  };
  const route = (cue) => {
    const bytes = cue.payload?.midi;
    if (!bytes) return;
    for (const message of splitMessages(bytes)) {
      const kind = message[0] & 240;
      const starts = kind === NOTE_ON && message[2] > 0;
      const ends = kind === NOTE_OFF || kind === NOTE_ON && !starts;
      if (cue.direction < 0) {
        if (starts) send(midi.noteOff(message[1], message[0] & 15));
        else if (!ends) send(message);
      } else if (!starts || !owner || owner.state === "playing") {
        send(message);
      }
    }
  };
  return {
    name: options.name ?? "midi",
    supportsOffline: false,
    onAttach(transport) {
      owner = transport;
      stopListening = transport.onLoop(() => {
        wrapped = true;
      });
    },
    onTick(info) {
      fresh.clear();
      const cues = info.cues ?? [];
      let index = 0;
      if (wrapped) {
        wrapped = false;
        while (index < cues.length && cues[index].frame !== info) route(cues[index++]);
        release();
      }
      while (index < cues.length) route(cues[index++]);
    },
    onStateChange(state) {
      if (state !== "playing") release();
    },
    onSeek() {
      release(fresh);
    },
    onDetach() {
      release();
      stopListening?.();
      stopListening = void 0;
      owner = void 0;
      wrapped = false;
    }
  };
}
function noteCue(timeline, at, note, options = {}) {
  const velocity = options.velocity ?? 100;
  const channel = options.channel ?? 0;
  const onMs = timeline.explain(at).ms;
  const durationMs = options.duration != null ? (0, import_motion.parseTime)(options.duration, timeline.frameRate) : 0;
  timeline.cue(`note${note}-on`, onMs, () => {
  }, {
    payload: { midi: midi.noteOn(note, velocity, channel) }
  });
  timeline.cue(`note${note}-off`, onMs + durationMs, () => {
  }, {
    payload: { midi: midi.noteOff(note, channel) }
  });
  return timeline;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  midi,
  midiOutput,
  noteCue
});
//# sourceMappingURL=midi.cjs.map