export type FrameTask = (time: number) => boolean | void;
export interface FrameDriver {
  request(callback: (time: number) => void): unknown;
  cancel(id: unknown): void;
  now(): number;
}

const now = () => globalThis.performance?.now?.() ?? Date.now();
const driver: FrameDriver = {
  request:
    typeof globalThis.requestAnimationFrame === 'function'
      ? (callback) => globalThis.requestAnimationFrame(callback)
      : (callback) => globalThis.setTimeout(() => callback(now()), 16),
  cancel:
    typeof globalThis.cancelAnimationFrame === 'function'
      ? (id) => globalThis.cancelAnimationFrame(id as number)
      : (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
  now,
};

export class FrameScheduler {
  private tasks = new Set<FrameTask>();
  private frame: unknown = null;
  private lagThreshold = 0;
  private lagFrame = 0;
  private lagOffset = 0;
  /** The time the latest frame was given; `null` while nothing is running. */
  private lastTime: number | null = null;
  /** The latest time `now()` has given out. */
  private lastNow = -Infinity;
  /** `now()` has met a stall that the next frame has yet to absorb. */
  private stalled = false;
  /** Failed tasks remain registered for the next frame; remove one here to opt out of retries. */
  onError: (error: unknown, task: FrameTask) => void = (error) => {
    console.error(error);
  };
  constructor(private driver: FrameDriver = globalThisDriver) {}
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
  lagSmoothing(threshold: number, frame = 33): this {
    if (!(threshold >= 0) || !(frame >= 0))
      throw new RangeError('lagSmoothing threshold and frame must be non-negative numbers');
    this.lagThreshold = threshold;
    this.lagFrame = Math.min(frame, threshold || frame);
    return this;
  }
  /** The current `[threshold, frame]` lag-smoothing setting; `[0, 0]` when off. */
  get lag(): readonly [number, number] {
    return [this.lagThreshold, this.lagThreshold ? this.lagFrame : 0];
  }
  add(task: FrameTask) {
    this.tasks.add(task);
    this.wake();
    return () => this.delete(task);
  }
  delete(task: FrameTask) {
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
          // Diagnostics must not interrupt other tasks, even if the host's logger throws.
          try {
            console.error(reportError);
          } catch {
            /* No safe reporting sink remains. */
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
  setDriver(driver: FrameDriver) {
    if (this.frame != null) this.driver.cancel(this.frame);
    this.frame = null;
    this.driver = driver;
    // A different clock: an offset measured against the old one means nothing here.
    this.lagOffset = 0;
    this.lastTime = null;
    this.lastNow = -Infinity;
    if (this.tasks.size) this.wake();
  }
  private wake() {
    if (this.frame == null) this.frame = this.driver.request(this.tick);
  }
  private isStall(gap: number) {
    return this.lagThreshold > 0 && (this.stalled || gap > this.lagThreshold);
  }
  /** Where time carries on after a stall: one smoothed frame on, and never before a time already given out. */
  private resumeTime(lastTime: number) {
    return Math.max(lastTime + this.lagFrame, this.lastNow);
  }
  private tick = (time: number) => {
    this.frame = null;
    let now = time - this.lagOffset;
    if (this.lastTime == null) {
      // Only a gap between two consecutive frames is a stall. The first frame after the
      // scheduler has been idle is not, however long ago the previous one was. A browser stamps
      // a frame with the time it was due, which can be long before the call that asked for it
      // when a long task held it up: start from the later of the two.
      now = Math.max(now, this.lastNow);
    } else if (this.isStall(now - this.lastTime)) {
      now = this.resumeTime(this.lastTime);
      this.lagOffset = time - now;
    } else {
      // The frame after that one can still have been due before it.
      now = Math.max(now, this.lastTime);
    }
    this.stalled = false;
    this.lastTime = now;
    try {
      this.flush(now);
    } finally {
      if (this.tasks.size) this.wake();
      else this.lastTime = null;
    }
  };
}

const globalThisDriver = driver;
export const scheduler = new FrameScheduler(globalThisDriver).lagSmoothing(500, 33);
