import {
  MotionValue,
  InertiaItem,
  clampWithRubberband,
  snapTo,
  scheduler,
  frameToMs,
  parseTime,
  type InertiaOptions,
  type PhysicsSpringOptions,
  type TimeInput,
  type Transport,
} from '@dhaakon/motion';
import { GestureArena } from './arena';
import { installDragKeyboard } from './keyboard';
import type { SessionOptions } from './pointer';
import {
  hoverRecognizer,
  panRecognizer,
  pressRecognizer,
  type GestureEvent,
  type Point,
} from './recognizers';
import { openSession } from './session';

type Axis = 'x' | 'y' | 'any' | 'lock';
type Bounds = { min?: number; max?: number } | { x?: [number, number]; y?: [number, number] };
export interface DragOptions {
  axis?: Axis;
  /**
   * Limits for the value. An `Element` keeps the dragged element inside that element's box, or,
   * when the dragged element is the larger of the two, keeps the box covered by it: a long track in
   * a short viewport can be dragged from its first item to its last. A function may return either,
   * or nothing while there is nothing to measure yet (an empty ref). Bounds are read each time a
   * drag starts and, with `keyboard`, on each key press.
   */
  bounds?: Bounds | Element | (() => Bounds | Element | null | undefined);
  elastic?: number | false;
  momentum?: boolean | InertiaOptions<number>;
  snap?: number[] | { step: number; offset?: number } | ((projected: number) => number);
  snapTransition?: PhysicsSpringOptions<number>;
  threshold?: number;
  /** Let a drag of something around the element go on together with this one. Off by default: then only the inner one moves. */
  propagate?: boolean;
  capture?: boolean;
  touchAction?: SessionOptions['touchAction'];
  immediate?: boolean;
  predict?: boolean;
  cursor?: boolean;
  /**
   * Let the keyboard move a one-dimensional value while the element has focus (arrow keys, Home,
   * End, Escape to go back) and describe the element to assistive technology: see
   * `installDragKeyboard`. Off unless `true`, because it makes the element focusable and gives it
   * a role. `step` and `ariaLabel` apply only with it.
   */
  keyboard?: boolean;
  step?: number;
  ariaLabel?: string;
  /**
   * Whether to drop momentum, settling springs and rubberbanding. Left out, the
   * `prefers-reduced-motion` media query decides; a host that has its own setting passes it here.
   */
  reducedMotion?: boolean;
  /** Start when the draggable itself receives pointerdown. Set false for a separate handle. */
  dragListener?: boolean;
  cues?: { at: number | number[]; name: string }[];
  onStart?(event: GestureEvent<'pan'>): void;
  onMove?(event: GestureEvent<'pan'>): void;
  onEnd?(event: GestureEvent<'pan'>, outcome: { settled: Promise<unknown>; target: number }): void;
}
export interface DragControls {
  dispose(): void;
  /** Start from a `pointerdown` on another element, such as a handle. */
  start(nativeEvent: PointerEvent): void;
  /** Call off the drag in progress: the value springs back to where the drag began. Does nothing when there is none. */
  cancel(): void;
  isDragging: MotionValue<boolean>;
}

/** `override` is the caller's own setting; without one the media query decides. */
function reduced(override?: boolean) {
  return (
    override ??
    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  );
}
function isMotionValue(value: unknown): value is MotionValue<number> {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<MotionValue<number>>;
  return (
    typeof candidate.get === 'function' &&
    typeof candidate.set === 'function' &&
    typeof candidate.subscribe === 'function' &&
    typeof candidate.stop === 'function' &&
    typeof candidate.spring === 'function' &&
    typeof candidate.decay === 'function'
  );
}
type AxisBounds = { x: [number, number]; y: [number, number] };
/**
 * Limits for both axes, in the units of the motion values. `at` must be what the values read at
 * this moment. For an `Element` the two rectangles say how far the item can still travel from
 * where it is now, so the limits are the current value plus that room, not the room alone: the
 * value is absolute, and after a first drag it is no longer zero. (One unit of value is taken to
 * move the item one pixel.) An item that is larger than the box has its room the other way round.
 */
