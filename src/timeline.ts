import {
  assertRepeat,
  assertTime,
  sampleCycle,
  totalDuration as cycleTotalDuration,
  type Direction,
} from './cycle';
import {
  defaultRenderContext,
  type CueEvent,
  type CueOptions,
  type FillMode,
  type Marker,
  type RenderContext,
  type TimelineItem,
} from './items';
import { frameRate, msToFrame, parseTime, type FrameRateInput, type TimeInput } from './time';
import { formatTimecode, msToTimecode } from './timecode';
import type { FrameScheduler } from './scheduler';
import { Transport } from './transport';
import { assertDirection, assertFill, rejectOptions } from './validate';

export interface InspectNode {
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
  cues: readonly { name: string; time: number }[];
}

export interface TimelineOptions {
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

export type TimelineDirection = 'normal' | 'alternate';
export type TimelinePosition = number | '<' | '>' | string;
type EntryPhase = 'before' | 'active' | 'after';
/**
 * What a visit is for. `write` shows an instant: it writes values and announces what was crossed
 * to get there. `lap` is the end of a lap that passes between two frames: it announces, and writes
 * no more than the end state of an item about to be told it is complete. `announce` writes
 * nothing, for the contents of a timeline whose `fill` rules it out.
 */
type Pass = 'write' | 'lap' | 'announce';
interface TimelineEntry {
  item: TimelineItem;
  start: number;
  end: number;
  /** Where the playhead was when the item's value was last written; unset when that no longer counts. */
  phase?: EntryPhase;
  /** The item-local time of its latest active sample. */
  sampledAt?: number;
  /**
   * How far playback has come in the item as far as callbacks and cues go: `'after'` from the moment
   * its end is reached. Kept apart from `phase` because a lap that passes between two frames is
   * announced without being written. Unset when only the timeline's own position tells.
   */
  reached?: EntryPhase;
}
type AuthoredPlacement = { owner?: object } & (
  | { kind: 'item'; entry: TimelineEntry; at?: TimelinePosition }
  | { kind: 'marker'; name: string; at?: TimelinePosition }
  | { kind: 'cue'; point: CrossingPoint; at: TimelinePosition }
  | {
      kind: 'region';
      start: CrossingPoint;
      end: CrossingPoint;
      from: TimelinePosition;
      to: TimelinePosition;
    }
);

interface CrossingPoint {
  name: string;
  time: number;
  payload: unknown;
  once: boolean;
  fired: boolean;
  onForward?: (e: CueEvent) => void;
  onBackward?: (e: CueEvent) => void;
}

const TIME_LITERAL_RE = /^-?\d+(?:\.\d+)?(?:f|s|ms)$|^\d{1,2}:\d{2}:\d{2}[:;]\d+$/i;
const ANCHOR_RE = /^([<>])(?:([+-]=)(.+))?$/;
const LABEL_OFFSET_RE = /^(.+?)([+-]=)(.+)$/;

const fillsBackwards = (fill: FillMode | undefined) =>
  fill === undefined || fill === 'both' || fill === 'backwards';
const fillsForwards = (fill: FillMode | undefined) =>
  fill === undefined || fill === 'both' || fill === 'forwards';
/** An item's own repeat and direction, for inspection, when it has them. */
function playbackOf(item: TimelineItem): { repeat: number; direction: string } {
  const { repeat, direction } = item as unknown as { repeat?: unknown; direction?: unknown };
  return {
    repeat: typeof repeat === 'number' ? repeat : 0,
    direction: typeof direction === 'string' ? direction : 'normal',
  };
}
/** The largest time that still counts as "not yet at" `time` for cue crossing. */
const justBefore = (time: number) => time - Math.max(1e-9, Math.abs(time) * 1e-12);
/** A time on the parent's clock, on the item's own. The item's end maps to exactly its duration, without a rounding error. */
const localTime = (entry: TimelineEntry, time: number, total = entry.item.totalDuration) =>
  time === entry.end && entry.end === entry.start + total ? total : time - entry.start;
const phaseAt = (entry: TimelineEntry, time: number): EntryPhase => {
  const total = entry.item.totalDuration;
  const local = localTime(entry, time, total);
  return local < 0 ? 'before' : local > total ? 'after' : 'active';
};
/** What of an item lies behind a playhead at `time`. */
const reachedAt = (entry: TimelineEntry, time: number): EntryPhase => {
  const total = entry.item.totalDuration;
  const local = localTime(entry, time, total);
  return local < 0 ? 'before' : local >= total ? 'after' : 'active';
};
/** The furthest one tick or seek follows a repeat lap by lap. */
const MAX_LAPS = 2000;

/** Options a timeline has never had, or no longer has, and what to use instead. */
const REJECTED_OPTIONS = {
  yoyo: "was removed in 1.0; use direction: 'alternate'",
  ease: 'does not exist; ease the items in the timeline',
  onBegin: 'does not exist; add a cue at 0',
  onEnd: 'does not exist; use onComplete',
};

/**
 * A local clock that samples a flat list of children (tweens, tracks, nested
 * timelines, audio clips) from one position, plus named markers and cues.
 * A root timeline (one with no parent) lazily owns a private `Transport`
 * that its `play`/`pause`/`seek`/... methods forward to.
 */
export class Timeline implements TimelineItem {
  readonly kind = 'timeline' as const;
  name?: string;
  readonly options: TimelineOptions;

