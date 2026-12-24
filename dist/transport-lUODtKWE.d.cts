type FrameTask = (time: number) => boolean | void;
interface FrameDriver {
    request(callback: (time: number) => void): unknown;
    cancel(id: unknown): void;
    now(): number;
}
declare class FrameScheduler {
    private driver;
    private tasks;
    private frame;
    private lagThreshold;
    private lagFrame;
    private lagOffset;
    /** The time the latest frame was given; `null` while nothing is running. */
    private lastTime;
    /** The latest time `now()` has given out. */
    private lastNow;
    /** `now()` has met a stall that the next frame has yet to absorb. */
    private stalled;
    /** Failed tasks remain registered for the next frame; remove one here to opt out of retries. */
    onError: (error: unknown, task: FrameTask) => void;
    constructor(driver?: FrameDriver);
    get size(): number;
    /**
     * Scheduler time: the driver's clock, minus any stall that lag smoothing has absorbed.
     * During a stall it already reads what the next frame will be given, so an animation
     * started at the end of a long task begins on that frame.
     */
    now(): number;
    /**
     * When more than `threshold` ms pass between two frames (a hidden tab, a long
     * task, a debugger pause), continue as if only `frame` ms had: animations pick
     * up where they were instead of jumping, and a playing transport does not replay
     * every cue it would have crossed in the gap. `0` turns it off. The shared
     * `scheduler` defaults to `(500, 33)`; a scheduler you construct defaults to off.
     * A transport on its own `clock` follows that clock and is not affected.
     */
    lagSmoothing(threshold: number, frame?: number): this;
    /** The current `[threshold, frame]` lag-smoothing setting; `[0, 0]` when off. */
    get lag(): readonly [number, number];
    add(task: FrameTask): () => void;
    delete(task: FrameTask): void;
    flush(time?: number): void;
    clear(): void;
    /** Swap the underlying time/frame source (used by tests). Cancels any pending frame and re-wakes on the new driver if tasks are active. */
    setDriver(driver: FrameDriver): void;
    private wake;
    private isStall;
    /** Where time carries on after a stall: one smoothed frame on, and never before a time already given out. */
    private resumeTime;
    private tick;
}
declare const scheduler: FrameScheduler;

/** A rational frame rate: `num / den` frames per second, with an optional SMPTE drop-frame flag. */
interface FrameRate {
    readonly num: number;
    readonly den: number;
    readonly dropFrame: boolean;
    readonly fps: number;
    readonly label: string;
}
type FrameRateInput = number | string | FrameRate | {
    num: number;
    den?: number;
    dropFrame?: boolean;
};
/** Named presets for the common broadcast and film frame rates. */
declare const FrameRates: {
    readonly '23.976': FrameRate;
    readonly '24': FrameRate;
    readonly '25': FrameRate;
    readonly '29.97': FrameRate;
    readonly '29.97df': FrameRate;
    readonly '30': FrameRate;
    readonly '50': FrameRate;
    readonly '59.94': FrameRate;
    readonly '59.94df': FrameRate;
    readonly '60': FrameRate;
};
/** Normalize a frame rate input (a plain number, a preset string like `'29.97df'`, or an explicit `{num, den}`) into a `FrameRate`. */
declare function frameRate(input: FrameRateInput): FrameRate;
/** Convert a frame index into milliseconds at a given rate. */
declare function frameToMs(frame: number, rate: FrameRate): number;
/** Convert milliseconds into the frame index that contains that instant (floor, with a small epsilon to absorb float error). */
declare function msToFrame(ms: number, rate: FrameRate): number;
/** Quantize milliseconds down to the start of its containing frame. */
declare function snapToFrame(ms: number, rate: FrameRate): number;
/**
 * A time value as authored: plain milliseconds, or a string with a unit —
 * `'12f'` (frames, needs a rate), `'1.5s'` (seconds), `'500ms'`, or a SMPTE
 * timecode (`'HH:MM:SS:FF'` / `'HH:MM:SS;FF'`, needs a rate).
 */
type TimeInput = number | string;
/** Resolve any `TimeInput` form into milliseconds. Frame and timecode forms require `rate`. */
declare function parseTime(input: TimeInput, rate?: FrameRateInput): number;
/** Format milliseconds for display. `'frames'` and `'timecode'` styles require `rate`. */
declare function formatTime(ms: number, rate?: FrameRateInput, style?: 'ms' | 'seconds' | 'frames' | 'timecode'): string;

