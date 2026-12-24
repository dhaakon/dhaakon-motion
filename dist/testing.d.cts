import * as _dhaakon_motion from '@dhaakon/motion';
import { FrameDriver, FrameScheduler, Timeline, TimeInput, MotionValueShape, MotionValue, Tween, FrameRateInput } from '@dhaakon/motion';
import { replay } from '@dhaakon/motion/gesture';
export { GestureRecording } from '@dhaakon/motion/gesture';

/**
 * A fully controllable `FrameDriver`: nothing runs until `step`/`advance` is
 * called, so tests are deterministic and never wait on a real frame.
 */
declare class ManualDriver implements FrameDriver {
    time: number;
    requests: number;
    private callback;
    now: () => number;
    request: (callback: (time: number) => void) => number;
    cancel: () => void;
    /** Jump to an absolute time and run the pending frame callback once, if any is queued. */
    step(time: number): void;
    /** Advance by a relative delta and run the pending frame callback once, if any is queued. */
    advance(delta: number): void;
}
/** A `ManualDriver` paired with a `FrameScheduler` built on it. */
declare function createTestScheduler(): {
    driver: ManualDriver;
    scheduler: FrameScheduler;
};
/**
 * Swap the shared global `scheduler`'s driver for the duration of a test, so
 * code that uses `motion.*`, `useTween`, or any other consumer of the default
 * scheduler becomes deterministic. Lag smoothing is off meanwhile, so a step of
 * any length is taken whole. `restore` puts both back.
 */
declare function installFrameDriver(driver?: ManualDriver): {
    driver: ManualDriver;
    restore: () => void;
};
/** Wrap a tween's `onUpdate` and return the array its sampled values are pushed into, in order. */
declare function recordValues<T extends MotionValueShape>(tween: Tween<T>): T[];
/** Advance a `ManualDriver` by exactly `n` frames at `frameRate`, stepping the scheduler once per frame. */
declare function stepFrames(driver: ManualDriver, n: number, frameRateInput: FrameRateInput): void;
/** Step `driver` (at most `maxFrames` frames of `frameRateInput`) until `predicate()` is true. Throws if it never is. */
declare function runUntil(driver: ManualDriver, predicate: () => boolean, options?: {
    maxFrames?: number;
    frameRate?: FrameRateInput;
}): void;
/**
 * Sample every item that has a value (`Tween`, `Track`, spring, inertia) in a
 * timeline's tree at each of `times` (absolute, or any `TimeInput` form given
 * `frameRateInput`/the timeline's own frame rate), keyed by name, or by a
 * positional path when unnamed.
 */
declare function sample(timeline: Timeline, times: TimeInput[], frameRateInput?: FrameRateInput): Array<{
    time: number;
    values: Record<string, unknown>;
}>;
/** A snapshot-friendly view of a timeline: its ASCII rendering, inspection tree, and a value table at `times` (default: start, mid, end). */
declare function snapshotTimeline(timeline: Timeline, times?: TimeInput[]): {
    ascii: string;
    inspect: _dhaakon_motion.InspectNode;
    samples: {
        time: number;
        values: Record<string, unknown>;
    }[];
};
/**
 * Sample `timeline` at `at` and assert every key in `expected` matches (numbers
 * within `tolerance`, default 1e-6; everything else by deep equality via
 * JSON). On failure the error includes the timeline's ASCII rendering, so a
 * failing assertion shows the whole composition, not just one wrong number.
 */
declare function expectSample(timeline: Timeline, at: TimeInput, expected: Record<string, unknown>, options?: {
    tolerance?: number;
}): void;
interface TestPointerOptions {
    id?: number;
    type?: 'mouse' | 'touch' | 'pen';
    coalesced?: Array<[number, number, number]>;
}
/** Install the small PointerEvent/pointer-capture surface jsdom lacks. Feature-detected and safe in browsers. */
declare function installPointerEvents(): () => void;
/** Deterministic synthetic pointer stream used by gesture tests. */
declare function pointer(element: Element, options?: TestPointerOptions): {
    down(x: number, y: number, t?: number): PointerEvent;
    move(x: number, y: number, t?: number): PointerEvent;
    up(x?: number, y?: number, t?: number): PointerEvent;
    cancel(): PointerEvent;
};
declare function stroke(element: Element, points: Array<[number, number, number]>, options?: TestPointerOptions): Promise<void>;
declare function fling(element: Element, options: {
    from: [number, number];
    velocity: [number, number];
    duration?: number;
    id?: number;
    type?: 'mouse' | 'touch' | 'pen';
}): Promise<void>;
declare const replayGesture: typeof replay;
/** Measure event-to-MotionValue-write latency. Dispatch a pointer event after calling this; it resolves on the next value write. */
declare function measureLatency<T extends MotionValueShape>(element: Element, motionValue: MotionValue<T>): Promise<{
    eventToWrite: number;
    eventToPaint?: number;
}>;