  private entries: TimelineEntry[] = [];
  private authoredPlacements: AuthoredPlacement[] = [];
  private labels = new Map<string, number>();
  private cursor = 0;
  /** The furthest a marker/cue/region reaches; a cue-only timeline (no content) still has a real, sampleable duration. */
  private markerCursor = 0;
  private explicitRateInput?: FrameRateInput;
  private inheritedRateInput?: FrameRateInput;
  private points: CrossingPoint[] = [];
  private markerMeta = new Map<string, { color?: string; payload?: unknown }>();
  /** Content time and lap of the latest visit; `null` until there is one and again before the start. */
  private lastCycleTime: number | null = null;
  private lastIteration = 0;
  /** The local time of that visit, and the revision of the contents that the two above follow from. */
  private lastLocal = 0;
  private placedRevision = 0;
  private completed = false;
  /** The local time values were last written for. */
  private lastSampleMs: number | null = null;
  /** Contents changed since values were last written, here or in a nested timeline. */
  private changed = true;
  /** Counts visits. A handler that moves the playhead starts another one, and the visit it interrupted gives way. */
  private visits = 0;
  /** `onComplete` is running. */
  private completing = false;
  private autoplayPending = false;
  /** Tags placements made inside `replaceOwned`, so a later call can tell them from everyone else's. */
  private placingFor?: object;
  private revisionCount = 0;

  private parentTimeline?: Timeline;
  private ownTransport?: Transport;
  /** True while `ownTransport` is one this timeline created for itself, rather than one that adopted it as `root`. */
  private ownTransportIsPrivate = false;