interface Timecode {
    hours: number;
    minutes: number;
    seconds: number;
    frames: number;
    dropFrame: boolean;
}
/** Parse `'HH:MM:SS:FF'` (`;` before FF marks drop-frame) and validate it against `rate`. */
declare function parseTimecode(text: string, rate: FrameRate): Timecode;
/** Convert a timecode into an absolute frame index, applying the SMPTE drop-frame correction when `rate.dropFrame` is set. */
declare function timecodeToFrames(tc: Timecode, rate: FrameRate): number;
/**
 * Convert an absolute frame index into a timecode, applying the SMPTE drop-frame correction when `rate.dropFrame` is set.
 * Timecode is a 24-hour clock: a frame index past the last frame of the day wraps to `00:00:00:00`, and a negative one counts back from it.
 */
declare function framesToTimecode(frame: number, rate: FrameRate): Timecode;
/** Format a `Timecode` as `'HH:MM:SS:FF'`, or `'HH:MM:SS;FF'` when it is drop-frame. */
declare function formatTimecode(tc: Timecode): string;
/** Convert milliseconds into a `Timecode` at `rate`. */
declare function msToTimecode(ms: number, rate: FrameRate): Timecode;
/** Convert a timecode (string or parsed `Timecode`) into milliseconds at `rate`. */
declare function timecodeToMs(input: string | Timecode, rate: FrameRate): number;
/** Add (or subtract, with a negative count) a number of frames to a timecode. */
declare function addFrames(tc: Timecode, frames: number, rate: FrameRate): Timecode;

/**
 * What an item contributes outside its own time range. `both` (the default) writes
 * its start state once before it begins and its end state once after it ends;
 * `forwards` skips the write before it begins; `backwards` skips the one after
 * it ends; `none` writes only while the item is active.
 */
type FillMode = 'none' | 'forwards' | 'backwards' | 'both';
/**
 * The shared contract every timeline participant implements: tweens, tracks,
 * nested timelines, and audio clips. A `Timeline` holds a flat list of these
 * and drives them from one local clock.
 */
interface TimelineItem {
    readonly kind: string;
    name?: string;
    /** How a containing `Timeline` treats this item outside its range. Default `'both'`. */
    fill?: FillMode;
    /** Total occupied time in milliseconds, including delay and repeats. `Infinity` is allowed. */
    readonly totalDuration: number;
    /** Write values (and, for timelines, fire cues) for a local time. `ctx` carries direction and, when driven by a transport, frame/transport info. */
    sampleAt(localMs: number, ctx?: RenderContext): void;
    /** Adopt a parent timeline/transport timebase for authored frame and SMPTE literals. Explicit item rates still win. */
    bindFrameRate?(rate: FrameRateInput): void;
    /** Clear any "already fired" state (cue `once`, crossing history) so the next sample starts fresh. */
    reset?(): void;
    /**
     * Called by a containing `Timeline` with the item itself when the playhead, moving forwards, reaches the
     * item's start: before the first value is written, on every lap, and on a seek that does not skip cues.
     */
    onStart?: (item: any) => void;
    /** As `onStart`, when the playhead reaches the item's end: after its end state is written, if its `fill` lets it be. */
    onComplete?: (item: any) => void;
}
interface RenderContext {
    direction: 1 | -1;
    /** `false` moves the playhead without announcing anything: no cues, no `onStart`, no `onComplete`. */
    fireCues: boolean;
    frame?: FrameInfo;
    transport?: Transport;
    /**
     * Set by a containing `Timeline` when it samples an item outside its range:
     * `'before'` renders the start state without consuming cue history, `'after'`
     * renders the end state. Absent while the item is active.
     */
    phase?: 'before' | 'after';
    /** Set by `Transport` when it re-enters a loop region, so a cue exactly on the loop start fires on every lap. */
    lapStart?: boolean;
}
declare const defaultRenderContext: RenderContext;
/** A named, zero-duration position on a timeline. Labels created with `.label()` are markers too. */
interface Marker {
    kind: 'marker';
    name: string;
    time: number;
    color?: string;
    payload?: unknown;
}
/** What a cue or region handler receives when it fires. */
interface CueEvent {
    name: string;
    time: number;
    direction: 1 | -1;
    payload: unknown;
    timeline: Timeline;
    frame: FrameInfo | undefined;
}
interface CueOptions {
    payload?: unknown;
    /** Fire at most once; call `timeline.reset()` (or replay from the start) to re-arm it. */
    once?: boolean;
    onEnter?(e: CueEvent): void;
    onExit?(e: CueEvent): void;
}

