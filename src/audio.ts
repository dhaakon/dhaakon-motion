import {
  Track,
  Timeline,
  Transport,
  frameRate,
  parseTime,
  type Keyframe,
  type TrackOptions,
  type Clock,
  type TransportOutput,
  type TimelineItem,
  type TimeInput,
  type FrameRate,
  type FrameRateInput,
} from '@dhaakon/motion';

/** `now()` reads an `AudioContext`'s own clock, in milliseconds — pass as a `Transport`'s `clock` to make audio the master. */
export function audioClock(context: Pick<AudioContext, 'currentTime'>): Clock {
  return { now: () => context.currentTime * 1000 };
}

export interface AudioClipOptions {
  context: AudioContext;
  buffer: AudioBuffer;
  destination?: AudioNode;
  /** How far into `buffer` to start reading: milliseconds, or a time literal (`'1.5s'`, `'36f'`, a timecode). Default 0. */
  offset?: TimeInput;
  /** Playback length: milliseconds, or a time literal. Default: the rest of the buffer after `offset`. */
  duration?: TimeInput;
  gain?: number;
  /** Repeat the buffer for as long as the clip lasts. Give a `duration` longer than the buffer, or there is nothing left to repeat. */
  loop?: boolean;
  name?: string;
}

/**
 * A scheduled audio clip. It has no values of its own to sample — `audioOutput` (or `renderAudio`) owns starting and stopping its source node.
 *
 * `offset` and `duration` written in frames or timecode are measured at the frame rate of the
 * timeline the clip is added to. Until then they resolve at a provisional 60 fps (29.97 drop-frame
 * for a `;` timecode), as a `Tween`'s do.
 *
 * Known limitation: `audioOutput` and `renderAudio` do not follow a timeline's repeats. A clip
 * inside a timeline that repeats (a nested one, or the root itself) is placed where the first
 * lap puts it and sounds once; it is silent on every later lap, including the mirrored laps of
 * `direction: 'alternate'`. Put clips on a timeline that does not repeat. A `Transport` loop is
 * not affected: the playhead really does return to the clip, and it plays again on every lap.
 */
export class AudioClip implements TimelineItem {
  readonly kind = 'audio' as const;
  name?: string;
  readonly context: AudioContext;
  readonly buffer: AudioBuffer;
  readonly destination?: AudioNode;
  readonly gain: number;
  readonly loop: boolean;
  private offsetInput: TimeInput;
  private durationInput?: TimeInput;
  private inheritedRateInput?: FrameRateInput;
  private offsetMs = 0;
  private durationMs?: number;

