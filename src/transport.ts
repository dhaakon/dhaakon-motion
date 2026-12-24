import { scheduler, type FrameScheduler, type FrameTask } from './scheduler';
import {
  frameRate,
  frameToMs,
  msToFrame,
  parseTime,
  type FrameRate,
  type FrameRateInput,
  type TimeInput,
} from './time';
import { formatTimecode, msToTimecode } from './timecode';
import { Timeline, type TimelinePosition } from './timeline';
import type { CueEvent, TimelineItem } from './items';
import { assertTime } from './cycle';
import { createTrace, type Trace } from './trace';

/** A source of "now", in milliseconds. Swap it to make something other than the scheduler's driver the master clock (e.g. an `AudioContext`). */
export interface Clock {
  now(): number;
}

export type TransportState = 'idle' | 'playing' | 'paused' | 'finished';

export interface TransportOptions {
  /** Tick source. Defaults to the shared global scheduler. */
  scheduler?: FrameScheduler;
  /** Time source. Defaults to the scheduler's own clock. */
  clock?: Clock;
  /** Used for `.frame`, `.timecode`, `snap`, and to resolve frame/timecode inputs. Default 60 fps. */
  frameRate?: FrameRateInput;
  /** Quantize every rendered time to a frame boundary. */
  snap?: boolean;
  /** Playback rate. Negative plays backwards. Default 1. */
  rate?: number;
  /** `true` loops the whole duration, whatever it is when a lap ends; `[from, to)` loops just that region. */
  loop?: boolean | [TimeInput, TimeInput];
  /** Overrides `root.totalDuration` (needed when the root repeats infinitely on its own but the transport should still have a bound). */
  duration?: TimeInput;
  /** Use this timeline as the root instead of creating an empty one. */
  root?: Timeline;
}

export interface FrameInfo {
  time: number;
  frame: number;
  timecode: string;
  delta: number;
  rate: number;
  direction: 1 | -1;
  frameRate: FrameRate;
  /** Every cue that fired earlier in this same tick (populated as they fire; a handler sees only cues that fired before it). */
  cues?: CueEvent[];
}

export interface TransportOutput {
  name?: string;
  onAttach?(transport: Transport): void;
  onTick?(info: FrameInfo): void;
  onStateChange?(state: TransportState, transport: Transport): void;
  onSeek?(info: FrameInfo): void;
  onRateChange?(rate: number): void;
  onDetach?(): void;
  /** `false` means this output cannot be driven by `renderFrames`/offline rendering (e.g. live audio). Default `true`. */
  supportsOffline?: boolean;
}

/**
 * One clock authority for a composition. Timelines render into it; outputs
 * (DOM, Three.js, Canvas, audio, hardware) draw or send once per tick, after
 * every value has been written for that instant.
 */
export class Transport {
  readonly frameRate: FrameRate;
  readonly root: Timeline;
  /** Receives anything thrown by an item, an output, a listener or a cue handler; the tick carries on. */
  onError: (err: unknown) => void = (err) => {
    console.error(err);
  };

  private schedulerRef: FrameScheduler;
  private clock: Clock;
  /** The time last rendered: `position`, quantized when `snap` is set. */
  private _time = 0;
  /** The playhead as of the latest tick, never quantized. */
  private position = 0;
  /** The clock value of that tick. */
  private positionClock = 0;
  private lastRenderedTime = 0;
  /** Counts renders. A handler that moves the playhead starts another one, and the tick it interrupted gives way. */
  private renders = 0;
  /** `play()` was called with the playhead at the end of the current run: start over once it has finished. */
  private replay = false;
  private _rate: number;
  private _state: TransportState = 'idle';
  private snap: boolean;
  private anchorClock = 0;
  private anchorTime = 0;
  private loopSetting: [number, number] | 'all' | null = null;
  private touched = false;
  private runPending = false;
  private runSettled = false;
  private explicitDuration?: number;
  private removeFrame?: () => void;
  private outputs = new Set<TransportOutput>();
  private offlineActive = false;
  private offlineFirstFrame = false;
  private offlineInvalidated = false;
  private pendingCues: CueEvent[] | null = null;
  private listeners = new Set<(info: FrameInfo, transport: Transport) => void>();
  private loopListeners = new Set<() => void>();
  private resolveFinished!: (transport: this) => void;
  /**
   * Resolves with this transport whenever a run ends: it reached the end, was stopped, or was disposed.
   * Read `state` to tell which (`'finished'`, or `'idle'` after `stop()`). Playing again replaces this promise.
   */
  finished: Promise<this>;

