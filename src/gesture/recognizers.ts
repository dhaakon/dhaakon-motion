import type { PointerSample, PointerType, TouchAction } from './pointer';
import { VelocityEstimator } from './velocity';

export type Phase = 'possible' | 'began' | 'changed' | 'ended' | 'cancelled';
export interface Point {
  x: number;
  y: number;
}
export interface GestureEvent<K extends string = string> {
  kind: K;
  phase: Phase;
  time: number;
  pointerType: PointerType;
  origin: Point;
  point: Point;
  delta: Point;
  offset: Point;
  velocity: Point;
  pointers: number;
  scale?: number;
  rotation?: number;
  center?: Point;
  inertial?: boolean;
  count?: number;
  native: Event;
  preventDefault(): void;
}
export interface RecognizerSession {
  pointers: ReadonlyMap<number, PointerSample[]>;
}
export type ArenaVerdict = 'claim' | 'yield' | 'wait';
export interface Recognizer<K extends string = string> {
  readonly kind: K;
  readonly priority: number;
  readonly preventsScroll: boolean;
  readonly propagate?: boolean;
  /**
   * What the browser may still do itself with a touch on the element while this recognizer is
   * attached. An arena gives its element the most restrictive value among its recognizers. Left
   * out, it is `'none'` when `preventsScroll` is set and `'manipulation'` (scrolling and
   * pinch-zoom stay, double-tap zoom goes) when it is not.
   */
  readonly touchAction?: TouchAction;
  state: Phase;
  onDown(sample: PointerSample, session: RecognizerSession): void;
  onMove(sample: PointerSample, session: RecognizerSession): ArenaVerdict;
  onUp(sample: PointerSample, session: RecognizerSession): void;
  cancel(): void;
  subscribe(listener: (event: GestureEvent<K>) => void): () => void;
  attach?(element: Element): () => void;
}

interface BaseOptions {
  priority?: number;
  preventsScroll?: boolean;
  propagate?: boolean;
}