  constructor(options: AudioClipOptions) {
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
  get offset(): number {
    return this.offsetMs;
  }

  get totalDuration(): number {
    return this.durationMs ?? Math.max(0, this.buffer.duration * 1000 - this.offsetMs);
  }

  /** The timebase `offset` and `duration` are measured in: the containing timeline's, once the clip has been added to one. */
  get frameRate(): FrameRate {
    const provisional = [this.offsetInput, this.durationInput].some(
      (input) => typeof input === 'string' && input.includes(';'),
    )
      ? '29.97df'
      : 60;
    return frameRate(this.inheritedRateInput ?? provisional);
  }

  /** Called by the containing `Timeline` (again whenever its frame rate changes), which then re-measures the clip. */
  bindFrameRate(rate: FrameRateInput) {
    this.inheritedRateInput = rate;
    this.resolveTiming();
  }

  private resolveTiming() {
    const rate = this.frameRate;
    this.offsetMs = Math.max(0, parseTime(this.offsetInput, rate));
    this.durationMs = this.durationInput == null ? undefined : parseTime(this.durationInput, rate);
  }

  /** No-op: `AudioClip` has no per-frame value. Scheduling is owned by `audioOutput`/`renderAudio`, which read absolute clip positions directly. */
  sampleAt() {}
}

/** One place an `AudioClip` sits in a tree. The same clip added twice is two of these. */
interface Placement {
  clip: AudioClip;
  /** Transport time the clip starts at. */
  start: number;
  /** Transport time it falls silent: where the clip ends, or sooner if its buffer runs out first and does not loop. */
  end: number;
  /** `clip.offset` when the tree was read. */
  offset: number;
}

/**
 * Walk a timeline's tree for `AudioClip`s and where each one sits in transport time. A nested
 * timeline contributes its clips once, at their first-lap positions: its own `repeat` and
 * `direction` (and the root's) are not applied. That is the limitation `AudioClip` documents.
 */
function collectAudioClips(timeline: Timeline, origin = 0, out: Placement[] = []): Placement[] {
  for (const entry of timeline.items) {
    const start = origin + entry.start;
    const item = entry.item;
    if (item instanceof Timeline) {
      collectAudioClips(item, start, out);
      continue;
    }
    if (!(item instanceof AudioClip)) continue;
    const bufferMs = item.buffer.duration * 1000;
    const length = item.loop
      ? entry.end - entry.start
      : Math.min(entry.end - entry.start, bufferMs - item.offset);
    if (bufferMs > 0 && length > 0)
      out.push({ clip: item, start, end: start + length, offset: item.offset });
  }
  return out;
}

/** A buffer source for `clip`, through a gain node, into `destination`. Not started. */
function connectSource(context: BaseAudioContext, clip: AudioClip, destination: AudioNode) {
  const source = context.createBufferSource();
  source.buffer = clip.buffer;
  source.loop = clip.loop;
  const gain = context.createGain();
  gain.gain.value = clip.gain;
  source.connect(gain);
  gain.connect(destination);
  return { source, gain };
}

/**
 * Start `source` at context time `when` (seconds) so that it plays the part of the clip that
 * lies between transport times `from` and `to`, and nothing after it.
 */
function startSource(
  source: AudioBufferSourceNode,
  placed: Placement,
  when: number,
  from: number,
  to: number,
) {
  const position = placed.offset + (from - placed.start);
  // A looping source wraps to the start of its buffer, but a start position past the end is
  // not wrapped for it (it is clamped), so the position has to be folded into the loop here.
  const offset =
    (placed.clip.loop ? position % (placed.clip.buffer.duration * 1000) : position) / 1000;
  // `duration` counts seconds of buffer content, loop passes included, whatever the playback
  // rate: exactly a span of transport time. Only a looping clip with no end has none.
  if (Number.isFinite(to)) source.start(when, offset, (to - from) / 1000);
  else source.start(when, offset);
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** A context time, in seconds: when the source starts, until a rate correction moves this reference point forward. */
  when: number;
  /** The transport time, in ms, whose audio the source plays at `when`. */
  at: number;
  /** The source's playback rate. */
  rate: number;
}

export interface AudioOutputOptions {
  /** How far (ms) a source may be from where the playhead says it should be before it is stopped and restarted in the right place. Default 25. */
  driftThreshold?: number;
  /**
   * How far ahead (ms of transport time) of a clip's start its source is scheduled. Inside this
   * window the source is given the exact context time the playhead will reach the clip, so the
   * clip starts on its first sample rather than on whichever tick comes next. `0` starts each
   * clip on the first tick at or after its start, that much into its buffer. Default 100.
   */
  lookahead?: number;
  name?: string;
}

/**
 * Plays every `AudioClip` under the transport's root through `context`, each placement as its
 * own `AudioBufferSourceNode` timed against the context's clock.
 *
 * - A clip coming up within `lookahead` is scheduled ahead of time, sample-accurately. A clip
 *   the playhead is already inside (playing from the middle, or after a seek) starts at once,
 *   from the matching point in its buffer. Either way the source is given the clip's length, so
 *   a clip shorter than its buffer, or a looping one, ends on its last sample rather than on
 *   the tick after it.
 * - The tree is read again whenever `transport.root.revision` changes: clips added while
 *   attached are picked up, removed or moved ones are stopped, and the rest play on undisturbed.
 * - One `AudioClip` added at two positions plays as two voices.
 * - Never plays in reverse: a zero or negative rate stops every voice. Pausing, stopping and
 *   `setRate()` stop them too, and playback resumes from the right place. A seek reads as drift,
 *   so the voices it affects restart at the new position. The small rate corrections `chase()`
 *   makes are followed by changing the playback rate, without a restart.
 * - Lookahead does not reach across a `Transport` loop point: a clip at the very start of a
 *   loop starts on the first tick of each new lap.
 * - Known limitation: a clip inside a timeline that repeats sounds on the first lap only. See
 *   `AudioClip`.
 *
 * Live only (`supportsOffline: false`). For export, pair `renderAudio` with an `OfflineAudioContext`.
 */
export function audioOutput(
  context: AudioContext,
  options: AudioOutputOptions = {},
): TransportOutput & { unlock(): Promise<void> } {
  const driftThreshold = options.driftThreshold ?? 25;
  const lookahead = Math.max(0, options.lookahead ?? 100);
  // Keyed by placement, not by clip: one clip at two positions is two voices.
  let voices = new Map<Placement, Voice>();
  let placements: Placement[] = [];
  let revision = -1;
  let owner: Transport | undefined;

  const silence = (voice: Voice) => {
    try {
      voice.source.stop();
    } catch {
      /* already stopped */
    }
    voice.source.disconnect();
    voice.gain.disconnect();
  };
  const stopVoice = (placed: Placement) => {
    const voice = voices.get(placed);
    if (!voice) return;
    silence(voice);
    voices.delete(placed);
  };
  const stopAll = () => {
    for (const voice of voices.values()) silence(voice);
    voices.clear();
  };

  const startVoice = (placed: Placement, time: number, rate: number) => {
    // Ahead of the clip, wait for the moment the playhead gets there. Inside it, start now, that far in.
    const at = Math.max(time, placed.start);
    const when = context.currentTime + (at - time) / 1000 / rate;
    const { source, gain } = connectSource(
      context,
      placed.clip,
      placed.clip.destination ?? context.destination,
    );
    source.playbackRate.value = rate;
    startSource(source, placed, when, at, placed.end);
    voices.set(placed, { source, gain, when, at, rate });
  };

  /** Read the tree again if it has changed. A voice whose placement is still there, unmoved, carries over; the rest stop. */
  const collect = (root: Timeline) => {
    if (root.revision === revision) return;
    revision = root.revision;
    const next = collectAudioClips(root);
    const kept = new Map<Placement, Voice>();
    for (const [placed, voice] of voices) {
      const same = next.find(
        (candidate) =>
          !kept.has(candidate) &&
          candidate.clip === placed.clip &&
          candidate.start === placed.start &&
          candidate.end === placed.end &&
          candidate.offset === placed.offset,
      );
      if (same) kept.set(same, voice);
      else silence(voice);
    }
    voices = kept;
    placements = next;
  };

  /** Bring the voices in line with a playhead at `time` moving at `rate`. */
  const schedule = (time: number, rate: number) => {
    if (!owner || !(rate > 0)) {
      stopAll();
      return;
    } // no reverse audio
    collect(owner.root);
    const now = context.currentTime;
    // A context that is not running (waiting for a user gesture, say) has a clock that stands
    // still. Measured against it every voice drifts on every tick, and restarting them would
    // only pile up sources; whatever is out of place is put right on the first tick after it runs.
    const stalled = context.state === 'suspended' || (context.state as string) === 'interrupted';
    // Playback turns back at the end of a loop region: a clip from there on is not coming up.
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
        // A rate that changed without `onRateChange` is a `chase()` correction. Follow it: what has
        // already played keeps its timing, and from here on the source is measured at the new rate.
        if (now > voice.when) {
          voice.at += (now - voice.when) * 1000 * voice.rate;
          voice.when = now;
        }
        voice.rate = rate;
        voice.source.playbackRate.value = rate;
      }
      // The context time at which the source plays (or, scheduled ahead, will play) what the playhead is on now.
      const expected = voice.when + (time - voice.at) / 1000 / voice.rate;
      if (!stalled && Math.abs(now - expected) * 1000 > driftThreshold) {
        stopVoice(placed);
        startVoice(placed, time, rate);
      }
    }
  };

  return {
    name: options.name ?? 'audio',
    supportsOffline: false,
    onAttach(transport) {
      owner = transport;
      revision = -1;
    },
    // Scheduling from the moment of `play()`, not from the first tick after it, is what lets a
    // clip that sits exactly where playback starts keep its first samples.
    onStateChange(state, transport) {
      if (state !== 'playing') {
        stopAll();
        return;
      }
      // Unlike a tick, a state change is not guarded by the transport: keep a Web Audio error out of `play()`.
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
      if (owner?.state !== 'playing') {
        stopAll();
        return;
      }
      schedule(info.time, info.rate);
    },
    onDetach() {
      stopAll();
      placements = [];
      owner = undefined;
    },
    async unlock() {
      if (context.state === 'suspended') await context.resume();
    },
  };
}