  constructor(options: TimelineOptions = {}) {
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
  private checkOptions(options: TimelineOptions) {
    rejectOptions(options, 'Timeline', REJECTED_OPTIONS);
    if (options.repeat !== undefined) assertRepeat(options.repeat, 'Timeline');
    if (options.direction !== undefined)
      assertDirection(options.direction, 'Timeline', ['normal', 'alternate']);
    if (options.fill !== undefined) assertFill(options.fill, 'Timeline');
    if (options.repeatDelay !== undefined) this.resolveRepeatDelay(options.repeatDelay);
  }

  get fill(): FillMode {
    return this.options.fill ?? 'both';
  }
  /**
   * Increases whenever this timeline's contents or layout change, or those of any timeline nested
   * in it. An output that caches something derived from the tree (the audio output's clip list,
   * say) compares it to know when to look again.
   */
  get revision() {
    return this.revisionCount;
  }
  private touch() {
    for (let node: Timeline | undefined = this; node; node = node.parentTimeline) {
      node.revisionCount += 1;
      node.changed = true;
    }
  }

  /** Change playback options after construction. A containing timeline needs `refresh()` afterwards if the length changed. */
  configure(
    options: Pick<
      TimelineOptions,
      'name' | 'repeat' | 'repeatDelay' | 'direction' | 'fill' | 'onUpdate' | 'onComplete'
    >,
  ): this {
    this.checkOptions(options);
    for (const key of [
      'name',
      'repeat',
      'repeatDelay',
      'direction',
      'fill',
      'onUpdate',
      'onComplete',
    ] as const) {
      if (key in options) (this.options as Record<string, unknown>)[key] = options[key];
    }
    if ('name' in options) this.name = options.name;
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
    return cycleTotalDuration({
      duration: this.duration,
      delay: 0,
      repeat: this.options.repeat ?? 0,
      repeatDelay: this.repeatDelay,
    });
  }
  get frameRate() {
    return frameRate(this.explicitRateInput ?? this.inheritedRateInput ?? 60);
  }
  private get repeatDelay() {
    return this.resolveRepeatDelay(this.options.repeatDelay ?? 0);
  }
  private resolveRepeatDelay(input: TimeInput) {
    // As in `Tween`: until a rate is known, a `;` timecode implies the drop-frame one.
    const provisional = typeof input === 'string' && input.includes(';') ? '29.97df' : 60;
    const delay = parseTime(
      input,
      frameRate(this.explicitRateInput ?? this.inheritedRateInput ?? provisional),
    );
    assertTime(delay, 'Timeline repeatDelay');
    return delay;
  }
  get frames() {
    return msToFrame(this.duration, this.frameRate);
  }
  timecode(ms = this.duration) {
    return msToTimecode(ms, this.frameRate);
  }

  // ---- tree ---------------------------------------------------------------
  get parent(): Timeline | undefined {
    return this.parentTimeline;
  }
  get items(): ReadonlyArray<{ item: TimelineItem; start: number; end: number }> {
    return this.entries;
  }
  /** Walks up to the outermost timeline and returns its private transport, if it has been played. */
  get rootTransport(): Transport | undefined {
    let node: Timeline = this;
    while (node.parentTimeline) node = node.parentTimeline;
    return node.ownTransport;
  }
  /** Called by a `Transport`'s constructor when it adopts this timeline as its `root` (including its own default root). Not usually called directly. */
  bindTransport(transport: Transport) {
    if (this.parentTimeline) throw new Error(this.nestedError());
    if (this.ownTransport && this.ownTransport !== transport) {
      if (!this.discardUnusedPrivateTransport())
        throw new Error(
          `Timeline${this.name ? ` "${this.name}"` : ''} already has its own transport (it was played directly, or is already another transport's root).`,
        );
    }
    this.bindFrameRate(transport.frameRate);
    this.ownTransport = transport;
    this.ownTransportIsPrivate = false;
  }
  /** Called by `Transport.dispose()`, so a timeline can be nested or given to another transport afterwards. */
  releaseTransport(transport: Transport) {
    if (this.ownTransport === transport) {
      this.ownTransport = undefined;
      this.ownTransportIsPrivate = false;
    }
  }
  /** A transport this timeline made for itself but never used (for example by reading `finished`) does not claim it. */
  private discardUnusedPrivateTransport(): boolean {
    if (!this.ownTransport || !this.ownTransportIsPrivate || this.ownTransport.used) return false;
    this.ownTransport.dispose();
    return true;
  }

  /** Adopt a containing timeline/transport timebase and remeasure every descendant item. Explicit timeline rates still win. */
  bindFrameRate(rate: FrameRateInput) {
    this.inheritedRateInput = rate;
    this.refresh();
  }

  /**
   * Re-run the authored placements against the children's current durations.
   * Called for you on a frame-rate change and on `remove()`; call it yourself
   * after changing a child's duration once it has been added.
   */
  refresh(): this {
    // Replay the authoring program, not a sorted schedule: anchors and labels
    // refer to what existed when each expression was authored.
    const labels = new Map<string, number>();
    // Relative positions follow the latest item placed by the same owner, as they did when authored.
    const latest = new Map<object | undefined, TimelineEntry>();
    let cursor = 0;
    let markerCursor = 0;
    for (const operation of this.authoredPlacements) {
      const previous = latest.get(operation.owner);
      if (operation.kind === 'item') {
        const { entry } = operation;
        if (this.explicitRateInput !== undefined || this.inheritedRateInput !== undefined)
          entry.item.bindFrameRate?.(this.frameRate);
        const start = this.resolvePosition(operation.at, previous, labels);
        // An item that is moved has not been passed: see `followEdits`.
        if (start !== entry.start) entry.reached = undefined;
        entry.start = start;
        entry.end = entry.start + entry.item.totalDuration;
        cursor = Math.max(cursor, entry.end);
        latest.set(operation.owner, entry);
      } else if (operation.kind === 'marker') {
        const time = this.resolvePosition(operation.at ?? cursor, previous, labels);
        labels.set(operation.name, time);
        markerCursor = Math.max(markerCursor, time);
      } else if (operation.kind === 'cue') {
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
    this.points = this.authoredPlacements.flatMap((entry) =>
      entry.kind === 'cue'
        ? [entry.point]
        : entry.kind === 'region'
          ? [entry.start, entry.end]
          : [],
    );
    this.points.sort((a, b) => a.time - b.time);
    this.touch();
    return this;
  }

  label(name: string, at?: TimelinePosition) {
    return this.marker(name, at);
  }

  add(item: TimelineItem, at?: TimelinePosition): this {
    if (item instanceof Timeline) {
      for (
        let ancestor: Timeline | undefined = this;
        ancestor;
        ancestor = ancestor.parentTimeline
      ) {
        if (ancestor === item) throw new Error('A timeline cannot contain itself or an ancestor.');
      }
      if (item.parentTimeline)
        throw new Error(
          `Timeline${item.name ? ` "${item.name}"` : ''} is already attached to another timeline.`,
        );
      if (item.ownTransport && !item.discardUnusedPrivateTransport())
        throw new Error(
          `Timeline${item.name ? ` "${item.name}"` : ''} already has its own transport (it was played directly); nest it before playing it.`,
        );
    }
    assertTime(
      item.totalDuration,
      `Timeline item${item.name ? ` "${item.name}"` : ''} duration`,
      true,
    );
    // Resolve before touching child ownership or its inherited timebase.
    const previous = this.previousEntry();
    assertPosition(at);
    const start = this.resolvePosition(at, previous);
    // A root with no authored/inherited rate is still provisional: children already
    // use their own 60fps (or drop-frame) fallback and will be rebound by Transport.
    // Avoid replacing that provisional context with an indistinguishable default 60.
    if (this.explicitRateInput !== undefined || this.inheritedRateInput !== undefined)
      item.bindFrameRate?.(this.frameRate);
    const end = start + item.totalDuration;
    const entry = { item, start, end };
    if (item instanceof Timeline) {
      item.parentTimeline = this;
      // Nested, it plays when this timeline does.
      item.autoplayPending = false;
    }
    this.entries.push(entry);
    this.authoredPlacements.push({ kind: 'item', entry, at, owner: this.placingFor });
    this.cursor = Math.max(this.cursor, end);
    this.touch();
    return this;
  }
  remove(item: TimelineItem): this {
    const index = this.entries.findIndex((entry) => entry.item === item);
    if (index === -1) return this;
    const [removed] = this.entries.splice(index, 1);
    this.authoredPlacements = this.authoredPlacements.filter(
      (operation) => operation.kind !== 'item' || operation.entry !== removed,
    );
    if (item instanceof Timeline && item.parentTimeline === this) item.parentTimeline = undefined;
    // Later items placed relative to the removed one take the position a fresh build would give them.
    return this.refresh();
  }
  clear(): this {
    for (const entry of this.entries)
      if (entry.item instanceof Timeline && entry.item.parentTimeline === this)
        entry.item.parentTimeline = undefined;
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
  replaceOwned(owner: object, build: () => void): this {
    const kept: AuthoredPlacement[] = [];
    const labels = new Map<string, number>();
    const meta = new Map<string, { color?: string; payload?: unknown }>();
    for (const placement of this.authoredPlacements) {
      if (placement.owner === owner) {
        if (
          placement.kind === 'item' &&
          placement.entry.item instanceof Timeline &&
          placement.entry.item.parentTimeline === this
        )
          placement.entry.item.parentTimeline = undefined;
        continue;
      }
      // Pin everyone else's placements to the times they already resolved to.
      if (placement.kind === 'item') kept.push({ ...placement, at: placement.entry.start });
      else if (placement.kind === 'cue') kept.push({ ...placement, at: placement.point.time });
      else if (placement.kind === 'region')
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
    this.entries = kept.flatMap((placement) =>
      placement.kind === 'item' ? [placement.entry] : [],
    );
    this.labels = labels;
    this.markerMeta = meta;
    this.points = kept
      .flatMap((placement) =>
        placement.kind === 'cue'
          ? [placement.point]
          : placement.kind === 'region'
            ? [placement.start, placement.end]
            : [],
      )
      .sort((a, b) => a.time - b.time);
    this.cursor = this.entries.reduce((max, entry) => Math.max(max, entry.end), 0);
    this.markerCursor = Math.max(0, ...labels.values(), ...this.points.map((point) => point.time));
    this.placingFor = owner;
    try {
      build();
    } finally {
      this.placingFor = undefined;
      this.refresh();
    }
    return this;
  }

  /** The item a relative position (`<`, `>`, or none) is measured from: the latest one placed by the same owner. */
  private previousEntry(): TimelineEntry | undefined {
    for (let index = this.authoredPlacements.length - 1; index >= 0; index -= 1) {
      const placement = this.authoredPlacements[index];
      if (placement.kind === 'item' && placement.owner === this.placingFor) return placement.entry;
    }
    return undefined;
  }

  // ---- markers, cues, regions ---------------------------------------------
  get markers(): readonly Marker[] {
    return [...this.labels.entries()]
      .map(([name, time]) => ({
        kind: 'marker' as const,
        name,
        time,
        ...this.markerMeta.get(name),
      }))
      .sort((a, b) => a.time - b.time);
  }
  get cues(): readonly { name: string; time: number }[] {
    return this.points.map((p) => ({ name: p.name, time: p.time })).sort((a, b) => a.time - b.time);
  }
  marker(
    name: string,
    at?: TimelinePosition,
    options: { color?: string; payload?: unknown } = {},
  ): this {
    assertPosition(at);
    const time = this.resolvePosition(at ?? this.cursor, this.previousEntry());
    this.labels.set(name, time);
    this.markerCursor = Math.max(this.markerCursor, time);
    if (options.color != null || options.payload !== undefined) this.markerMeta.set(name, options);
    else this.markerMeta.delete(name);
    this.authoredPlacements.push({ kind: 'marker', name, at, owner: this.placingFor });
    this.touch();
    return this;
  }

  cue(
    name: string,
    at: TimelinePosition,
    handler: (e: CueEvent) => void,
    options: CueOptions = {},
  ): this {
    assertPosition(at);
    const time = this.resolvePosition(at, this.previousEntry());
    const point = {
      name,
      time,
      payload: options.payload,
      once: options.once ?? false,
      fired: false,
      onForward: handler,
      onBackward: handler,
    };
    this.insertPoint(point);
    this.authoredPlacements.push({ kind: 'cue', point, at, owner: this.placingFor });
    this.touch();
    return this;
  }

  region(
    name: string,
    from: TimelinePosition,
    to: TimelinePosition,
    options: CueOptions = {},
  ): this {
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
      onBackward: options.onExit,
    };
    const end = {
      name,
      time: toTime,
      payload,
      once,
      fired: false,
      onForward: options.onExit,
      onBackward: options.onEnter,
    };
    this.insertPoint(start);
    this.insertPoint(end);
    this.authoredPlacements.push({ kind: 'region', start, end, from, to, owner: this.placingFor });
    this.touch();
    return this;
  }

  /** Serializable cue/region metadata without flattening regions into two cues. Handlers are deliberately excluded. */
  serializationMetadata() {
    const payload = (point: CrossingPoint) => ({
      ...(point.once ? { once: true } : {}),
      ...(point.payload !== undefined ? { payload: point.payload } : {}),
    });
    return {
      cues: this.authoredPlacements.flatMap((entry) =>
        entry.kind === 'cue'
          ? [{ name: entry.point.name, at: entry.point.time, ...payload(entry.point) }]
          : [],
      ),
      regions: this.authoredPlacements.flatMap((entry) =>
        entry.kind === 'region'
          ? [
              {
                name: entry.start.name,
                from: entry.start.time,
                to: entry.end.time,
                ...payload(entry.start),
              },
            ]
          : [],
      ),
    };
  }

  private insertPoint(point: CrossingPoint) {
    const index = this.points.findIndex((existing) => existing.time > point.time);
    if (index === -1) this.points.push(point);
    else this.points.splice(index, 0, point);
    this.markerCursor = Math.max(this.markerCursor, point.time);
  }

  seekToMarker(name: string): this {
    const time = this.labels.get(name);
    if (time == null) throw new Error(`Unknown timeline label: ${name}`);
    this.transport.seek(time);
    return this;
  }
  nextMarker(fromMs = this.lastCycleTime ?? 0): Marker | undefined {
    return this.markers.find((marker) => marker.time > fromMs);
  }
  previousMarker(fromMs = this.lastCycleTime ?? 0): Marker | undefined {
    return [...this.markers].reverse().find((marker) => marker.time < fromMs);
  }

  // ---- inspection -----------------------------------------------------------
  inspect(): InspectNode {
    return this.inspectAsChild(0, this.totalDuration);
  }
  private inspectAsChild(start: number, end: number): InspectNode {
    return {
      kind: this.kind,
      name: this.name,
      start,
      end,
      duration: this.duration,
      totalDuration: this.totalDuration,
      repeat: this.options.repeat ?? 0,
      direction: this.options.direction ?? 'normal',
      startTimecode: formatTimecode(msToTimecode(start, this.frameRate)),
      children: this.entries.map((entry) =>
        entry.item instanceof Timeline
          ? entry.item.inspectAsChild(entry.start, entry.end)
          : {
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
              cues: [],
            },
      ),
      markers: this.markers,
      cues: this.cues,
    };
  }

  /** A stable, human-readable rendering of the tree, its markers, and its cues. */
  toAscii(options: { width?: number; frameRate?: FrameRateInput; labels?: boolean } = {}): string {
    const width = Math.max(10, options.width ?? 60);
    const root = this.inspect();
    const total = Math.max(
      1,
      Number.isFinite(root.totalDuration) ? root.totalDuration : root.duration,
    );
    const scale = (t: number) =>
      Math.max(0, Math.min(width, Math.round((Math.min(t, total) / total) * width)));
    const lines: string[] = [`${this.name ?? 'timeline'}  0 .. ${Math.round(total)}ms`];
    const renderNode = (node: InspectNode, depth: number, isLast: boolean, prefix: string) => {
      const connector = depth === 0 ? '' : isLast ? '└ ' : '├ ';
      const barStart = scale(node.start);
      const barEnd = Math.max(barStart + 1, scale(node.end));
      const bar = `${' '.repeat(barStart)}${'█'.repeat(Math.min(width, barEnd) - barStart)}`;
      const label = (node.name ?? node.kind).padEnd(10);
      lines.push(`${prefix}${connector}${label} ${node.kind.padEnd(8)} ${bar}`);
      const childPrefix = depth === 0 ? '' : `${prefix}${isLast ? '  ' : '│ '}`;
      node.children.forEach((child, index) =>
        renderNode(child, depth + 1, index === node.children.length - 1, childPrefix),
      );
    };
    root.children.forEach((child, index) =>
      renderNode(child, 1, index === root.children.length - 1, ''),
    );
    if (options.labels !== false) {
      const markerText = this.markers
        .map((marker) => `◆ ${marker.name} @ ${Math.round(marker.time)}`)
        .join('   ');
      const cueText = this.cues.map((cue) => `● ${cue.name} @ ${Math.round(cue.time)}`).join('   ');
      if (markerText) lines.push(markerText);
      if (cueText) lines.push(cueText);
    }
    return lines.join('\n');
  }

  /** How a position string resolved: its absolute time, and (for a label/anchor form) the base it was measured from. */
  explain(position: TimelinePosition): {
    ms: number;
    frame: number;
    timecode: string;
    base?: string;
    offset?: number;
  } {
    const previous = this.previousEntry();
    const ms = this.resolvePosition(position, previous);
    const result: { ms: number; frame: number; timecode: string; base?: string; offset?: number } =
      {
        ms,
        frame: msToFrame(ms, this.frameRate),
        timecode: formatTimecode(msToTimecode(ms, this.frameRate)),
      };
    if (typeof position === 'string') {
      const text = position.trim();
      const anchorMatch = text.match(ANCHOR_RE);
      if (anchorMatch) {
        result.base = anchorMatch[1];
        if (anchorMatch[3])
          result.offset =
            parseTime(anchorMatch[3], this.frameRate) * (anchorMatch[2] === '+=' ? 1 : -1);
      } else {
        const labelMatch = text.match(LABEL_OFFSET_RE);
        if (labelMatch) {
          result.base = labelMatch[1];
          result.offset =
            parseTime(labelMatch[3], this.frameRate) * (labelMatch[2] === '+=' ? 1 : -1);
        }
      }
    }
    return result;
  }

  // ---- playback (root timelines only) --------------------------------------
  private nestedError(): string {
    return `Timeline${this.name ? ` "${this.name}"` : ''} is nested; control its root transport instead.`;
  }
  private get transport(): Transport {
    if (this.parentTimeline) throw new Error(this.nestedError());
    if (!this.ownTransport) {
      const transport = new Transport({
        root: this,
        scheduler: this.options.scheduler,
        frameRate: this.frameRate,
        snap: this.options.snap,
      });
      this.ownTransport = transport;
      this.ownTransportIsPrivate = true;
    }
    return this.ownTransport!;
  }
  /** The state of whichever transport drives this timeline; `'idle'` if none does yet. Reading it has no side effects. */
  get state() {
    return this.rootTransport?.state ?? 'idle';
  }
  /** Resolves when this root timeline's transport next stops running. See `Transport.finished`. */
  get finished() {
    return this.transport.finished;
  }

  play(): this {
    this.autoplayPending = false;
    this.transport.play();
    return this;
  }
  pause(): this {
    this.autoplayPending = false;
    this.transport.pause();
    return this;
  }
  stop(): this {
    this.autoplayPending = false;
    this.transport.stop();
    return this;
  }
  reverse(): this {
    this.transport.reverse();
    return this;
  }
  /** `progress` is a 0..1 fraction of finite total duration; an infinite repeat addresses one authored content cycle. */
  seek(progress: number): this {
    this.transport.seek(Math.max(0, Math.min(1, progress)) * this.seekDuration);
    return this;
  }
  /** Infinite repeats seek within one authored content cycle, like `Tween.seek()`. */
  private get seekDuration() {
    const total = this.totalDuration;
    return Number.isFinite(total) ? total : Number.isFinite(this.duration) ? this.duration : 0;
  }
  loop(value = true): this {
    return this.configure({ repeat: value ? Infinity : 0 });
  }

  // ---- sampling -------------------------------------------------------------
  sampleAt(localMs: number, ctx: RenderContext = defaultRenderContext) {
    return this.visit(localMs, ctx, 'write');
  }

  private get cycle() {
    return {
      duration: this.duration,
      delay: 0,
      repeat: this.options.repeat ?? 0,
      repeatDelay: this.repeatDelay,
      direction: (this.options.direction ?? 'normal') as Direction,
      reversed: false,
    };
  }
  /**
   * `sampleCycle` measures a lap forwards. Children and cues need the direction-adjusted
   * content clock instead, so an alternate lap runs from the end back to the start.
   */
  private contentPosition(localMs: number) {
    const { cycleTime, iteration, progress } = sampleCycle(this.cycle, localMs);
    const contentTime =
      this.iterationReversed(iteration) && Number.isFinite(this.duration)
        ? this.duration - cycleTime
        : cycleTime;
    return { contentTime, iteration, progress };
  }

  /** Move to a local time: announce what is crossed on the way (cues, `onStart`, `onComplete`), and write values as `pass` says. */
  private visit(localMs: number, ctx: RenderContext, pass: Pass): number {
    this.visits += 1;
    const visit = this.visits;
    const before = ctx.phase === 'before';
    this.followEdits();
    const { contentTime, iteration, progress } = this.contentPosition(localMs);
    const reversed = this.iterationReversed(iteration);
    const total = this.totalDuration;
    const unvisited = this.lastCycleTime == null;
    // A timeline that is shown its start state without having been entered has crossed nothing,
    // and keeps what is placed at its own 0 for when it is.
    const looking = unvisited && (before || (!ctx.fireCues && localMs <= 0));
    const announcing = ctx.fireCues && !looking;
    // On an alternate lap the content sets off downwards, which takes along what lies exactly there.
    const lapStart = !ctx.phase && !reversed && ctx.lapStart;
    const childCtx =
      ctx.phase || looking || lapStart !== ctx.lapStart
        ? { ...ctx, phase: undefined, lapStart: lapStart && !looking, fireCues: announcing }
        : ctx;

    // Without history, playback comes in over the start: a parent that comes from the other side
    // has already put it at its end. Only a root can set off backwards from there by itself.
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
    this.lastCycleTime =
      before || looking ? null : lapStart ? justBefore(contentTime) : contentTime;

    // Held past its own end (a transport with a longer explicit duration, say), or told by its
    // parent that the playhead has left when its last sample was the state it is leaving in:
    // nothing can have changed, unless its contents have.
    const previousSample = this.lastSampleMs;
    const unchanged =
      pass === 'write' &&
      !this.changed &&
      previousSample != null &&
      (ctx.phase !== undefined
        ? previousSample === localMs
        : Number.isFinite(total) && localMs > total && previousSample >= total);
    const fills = before
      ? fillsBackwards(this.options.fill)
      : ctx.phase !== 'after' || fillsForwards(this.options.fill);
    if (pass === 'write') {
      this.lastSampleMs = before ? null : localMs;
      this.changed = false;
    }
    if (!unchanged) {
      this.sampleEntries(contentTime, childCtx, from, fills ? pass : 'announce');
      if (this.visits !== visit) return contentTime;
      // Nothing was written, so every child must re-establish itself when this timeline is next sampled.
      if (!fills) for (const entry of this.entries) entry.phase = undefined;
      if (fills && pass === 'write' && this.options.onUpdate) {
        try {
          this.options.onUpdate(contentTime, progress);
        } catch (error) {
          this.report(error, ctx);
        }
        if (this.visits !== visit) return contentTime;
      }
    }
    // Before its start a timeline has no history, and neither has anything in it.
    if (this.lastCycleTime == null) for (const entry of this.entries) entry.reached = undefined;

    if (looking || before || localMs < total || !Number.isFinite(total) || this.nothingToComplete)
      this.completed = false;
    else if (!this.completed) {
      this.completed = true;
      // Setting off backwards from the end is not reaching it.
      if (announcing && !fromEnd) this.complete(ctx);
    }
    return contentTime;
  }
  private complete(ctx: RenderContext) {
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
  private get nothingToComplete() {
    return this.isEmpty && !this.parentTimeline;
  }
  private get isEmpty() {
    return !this.entries.length && !this.points.length && !this.labels.size;
  }
  /**
   * An item or a callback that throws must not keep its siblings from being sampled, nor the
   * transport from finishing. An offline render has no use for the frames after an error, and a
   * direct `sampleAt()` has a caller to tell: both get the error itself.
   */
  private report(error: unknown, ctx: RenderContext) {
    if (!ctx.transport || ctx.transport['offlineActive']) throw error;
    ctx.transport.onError(error);
  }

  /** Where a visit without history enters a lap: outside it, on the side its content moves away from. */
  private approach(iteration: number, direction: number) {
    return direction >= 0 !== this.iterationReversed(iteration) ? -Infinity : Infinity;
  }
  /** Finish the lap at hand and every whole one before `iteration`. Returns where in that lap the movement continues from. */
  private crossLaps(position: number, iteration: number, ctx: RenderContext): number {
    const visit = this.visits;
    const step = iteration > this.lastIteration ? 1 : -1;
    const listening = this.entries.some(({ item }) => announces(item));
    let from = position;
    let lap = this.lastIteration;
    for (let laps = 1; lap !== iteration; laps += 1) {
      const end = step > 0 !== this.iterationReversed(lap) ? this.duration : 0;
      this.fireSegment(from, end, ctx);
      if (this.visits !== visit) return from;
      if (listening) this.sampleEntries(end, ctx, from, 'lap');
      if (this.visits !== visit) return from;
      lap = laps < MAX_LAPS ? lap + step : iteration;
      // A lap that sets off from 0 has not passed 0 yet: what is placed exactly there comes round on every lap.
      from = step > 0 !== this.iterationReversed(lap) ? -Infinity : this.duration;
      for (const entry of this.entries) entry.reached = undefined;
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
  private sampleEntries(contentTime: number, ctx: RenderContext, from: number, pass: Pass) {
    const visit = this.visits;
    let enteringBefore: TimelineEntry[] | undefined;
    let enteringAfter: TimelineEntry[] | undefined;
    let active = 0;
    for (const entry of this.entries) {
      const phase = phaseAt(entry, contentTime);
      if (phase === 'active') {
        active += 1;
        continue;
      }
      if (entry.reached === phase && !(pass === 'write' && needsWriting(entry, phase))) continue;
      if (phase === 'before') (enteringBefore ??= []).push(entry);
      else (enteringAfter ??= []).push(entry);
    }
    if (enteringBefore) {
      // The item that starts soonest is written last: it is the one about to play.
      enteringBefore.sort((a, b) => b.start - a.start);
      const outside: RenderContext = { ...ctx, phase: 'before' };
      for (const entry of enteringBefore) {
        this.sampleEntry(entry, 'before', 0, outside, contentTime, from, pass);
        if (this.visits !== visit) return;
      }
    }
    if (enteringAfter) {
      // The item that ended most recently is written last: its end state is the current one.
      enteringAfter.sort((a, b) => a.end - b.end);
      const outside: RenderContext = { ...ctx, phase: 'after' };
      for (const entry of enteringAfter) {
        const end = entry.item.totalDuration;
        this.sampleEntry(entry, 'after', end, outside, contentTime, from, pass);
        if (this.visits !== visit) return;
      }
    }
    if (!active) return;
    for (const entry of this.entries) {
      if (phaseAt(entry, contentTime) !== 'active') continue;
      const local = localTime(entry, contentTime);
      this.sampleEntry(entry, 'active', local, ctx, contentTime, from, pass);
      if (this.visits !== visit) return;
    }
  }

  private sampleEntry(
    entry: TimelineEntry,
    phase: EntryPhase,
    local: number,
    ctx: RenderContext,
    contentTime: number,
    from: number,
    pass: Pass,
  ) {
    const visit = this.visits;
    const { item } = entry;
    const stale = phase === 'active' || needsWriting(entry, phase);
    const ended = phase === 'after' || (phase === 'active' && local >= item.totalDuration);
    // Without a record, what lies behind the playhead counts as crossed: that is so for an item
    // added to a running timeline, and at the start of a lap, where `from` lies before everything.
    const previous = entry.reached ?? reachedAt(entry, from);
    if (item instanceof Timeline) {
      if (entry.reached === undefined) item.placeAt(localTime(entry, from));
      entry.reached = phase;
      if (pass === 'write' && stale) {
        entry.phase = phase;
        entry.sampledAt = phase === 'active' ? local : undefined;
      }
      item.visit(local, ctx, pass === 'write' && !stale ? 'announce' : pass);
      return;
    }
    // On the way back into a loop region, an item that starts right there is about to start again.
    entry.reached = ctx.lapStart && local === 0 ? 'before' : ended ? 'after' : phase;
    const announcing = ctx.fireCues && contentTime >= from;
    const completes = announcing && ended && previous !== 'after' && Boolean(item.onComplete);
    if (announcing && previous === 'before' && phase !== 'before' && item.onStart) {
      this.announce(item, item.onStart, ctx);
      if (this.visits !== visit) return;
    }
    if (stale && (pass === 'write' || (pass === 'lap' && completes))) {
      // An item whose last sample was the state it is leaving in has nothing left to write.
      const held =
        phase !== 'active' &&
        (entry.sampledAt === local ||
          !(phase === 'before' ? fillsBackwards(item.fill) : fillsForwards(item.fill)));
      entry.phase = phase;
      entry.sampledAt = phase === 'active' ? local : undefined;
      if (!held) {
        try {
          item.sampleAt(local, ctx);
        } catch (error) {
          this.report(error, ctx);
        }
        if (this.visits !== visit) return;
      }
    }
    if (completes) this.announce(item, item.onComplete!, ctx);
  }
  private announce(item: TimelineItem, handler: (item: TimelineItem) => void, ctx: RenderContext) {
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
      entry.phase = undefined;
      entry.sampledAt = undefined;
      entry.item.reset?.();
    }
  }
  /** Nothing has been crossed yet. What has been written still stands. */
  private forgetHistory() {
    this.lastCycleTime = null;
    this.lastIteration = 0;
    this.completed = false;
    for (const entry of this.entries) entry.reached = undefined;
  }

  /** Reset cue state for a fresh inclusive offline range without sampling values
   * or invoking update/completion handlers during crossing-history preparation.
   */
  resetBefore(localMs: number) {
    this.reset();
    // Far enough before `localMs` that lap folding does not round back to a lap that starts there.
    if (localMs > 0) this.placeAt(localMs - Math.max(1e-6, localMs * 4e-9));
  }

  /**
   * An edit is not a movement: whatever it puts behind the playhead counts as crossed. When the laps
   * now fold differently, the same local time lies elsewhere in the contents, so take that up first.
   */
  private followEdits() {
    if (this.placedRevision === this.revisionCount) return;
    this.placedRevision = this.revisionCount;
    if (this.lastCycleTime == null) return;
    const { contentTime, iteration } = this.contentPosition(this.lastLocal);
    if (iteration === this.lastIteration && Math.abs(contentTime - this.lastCycleTime) < 1e-6)
      return;
    const { completed } = this;
    this.placeAt(this.lastLocal);
    // Playback that finds itself at the end this way still has to be told that it is over.
    this.completed &&= completed;
  }

  /** Take up a position silently: everything up to it counts as crossed. Children follow when they are next visited. */
  private placeAt(localMs: number) {
    this.forgetHistory();
    // Before the start, keep the unvisited history. Folding a negative local
    // time to zero would consume the inclusive cue zero.
    const time = Math.min(localMs, this.totalDuration);
    if (localMs < 0 || !Number.isFinite(time)) return;
    const { contentTime, iteration } = this.contentPosition(time);
    this.lastLocal = time;
    this.lastCycleTime = contentTime;
    this.lastIteration = iteration;
    this.completed = localMs >= this.totalDuration;
  }

  private iterationReversed(iteration: number): boolean {
    return this.options.direction === 'alternate' && iteration % 2 === 1;
  }

  private fireSegment(fromT: number, toT: number, ctx: RenderContext) {
    if (toT === fromT || !this.points.length) return;
    const visit = this.visits;
    const forward = toT > fromT;
    const ordered = forward ? this.points : [...this.points].reverse();
    for (const point of ordered) {
      const crossed = forward
        ? point.time > fromT && point.time <= toT
        : point.time <= fromT && point.time > toT;
      if (!crossed) continue;
      if (point.once && point.fired) continue;
      const handler = forward ? point.onForward : point.onBackward;
      if (!handler) continue;
      point.fired = true;
      const event: CueEvent = {
        name: point.name,
        time: point.time,
        direction: forward ? 1 : -1,
        payload: point.payload,
        timeline: this,
        frame: ctx.frame,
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
  private resolvePosition(
    at: TimelinePosition | undefined,
    previous?: TimelineEntry,
    labels = this.labels,
  ): number {
    if (at == null) return previous?.end ?? 0;
    if (typeof at === 'number') return Math.max(0, at);
    const text = at.trim();

    const anchorMatch = text.match(ANCHOR_RE);
    if (anchorMatch) {
      const [, anchor, op, offsetText] = anchorMatch;
      const base = anchor === '<' ? (previous?.start ?? 0) : (previous?.end ?? 0);
      if (!op) return Math.max(0, base);
      return Math.max(0, base + parseTime(offsetText, this.frameRate) * (op === '+=' ? 1 : -1));
    }

    if (TIME_LITERAL_RE.test(text)) return Math.max(0, parseTime(text, this.frameRate));

    // A bare numeric string is milliseconds, as it is for durations, unless a label has that name.
    if (!labels.has(text) && text !== '' && Number.isFinite(Number(text)))
      return Math.max(0, Number(text));

    const labelMatch = text.match(LABEL_OFFSET_RE);
    const labelName = labelMatch ? labelMatch[1] : text;
    const base = labels.get(labelName);
    if (base == null) throw new Error(`Unknown timeline label: ${at}`);
    if (!labelMatch) return Math.max(0, base);
    return Math.max(
      0,
      base + parseTime(labelMatch[3], this.frameRate) * (labelMatch[2] === '+=' ? 1 : -1),
    );
  }
}

/** Throws for a number that is no time. An item placed behind an endless one does resolve to `Infinity`, but nobody writes that. */
function assertPosition(at: TimelinePosition | undefined) {
  if (typeof at === 'number' && !Number.isFinite(at))
    throw new RangeError(
      `Timeline position must be a finite number, a time, a label or an anchor; got ${at}`,
    );
}
/** Whether the item, outside its range, has yet to be written in the state the playhead left it in. */
function needsWriting(entry: TimelineEntry, phase: EntryPhase): boolean {
  return entry.phase !== phase || (entry.item instanceof Timeline && entry.item['changed']);
}
/** Whether anything in the item reports being reached, and so has to be told about a lap that passes between frames. */
function announces(item: TimelineItem): boolean {
  if (!(item instanceof Timeline)) return Boolean(item.onStart || item.onComplete);
  return (
    item['points'].length > 0 ||
    Boolean(item.options.onComplete) ||
    item['entries'].some((entry) => announces(entry.item))
  );
}

function defaultOnError(err: unknown) {
  console.error(err);
}
