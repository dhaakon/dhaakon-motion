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

// src/audio.ts
var audio_exports = {};
__export(audio_exports, {
  AudioClip: () => AudioClip,
  audioClock: () => audioClock,
  audioOutput: () => audioOutput,
  paramTrack: () => paramTrack,
  renderAudio: () => renderAudio
});
module.exports = __toCommonJS(audio_exports);
var import_motion = require("@dhaakon/motion");
function audioClock(context) {
  return { now: () => context.currentTime * 1e3 };
}
var AudioClip = class {
  kind = "audio";
  name;
  context;
  buffer;
  destination;
  gain;
  loop;
  offsetInput;
  durationInput;
  inheritedRateInput;
  offsetMs = 0;
  durationMs;
  constructor(options) {
    this.context = options.context;
    this.buffer = options.buffer;
    this.destination = options.destination;
    this.offsetInput = options.offset ?? 0;
    this.gain = options.gain ?? 1;
    this.loop = options.loop ?? false;
    this.durationInput = options.duration;
    this.name = options.name;
    this.resolveTiming();
  }
  /** Milliseconds into the buffer the clip starts reading from. */
  get offset() {
    return this.offsetMs;
  }
  get totalDuration() {
    return this.durationMs ?? Math.max(0, this.buffer.duration * 1e3 - this.offsetMs);
  }
  /** The timebase `offset` and `duration` are measured in: the containing timeline's, once the clip has been added to one. */
  get frameRate() {
    const provisional = [this.offsetInput, this.durationInput].some(
      (input) => typeof input === "string" && input.includes(";")
    ) ? "29.97df" : 60;
    return (0, import_motion.frameRate)(this.inheritedRateInput ?? provisional);
  }
  /** Called by the containing `Timeline` (again whenever its frame rate changes), which then re-measures the clip. */
  bindFrameRate(rate) {
    this.inheritedRateInput = rate;
    this.resolveTiming();
  }
  resolveTiming() {
    const rate = this.frameRate;
    this.offsetMs = Math.max(0, (0, import_motion.parseTime)(this.offsetInput, rate));
    this.durationMs = this.durationInput == null ? void 0 : (0, import_motion.parseTime)(this.durationInput, rate);
  }
  /** No-op: `AudioClip` has no per-frame value. Scheduling is owned by `audioOutput`/`renderAudio`, which read absolute clip positions directly. */
  sampleAt() {
  }
};
function collectAudioClips(timeline, origin = 0, out = []) {
  for (const entry of timeline.items) {
    const start = origin + entry.start;
    const item = entry.item;
    if (item instanceof import_motion.Timeline) {
      collectAudioClips(item, start, out);
      continue;
    }
    if (!(item instanceof AudioClip)) continue;
    const bufferMs = item.buffer.duration * 1e3;
    const length = item.loop ? entry.end - entry.start : Math.min(entry.end - entry.start, bufferMs - item.offset);
    if (bufferMs > 0 && length > 0)
      out.push({ clip: item, start, end: start + length, offset: item.offset });
  }
  return out;
}
function connectSource(context, clip, destination) {
  const source = context.createBufferSource();
  source.buffer = clip.buffer;
  source.loop = clip.loop;
  const gain = context.createGain();
  gain.gain.value = clip.gain;
  source.connect(gain);
  gain.connect(destination);
  return { source, gain };
}
function startSource(source, placed, when, from, to) {
  const position = placed.offset + (from - placed.start);
  const offset = (placed.clip.loop ? position % (placed.clip.buffer.duration * 1e3) : position) / 1e3;
  if (Number.isFinite(to)) source.start(when, offset, (to - from) / 1e3);
  else source.start(when, offset);
}
function audioOutput(context, options = {}) {
  const driftThreshold = options.driftThreshold ?? 25;
  const lookahead = Math.max(0, options.lookahead ?? 100);
  let voices = /* @__PURE__ */ new Map();
  let placements = [];
  let revision = -1;
  let owner;
  const silence = (voice) => {
    try {
      voice.source.stop();
    } catch {
    }
    voice.source.disconnect();
    voice.gain.disconnect();
  };
  const stopVoice = (placed) => {
    const voice = voices.get(placed);
    if (!voice) return;
    silence(voice);
    voices.delete(placed);
  };
  const stopAll = () => {
    for (const voice of voices.values()) silence(voice);
    voices.clear();
  };
  const startVoice = (placed, time, rate) => {
    const at = Math.max(time, placed.start);
    const when = context.currentTime + (at - time) / 1e3 / rate;
    const { source, gain } = connectSource(
      context,
      placed.clip,
      placed.clip.destination ?? context.destination
    );
    source.playbackRate.value = rate;
    startSource(source, placed, when, at, placed.end);
    voices.set(placed, { source, gain, when, at, rate });
  };
  const collect = (root) => {
    if (root.revision === revision) return;
    revision = root.revision;
    const next = collectAudioClips(root);
    const kept = /* @__PURE__ */ new Map();
    for (const [placed, voice] of voices) {
      const same = next.find(
        (candidate) => !kept.has(candidate) && candidate.clip === placed.clip && candidate.start === placed.start && candidate.end === placed.end && candidate.offset === placed.offset
      );
      if (same) kept.set(same, voice);
      else silence(voice);
    }
    voices = kept;
    placements = next;
  };
  const schedule = (time, rate) => {
    if (!owner || !(rate > 0)) {
      stopAll();
      return;
    }
    collect(owner.root);
    const now = context.currentTime;
    const stalled = context.state === "suspended" || context.state === "interrupted";
    const turn = owner.loop?.[1] ?? Infinity;
    for (const placed of placements) {
      const voice = voices.get(placed);
      const unreachable = time < turn && placed.start >= turn;
      if (time >= placed.end || placed.start - time > lookahead || unreachable) {
        if (voice) stopVoice(placed);
        continue;
      }
      if (!voice) {
        startVoice(placed, time, rate);
        continue;
      }
      if (voice.rate !== rate) {
        if (now > voice.when) {
          voice.at += (now - voice.when) * 1e3 * voice.rate;
          voice.when = now;
        }
        voice.rate = rate;
        voice.source.playbackRate.value = rate;
      }
      const expected = voice.when + (time - voice.at) / 1e3 / voice.rate;
      if (!stalled && Math.abs(now - expected) * 1e3 > driftThreshold) {
        stopVoice(placed);
        startVoice(placed, time, rate);
      }
    }
  };
  return {
    name: options.name ?? "audio",
    supportsOffline: false,
    onAttach(transport) {
      owner = transport;
      revision = -1;
    },
    // Scheduling from the moment of `play()`, not from the first tick after it, is what lets a
    // clip that sits exactly where playback starts keep its first samples.
    onStateChange(state, transport) {
      if (state !== "playing") {
        stopAll();
        return;
      }
      try {
        schedule(transport.time, transport.rate);
      } catch (err) {
        transport.onError(err);
      }
    },
    // No onSeek handler: Transport fires onTick (with the new time) before onSeek, so
    // stopping here would undo whatever the tick's drift check just correctly started.
    // A seek already reads as a large drift on that tick and restarts what it has to.
    onRateChange() {
      stopAll();
    },
    onTick(info) {
      if (owner?.state !== "playing") {
        stopAll();
        return;
      }
      schedule(info.time, info.rate);
    },
    onDetach() {
      stopAll();
      placements = [];
      owner = void 0;
    },
    async unlock() {
      if (context.state === "suspended") await context.resume();
    }
  };
}
function paramTrack(param, keyframes, options) {
  const { context, ...rest } = options;
  return new import_motion.Track({
    ...rest,
    keyframes,
    apply: (value) => {
      param.linearRampToValueAtTime(value, context.currentTime + 1 / 60);
    }
  });
}
async function renderAudio(source, context, options = {}) {
  const root = source instanceof import_motion.Transport ? source.root : source;
  const from = (0, import_motion.parseTime)(options.from ?? 0, source.frameRate);
  const to = options.to == null ? Infinity : (0, import_motion.parseTime)(options.to, source.frameRate);
  for (const placed of collectAudioClips(root)) {
    const begin = Math.max(placed.start, from);
    const end = Math.min(placed.end, to);
    if (!(end > begin)) continue;
    const own = placed.clip.destination;
    const { source: node } = connectSource(
      context,
      placed.clip,
      own && own.context === context ? own : context.destination
    );
    startSource(node, placed, (begin - from) / 1e3, begin, end);
  }
  return context.startRendering();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AudioClip,
  audioClock,
  audioOutput,
  paramTrack,
  renderAudio
});
//# sourceMappingURL=audio.cjs.map