interface InspectNode {
    kind: string;
    name?: string;
    start: number;
    end: number;
    duration: number;
    totalDuration: number;
    repeat: number;
    direction: string;
    startTimecode?: string;
    children: InspectNode[];
    markers: readonly Marker[];
    cues: readonly {
        name: string;
        time: number;
    }[];
}
interface TimelineOptions {
    name?: string;
    /** Extra laps after the first: a non-negative integer or `Infinity`. */
    repeat?: number;
    repeatDelay?: TimeInput;
    /** `'alternate'` plays every second lap backwards. Default `'normal'`. */
    direction?: TimelineDirection;
    /** What a containing timeline writes outside this one's range. Default `'both'`. */
    fill?: FillMode;
    autoplay?: boolean;
    /** Called on every sample while this timeline is active, and once as it enters or leaves its range. */
    onUpdate?: (time: number, progress: number) => void;
    /**
     * Called once each time playback reaches the end; re-armed when the playhead moves back before it.
     * On a root timeline, `play()` in here starts over, and a `seek()` leaves it paused where it was put.
     */
    onComplete?: () => void;
    scheduler?: FrameScheduler;
    /** Frame rate used to resolve frame ('12f') and timecode positions, and by `.frames`/`.timecode()`. Defaults to 60 fps. */
    frameRate?: FrameRateInput;
    /** Quantize every rendered time to a frame boundary before sampling children. */
    snap?: boolean;
}
type TimelineDirection = 'normal' | 'alternate';
type TimelinePosition = number | '<' | '>' | string;
/**
 * A local clock that samples a flat list of children (tweens, tracks, nested
 * timelines, audio clips) from one position, plus named markers and cues.
 * A root timeline (one with no parent) lazily owns a private `Transport`
 * that its `play`/`pause`/`seek`/... methods forward to.
 */
