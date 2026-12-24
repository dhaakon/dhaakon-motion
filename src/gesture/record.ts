import { Track, frameRate, frameToMs, msToFrame, type FrameRateInput } from '@dhaakon/motion';
import type { ManualDriver } from '../testing';

export interface GestureSample {
  id: number;
  type: string;
  kind: 'down' | 'move' | 'up' | 'cancel';
  x: number;
  y: number;
  t: number;
  pressure?: number;
}

/**
 * The space a recording's `x` and `y` are in. `'client'`: viewport pixels, as on the pointer
 * events. `'normalized'`: fractions of the recorded element's box, 0 at its left or top edge and 1
 * at its right or bottom, so the recording fits an element of another size or position. Samples
 * outside the element are simply below 0 or above 1.
 */
export type GestureCoordinates = 'normalized' | 'client';

interface RecordingData {
  frameRate?: FrameRateInput;
  element?: { width: number; height: number };
  samples: GestureSample[];
}
/** What `record()` writes. */
export interface GestureRecordingV2 extends RecordingData {
  $schema: 'dhaakon-motion/gesture/2';
  coordinates: GestureCoordinates;
}
/** The first format, which did not say what its coordinates were. Still read: see `coordinatesOf`. */
export interface GestureRecordingV1 extends RecordingData {
  $schema: 'dhaakon-motion/gesture/1';
}
export type GestureRecording = GestureRecordingV2 | GestureRecordingV1;

/**
 * Record the pointers on an element until `stop()` is called. One that goes down on the element is
 * recorded to its release, wherever it moves in between.
 */
export function record(
  element: Element,
  options: { normalize?: boolean; frameRate?: FrameRateInput } = {},
) {
  const samples: GestureSample[] = [];
  let firstTime: number | undefined;
  // One measurement serves the whole take, so a recorded element that moves (it may be the thing
  // being dragged) does not bend its own coordinates. It is made at the first sample rather than
  // here, so scrolling between arming and performing does not matter.
  let rect: DOMRect | undefined;
  const measure = () => (rect ??= element.getBoundingClientRect());
  // Off the element a pointer's events go to whatever is under it, unless a gesture has captured
  // it, so one that was pressed on the element is followed on the document as well.
  const root = element.isConnected ? element.ownerDocument : element.getRootNode();
  const pressed = new Set<number>();
  let latest: Event | undefined;
  const removers: Array<() => void> = [];
  const add = (
    name: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
    kind: GestureSample['kind'],
  ) => {
    const take = (event: PointerEvent) => {
      if (event === latest) return;
      latest = event;
      if (kind === 'down') pressed.add(event.pointerId);
      else if (kind !== 'move') pressed.delete(event.pointerId);
      firstTime ??= event.timeStamp;
      const box = measure();
      const width = Math.max(1, box.width);
      const height = Math.max(1, box.height);
      samples.push({
        id: event.pointerId,
        type: event.pointerType || 'mouse',
        kind,
        x: options.normalize ? (event.clientX - box.left) / width : event.clientX,
        y: options.normalize ? (event.clientY - box.top) / height : event.clientY,
        t: event.timeStamp - firstTime,
        ...(event.pressure ? { pressure: event.pressure } : {}),
      });
    };
    const onElement = take as EventListener;
    const onPage = ((event: PointerEvent) => {
      if (kind !== 'down' && pressed.has(event.pointerId)) take(event);
    }) as EventListener;
    root.addEventListener(name, onPage, true);
    element.addEventListener(name, onElement, true);
    removers.push(() => {
      root.removeEventListener(name, onPage, true);
      element.removeEventListener(name, onElement, true);
    });
  };
  add('pointerdown', 'down');
  add('pointermove', 'move');
  add('pointerup', 'up');
  add('pointercancel', 'cancel');
  return {
    stop(): GestureRecordingV2 {
      for (const remove of removers) remove();
      const box = measure();
      return {
        $schema: 'dhaakon-motion/gesture/2',
        coordinates: options.normalize ? 'normalized' : 'client',
        ...(options.frameRate ? { frameRate: options.frameRate } : {}),
        element: { width: box.width, height: box.height },
        samples: samples.slice(),
      };
    },
  };
}

const inUnitSquare = (sample: GestureSample) =>
  sample.x >= 0 && sample.x <= 1 && sample.y >= 0 && sample.y <= 1;