function measureBounds(
  bounds: DragOptions['bounds'],
  element: Element,
  at: { x: number; y: number },
): AxisBounds {
  const open: [number, number] = [-Infinity, Infinity];
  const resolved = typeof bounds === 'function' ? bounds() : bounds;
  if (!resolved) return { x: open, y: open };
  if (resolved instanceof Element) {
    const container = resolved.getBoundingClientRect();
    const item = element.getBoundingClientRect();
    const between = (from: number, to: number): [number, number] => [
      Math.min(from, to),
      Math.max(from, to),
    ];
    return {
      x: between(at.x + container.left - item.left, at.x + container.right - item.right),
      y: between(at.y + container.top - item.top, at.y + container.bottom - item.bottom),
    };
  }
  if ('min' in resolved || 'max' in resolved) {
    const both: [number, number] = [resolved.min ?? -Infinity, resolved.max ?? Infinity];
    return { x: both, y: both };
  }
  const perAxis = resolved as { x?: [number, number]; y?: [number, number] };
  return { x: perAxis.x ?? open, y: perAxis.y ?? open };
}
function cueThresholds(options: DragOptions) {
  return (options.cues ?? []).flatMap((cue) =>
    (Array.isArray(cue.at) ? cue.at : [cue.at]).map((at) => ({ at, name: cue.name })),
  );
}