abstract class BaseRecognizer<K extends string> implements Recognizer<K> {
  abstract readonly kind: K;
  readonly priority: number;
  readonly preventsScroll: boolean;
  readonly propagate: boolean;
  state: Phase = 'possible';
  /** The pointer this gesture belongs to. Others may land on the element meanwhile; what they do is not part of it. */
  protected pointer?: number;
  protected listeners = new Set<(event: GestureEvent<K>) => void>();
  protected origin: Point = { x: 0, y: 0 };
  protected last: Point = { x: 0, y: 0 };
  protected estimator = new VelocityEstimator();
  protected pointerType: PointerType = 'mouse';
  protected native: Event = new Event('gesture');
  /** Time of the newest sample seen or event emitted. A cancellation has no sample of its own, so it is stamped with this. */
  protected time = 0;
  constructor(options: BaseOptions = {}) {
    this.priority = options.priority ?? 0;
    this.preventsScroll = options.preventsScroll ?? false;
    this.propagate = options.propagate ?? false;
  }
  get touchAction(): TouchAction {
    return this.preventsScroll ? 'none' : 'manipulation';
  }
  /** Whether a pointer is part of this gesture. Before one has been pressed, any may be. */
  follows(id: number) {
    return this.pointer === undefined || this.pointer === id;
  }
  /** Whether this gesture already has a pointer, which is still down, so that another is not part of it. */
  protected isTaken(sample: PointerSample, session: RecognizerSession) {
    return (
      this.pointer !== undefined &&
      this.pointer !== sample.id &&
      session.pointers.has(this.pointer) &&
      this.state !== 'ended' &&
      this.state !== 'cancelled'
    );
  }
  onDown(sample: PointerSample, _session: RecognizerSession) {
    this.state = 'possible';
    this.pointer = sample.id;
    this.origin = this.last = { x: sample.x, y: sample.y };
    this.time = sample.t;
    this.pointerType = sample.type;
    this.native = sample.native ?? this.native;
    this.estimator.reset();
    this.estimator.push(sample.x, sample.y, sample.t);
  }
  abstract onMove(sample: PointerSample, session: RecognizerSession): ArenaVerdict;
  onUp(_sample: PointerSample, _session: RecognizerSession) {}
  cancel() {
    if (this.state === 'began' || this.state === 'changed')
      this.emit(this.last, this.last, this.time, 'cancelled', 1);
    this.state = 'cancelled';
  }
  subscribe(listener: (event: GestureEvent<K>) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  protected track(sample: PointerSample) {
    const previous = this.last;
    this.last = { x: sample.x, y: sample.y };
    this.time = sample.t;
    this.native = sample.native ?? this.native;
    if (!sample.predicted) this.estimator.push(sample.x, sample.y, sample.t);
    return previous;
  }
  protected emit(
    point: Point,
    previous: Point,
    time: number,
    phase: Phase,
    pointers: number,
    extra: Partial<GestureEvent<K>> = {},
  ) {
    this.state = phase;
    this.time = time;
    const velocity = this.estimator.velocity(time);
    const native = this.native;
    const event = {
      kind: this.kind,
      phase,
      time,
      pointerType: this.pointerType,
      origin: this.origin,
      point,
      delta: { x: point.x - previous.x, y: point.y - previous.y },
      offset: { x: point.x - this.origin.x, y: point.y - this.origin.y },
      velocity,
      pointers,
      native,
      preventDefault: () => native.preventDefault(),
      ...extra,
    } as GestureEvent<K>;
    for (const listener of this.listeners) listener(event);
  }
}

export interface TapOptions extends BaseOptions {
  maxDuration?: number;
  threshold?: number;
  count?: number;
}
/**
 * A press and release in place, with one finger. The keyboard and assistive technology count: they
 * activate a button or a link with a `click` that no pointer made, and that is a tap too, at the
 * centre of the element and with `pointers: 0`.
 */
class TapRecognizer extends BaseRecognizer<'tap'> {
  readonly kind = 'tap' as const;
  private started = 0;
  private valid = true;
  private taps = 0;
  private lastTap = -Infinity;
  /** When a pointer last clicked here or was let go, which is when the browser may add clicks of its own. */
  private released = -Infinity;
  constructor(private options: TapOptions = {}) {
    super({ priority: options.priority ?? 20, ...options });
  }
  attach(element: Element) {
    const click = (native: MouseEvent) => {
      if (native.detail !== 0) this.released = native.timeStamp;
      // A `<label>` passes the click of a pointer on to its field, which makes a second one.
      else if (native.timeStamp - this.released > 50) this.activate(element, native);
    };
    element.addEventListener('click', click as EventListener, true);
    return () => element.removeEventListener('click', click as EventListener, true);
  }
  private activate(element: Element, native: MouseEvent) {
    const box = element.getBoundingClientRect();
    this.native = native;
    this.pointerType = 'mouse';
    this.origin = this.last = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    this.estimator.reset();
    this.count(native.timeStamp, 0);
  }
  override onDown(sample: PointerSample, session: RecognizerSession) {
    super.onDown(sample, session);
    this.started = sample.t;
    this.valid = true;
    if (session.pointers.size > 1) this.state = 'cancelled';
  }
  onMove(sample: PointerSample) {
    this.track(sample);
    if (
      Math.hypot(sample.x - this.origin.x, sample.y - this.origin.y) >
      (this.options.threshold ?? 10)
    ) {
      this.valid = false;
      return 'yield' as const;
    }
    return 'wait' as const;
  }
  onUp(sample: PointerSample) {
    this.track(sample);
    this.released = sample.t;
    if (!this.valid || sample.t - this.started > (this.options.maxDuration ?? 250)) {
      this.state = 'cancelled';
      return;
    }
    this.count(sample.t, 1);
  }
  private count(time: number, pointers: number) {
    this.taps = time - this.lastTap <= 300 ? this.taps + 1 : 1;
    this.lastTap = time;
    if (this.taps >= (this.options.count ?? 1)) {
      this.emit(this.last, this.last, time, 'ended', pointers, { count: this.taps });
      this.taps = 0;
    }
  }
}

export interface LongPressOptions extends BaseOptions {
  duration?: number;
  threshold?: number;
}
class LongPressRecognizer extends BaseRecognizer<'longPress'> {
  readonly kind = 'longPress' as const;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sample?: PointerSample;
  constructor(private options: LongPressOptions = {}) {
    super({ priority: options.priority ?? 15, ...options });
  }
  override onDown(sample: PointerSample, session: RecognizerSession) {
    this.clear();
    super.onDown(sample, session);
    // Two fingers are the start of something else.
    if (session.pointers.size > 1) {
      this.state = 'cancelled';
      return;
    }
    this.sample = sample;
    this.timer = setTimeout(() => {
      if (this.state === 'possible' && this.sample)
        this.emit(this.last, this.last, this.sample.t + (this.options.duration ?? 400), 'began', 1);
    }, this.options.duration ?? 400);
  }
  onMove(sample: PointerSample) {
    if (!this.follows(sample.id)) return 'wait';
    const previous = this.track(sample);
    if (
      Math.hypot(sample.x - this.origin.x, sample.y - this.origin.y) >
      (this.options.threshold ?? 10)
    ) {
      this.clear();
      return 'yield';
    }
    if (this.state === 'began') {
      this.emit(this.last, previous, sample.t, 'changed', 1);
      return 'claim';
    }
    return 'wait';
  }
  onUp(sample: PointerSample) {
    if (!this.follows(sample.id)) return;
    this.clear();
    if (this.state === 'began' || this.state === 'changed')
      this.emit(this.last, this.last, sample.t, 'ended', 1);
    else this.state = 'cancelled';
  }
  override cancel() {
    this.clear();
    super.cancel();
  }
  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

class PressRecognizer extends BaseRecognizer<'press'> {
  readonly kind = 'press' as const;
  constructor(options: BaseOptions = {}) {
    super({ priority: -10, ...options });
  }
  override onDown(sample: PointerSample, session: RecognizerSession) {
    if (this.isTaken(sample, session)) return;
    super.onDown(sample, session);
    this.emit(this.origin, this.origin, sample.t, 'began', 1);
  }
  onMove(sample: PointerSample) {
    if (!this.follows(sample.id)) return 'wait' as const;
    const previous = this.track(sample);
    this.emit(this.last, previous, sample.t, 'changed', 1);
    return 'wait' as const;
  }
  onUp(sample: PointerSample) {
    if (!this.follows(sample.id)) return;
    this.track(sample);
    this.emit(this.last, this.last, sample.t, 'ended', 1);
  }
}

export interface PanOptions extends BaseOptions {
  axis?: 'x' | 'y' | 'any' | 'lock';
  threshold?: number;
}
/**
 * One pointer that moves. With several down it is the first to go far enough, and from then on it is
 * that one to the end: the others neither move the pan nor end it.
 */
class PanRecognizer extends BaseRecognizer<'pan'> {
  readonly kind = 'pan' as const;
  private locked?: 'x' | 'y';
  /** When this attempt began: with the press that made the pan possible again. */
  private since = 0;
  scrollGuard?: (event: GestureEvent<'pan'>) => boolean;
  constructor(readonly options: PanOptions = {}) {
    super({
      priority: options.priority ?? 10,
      preventsScroll: options.preventsScroll ?? true,
      ...options,
    });
  }
  /**
   * A pan along one axis leaves the other to the browser; one that may go anywhere takes both. One
   * that cooperates with a scroll container (`cooperateWithScroll`) takes neither: the container
   * has to stay scrollable, and the pan claims only where there is nothing left to scroll.
   */
  override get touchAction(): TouchAction {
    if (!this.preventsScroll || this.scrollGuard) return 'manipulation';
    return this.options.axis === 'x' ? 'pan-y' : this.options.axis === 'y' ? 'pan-x' : 'none';
  }
  override onDown(sample: PointerSample, session: RecognizerSession) {
    if (this.isTaken(sample, session)) return;
    super.onDown(sample, session);
    this.locked = undefined;
    this.since = sample.t;
  }
  onMove(sample: PointerSample, session: RecognizerSession): ArenaVerdict {
    if (!this.follows(sample.id)) {
      if (this.state !== 'possible') return 'wait';
      // Nothing has begun, so this may be the finger that does it. Measure from where it went down,
      // or, if it has been part of an earlier gesture, from where that left it.
      const history = session.pointers.get(sample.id) ?? [sample];
      const start = Math.max(0, history.filter((past) => past.t <= this.since).length - 1);
      super.onDown(history[start], session);
      history.slice(start + 1, -1).forEach((past) => this.track(past));
    }
    const previous = this.track(sample);
    const dx = sample.x - this.origin.x;
    const dy = sample.y - this.origin.y;
    const distance = Math.hypot(dx, dy);
    if (this.state === 'possible') {
      const threshold = this.options.threshold ?? (sample.type === 'mouse' ? 3 : 10);
      if (distance < threshold) return 'wait';
      const dominant = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      const axis = this.options.axis ?? 'any';
      if ((axis === 'x' || axis === 'y') && dominant !== axis) return 'yield';
      this.locked = axis === 'lock' ? dominant : axis === 'any' ? undefined : axis;
      const event = this.makeEvent(sample.t, previous, 'began', session.pointers.size);
      if (this.scrollGuard && !this.scrollGuard(event)) return 'yield';
      this.dispatch(event);
      return 'claim';
    }
    this.emitConstrained(sample, previous, 'changed', session.pointers.size);
    return 'claim';
  }
  onUp(sample: PointerSample, session: RecognizerSession) {
    if (!this.follows(sample.id)) return;
    const previous = this.track(sample);
    if (this.state === 'began' || this.state === 'changed')
      this.emitConstrained(sample, previous, 'ended', session.pointers.size);
    else if (session.pointers.size <= 1) this.state = 'cancelled';
  }
  /** A cancelled pan reports the same axis-constrained point as its other phases. */
  override cancel() {
    if (this.state === 'began' || this.state === 'changed')
      this.dispatch(this.makeEvent(this.time, this.last, 'cancelled', 1));
    this.state = 'cancelled';
  }
  /** Keep a point on the locked axis: the other coordinate stays where the pan started. */
  private constrain(point: Point): Point {
    if (this.locked === 'x') return { x: point.x, y: this.origin.y };
    if (this.locked === 'y') return { x: this.origin.x, y: point.y };
    return point;
  }
  private makeEvent(time: number, previous: Point, phase: Phase, pointers: number) {
    // Both ends of `delta` are constrained, so movement across a locked axis never shows up in it.
    const point = this.constrain(this.last);
    const from = this.constrain(previous);
    const velocity = this.estimator.velocity(time);
    if (this.locked === 'x') velocity.y = 0;
    if (this.locked === 'y') velocity.x = 0;
    const native = this.native;
    return {
      kind: this.kind,
      phase,
      time,
      pointerType: this.pointerType,
      origin: this.origin,
      point,
      delta: { x: point.x - from.x, y: point.y - from.y },
      offset: { x: point.x - this.origin.x, y: point.y - this.origin.y },
      velocity,
      pointers,
      native,
      preventDefault: () => native.preventDefault(),
    } as GestureEvent<'pan'>;
  }
  private dispatch(event: GestureEvent<'pan'>) {
    this.state = event.phase;
    this.time = event.time;
    for (const listener of this.listeners) listener(event);
  }
  private emitConstrained(sample: PointerSample, previous: Point, phase: Phase, pointers: number) {
    this.dispatch(this.makeEvent(sample.t, previous, phase, pointers));
  }
}

export interface SwipeOptions extends BaseOptions {
  /**
   * Count only swipes that travel mostly along this axis. Default `'any'`. On a touch screen this
   * also decides what still scrolls: with `'x'` the element scrolls vertically (`touch-action:
   * pan-y`), with `'y'` horizontally, and with `'any'` not at all, because a browser that is allowed
   * to pan in a direction takes every touch that moves that way and the swipe never sees it.
   * `preventsScroll: false` leaves scrolling alone in every direction, for a swipe that only a
   * mouse or pen needs to make.
   */
  axis?: 'x' | 'y' | 'any';
  /** The slowest release that still counts, in px/ms. Default 0.5. */
  minSpeed?: number;
  /** The shortest travel that still counts, in px. Default 30. */
  minDistance?: number;
}
/**
 * A swipe is only known at release (far enough, fast enough), so it never claims a moving pointer:
 * it waits, and reports once, on pointer-up. A recognizer in the same arena that does claim the
 * movement, such as a pan, therefore wins on every pointer type and the swipe is cancelled. To get
 * both, give the swipe an arena of its own on the element, or read `velocity` on the pan's last event.
 */
class SwipeRecognizer extends BaseRecognizer<'swipe'> {
  readonly kind = 'swipe' as const;
  constructor(private options: SwipeOptions = {}) {
    super({
      priority: options.priority ?? 11,
      preventsScroll: options.preventsScroll ?? true,
      ...options,
    });
  }
  /** The swipe's own axis has to be kept from the browser; the other one can stay with it. */
  override get touchAction(): TouchAction {
    if (!this.preventsScroll) return 'manipulation';
    return this.options.axis === 'x' ? 'pan-y' : this.options.axis === 'y' ? 'pan-x' : 'none';
  }
  override onDown(sample: PointerSample, session: RecognizerSession) {
    super.onDown(sample, session);
    // A swipe is one finger. A second pointer ends the attempt rather than mixing two paths into one speed.
    if (session.pointers.size > 1) this.state = 'cancelled';
  }
  onMove(sample: PointerSample) {
    this.track(sample);
    return 'wait' as const;
  }
  onUp(sample: PointerSample) {
    this.track(sample);
    const velocity = this.estimator.velocity(sample.t);
    const dx = sample.x - this.origin.x;
    const dy = sample.y - this.origin.y;
    const axis = this.options.axis ?? 'any';
    const alongAxis = axis === 'any' || axis === (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y');
    const fastEnough = Math.hypot(velocity.x, velocity.y) >= (this.options.minSpeed ?? 0.5);
    const farEnough = Math.hypot(dx, dy) >= (this.options.minDistance ?? 30);
    if (alongAxis && fastEnough && farEnough) this.emit(this.last, this.last, sample.t, 'ended', 1);
    else this.state = 'cancelled';
  }
}

interface MultiOptions extends BaseOptions {
  threshold?: number;
}
/**
 * Two fingers. `point`, `delta`, `offset` and `velocity` are those of the centre between them, so
 * they are still while the fingers move apart evenly. The gesture is made by the two that began
 * it and ends when either lifts; putting a finger back begins another.
 */
abstract class MultiRecognizer<K extends 'pinch' | 'rotate'> extends BaseRecognizer<K> {
  private pair?: [number, number];
  private span = 0;
  private angle = 0;
  /** How far the fingers have turned, in radians, added up in small steps so it never jumps by a full turn. */
  private turned = 0;
  private latest: Partial<GestureEvent<K>> = {};
  constructor(
    protected readonly options: MultiOptions,
    priority: number,
  ) {
    super({ priority, preventsScroll: true, ...options });
  }
  /** Two fingers on the element would otherwise be the browser's own pinch-zoom. */
  override get touchAction(): TouchAction {
    return 'none';
  }
  override follows(id: number) {
    return this.pair ? this.pair.includes(id) : super.follows(id);
  }
  override onDown(sample: PointerSample, session: RecognizerSession) {
    if (this.pair?.every((id) => session.pointers.has(id)) && !this.pair.includes(sample.id))
      return;
    super.onDown(sample, session);
    const [a, b] = session.pointers.keys();
    this.pair = b === undefined ? undefined : [a, b];
    const fingers = this.fingers(session);
    if (!fingers) return;
    this.span = span(fingers);
    this.angle = angle(fingers);
    this.turned = 0;
    this.origin = this.last = center(fingers);
    this.estimator.reset();
    this.estimator.push(this.origin.x, this.origin.y, sample.t);
  }
  onMove(sample: PointerSample, session: RecognizerSession): ArenaVerdict {
    const fingers = this.pair?.includes(sample.id) ? this.fingers(session) : undefined;
    if (!fingers) return 'wait';
    const next = angle(fingers);
    this.turned += Math.atan2(Math.sin(next - this.angle), Math.cos(next - this.angle));
    this.angle = next;
    const middle = center(fingers);
    const previous = this.track({ ...sample, ...middle });
    if (this.state === 'possible' && !this.isEnough(span(fingers), this.span, this.turned))
      return 'wait';
    this.latest = { ...this.measure(span(fingers), this.span, this.turned), center: middle };
    const phase = this.state === 'possible' ? 'began' : 'changed';
    this.emit(middle, previous, sample.t, phase, 2, this.latest);
    return 'claim';
  }
  onUp(sample: PointerSample) {
    if (!this.pair?.includes(sample.id)) return;
    this.pair = undefined;
    if (this.state === 'began' || this.state === 'changed')
      this.emit(this.last, this.last, sample.t, 'ended', 1, this.latest);
  }
  override cancel() {
    if (this.state === 'began' || this.state === 'changed')
      this.emit(this.last, this.last, this.time, 'cancelled', 1, this.latest);
    this.state = 'cancelled';
  }
  /** Whether the fingers have moved far enough for this gesture to begin. */
  protected abstract isEnough(span: number, initialSpan: number, turned: number): boolean;
  /** What this gesture reports about them. */
  protected abstract measure(
    span: number,
    initialSpan: number,
    turned: number,
  ): Partial<GestureEvent<K>>;
  private fingers(session: RecognizerSession): [PointerSample, PointerSample] | undefined {
    const [a, b] = (this.pair ?? []).map((id) => session.pointers.get(id)?.at(-1));
    return a && b ? [a, b] : undefined;
  }
}
class PinchRecognizer extends MultiRecognizer<'pinch'> {
  readonly kind = 'pinch' as const;
  constructor(options: MultiOptions = {}) {
    super(options, 30);
  }
  protected isEnough(current: number, initial: number) {
    return initial > 0 && Math.abs(current - initial) >= (this.options.threshold ?? 5);
  }
  protected measure(current: number, initial: number) {
    return { scale: current / initial };
  }
}
class RotateRecognizer extends MultiRecognizer<'rotate'> {
  readonly kind = 'rotate' as const;
  constructor(options: MultiOptions = {}) {
    super(options, 29);
  }
  protected isEnough(_current: number, _initial: number, turned: number) {
    return Math.abs(degrees(turned)) >= (this.options.threshold ?? 5);
  }
  protected measure(_current: number, _initial: number, turned: number) {
    return { rotation: degrees(turned) };
  }
}

class HoverRecognizer extends BaseRecognizer<'hover'> {
  readonly kind = 'hover' as const;
  constructor(options: BaseOptions = {}) {
    super(options);
  }
  /** Hover reads no touch, so it asks nothing of the element. */
  override get touchAction(): TouchAction {
    return 'auto';
  }
  onMove() {
    return 'wait' as const;
  }
  attach(element: Element) {
    const enter = (native: PointerEvent) => {
      if (native.pointerType === 'touch') return;
      this.native = native;
      this.pointerType = native.pointerType as PointerType;
      this.origin = this.last = { x: native.clientX, y: native.clientY };
      this.emit(this.last, this.last, native.timeStamp, 'began', 1);
    };
    const leave = (native: PointerEvent) => {
      if (native.pointerType === 'touch') return;
      this.native = native;
      this.emit(this.last, this.last, native.timeStamp, 'ended', 0);
    };
    element.addEventListener('pointerenter', enter as EventListener);
    element.addEventListener('pointerleave', leave as EventListener);
    return () => {
      element.removeEventListener('pointerenter', enter as EventListener);
      element.removeEventListener('pointerleave', leave as EventListener);
    };
  }
}

export interface WheelOptions extends BaseOptions {
  /**
   * Listen passively, so the wheel keeps scrolling on the browser's compositor thread. Default `true`.
   * Set `false` to be able to stop the scroll: `event.preventDefault()` does nothing in a passive listener.
   */
  passive?: boolean;
}
class WheelRecognizer extends BaseRecognizer<'wheel'> {
  readonly kind = 'wheel' as const;
  private timer?: ReturnType<typeof setTimeout>;
  private previousMagnitude = Infinity;
  private active = false;
  private passive: boolean;
  constructor(options: WheelOptions = {}) {
    super(options);
    this.passive = options.passive ?? true;
  }
  /** The wheel reads no touch, so it asks nothing of the element. */
  override get touchAction(): TouchAction {
    return 'auto';
  }
  onMove() {
    return 'wait' as const;
  }
  attach(element: Element) {
    const listener = (native: WheelEvent) => {
      const factor =
        native.deltaMode === 1 ? 16 : native.deltaMode === 2 ? globalThis.innerHeight || 800 : 1;
      const point = { x: native.clientX, y: native.clientY };
      const magnitude = Math.hypot(native.deltaX, native.deltaY);
      const inertial = this.active && magnitude < this.previousMagnitude * 0.92;
      this.native = native;
      this.pointerType = 'mouse';
      this.origin = this.active ? this.origin : point;
      this.last = point;
      this.emit(
        point,
        { x: point.x - native.deltaX * factor, y: point.y - native.deltaY * factor },
        native.timeStamp,
        this.active ? 'changed' : 'began',
        0,
        { inertial },
      );
      this.active = true;
      this.previousMagnitude = magnitude;
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.emit(this.last, this.last, native.timeStamp + 150, 'ended', 0, { inertial });
        this.active = false;
        this.previousMagnitude = Infinity;
      }, 150);
    };
    element.addEventListener('wheel', listener as EventListener, { passive: this.passive });
    return () => {
      element.removeEventListener('wheel', listener as EventListener);
      if (this.timer) clearTimeout(this.timer);
    };
  }
}

const degrees = (radians: number) => (radians * 180) / Math.PI;
function span([a, b]: [PointerSample, PointerSample]) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}
function angle([a, b]: [PointerSample, PointerSample]) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}
function center([a, b]: [PointerSample, PointerSample]) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export const tapRecognizer = (options?: TapOptions): Recognizer<'tap'> =>
  new TapRecognizer(options);
export const longPressRecognizer = (options?: LongPressOptions): Recognizer<'longPress'> =>
  new LongPressRecognizer(options);
export const pressRecognizer = (options?: BaseOptions): Recognizer<'press'> =>
  new PressRecognizer(options);
export const panRecognizer = (options?: PanOptions): Recognizer<'pan'> =>
  new PanRecognizer(options);
export const swipeRecognizer = (options?: SwipeOptions): Recognizer<'swipe'> =>
  new SwipeRecognizer(options);
export const pinchRecognizer = (
  options?: BaseOptions & { threshold?: number },
): Recognizer<'pinch'> => new PinchRecognizer(options);
export const rotateRecognizer = (
  options?: BaseOptions & { threshold?: number },
): Recognizer<'rotate'> => new RotateRecognizer(options);
export const hoverRecognizer = (options?: BaseOptions): Recognizer<'hover'> =>
  new HoverRecognizer(options);
export const wheelRecognizer = (options?: WheelOptions): Recognizer<'wheel'> =>
  new WheelRecognizer(options);