/** The coordinate space of a recording, settled once for all of its samples. */
function coordinatesOf(recording: GestureRecording): GestureCoordinates {
  const schema: string = recording.$schema;
  if (recording.$schema === 'dhaakon-motion/gesture/2') {
    if (recording.coordinates !== 'normalized' && recording.coordinates !== 'client')
      throw new TypeError(
        `Gesture recording: "coordinates" must be 'normalized' or 'client', not ${JSON.stringify(recording.coordinates)}.`,
      );
    return recording.coordinates;
  }
  if (schema !== 'dhaakon-motion/gesture/1')
    throw new TypeError(`Gesture recording: unsupported $schema ${JSON.stringify(schema)}.`);
  // A /1 recording does not say which space it is in, and `record()` wrote `element` either way.
  // What tells the two apart is where the pointer went down. A press always lands on the recorded
  // element, so in a normalized recording the `down` samples are within 0..1 on both axes, while
  // in client pixels that would be a press on the top-left pixel of the viewport. So a /1
  // recording is read as normalized when it has an element size and most of its `down` samples
  // (of all its samples, if it has no `down`) are in that range. The samples in between are free
  // to leave the element, which is what the old sample-by-sample test got wrong in both
  // directions. Where this still guesses wrong for a file, add `coordinates` to it and change
  // its `$schema` to .../2: the formats differ in nothing else.
  if (!recording.element) return 'client';
  const downs = recording.samples.filter((sample) => sample.kind === 'down');
  const judged = downs.length ? downs : recording.samples;
  return judged.filter(inUnitSquare).length * 2 > judged.length ? 'normalized' : 'client';
}

function dispatchSample(
  sample: GestureSample,
  element: Element,
  place: (sample: GestureSample) => { x: number; y: number },
) {
  const { x, y } = place(sample);
  const event = new PointerEvent(`pointer${sample.kind === 'cancel' ? 'cancel' : sample.kind}`, {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerId: sample.id,
    pointerType: sample.type,
    clientX: x,
    clientY: y,
    pressure: sample.pressure ?? 0,
    button: 0,
    buttons: sample.kind === 'up' || sample.kind === 'cancel' ? 0 : 1,
  });
  Object.defineProperty(event, 'timeStamp', { value: sample.t });
  element.dispatchEvent(event);
}

export async function replay(
  recording: GestureRecording,
  element: Element,
  options: { driver?: ManualDriver; speed?: number; from?: number; to?: number } = {},
) {
  const speed = Math.max(0.0001, options.speed ?? 1);
  const from = options.from ?? -Infinity;
  const to = options.to ?? Infinity;
  const samples = recording.samples.filter((sample) => sample.t >= from && sample.t <= to);
  let previous = samples[0]?.t ?? 0;
  // Normalized samples are placed in the element's box as it is when the replay starts: one
  // measurement for the whole replay, as `record()` took one for the whole take.
  const normalized = coordinatesOf(recording) === 'normalized';
  const box = normalized ? element.getBoundingClientRect() : undefined;
  const place = (sample: GestureSample) =>
    box
      ? { x: box.left + sample.x * box.width, y: box.top + sample.y * box.height }
      : { x: sample.x, y: sample.y };
  for (const sample of samples) {
    const delay = (sample.t - previous) / speed;
    if (options.driver) options.driver.advance(delay);
    else if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    dispatchSample(sample, element, place);
    previous = sample.t;
  }
}

interface TrackPoint {
  x: number;
  y: number;
  t: number;
}
function distanceToSegment(point: TrackPoint, a: TrackPoint, b: TrackPoint) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const u = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)),
  );
  return Math.hypot(point.x - (a.x + u * dx), point.y - (a.y + u * dy));
}
function rdp(points: TrackPoint[], tolerance: number): TrackPoint[] {
  if (points.length <= 2) return points;
  let max = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = distanceToSegment(points[i], points[0], points.at(-1)!);
    if (distance > max) {
      max = distance;
      index = i;
    }
  }
  if (max <= tolerance) return [points[0], points.at(-1)!];
  const left = rdp(points.slice(0, index + 1), tolerance);
  const right = rdp(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}

export function gestureToTrack(
  recording: GestureRecording,
  options: {
    pointerId?: number;
    frameRate: FrameRateInput;
    axis?: 'x' | 'y' | 'both';
    simplify?: number;
  },
) {
  const pointerId = options.pointerId ?? recording.samples[0]?.id;
  const rate = frameRate(options.frameRate);
  const axis = options.axis ?? 'x';
  const raw = recording.samples
    .filter((sample) => sample.id === pointerId && sample.kind !== 'cancel')
    .map(({ x, y, t }) => ({ x, y, t }));
  const simplified = rdp(raw, options.simplify ?? 0);
  const byFrame = new Map<number, TrackPoint>();
  for (const point of simplified) byFrame.set(msToFrame(point.t, rate), point);
  const keyframes = [...byFrame.entries()]
    .sort(([a], [b]) => a - b)
    .map(([frame, point]) => ({
      at: frameToMs(frame, rate),
      value: axis === 'both' ? { x: point.x, y: point.y } : axis === 'x' ? point.x : point.y,
    }));
  if (!keyframes.length) keyframes.push({ at: 0, value: axis === 'both' ? { x: 0, y: 0 } : 0 });
  return new Track<any>({ frameRate: rate, keyframes, apply: () => {} });
}