export function drag(
  target: MotionValue<number> | { x: MotionValue<number>; y: MotionValue<number> },
  element: Element,
  options: DragOptions = {},
): DragControls {
  const scalarTarget = isMotionValue(target) ? target : undefined;
  const axesTarget = scalarTarget
    ? undefined
    : (target as { x: MotionValue<number>; y: MotionValue<number> });
  const axis = options.axis ?? (scalarTarget ? 'x' : 'any');
  const pan = panRecognizer({ axis, threshold: options.threshold, propagate: options.propagate });
  const arena = new GestureArena(element, [pan], {
    listen: options.dragListener,
    capture: options.capture,
    touchAction: options.touchAction ?? (axis === 'x' ? 'pan-y' : axis === 'y' ? 'pan-x' : 'none'),
    predict: options.predict,
  });
  const isDragging = new MotionValue<boolean>(false);
  const values: Partial<Record<'x' | 'y', MotionValue<number>>> = scalarTarget
    ? { [axis === 'y' ? 'y' : 'x']: scalarTarget }
    : axesTarget!;
  const readValues = () => ({ x: values.x?.get() ?? 0, y: values.y?.get() ?? 0 });
  const noMotion = () => reduced(options.reducedMotion);
  let start = readValues();
  let origin = start;
  let bounds: AxisBounds = { x: [-Infinity, Infinity], y: [-Infinity, Infinity] };
  /** Where a value is for how far the pointer has gone: past a bound it lags behind. */
  const follow = (key: 'x' | 'y', offset: number) =>
    clampWithRubberband(
      start[key] + offset,
      ...bounds[key],
      noMotion() ? false : (options.elastic ?? 0.55),
      Math.max(1, (element as HTMLElement)[key === 'x' ? 'offsetWidth' : 'offsetHeight'] || 300),
    );
  let pending: { x?: number; y?: number } | null = null;
  let removeFrame: (() => void) | undefined;
  let last = start;
  const flush = () => {
    if (!pending) return false;
    if (pending.x != null) values.x?.set(pending.x);
    if (pending.y != null) values.y?.set(pending.y);
    pending = null;
    return false;
  };
  const write = (next: { x?: number; y?: number }) => {
    pending = { ...pending, ...next };
    if (options.immediate) flush();
    else if (!removeFrame)
      removeFrame = scheduler.add(() => {
        removeFrame = undefined;
        return flush();
      });
  };
  const crossCues = (previous: number, current: number) => {
    for (const cue of cueThresholds(options))
      if ((previous < cue.at && current >= cue.at) || (previous > cue.at && current <= cue.at))
        element.dispatchEvent(
          new CustomEvent('dhaakon-motion:cue', {
            detail: { ...cue, direction: current >= previous ? 1 : -1 },
          }),
        );
  };
  const settleAxis = (
    key: 'x' | 'y',
    event: GestureEvent<'pan'>,
  ): { target: number; settled: Promise<unknown> } => {
    const velocity = event.velocity[key];
    const value = values[key];
    if (!value) return { target: 0, settled: Promise.resolve() };
    const [min, max] = bounds[key];
    const still = noMotion();
    const momentum = still ? false : (options.momentum ?? true);
    const projectedTarget = options.snap
      ? snapTo(
          options.snap,
          value.get(),
          velocity,
          typeof momentum === 'object' ? momentum.timeConstant : undefined,
        )
      : Math.max(min, Math.min(max, value.get()));
    if (options.snap || value.get() < min || value.get() > max) {
      const target_ = Math.max(min, Math.min(max, projectedTarget));
      if (still) {
        value.set(target_);
        return { target: target_, settled: Promise.resolve() };
      }
      const offset = event.offset[key];
      const spring = value.spring(target_, {
        velocity: follow(key, offset) - follow(key, offset - velocity),
        ...options.snapTransition,
      });
      return { target: target_, settled: spring.finished };
    }
    if (momentum) {
      const item = value.decay({
        ...(typeof momentum === 'object' ? momentum : {}),
        velocity,
        min,
        max,
      });
      return { target: item.target as number, settled: item.finished };
    }
    return { target: value.get(), settled: Promise.resolve() };
  };
  const unsubscribe = pan.subscribe((event) => {
    if (event.phase === 'began') {
      values.x?.stop();
      values.y?.stop();
      start = readValues();
      origin = start;
      last = start;
      bounds = measureBounds(options.bounds, element, start);
      isDragging.set(true);
      if (options.cursor) (element as HTMLElement).style.cursor = 'grabbing';
      options.onStart?.(event);
      // It can be refused there.
      if (pan.state === 'cancelled') return;
    }
    if (event.phase === 'began' || event.phase === 'changed') {
      const next: { x?: number; y?: number } = {};
      if (values.x) next.x = follow('x', event.offset.x);
      if (values.y) next.y = follow('y', event.offset.y);
      if (next.x != null) crossCues(last.x, next.x);
      if (next.y != null) crossCues(last.y, next.y);
      last = { x: next.x ?? last.x, y: next.y ?? last.y };
      write(next);
      options.onMove?.(event);
    }
    if (event.phase === 'ended' || event.phase === 'cancelled') {
      flush();
      isDragging.set(false);
      if (options.cursor) (element as HTMLElement).style.cursor = 'grab';
      if (event.phase === 'cancelled') {
        values.x?.spring(origin.x, options.snapTransition);
        values.y?.spring(origin.y, options.snapTransition);
        return;
      }
      const key: 'x' | 'y' = values.y && !values.x ? 'y' : 'x';
      const outcome = settleAxis(key, event);
      options.onEnd?.(event, outcome);
      if (values.x && values.y) settleAxis('y', event);
    }
  });
  if (options.cursor) (element as HTMLElement).style.cursor = 'grab';
  // Opt-in: making the element focusable and giving it a role is not something every draggable wants.
  const keyboardAxis = axis === 'y' ? 'y' : 'x';
  const oneDimensional = values[keyboardAxis];
  const keyboardDispose =
    options.keyboard !== true || !oneDimensional
      ? () => {}
      : installDragKeyboard(element, oneDimensional, {
          axis: keyboardAxis,
          // Measured on each key press, like a drag measures on each start.
          range: () => measureBounds(options.bounds, element, readValues())[keyboardAxis],
          step: options.step,
          label: options.ariaLabel,
          onCancel: () => {
            oneDimensional.spring(origin[keyboardAxis], options.snapTransition);
          },
        });
  return {
    isDragging,
    start(nativeEvent) {
      arena.session.start(nativeEvent);
    },
    cancel() {
      arena.cancel();
    },
    dispose() {
      unsubscribe();
      keyboardDispose();
      arena.dispose();
      removeFrame?.();
      if (options.cursor) (element as HTMLElement).style.cursor = '';
    },
  };
}