declare class FakeAudioParam {
    value: number;
    calls: Array<{
        type: 'ramp' | 'target';
        value: number;
        time: number;
    }>;
    constructor(value?: number);
    linearRampToValueAtTime(value: number, time: number): void;
    setTargetAtTime(value: number, time: number): void;
}
/** What every fake node has: the context that made it, and the nodes it is connected to. */
declare class FakeAudioNode {
    readonly context?: FakeAudioContext | undefined;
    outputs: unknown[];
    constructor(context?: FakeAudioContext | undefined);
    connect<T>(target: T): T;
    disconnect(): void;
}
declare class FakeGainNode extends FakeAudioNode {
    gain: FakeAudioParam;
}
declare class FakeBufferSource extends FakeAudioNode {
    buffer: unknown;
    loop: boolean;
    playbackRate: FakeAudioParam;
    started: boolean;
    stopped: boolean;
    /** The `when` and `offset` given to `start()`, in seconds. */
    startTime: number;
    startOffset: number;
    /** The `duration` given to `start()`, in seconds of buffer content. `undefined` when none was: the source plays until its buffer ends, or for ever if it loops. */
    startDuration: number | undefined;
    /** The context time `stop()` takes effect at: its `when`, or the context's current time if that is later. `undefined` until `stop()` is called. */
    stopTime: number | undefined;
    start(when?: number, offset?: number, duration?: number): void;
    stop(when?: number): void;
}
declare class FakeAudioContext {
    currentTime: number;
    state: 'running' | 'suspended' | 'closed';
    destination: FakeAudioNode;
    /** Every buffer source created, in order. */
    sources: FakeBufferSource[];
    createBufferSource(): FakeBufferSource;
    createGain(): FakeGainNode;
    resume(): Promise<void>;
}
declare class FakeOfflineAudioContext extends FakeAudioContext {
    readonly length: number;
    readonly sampleRate: number;
    constructor(length?: number, sampleRate?: number);
    startRendering(): Promise<{
        length: number;
        sampleRate: number;
        duration: number;
    }>;
}
/** A fake `AudioContext`, typed loosely enough to pass to `audioOutput`/`AudioClip`/`paramTrack` in a test. */
declare function fakeAudioContext(): FakeAudioContext;
/** A fake `OfflineAudioContext` for testing `renderAudio`. */
declare function fakeOfflineAudioContext(length?: number, sampleRate?: number): FakeOfflineAudioContext;
/** `{ duration }` — enough of an `AudioBuffer` for `AudioClip`. */
declare function fakeAudioBuffer(durationSeconds: number): {
    duration: number;
};
declare class FakeMIDIOutput {
    sent: Array<{
        data: number[];
        timestamp?: number;
    }>;
    send(data: number[] | Uint8Array, timestamp?: number): void;
    /**
     * `[channel, note]` for each note a device on this port would still be sounding: one that was
     * sent a note-on and has not had a note-off for each since. Reads one message per `send()`.
     */
    get notesOn(): Array<[channel: number, note: number]>;
}
/** A fake `MIDIOutput` for testing `midiOutput`/`noteCue`: recorded sends land in `.sent`. */
declare function fakeMidiPort(): FakeMIDIOutput;

export { FakeAudioContext, FakeAudioNode, FakeAudioParam, FakeBufferSource, FakeGainNode, FakeMIDIOutput, FakeOfflineAudioContext, ManualDriver, type TestPointerOptions, createTestScheduler, expectSample, fakeAudioBuffer, fakeAudioContext, fakeMidiPort, fakeOfflineAudioContext, fling, installFrameDriver, installPointerEvents, measureLatency, pointer, recordValues, replayGesture, runUntil, sample, snapshotTimeline, stepFrames, stroke };
