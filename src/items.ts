import type { FrameInfo, Transport } from './transport';
import type { Timeline } from './timeline';
import type { FrameRateInput } from './time';

/**
 * What an item contributes outside its own time range. `both` (the default) writes
 * its start state once before it begins and its end state once after it ends;
 * `forwards` skips the write before it begins; `backwards` skips the one after
 * it ends; `none` writes only while the item is active.
 */
export type FillMode = 'none' | 'forwards' | 'backwards' | 'both';

/**
 * The shared contract every timeline participant implements: tweens, tracks,
 * nested timelines, and audio clips. A `Timeline` holds a flat list of these
 * and drives them from one local clock.
 */
export interface TimelineItem {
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

export interface RenderContext {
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

export const defaultRenderContext: RenderContext = { direction: 1, fireCues: true };

/** A named, zero-duration position on a timeline. Labels created with `.label()` are markers too. */
export interface Marker {
  kind: 'marker';
  name: string;
  time: number;
  color?: string;
  payload?: unknown;
}

/** What a cue or region handler receives when it fires. */
export interface CueEvent {
  name: string;
  time: number;
  direction: 1 | -1;
  payload: unknown;
  timeline: Timeline;
  frame: FrameInfo | undefined;
}

export interface CueOptions {
  payload?: unknown;
  /** Fire at most once; call `timeline.reset()` (or replay from the start) to re-arm it. */
  once?: boolean;
  onEnter?(e: CueEvent): void;
  onExit?(e: CueEvent): void;
}