export interface TransformGestureOptions {
  scale?: MotionValue<number>;
  rotation?: MotionValue<number>;
  x?: MotionValue<number>;
  y?: MotionValue<number>;
  scaleBounds?: [number, number];
  elastic?: number;
  doubleTapZoom?: number | false;
}
/** How long, in milliseconds, an app may take to put new values on the page. */
const SETTLING_TIME = 100;
/** How far `to` is from `from`, in degrees, by the shorter way round. */
const turnBetween = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;
const isClose = (a: number, b: number) => Math.abs(a - b) <= 1e-3 * Math.max(1, Math.abs(b));
/** An element's own transform as it is on the page, `[a, b, c, d, e, f]` as in CSS `matrix()`. */
function matrixOf(element: Element): number[] {
  const [name, list = ''] = (getComputedStyle(element).transform ?? '').split('(');
  const values = list.split(',').map(parseFloat);
  if (name === 'matrix' && values.length === 6) return values;
  if (name === 'matrix3d' && values.length === 16)
    return [0, 1, 4, 5, 12, 13].map((index) => values[index]);
  return [1, 0, 0, 1, 0, 0];
}
interface Placement {
  x: number;
  y: number;
  scale: number;
  rotation: number;
}
const isAt = ([, , , , e, f]: number[], { x, y }: Placement) => isClose(e, x) && isClose(f, y);
/** Whether a matrix is what a placement makes. `undefined` if there is nothing to tell it by. */
function shows(matrix: number[], placement: Placement) {
  const [a, b, , , e, f] = matrix;
  const angle = (placement.rotation * Math.PI) / 180;
  const cos = placement.scale * Math.cos(angle);
  const sin = placement.scale * Math.sin(angle);
  if (!(isClose(a, 1) && isClose(b, 0) && isClose(cos, 1) && isClose(sin, 0)))
    return isClose(a, cos) && isClose(b, sin);
  // Neither is scaled or turned. A shift that is not ours may be one the element has besides.
  if (!e && !f) return placement.x || placement.y ? false : undefined;
  return isAt(matrix, placement) || undefined;
}
/**
 * How the content lay when a point of it was taken hold of, and where that point has to be now.
 * Each placement is worked out from here and not from the one before, so errors do not add up.
 */
interface Hold extends Placement {
  from: Point;
  to: Point;
  /** The placement that `box` and `matrix` show, which may be an earlier one. */
  shown: Placement;
  box: { left: number; top: number; width: number; height: number };
  matrix: number[];
}

/**
 * Zoom, turn and move something with two fingers, and zoom it with the wheel or a double click. The
 * point under the fingers or the cursor stays under them.
 *
 * The values describe one transform, `translate(x, y) rotate(rotation) scale(scale)`, which you
 * apply. Apply it to `element` itself, whatever its `transform-origin`, or to its content. In that
 * case `element` is a viewport that stands still, and the content has to start at the viewport's top
 * left corner and have `transform-origin: 0 0`.
 *
 * Only the values you pass take part: without `rotation`, turning the fingers turns nothing, and
 * without `scale` the wheel is left to the page. Content pinched past `scaleBounds` springs back
 * when the fingers lift.
 *
 * One finger is left to others: for a map, add a `drag` of the same `x` and `y` on the same element.
 * It lets go as soon as a second finger lands. Two fingers belong to this gesture, and neither a
 * drag around the element nor one inside it that has not begun gets them.
 */