/** A `Track` for an `AudioParam`, ramping to each keyframe's value one tick ahead of the context clock so envelopes are sample-accurate rather than tick-quantized. */
export function paramTrack(
  param: AudioParam,
  keyframes: Keyframe<number>[],
  options: Omit<TrackOptions<number>, 'keyframes' | 'apply' | 'target'> & {
    context: Pick<AudioContext, 'currentTime'>;
  },
): Track<number> {
  const { context, ...rest } = options;
  return new Track<number>({
    ...rest,
    keyframes,
    apply: (value) => {
      param.linearRampToValueAtTime(value, context.currentTime + 1 / 60);
    },
  });
}

/**
 * Render the `AudioClip`s under `source` into `context` (typically an `OfflineAudioContext`).
 *
 * `from` and `to` bound the export, as milliseconds or time literals at `source`'s frame rate;
 * the range is half-open, `[from, to)`, and `from` lands at time 0 of the rendered buffer.
 * Each clip contributes exactly the part of it inside the range: one that is already playing at
 * `from` starts that far into its buffer, and one that runs past `to`, or past its own
 * `duration`, is cut there. `to` defaults to no bound, leaving the context's length to end the render.
 *
 * A clip's own `destination` is used only if it belongs to `context`; a node of the live
 * context it normally plays through cannot be connected here, so such a clip goes straight to
 * `context.destination`.
 *
 * Known limitation: a clip inside a timeline that repeats is rendered on the first lap only.
 * See `AudioClip`.
 */
export async function renderAudio(
  source: Transport | Timeline,
  context: OfflineAudioContext,
  options: { from?: TimeInput; to?: TimeInput } = {},
): Promise<AudioBuffer> {
  const root = source instanceof Transport ? source.root : source;
  const from = parseTime(options.from ?? 0, source.frameRate);
  const to = options.to == null ? Infinity : parseTime(options.to, source.frameRate);
  for (const placed of collectAudioClips(root)) {
    const begin = Math.max(placed.start, from);
    const end = Math.min(placed.end, to);
    if (!(end > begin)) continue;
    const own = placed.clip.destination;
    const { source: node } = connectSource(
      context,
      placed.clip,
      own && own.context === context ? own : context.destination,
    );
    startSource(node, placed, (begin - from) / 1000, begin, end);
  }
  return context.startRendering();
}