declare class Timeline implements TimelineItem {
    readonly kind: "timeline";
    name?: string;
    readonly options: TimelineOptions;
    private entries;
    private authoredPlacements;
    private labels;
    private cursor;
    /** The furthest a marker/cue/region reaches; a cue-only timeline (no content) still has a real, sampleable duration. */
    private markerCursor;
    private explicitRateInput?;
    private inheritedRateInput?;
    private points;
    private markerMeta;
    /** Content time and lap of the latest visit; `null` until there is one and again before the start. */
    private lastCycleTime;
    private lastIteration;
    /** The local time of that visit, and the revision of the contents that the two above follow from. */
    private lastLocal;
    private placedRevision;
    private completed;
    /** The local time values were last written for. */
    private lastSampleMs;
    /** Contents changed since values were last written, here or in a nested timeline. */
    private changed;
    /** Counts visits. A handler that moves the playhead starts another one, and the visit it interrupted gives way. */
    private visits;
    /** `onComplete` is running. */
    private completing;
    private autoplayPending;
    /** Tags placements made inside `replaceOwned`, so a later call can tell them from everyone else's. */
    private placingFor?;
    private revisionCount;
    private parentTimeline?;
    private ownTransport?;
    /** True while `ownTransport` is one this timeline created for itself, rather than one that adopted it as `root`. */
    private ownTransportIsPrivate;
    constructor(options?: TimelineOptions);
    private checkOptions;
    get fill(): FillMode;
    /**
     * Increases whenever this timeline's contents or layout change, or those of any timeline nested
     * in it. An output that caches something derived from the tree (the audio output's clip list,
     * say) compares it to know when to look again.
     */
    get revision(): number;
    private touch;
    /** Change playback options after construction. A containing timeline needs `refresh()` afterwards if the length changed. */
    configure(options: Pick<TimelineOptions, 'name' | 'repeat' | 'repeatDelay' | 'direction' | 'fill' | 'onUpdate' | 'onComplete'>): this;
    /** Content length: the furthest a child, marker, cue, or region reaches, without this timeline's own `repeat`. */
    get duration(): number;
    /** Content length including this timeline's own repeat/repeatDelay. `Infinity` when `repeat` is `Infinity`. */
    get totalDuration(): number;
    get frameRate(): FrameRate;
    private get repeatDelay();
    private resolveRepeatDelay;
    get frames(): number;
    timecode(ms?: number): Timecode;
    get parent(): Timeline | undefined;
    get items(): ReadonlyArray<{
        item: TimelineItem;
        start: number;
        end: number;
    }>;
    /** Walks up to the outermost timeline and returns its private transport, if it has been played. */
    get rootTransport(): Transport | undefined;
    /** Called by a `Transport`'s constructor when it adopts this timeline as its `root` (including its own default root). Not usually called directly. */
    bindTransport(transport: Transport): void;
    /** Called by `Transport.dispose()`, so a timeline can be nested or given to another transport afterwards. */
    releaseTransport(transport: Transport): void;
    /** A transport this timeline made for itself but never used (for example by reading `finished`) does not claim it. */
    private discardUnusedPrivateTransport;
    /** Adopt a containing timeline/transport timebase and remeasure every descendant item. Explicit timeline rates still win. */
    bindFrameRate(rate: FrameRateInput): void;
    /**
     * Re-run the authored placements against the children's current durations.
     * Called for you on a frame-rate change and on `remove()`; call it yourself
     * after changing a child's duration once it has been added.
     */
    refresh(): this;
    label(name: string, at?: TimelinePosition): this;
    add(item: TimelineItem, at?: TimelinePosition): this;
    remove(item: TimelineItem): this;
    clear(): this;
    /**
     * Replace everything a previous call with the same `owner` placed, by running `build`, and
     * keep what anyone else placed exactly where it resolved to. This is how a declarative layer
     * rebuilds its own items without discarding an audio clip or note cue added by hand.
     * `<`, `>` and unpositioned items inside `build` follow the owner's own items only; labels
     * placed by anyone are visible to everyone.
     */
    replaceOwned(owner: object, build: () => void): this;
    /** The item a relative position (`<`, `>`, or none) is measured from: the latest one placed by the same owner. */
    private previousEntry;
    get markers(): readonly Marker[];
    get cues(): readonly {
        name: string;
        time: number;
    }[];
    marker(name: string, at?: TimelinePosition, options?: {
        color?: string;
        payload?: unknown;
    }): this;
    cue(name: string, at: TimelinePosition, handler: (e: CueEvent) => void, options?: CueOptions): this;
    region(name: string, from: TimelinePosition, to: TimelinePosition, options?: CueOptions): this;
    /** Serializable cue/region metadata without flattening regions into two cues. Handlers are deliberately excluded. */
    serializationMetadata(): {
        cues: {
            payload?: {} | null | undefined;
            once?: boolean | undefined;
            name: string;
            at: number;
        }[];
        regions: {
            payload?: {} | null | undefined;
            once?: boolean | undefined;
            name: string;
            from: number;
            to: number;
        }[];
    };
    private insertPoint;
    seekToMarker(name: string): this;
    nextMarker(fromMs?: number): Marker | undefined;
    previousMarker(fromMs?: number): Marker | undefined;
    inspect(): InspectNode;
    private inspectAsChild;
    /** A stable, human-readable rendering of the tree, its markers, and its cues. */
    toAscii(options?: {
        width?: number;
        frameRate?: FrameRateInput;
        labels?: boolean;
    }): string;
    /** How a position string resolved: its absolute time, and (for a label/anchor form) the base it was measured from. */
    explain(position: TimelinePosition): {
        ms: number;
        frame: number;
        timecode: string;
        base?: string;
        offset?: number;
    };
    private nestedError;
    private get transport();
    /** The state of whichever transport drives this timeline; `'idle'` if none does yet. Reading it has no side effects. */
    get state(): TransportState;
    /** Resolves when this root timeline's transport next stops running. See `Transport.finished`. */
    get finished(): Promise<Transport>;
    play(): this;
    pause(): this;
    stop(): this;
    reverse(): this;
    /** `progress` is a 0..1 fraction of finite total duration; an infinite repeat addresses one authored content cycle. */
    seek(progress: number): this;
    /** Infinite repeats seek within one authored content cycle, like `Tween.seek()`. */
    private get seekDuration();
    loop(value?: boolean): this;
    sampleAt(localMs: number, ctx?: RenderContext): number;
    private get cycle();
    /**
     * `sampleCycle` measures a lap forwards. Children and cues need the direction-adjusted
     * content clock instead, so an alternate lap runs from the end back to the start.
     */
    private contentPosition;
    /** Move to a local time: announce what is crossed on the way (cues, `onStart`, `onComplete`), and write values as `pass` says. */
    private visit;
    private complete;
    /** A root without contents is waiting for them, not finished. */
    private get nothingToComplete();
    private get isEmpty();
    /**
     * An item or a callback that throws must not keep its siblings from being sampled, nor the
     * transport from finishing. An offline render has no use for the frames after an error, and a
     * direct `sampleAt()` has a caller to tell: both get the error itself.
     */
    private report;
    /** Where a visit without history enters a lap: outside it, on the side its content moves away from. */
    private approach;
    /** Finish the lap at hand and every whole one before `iteration`. Returns where in that lap the movement continues from. */
    private crossLaps;
    /**
     * Bring children to one content time. An item is sampled on every call while
     * the playhead is inside it, and once as the playhead leaves it (its start
     * state when leaving backwards, its end state when leaving forwards), subject to
     * its `fill`. Items that are merely holding a value are written before the ones
     * that are playing, so two items on one target do not fight: the active one wins.
     */
    private sampleEntries;
    private sampleEntry;
    private announce;
    reset(): void;
    /** Nothing has been crossed yet. What has been written still stands. */
    private forgetHistory;
    /** Reset cue state for a fresh inclusive offline range without sampling values
     * or invoking update/completion handlers during crossing-history preparation.
     */
    resetBefore(localMs: number): void;
    /**
     * An edit is not a movement: whatever it puts behind the playhead counts as crossed. When the laps
     * now fold differently, the same local time lies elsewhere in the contents, so take that up first.
     */
    private followEdits;
    /** Take up a position silently: everything up to it counts as crossed. Children follow when they are next visited. */
    private placeAt;
    private iterationReversed;
    private fireSegment;
    private resolvePosition;
}