export function transformGesture(element: Element, options: TransformGestureOptions) {
  const scale = options.scale ?? new MotionValue<number>(1);
  const rotation = options.rotation ?? new MotionValue<number>(0);
  const x = options.x ?? new MotionValue<number>(0);
  const y = options.y ?? new MotionValue<number>(0);
  const withinBounds = (value: number) => {
    const [min, max] = options.scaleBounds ?? [1, 4];
    return Math.max(min, Math.min(max, value));
  };

  // Which of the two carries the transform is read off the page. As long as nothing has been moved
  // there is nothing to read, and then it is not known yet.
  let onElement = false;
  let known = false;
  const placement = (): Placement => ({
    x: x.get(),
    y: y.get(),
    scale: scale.get(),
    rotation: rotation.get(),
  });
  let latest = placement();
  let replaced: Array<{ placement: Placement; at: number }> = [];
  /** What the page may be showing, newest first: it can be a frame or two behind the values. */
  const recent = () => {
    const since = scheduler.now() - SETTLING_TIME;
    replaced = replaced.filter(({ at }) => at > since);
    return [latest, ...replaced.map((entry) => entry.placement)];
  };
  const subscriptions = [x, y, scale, rotation].map((value) =>
    value.subscribe(() => {
      recent();
      replaced.unshift({ placement: latest, at: scheduler.now() });
      latest = placement();
    }),
  );
  /** Where the origin of the transform is on the page with `x` and `y` at 0. */
  const originOf = ({ box, matrix, shown }: Hold): Point => {
    const { clientLeft, clientTop, clientWidth, clientHeight } = element;
    if (!onElement) return { x: box.left + clientLeft, y: box.top + clientTop };
    // However an element is turned and scaled, its middle is the middle of its box. From there it is
    // a matter of the element's own size and of where in it the origin is.
    const { offsetWidth = clientWidth, offsetHeight = clientHeight } = element as HTMLElement;
    const [originX, originY] = getComputedStyle(element).transformOrigin.split(' ').map(parseFloat);
    const dx = Number.isFinite(originX) ? offsetWidth / 2 - originX : 0;
    const dy = Number.isFinite(originY) ? offsetHeight / 2 - originY : 0;
    const [a, b, c, d] = matrix;
    return {
      x: box.left + box.width / 2 - shown.x - (a * dx + c * dy),
      y: box.top + box.height / 2 - shown.y - (b * dx + d * dy),
    };
  };

  let held: Hold | undefined;
  let release: (() => void) | undefined;
  const grab = (point: Point) => {
    release?.();
    release = undefined;
    for (const value of [x, y, scale, rotation]) value.stop();
    const matrix = matrixOf(element);
    const candidates = recent();
    const seen = candidates.filter((candidate) => shows(matrix, candidate));
    // That it shows none of them says something only once the page has had time to follow.
    const isSettled = candidates.length === 1;
    known = seen.length > 0 || (isSettled && shows(matrix, latest) === false);
    if (known) onElement = seen.length > 0;
    held = {
      ...latest,
      from: point,
      to: point,
      shown:
        (seen.length ? seen : candidates).find((candidate) => isAt(matrix, candidate)) ??
        seen[0] ??
        latest,
      box: element.getBoundingClientRect(),
      matrix,
    };
    return held;
  };
  /** Whether the element has moved since it was taken hold of, and as the values have. */
  const hasFollowed = (hold: Hold) => {
    const matrix = matrixOf(element);
    return (
      matrix.some((part, index) => !isClose(part, hold.matrix[index])) &&
      recent().some((candidate) => shows(matrix, candidate))
    );
  };
  /** Set `x` and `y` so that, scaled and turned as it is now, the content has the point held where it belongs. */
  const place = (hold: Hold) => {
    if (!known && hasFollowed(hold)) onElement = known = true;
    const origin = originOf(hold);
    const ratio = scale.get() / hold.scale;
    const angle = ((rotation.get() - hold.rotation) * Math.PI) / 180;
    const cos = Math.cos(angle) * ratio;
    const sin = Math.sin(angle) * ratio;
    const dx = hold.from.x - origin.x - hold.x;
    const dy = hold.from.y - origin.y - hold.y;
    x.set(hold.to.x - origin.x - (cos * dx - sin * dy));
    y.set(hold.to.y - origin.y - (sin * dx + cos * dy));
  };
  const follow = (hold: Hold) => {
    place(hold);
    if (known) return;
    // The transform may be on its way to the page: React writes it when this task ends, and
    // others in the next frame. Look again then.
    const look = () => {
      if (held === hold && !known && hasFollowed(hold)) place(hold);
      return held === hold && !known;
    };
    queueMicrotask(look);
    let frames = 0;
    scheduler.add(() => look() && ++frames < 3);
  };
  /** Take the scale to `target`, with what is at `point` staying there all the way. */
  const zoomTo = (target: number, point: Point) => {
    const hold = grab(point);
    if (reduced()) {
      scale.set(target);
      follow(hold);
      return;
    }
    const zoom = scale.spring(target);
    release = scale.subscribe(() => follow(hold));
    void zoom.finished.then(release);
  };

  let grip:
    | { hold: Hold; fingers: [number, number]; span: number; angle: number; turned: number }
    | undefined;
  const session = openSession({
    element,
    touchAction: 'none',
    contest: { joins: false },
    onSample: (sample, pointers) => {
      if (sample.predicted) return;
      const [a, b] = [...pointers.values()].map((history) => history.at(-1)!);
      if (!b) return;
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const span = Math.hypot(b.x - a.x, b.y - a.y);
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      if (grip?.fingers[0] !== a.id || grip.fingers[1] !== b.id) {
        // With two fingers on it this is a gesture, and no longer a press on something inside. What
        // else moves the element itself lets go before the values are taken over.
        session.claim([a.id, b.id], {
          around: true,
          inside: true,
          same: Boolean(options.x || options.y),
        });
        session.capture(a.id);
        session.capture(b.id);
        grip = { hold: grab(middle), fingers: [a.id, b.id], span, angle, turned: 0 };
        return;
      }
      grip.turned += turnBetween(grip.angle, angle);
      grip.angle = angle;
      if (options.scale)
        scale.set(
          clampWithRubberband(
            (grip.hold.scale * span) / Math.max(1, grip.span),
            ...(options.scaleBounds ?? [1, 4]),
            reduced() ? false : (options.elastic ?? 0.35),
            2,
          ),
        );
      if (options.rotation) rotation.set(grip.hold.rotation + grip.turned);
      grip.hold.to = middle;
      follow(grip.hold);
    },
    onEnd: (sample) => {
      if (!grip?.fingers.includes(sample.id)) return;
      const { to } = grip.hold;
      grip = undefined;
      const target = withinBounds(scale.get());
      if (target !== scale.get()) zoomTo(target, to);
    },
  });
  const onWheel = (event: WheelEvent) => {
    if (!options.scale) return;
    event.preventDefault();
    const hold = grab({ x: event.clientX, y: event.clientY });
    scale.set(withinBounds(scale.get() * Math.exp(-event.deltaY * 0.002)));
    follow(hold);
  };
  const onDouble = (event: MouseEvent) => {
    if (options.doubleTapZoom === false || !options.scale) return;
    const target = Math.abs(scale.get() - 1) < 0.01 ? (options.doubleTapZoom ?? 2) : 1;
    zoomTo(withinBounds(target), { x: event.clientX, y: event.clientY });
  };
  element.addEventListener('wheel', onWheel as EventListener, { passive: false });
  element.addEventListener('dblclick', onDouble as EventListener);
  return {
    dispose() {
      // Like a drag, a pinch that is cut off leaves its values where they are.
      grip = undefined;
      session.dispose();
      for (const unsubscribe of subscriptions) unsubscribe();
      element.removeEventListener('wheel', onWheel as EventListener);
      element.removeEventListener('dblclick', onDouble as EventListener);
    },
  };
}

