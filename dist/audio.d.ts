import { TimelineItem, TimeInput, FrameRate, FrameRateInput, Clock, TransportOutput, Keyframe, TrackOptions, Track, Transport, Timeline } from '@dhaakon/motion';

/** `now()` reads an `AudioContext`'s own clock, in milliseconds — pass as a `Transport`'s `clock` to make audio the master. */
declare function audioClock(context: Pick<AudioContext, 'currentTime'>): Clock;
interface AudioClipOptions {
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
declare class AudioClip implements TimelineItem {
    readonly kind: "audio";
    name?: string;
    readonly context: AudioContext;
    readonly buffer: AudioBuffer;
    readonly destination?: AudioNode;
    readonly gain: number;
    readonly loop: boolean;
    private offsetInput;
    private durationInput?;
    private inheritedRateInput?;
    private offsetMs;
    private durationMs?;
    constructor(options: AudioClipOptions);
    /** Milliseconds into the buffer the clip starts reading from. */
    get offset(): number;
    get totalDuration(): number;
    /** The timebase `offset` and `duration` are measured in: the containing timeline's, once the clip has been added to one. */
    get frameRate(): FrameRate;
    /** Called by the containing `Timeline` (again whenever its frame rate changes), which then re-measures the clip. */
    bindFrameRate(rate: FrameRateInput): void;
    private resolveTiming;
    /** No-op: `AudioClip` has no per-frame value. Scheduling is owned by `audioOutput`/`renderAudio`, which read absolute clip positions directly. */
    sampleAt(): void;
}
interface AudioOutputOptions {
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
declare function audioOutput(context: AudioContext, options?: AudioOutputOptions): TransportOutput & {
    unlock(): Promise<void>;
};
/** A `Track` for an `AudioParam`, ramping to each keyframe's value one tick ahead of the context clock so envelopes are sample-accurate rather than tick-quantized. */
declare function paramTrack(param: AudioParam, keyframes: Keyframe<number>[], options: Omit<TrackOptions<number>, 'keyframes' | 'apply' | 'target'> & {
    context: Pick<AudioContext, 'currentTime'>;
}): Track<number>;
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
declare function renderAudio(source: Transport | Timeline, context: OfflineAudioContext, options?: {
    from?: TimeInput;
    to?: TimeInput;
}): Promise<AudioBuffer>;

export { AudioClip, type AudioClipOptions, type AudioOutputOptions, audioClock, audioOutput, paramTrack, renderAudio };