interface TraceEntry {
    tick: number;
    time: number;
    frame: number;
    rate: number;
    state: TransportState;
    cues: string[];
    /** Wall-clock milliseconds since the previous tick's `onTick` (a cheap proxy for actual frame cadence). */
    durationMs: number;
}
interface Trace extends TransportOutput {
    entries: TraceEntry[];
    clear(): void;
    toText(): string;
}
/** A ring-buffer `TransportOutput` that records every tick for inspection. Attach via `transport.trace()`. */
declare function createTrace(options?: {
    capacity?: number;
}): Trace;

/** A source of "now", in milliseconds. Swap it to make something other than the scheduler's driver the master clock (e.g. an `AudioContext`). */
interface Clock {
    now(): number;
}
type TransportState = 'idle' | 'playing' | 'paused' | 'finished';
interface TransportOptions {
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
interface FrameInfo {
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
interface TransportOutput {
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
declare class Transport {
    readonly frameRate: FrameRate;
    readonly root: Timeline;
    /** Receives anything thrown by an item, an output, a listener or a cue handler; the tick carries on. */
    onError: (err: unknown) => void;
    private schedulerRef;
    private clock;
    /** The time last rendered: `position`, quantized when `snap` is set. */
    private _time;
    /** The playhead as of the latest tick, never quantized. */
    private position;
    /** The clock value of that tick. */
    private positionClock;
    private lastRenderedTime;
    /** Counts renders. A handler that moves the playhead starts another one, and the tick it interrupted gives way. */
    private renders;
    /** `play()` was called with the playhead at the end of the current run: start over once it has finished. */
    private replay;
    private _rate;
    private _state;
    private snap;
    private anchorClock;
    private anchorTime;
    private loopSetting;
    private touched;
    private runPending;
    private runSettled;
    private explicitDuration?;
    private removeFrame?;
    private outputs;
    private offlineActive;
    private offlineFirstFrame;
    private offlineInvalidated;
    private pendingCues;
    private listeners;
    private loopListeners;
    private resolveFinished;
    /**
     * Resolves with this transport whenever a run ends: it reached the end, was stopped, or was disposed.
     * Read `state` to tell which (`'finished'`, or `'idle'` after `stop()`). Playing again replaces this promise.
     */
    finished: Promise<this>;
    constructor(options?: TransportOptions);
    get time(): number;
    get rate(): number;
    get state(): TransportState;
    get duration(): number;
    get frame(): number;
    get timecode(): string;
    get progress(): number;
    /** The playhead is where a run in the current direction ends. An empty root is waiting for contents: it has no end yet. */
    private get atEnd();
    /** False until the transport has been played, sought, stopped, ticked or rendered offline. */
    get used(): boolean;
    /** The active loop region in milliseconds, or `null`. `loop: true` follows the current duration. */
    get loop(): [number, number] | null;
    add(item: TimelineItem, at?: TimelinePosition): this;
    attach(output: TransportOutput): () => void;
    subscribe(listener: (info: FrameInfo, transport: Transport) => void): () => void;
    /** Notified once per lap when a loop region wraps. */
    onLoop(listener: () => void): () => void;
    /** Attach a ring-buffer trace output that records every tick (and the cues that fired during it). */
    trace(options?: {
        capacity?: number;
    }): Trace;
    play(): this;
    pause(): this;
    stop(): this;
    toggle(): this;
    seek(to: TimeInput, options?: {
        cues?: 'fire' | 'skip';
    }): this;
    /** Put the playhead somewhere. While playing, time runs on from there as of now. */
    private moveTo;
    seekFrame(frame: number): this;
    seekTimecode(tc: string): this;
    step(frames?: number): this;
    setRate(rate: number): this;
    private applyRate;
    /** Where the playhead is by now, which while playing is past the latest tick. */
    private get currentPosition();
    reverse(): this;
    setLoop(loop: TransportOptions['loop']): this;
    /** Follow an external clock (an LTC/MTC decoder, an OSC message, another transport). Hard-seeks past `threshold`; otherwise nudges rate to converge. */
    chase(externalMs: number, options?: {
        smoothing?: number;
        threshold?: number;
    }): this;
    /** Manually drive the transport from an absolute clock value. Used by offline rendering and tests. */
    tick(now: number): void;
    /** Acquire exclusive offline clock ownership. Release in finally; capture may
     * await, but playback and another export cannot restart this clock meanwhile.
     * Callers must still avoid mutating/explicitly seeking the graph during capture.
     */
    beginOffline(): () => void;
    dispose(): void;
    private onFrame;
    private advance;
    private advanceTo;
    /** Render one instant. Returns the cues that fired, or nothing if a handler moved the playhead: the later render stands. */
    private renderAt;
    /** Records that a cue fired during the current tick (called by `Timeline`). Not usually called directly. */
    noteCue(event: CueEvent): void;
    private frameSnap;
    private emitSeek;
    private emitStateChange;
    /** Returns whether playback goes on from here: false if a listener moved the playhead. */
    private fireLoop;
    /** Tell every output something. */
    private notify;
    /** One output or listener that throws must not keep the others from hearing, nor the transport from finishing. */
    private guard;
    private finish;
    private settle;
    private newFinished;
}

export { frameRate as A, frameToMs as B, type CueEvent as C, framesToTimecode as D, msToFrame as E, type FillMode as F, msToTimecode as G, parseTime as H, type InspectNode as I, parseTimecode as J, scheduler as K, snapToFrame as L, type Marker as M, timecodeToFrames as N, timecodeToMs as O, type RenderContext as R, Transport as T, type TimelineItem as a, type TimeInput as b, type FrameRateInput as c, type FrameRate as d, FrameScheduler as e, type Timecode as f, type TransportOutput as g, Timeline as h, type FrameInfo as i, type Clock as j, type CueOptions as k, type FrameDriver as l, FrameRates as m, type FrameTask as n, type TimelineDirection as o, type TimelineOptions as p, type TimelinePosition as q, type Trace as r, type TraceEntry as s, type TransportOptions as t, type TransportState as u, addFrames as v, createTrace as w, defaultRenderContext as x, formatTime as y, formatTimecode as z };