export interface ScrubOptions {
  axis?: 'x' | 'y';
  pixelsPerFrame?: number;
  pixelsPerMs?: number;
  momentum?: boolean | InertiaOptions<number>;
  snapToMarkers?: boolean | { within: TimeInput };
  snapToFrames?: boolean;
  cues?: 'fire' | 'skip';
  resumeAfter?: boolean;
  /** Whether to drop the fling after release. Left out, the `prefers-reduced-motion` media query decides. */
  reducedMotion?: boolean;
}
export function scrub(transport: Transport, element: Element, options: ScrubOptions = {}) {
  const axis = options.axis ?? 'x';
  const playhead = new MotionValue<number>(transport.time);
  const dragValue = new MotionValue<number>(0);
  let start = transport.time;
  let wasPlaying = false;
  // The fling that carries the playhead on after release. It is kept so that the next drag, or
  // dispose, can stop it: left running it would go on seeking a transport that has moved on.
  let coasting: InertiaItem<number> | undefined;
  const toMs = (pixels: number) =>
    options.pixelsPerMs
      ? pixels / options.pixelsPerMs
      : frameToMs(pixels / (options.pixelsPerFrame ?? 10), transport.frameRate);
  const seek = (time: number) => {
    playhead.set(time);
    transport.seek(time, { cues: options.cues });
  };
  // Where a release comes to rest: on a frame or marker if asked, playing again if it was.
  const settle = () => {
    let target = playhead.get();
    if (options.snapToFrames)
      target = frameToMs(
        Math.round(target / frameToMs(1, transport.frameRate)),
        transport.frameRate,
      );
    if (options.snapToMarkers) {
      const within =
        typeof options.snapToMarkers === 'object'
          ? parseTime(options.snapToMarkers.within, transport.frameRate)
          : Infinity;
      const marker = transport.root.markers.reduce<{ time: number } | undefined>(
        (best, item) =>
          !best || Math.abs(item.time - target) < Math.abs(best.time - target) ? item : best,
        undefined,
      );
      if (marker && Math.abs(marker.time - target) <= within) target = marker.time;
    }
    transport.seek(target, { cues: options.cues });
    if (wasPlaying && options.resumeAfter) transport.play();
  };
  const control = drag(dragValue, element, {
    axis,
    momentum: false,
    touchAction: axis === 'x' ? 'pan-y' : 'pan-x',
    reducedMotion: options.reducedMotion,
    onStart: () => {
      // Catching a fling: it never settled, so the transport is still paused on its behalf and
      // what it owed (resuming playback) carries over to this drag.
      const caught = coasting !== undefined;
      coasting?.cancel();
      coasting = undefined;
      wasPlaying = transport.state === 'playing' || (caught && wasPlaying);
      start = transport.time;
      dragValue.set(0);
      transport.pause();
    },
    onMove: (event) => {
      seek(start + toMs(event.offset[axis]));
    },
    onEnd: (event) => {
      const momentum = reduced(options.reducedMotion) ? false : (options.momentum ?? true);
      if (!momentum) {
        settle();
        return;
      }
      const fling = new InertiaItem({
        ...(typeof momentum === 'object' ? momentum : {}),
        from: playhead.get(),
        velocity: toMs(event.velocity[axis]),
        min: 0,
        max: transport.duration,
        onUpdate: seek,
        autoplay: true,
      });
      coasting = fling;
      // `finished` also resolves when the fling is cancelled (by the next drag, or by dispose), and
      // then there is nothing to settle: only a fling that is still ours and came to rest does.
      void fling.finished.then(() => {
        if (coasting !== fling) return;
        coasting = undefined;
        if (fling.state === 'finished') settle();
      });
    },
  });
  return {
    dispose() {
      coasting?.cancel();
      coasting = undefined;
      control.dispose();
    },
  };
}

export function press(element: Element, options: { onChange?(pressed: boolean): void } = {}) {
  const recognizer = pressRecognizer();
  const isPressed = new MotionValue<boolean>(false);
  const unsubscribe = recognizer.subscribe((event) => {
    const value = event.phase === 'began' || event.phase === 'changed';
    isPressed.set(value);
    options.onChange?.(value);
  });
  const arena = new GestureArena(element, [recognizer], { touchAction: 'manipulation' });
  return {
    isPressed,
    dispose() {
      unsubscribe();
      arena.dispose();
    },
  };
}
export function hover(element: Element, options: { onChange?(hovered: boolean): void } = {}) {
  const recognizer = hoverRecognizer();
  const isHovered = new MotionValue<boolean>(false);
  const unsubscribe = recognizer.subscribe((event) => {
    const value = event.phase === 'began' || event.phase === 'changed';
    isHovered.set(value);
    options.onChange?.(value);
  });
  const arena = new GestureArena(element, [recognizer], { touchAction: 'inherit' });
  return {
    isHovered,
    dispose() {
      unsubscribe();
      arena.dispose();
    },
  };
}