  constructor(options: TransportOptions = {}) {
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
      assertTime(this.explicitDuration, 'Transport duration', true);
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
  private get atEnd() {
    if (this.loopSetting) return false;
    const duration = this.duration;
    if (!Number.isFinite(duration) || (duration === 0 && this.root['isEmpty'])) return false;
    return this._rate >= 0 ? this.position >= duration : this.position <= 0;
  }
  /** False until the transport has been played, sought, stopped, ticked or rendered offline. */
  get used() {
    return this.touched;
  }
  /** The active loop region in milliseconds, or `null`. `loop: true` follows the current duration. */
  get loop(): [number, number] | null {
    if (this.loopSetting !== 'all') return this.loopSetting;
    const duration = this.duration;
    return Number.isFinite(duration) && duration > 0 ? [0, duration] : null;
  }

  add(item: TimelineItem, at?: TimelinePosition): this {
    this.root.add(item, at);
    return this;
  }

  attach(output: TransportOutput): () => void {
    if (this.offlineActive && output.supportsOffline === false)
      throw new Error('Cannot attach a live output during offline rendering.');
    this.outputs.add(output);
    output.onAttach?.(this);
    return () => {
      if (this.outputs.delete(output)) output.onDetach?.();
    };
  }

  subscribe(listener: (info: FrameInfo, transport: Transport) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Notified once per lap when a loop region wraps. */
  onLoop(listener: () => void): () => void {
    this.loopListeners.add(listener);
    return () => {
      this.loopListeners.delete(listener);
    };
  }

  /** Attach a ring-buffer trace output that records every tick (and the cues that fired during it). */
  trace(options: { capacity?: number } = {}): Trace {
    const trace = createTrace(options);
    this.attach(trace);
    return trace;
  }

  play(): this {
    if (this.offlineActive)
      throw new Error('Cannot play a transport while an offline render is active.');
    if (this._state === 'playing') {
      // From a handler of the tick that has just arrived at the end, say, before the run is closed.
      this.replay = this.atEnd;
      return this;
    }
    this.touched = true;
    // Playing from the end starts over; playing from anywhere else, including a position
    // sought to after finishing, carries on from there.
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
    this._state = 'playing';
    this.moveTo(this.position);
    this.removeFrame = this.schedulerRef.add(this.onFrame);
    this.emitStateChange();
    return this;
  }

  pause(): this {
    if (this._state !== 'playing') return this;
    this.removeFrame?.();
    this.replay = false;
    this._state = 'paused';
    this.emitStateChange();
    return this;
  }

  stop(): this {
    this.touched = true;
    this.removeFrame?.();
    this._state = 'idle';
    this.moveTo(0);
    this.root.reset?.();
    this.renderAt(0, false);
    this.emitStateChange();
    this.settle();
    return this;
  }

  toggle(): this {
    return this._state === 'playing' ? this.pause() : this.play();
  }

  seek(to: TimeInput, options: { cues?: 'fire' | 'skip' } = {}): this {
    if (this.offlineActive && this.offlineInvalidated)
      throw new Error('The transport was disposed during offline rendering.');
    this.touched = true;
    // An infinite root has no finite endpoint, but finite absolute seeks are
    // still meaningful (and sample the appropriate repeat iteration).
    let target = Math.max(0, Math.min(this.duration, parseTime(to, this.frameRate)));
    // Clamp infinities when there is a finite bound, preserving the existing
    // `seek(Infinity)` shorthand for the end; only an unbounded result is invalid.
    if (!Number.isFinite(target)) return this;
    // A root's `onComplete` runs before its run is closed, but by then the run is over:
    // a seek from there moves a finished transport, not a playing one.
    if (this._state === 'playing' && this.root['completing'] && this.atEnd) this.finish();
    // A finished transport that is moved is no longer finished: it is parked wherever it was put.
    if (this._state === 'finished') {
      this._state = 'paused';
      this.emitStateChange();
    }
    // Loop ranges are half-open: their upper bound is the next lap's first instant.
    // Mapping an exact seek keeps frame `b` from leaking between `b - 1f` and `a`.
    const loop = this.offlineActive ? null : this.loop;
    if (loop && target === loop[1]) {
      const [a, b] = loop;
      const carriedCues = this.renderAt(b, options.cues !== 'skip', { emit: false, direction: 1 });
      if (!carriedCues || !this.fireLoop()) return this;
      if (!this.renderAt(a, false, { emit: false, direction: 1, lapStart: true })) return this;
      target = a;
      this.moveTo(target);
      if (this.renderAt(target, false, { direction: 1, carriedCues })) this.emitSeek();
      return this;
    }
    this.moveTo(target);
    if (this.renderAt(target, options.cues !== 'skip')) this.emitSeek();
    return this;
  }
  /** Put the playhead somewhere. While playing, time runs on from there as of now. */
  private moveTo(position: number) {
    this.position = position;
    this.replay = false;
    if (this._state !== 'playing') return;
    this.positionClock = this.clock.now();
    this.anchorClock = this.positionClock;
    this.anchorTime = position;
  }
  seekFrame(frame: number): this {
    return this.seek(frameToMs(frame, this.frameRate));
  }
  seekTimecode(tc: string): this {
    return this.seek(tc);
  }
  step(frames = 1): this {
    this.pause();
    return this.seekFrame(this.frame + frames);
  }

  setRate(rate: number): this {
    this.applyRate(rate);
    this.notify((output) => output.onRateChange?.(rate));
    return this;
  }
  private applyRate(rate: number) {
    if (!Number.isFinite(rate))
      throw new RangeError(`Transport rate must be a finite number; got ${rate}`);
    // The new rate counts from this instant. Neither the time since the latest tick nor
    // what `snap` rounds off is lost, however often the rate changes.
    if (this._state === 'playing') {
      this.anchorTime = this.currentPosition;
      this.anchorClock = Math.max(this.positionClock, this.clock.now());
    }
    this._rate = rate;
  }
  /** Where the playhead is by now, which while playing is past the latest tick. */
  private get currentPosition() {
    if (this._state !== 'playing') return this.position;
    const now = Math.max(this.positionClock, this.clock.now());
    return this.anchorTime + (now - this.anchorClock) * this._rate;
  }
  reverse(): this {
    return this.setRate(-this._rate);
  }

  setLoop(loop: TransportOptions['loop']): this {
    if (!loop) {
      this.loopSetting = null;
      return this;
    }
    if (loop === true) {
      if (this.duration === Infinity)
        throw new Error(
          'Transport.setLoop(true) needs a finite duration; pass an explicit duration or a [from, to] region.',
        );
      // Resolved against the duration at each lap, so content added later is looped too.
      this.loopSetting = 'all';
      return this;
    }
    const from = parseTime(loop[0], this.frameRate);
    const to = parseTime(loop[1], this.frameRate);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from)
      throw new RangeError(
        `Transport loop region must be [from, to) with 0 <= from < to; got [${from}, ${to}]`,
      );
    this.loopSetting = [from, to];
    return this;
  }

  /** Follow an external clock (an LTC/MTC decoder, an OSC message, another transport). Hard-seeks past `threshold`; otherwise nudges rate to converge. */
  chase(externalMs: number, options: { smoothing?: number; threshold?: number } = {}): this {
    const smoothingWindow = (options.smoothing ?? 0.1) * 1000;
    const threshold = options.threshold ?? 40;
    if (this._state !== 'playing') {
      // Having run out, stay at the end until the external clock is well back inside.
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
    // A convergence nudge is not a rate change as far as outputs are concerned: telling
    // them on every call would, for one, restart every audio voice on every call.
    this.applyRate(1 + diff / smoothingWindow);
    return this;
  }

  /** Manually drive the transport from an absolute clock value. Used by offline rendering and tests. */
  tick(now: number): void {
    if (this.offlineActive)
      throw new Error('Cannot tick a transport while an offline render is active.');
    this.touched = true;
    this.advance(now);
  }

  /** Acquire exclusive offline clock ownership. Release in finally; capture may
   * await, but playback and another export cannot restart this clock meanwhile.
   * Callers must still avoid mutating/explicitly seeking the graph during capture.
   */
  beginOffline(): () => void {
    if (this._state === 'playing')
      throw new Error('Pause the playing transport before offline rendering.');
    if (this.offlineActive)
      throw new Error('An offline render is already active on this transport.');
    if ([...this.outputs].some((output) => output.supportsOffline === false))
      throw new Error('Detach live outputs before offline rendering.');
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

  dispose(): void {
    if (this.offlineActive) this.offlineInvalidated = true;
    this.removeFrame?.();
    this.removeFrame = undefined;
    // Effect reattachment must not leave a canceled clock claiming to play.
    if (this._state === 'playing') this._state = 'paused';
    this.notify((output) => output.onDetach?.());
    this.outputs.clear();
    this.listeners.clear();
    this.loopListeners.clear();
    // Let the root be nested or handed to another transport. Using this transport again re-adopts it.
    this.root.releaseTransport(this);
    this.settle();
  }

  // The scheduler is only a tick source; the time source is `this.clock` (which may
  // differ, e.g. an AudioContext clock), so the scheduler's own `now` is ignored here.
  private onFrame: FrameTask = () => {
    this.advance(this.clock.now());
    return this._state === 'playing';
  };

  private advance(now: number) {
    this.positionClock = now;
    this.advanceTo(this.anchorTime + (now - this.anchorClock) * this._rate);
  }

  private advanceTo(rawTime: number) {
    const loop = this.loop;
    if (loop) {
      const [a, b] = loop;
      const len = b - a;
      let remaining = rawTime;
      let guard = 0;
      const carriedCues: CueEvent[] = [];
      while (len > 0 && guard++ < 10000) {
        const forward = this._rate >= 0;
        if (forward ? remaining < b : remaining >= a) break;
        const [end, start] = forward ? [b, a] : [a, b];
        const direction = forward ? 1 : -1;
        const cues = this.renderAt(end, true, { emit: false, direction });
        // A handler that moved the playhead has the last word.
        if (!cues || !this.fireLoop()) return;
        carriedCues.push(...cues);
        remaining = start + (remaining - end);
        // Rebase Timeline crossing state without publishing a transient frame.
        if (!this.renderAt(start, false, { emit: false, direction, lapStart: forward })) return;
      }
      // Consume only new laps. Keep the unquantized remainder in the anchor so
      // snapping cannot lose sub-frame time or replay old crossings next tick.
      this.anchorTime += remaining - rawTime;
      // A playhead that starts outside the region runs up to it first.
      this.position = Math.max(
        0,
        this._rate >= 0 ? Math.min(b, remaining) : Math.max(a, remaining),
      );
      this.renderAt(this.position, true, { direction: this._rate >= 0 ? 1 : -1, carriedCues });
      return;
    }
    this.position = Math.max(0, Math.min(this.duration, rawTime));
    if (!this.renderAt(this.position, true) || this._state !== 'playing') return;
    if (this.atEnd) this.finish();
    else this.replay = false;
  }

  /** Render one instant. Returns the cues that fired, or nothing if a handler moved the playhead: the later render stands. */
  private renderAt(
    time: number,
    fireCues: boolean,
    options: {
      emit?: boolean;
      direction?: 1 | -1;
      carriedCues?: CueEvent[];
      lapStart?: boolean;
    } = {},
  ): CueEvent[] | undefined {
    this.renders += 1;
    const render = this.renders;
    // A disposed transport that is used again re-adopts its root (React StrictMode remounts do this).
    if (this.root.rootTransport !== this) this.root.bindTransport(this);
    const quantized = this.snap ? this.frameSnap(time) : time;
    const direction: 1 | -1 =
      options.direction ?? (this.offlineActive || quantized >= this.lastRenderedTime ? 1 : -1);
    const delta =
      this.offlineActive && this.offlineFirstFrame ? 0 : quantized - this.lastRenderedTime;
    this.offlineFirstFrame = false;
    this._time = quantized;
    this.lastRenderedTime = quantized;
    const rate = this.frameRate;
    let timecode: string | undefined;
    const info: FrameInfo = {
      time: quantized,
      frame: msToFrame(quantized, rate),
      // Formatted on first read: most ticks never ask for it.
      get timecode() {
        return (timecode ??= formatTimecode(msToTimecode(quantized, rate)));
      },
      delta,
      rate: this._rate,
      direction,
      frameRate: rate,
    };
    this.pendingCues = options.carriedCues?.length ? options.carriedCues.slice() : null;
    this.root.sampleAt(
      quantized,
      options.lapStart
        ? { direction, fireCues, frame: info, transport: this, lapStart: true }
        : { direction, fireCues, frame: info, transport: this },
    );
    if (this.renders !== render) return undefined;
    if (this.pendingCues) info.cues = this.pendingCues;
    if (options.emit !== false) {
      for (const output of this.outputs) {
        this.guard(() => output.onTick?.(info));
        if (this.renders !== render) return undefined;
      }
      for (const listener of this.listeners) {
        this.guard(() => listener(info, this));
        if (this.renders !== render) return undefined;
      }
    }
    return info.cues ?? [];
  }

  /** Records that a cue fired during the current tick (called by `Timeline`). Not usually called directly. */
  noteCue(event: CueEvent) {
    (this.pendingCues ??= []).push(event);
  }

  private frameSnap(ms: number): number {
    return frameToMs(msToFrame(ms, this.frameRate), this.frameRate);
  }

  private emitSeek() {
    const info: FrameInfo = {
      time: this._time,
      frame: this.frame,
      timecode: this.timecode,
      delta: 0,
      rate: this._rate,
      direction: 1,
      frameRate: this.frameRate,
    };
    this.notify((output) => output.onSeek?.(info));
  }

  private emitStateChange() {
    this.notify((output) => output.onStateChange?.(this._state, this));
  }

  /** Returns whether playback goes on from here: false if a listener moved the playhead. */
  private fireLoop() {
    const render = this.renders;
    for (const listener of this.loopListeners) this.guard(listener);
    return this.renders === render;
  }

  /** Tell every output something. */
  private notify(tell: (output: TransportOutput) => void) {
    for (const output of this.outputs) this.guard(() => tell(output));
  }
  /** One output or listener that throws must not keep the others from hearing, nor the transport from finishing. */
  private guard(call: () => void) {
    try {
      call();
    } catch (err) {
      this.onError(err);
    }
  }

  private finish() {
    const { replay } = this;
    this.replay = false;
    this.removeFrame?.();
    this._state = 'finished';
    // Before telling anyone: a handler may start the next run.
    this.settle();
    this.emitStateChange();
    if (replay && this._state === 'finished') this.play();
  }

  private settle() {
    if (!this.runPending) return;
    this.runPending = false;
    this.runSettled = true;
    this.resolveFinished(this);
  }

  private newFinished(): Promise<this> {
    return new Promise((resolve) => {
      this.resolveFinished = resolve;
    });
  }
}
