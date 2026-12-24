import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  GestureArena, cooperateWithScroll, hoverRecognizer, longPressRecognizer, panRecognizer, pinchRecognizer, pressRecognizer,
  rotateRecognizer, swipeRecognizer, tapRecognizer, wheelRecognizer,
  type GestureEvent, type Recognizer,
} from '@dhaakon/motion/gesture';
import { installPointerEvents, pointer } from '@dhaakon/motion/testing';

let restore = () => {};
beforeEach(() => { restore = installPointerEvents(); });
afterEach(() => { restore(); vi.useRealTimers(); document.body.innerHTML = ''; });

test('a four-pixel click sweeps to tap while pan never begins', () => {
  const element = document.createElement('div'); document.body.append(element);
  const tap = tapRecognizer(); const pan = panRecognizer(); const tapped: string[] = []; const panned: string[] = [];
  tap.subscribe((event) => tapped.push(event.phase)); pan.subscribe((event) => panned.push(event.phase));
  const arena = new GestureArena(element, [tap, pan]); const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(4, 0, 20); stream.up(4, 0, 40);
  expect(tapped).toEqual(['ended']); expect(panned).toEqual([]); arena.dispose();
});

test('long press claims at its timer threshold and cancels a competing tap', () => {
  vi.useFakeTimers();
  const element = document.createElement('div'); document.body.append(element);
  const tap = tapRecognizer({ maxDuration: 1000 }); const longPress = longPressRecognizer({ duration: 400 }); const press = pressRecognizer(); const events: string[] = [];
  tap.subscribe((event) => events.push(`tap:${event.phase}`)); longPress.subscribe((event) => events.push(`longPress:${event.phase}`)); press.subscribe((event) => events.push(`press:${event.phase}`));
  const claims: string[] = []; element.addEventListener('dhaakon-motion:arena', (event) => { claims.push((event as CustomEvent).detail.kind); });
  const arena = new GestureArena(element, [tap, longPress, press]); const stream = pointer(element);
  stream.down(0, 0, 0); vi.advanceTimersByTime(400);
  expect(claims).toEqual(['longPress']); expect(tap.state).toBe('cancelled');
  stream.up(0, 0, 450);
  expect(events.filter((event) => event.startsWith('tap:'))).toEqual([]);
  expect(events.filter((event) => event.startsWith('longPress:'))).toEqual(['longPress:began', 'longPress:changed', 'longPress:ended']);
  arena.dispose();
});

test('press remains simultaneous with a quick tap', () => {
  const element = document.createElement('div'); document.body.append(element);
  const tap = tapRecognizer(); const press = pressRecognizer(); const events: string[] = [];
  tap.subscribe((event) => events.push(`tap:${event.phase}`)); press.subscribe((event) => events.push(`press:${event.phase}`));
  const arena = new GestureArena(element, [tap, press]); const stream = pointer(element);
  stream.down(0, 0, 0); stream.up(0, 0, 20);
  expect(events).toContain('tap:ended'); expect(events).toContain('press:ended'); arena.dispose();
});

test('pan axis arbitration claims the matching direction and yields the wrong one', () => {
  const element = document.createElement('div'); document.body.append(element);
  const x = panRecognizer({ axis: 'x' }); const y = panRecognizer({ axis: 'y' }); const events: string[] = [];
  x.subscribe((event) => events.push(`x:${event.phase}`)); y.subscribe((event) => events.push(`y:${event.phase}`));
  const arena = new GestureArena(element, [x, y]); const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(2, 20, 20); stream.up(2, 30, 40);
  expect(events).toContain('y:began'); expect(events).not.toContain('x:began'); arena.dispose();
});

test('an inner arena cancels an ancestor unless propagation is enabled', () => {
  const outer = document.createElement('div'); const inner = document.createElement('div'); outer.append(inner); document.body.append(outer);
  const outerPan = panRecognizer(); const innerPan = panRecognizer(); const events: string[] = [];
  outerPan.subscribe((event) => events.push(`outer:${event.phase}`)); innerPan.subscribe((event) => events.push(`inner:${event.phase}`));
  const outerArena = new GestureArena(outer, [outerPan]); const innerArena = new GestureArena(inner, [innerPan]); const stream = pointer(inner);
  stream.down(0, 0, 0); stream.move(20, 0, 20); stream.up(30, 0, 40);
  expect(events).toContain('inner:began'); expect(events).not.toContain('outer:began'); innerArena.dispose(); outerArena.dispose();
});

test('scroll cooperation claims only when dragging away from the configured edge', () => {
  const scroller = document.createElement('div'); Object.defineProperties(scroller, { clientHeight: { value: 100 }, scrollHeight: { value: 300 } }); scroller.scrollTop = 0; document.body.append(scroller);
  const downward = cooperateWithScroll(panRecognizer({ axis: 'y' }), scroller, { edge: 'top' }); const events: string[] = []; downward.subscribe((event) => events.push(event.phase));
  const arena = new GestureArena(scroller, [downward]); const stream = pointer(scroller);
  stream.down(0, 0, 0); stream.move(0, 20, 20); stream.up(0, 20, 30);
  expect(events).toContain('began'); arena.dispose();
});

test('pinch reports scale from two independent pointer histories', () => {
  const element = document.createElement('div'); document.body.append(element); const pinch = pinchRecognizer(); const scales: number[] = [];
  pinch.subscribe((event) => { if (event.scale) scales.push(event.scale); }); const arena = new GestureArena(element, [pinch]);
  const a = pointer(element, { id: 1 }); const b = pointer(element, { id: 2 }); a.down(0, 0, 0); b.down(100, 0, 0); b.move(130, 0, 20); b.up(130, 0, 30); a.up(0, 0, 30);
  expect(scales.some((scale) => scale > 1.2)).toBe(true); arena.dispose();
});

test('hover ignores touch and wheel detects a decaying inertial series', () => {
  vi.useFakeTimers(); const element = document.createElement('div'); document.body.append(element);
  const hover = hoverRecognizer(); const wheel = wheelRecognizer(); const hoverEvents: string[] = []; const inertia: boolean[] = [];
  hover.subscribe((event) => hoverEvents.push(event.phase)); wheel.subscribe((event) => inertia.push(Boolean(event.inertial)));
  const arena = new GestureArena(element, [hover, wheel, pressRecognizer()]);
  element.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch', pointerId: 1 }));
  element.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', pointerId: 2 }));
  element.dispatchEvent(new WheelEvent('wheel', { deltaY: 20 })); element.dispatchEvent(new WheelEvent('wheel', { deltaY: 10 }));
  expect(hoverEvents).toEqual(['began']); expect(inertia).toEqual([false, true]); arena.dispose();
});

// ---- touch-action -------------------------------------------------------------

const touchActionCases: Array<[string, () => Recognizer[], string]> = [
  ['a tap', () => [tapRecognizer()], 'manipulation'],
  ['a long press', () => [longPressRecognizer()], 'manipulation'],
  ['a press', () => [pressRecognizer()], 'manipulation'],
  ['tap, long press and press together', () => [tapRecognizer(), longPressRecognizer(), pressRecognizer()], 'manipulation'],
  ['a pan that does not prevent scrolling', () => [panRecognizer({ preventsScroll: false })], 'manipulation'],
  ['a swipe that does not prevent scrolling', () => [swipeRecognizer({ preventsScroll: false })], 'manipulation'],
  ['a horizontal pan', () => [panRecognizer({ axis: 'x' })], 'pan-y'],
  ['a vertical pan', () => [panRecognizer({ axis: 'y' })], 'pan-x'],
  ['a tap with a horizontal pan', () => [tapRecognizer(), panRecognizer({ axis: 'x' })], 'pan-y'],
  ['a horizontal and a vertical pan', () => [panRecognizer({ axis: 'x' }), panRecognizer({ axis: 'y' })], 'none'],
  ['a free pan', () => [panRecognizer()], 'none'],
  ['an axis-locking pan', () => [panRecognizer({ axis: 'lock' })], 'none'],
  ['a pinch', () => [tapRecognizer(), pinchRecognizer()], 'none'],
  ['a rotate', () => [rotateRecognizer()], 'none'],
  // A browser allowed to pan along a swipe's axis takes the touch before the swipe can be seen.
  ['a swipe in any direction', () => [swipeRecognizer()], 'none'],
  ['a horizontal swipe', () => [tapRecognizer(), swipeRecognizer({ axis: 'x' })], 'pan-y'],
  ['a vertical swipe', () => [swipeRecognizer({ axis: 'y' })], 'pan-x'],
  // Recognizers that read no touch leave the element exactly as the page styled it.
  ['hover and wheel alone', () => [hoverRecognizer(), wheelRecognizer()], 'pan-x pinch-zoom'],
  ['no recognizers', () => [], 'pan-x pinch-zoom'],
];

test.each(touchActionCases)('an arena with %s sets touch-action to what that needs', (_name, recognizers, expected) => {
  const element = document.createElement('div'); element.style.touchAction = 'pan-x pinch-zoom'; document.body.append(element);
  const arena = new GestureArena(element, recognizers());
  // Regression: every arena set 'none', so an element with only a tap handler could not be scrolled from.
  expect(element.style.touchAction).toBe(expected);
  arena.dispose();
  expect(element.style.touchAction).toBe('pan-x pinch-zoom');
});

test('a pan that cooperates with a scroll container leaves the container scrollable', () => {
  const scroller = document.createElement('div'); document.body.append(scroller);
  const pull = cooperateWithScroll(panRecognizer({ axis: 'y' }), scroller, { edge: 'top' });
  const arena = new GestureArena(scroller, [pull]);
  // Not 'pan-x', and not the old 'none': either stops the container from scrolling by touch at all.
  expect(scroller.style.touchAction).toBe('manipulation');
  arena.dispose();
});

test('a recognizer that does not declare a touch-action is judged by preventsScroll', () => {
  const custom = (preventsScroll: boolean): Recognizer => ({
    kind: 'custom', priority: 0, preventsScroll, state: 'possible',
    onDown() {}, onMove: () => 'wait', onUp() {}, cancel() {}, subscribe: () => () => {},
  });
  const element = document.createElement('div'); document.body.append(element);
  const passive = new GestureArena(element, [custom(false)]);
  expect(element.style.touchAction).toBe('manipulation');
  passive.dispose();
  const greedy = new GestureArena(element, [custom(true)]);
  expect(element.style.touchAction).toBe('none');
  greedy.dispose();
  expect(element.style.touchAction).toBe('');
});

test('an explicit touchAction option overrides what the recognizers would get', () => {
  const element = document.createElement('div'); document.body.append(element);
  const strict = new GestureArena(element, [tapRecognizer()], { touchAction: 'none' });
  expect(element.style.touchAction).toBe('none');
  strict.dispose();
  const loose = new GestureArena(element, [panRecognizer()], { touchAction: 'pan-y' });
  expect(element.style.touchAction).toBe('pan-y');
  loose.dispose();
  const handsOff = new GestureArena(element, [panRecognizer()], { touchAction: 'inherit' });
  expect(element.style.touchAction).toBe('');
  handsOff.dispose();
});

// ---- cancellation -------------------------------------------------------------

/** A pointercancel as browsers send it: later than the last move, and with no position. */
function cancelPointer(element: Element, time: number) {
  const event = new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, pointerType: 'touch' });
  Object.defineProperty(event, 'timeStamp', { value: time });
  element.dispatchEvent(event);
}

test('a cancelled pan carries its last sample time and position, and a finite velocity', () => {
  const element = document.createElement('div'); document.body.append(element);
  const pan = panRecognizer(); const events: GestureEvent<'pan'>[] = []; pan.subscribe((event) => events.push(event));
  const arena = new GestureArena(element, [pan]); const stream = pointer(element);
  // event.timeStamp half a minute into the life of a page: far enough for exp(t / 40) to overflow.
  stream.down(0, 0, 30_000); stream.move(20, 0, 30_016); stream.move(40, 0, 30_032);
  cancelPointer(element, 30_040);

  expect(events.map((event) => event.phase)).toEqual(['began', 'changed', 'cancelled']);
  const cancelled = events.at(-1)!;
  // Regression: time was 0 and velocity { x: NaN, y: NaN }.
  expect(cancelled.time).toBe(30_032);
  expect(cancelled.point).toEqual({ x: 40, y: 0 });
  expect(cancelled.offset).toEqual({ x: 40, y: 0 });
  expect(cancelled.delta).toEqual({ x: 0, y: 0 });
  expect(cancelled.velocity.x).toBeCloseTo(1.25, 6);
  expect(cancelled.velocity.y).toBe(0);
  arena.dispose();
});

test('a recognizer cancelled by another\'s claim is stamped with the sample that decided it', () => {
  const element = document.createElement('div'); document.body.append(element);
  const press = pressRecognizer(); const pan = panRecognizer(); const events: GestureEvent<'press'>[] = []; press.subscribe((event) => events.push(event));
  const arena = new GestureArena(element, [press, pan]); const stream = pointer(element);
  stream.down(0, 0, 30_000); stream.move(4, 0, 30_016); stream.move(24, 0, 30_032);

  expect(events.map((event) => event.phase)).toEqual(['began', 'changed', 'changed', 'cancelled']);
  const cancelled = events.at(-1)!;
  expect(cancelled.time).toBe(30_032);
  expect(Number.isFinite(cancelled.velocity.x) && Number.isFinite(cancelled.velocity.y)).toBe(true);
  expect(cancelled.velocity.x).toBeGreaterThan(0);
  stream.up(24, 0, 30_048); arena.dispose();
});

test('a long press cancelled after it began keeps the time it began at', () => {
  vi.useFakeTimers();
  const element = document.createElement('div'); document.body.append(element);
  const longPress = longPressRecognizer({ duration: 400 }); const events: GestureEvent<'longPress'>[] = []; longPress.subscribe((event) => events.push(event));
  const arena = new GestureArena(element, [longPress]); const stream = pointer(element);
  stream.down(5, 5, 30_000); vi.advanceTimersByTime(400);
  arena.cancel();

  expect(events.map((event) => [event.phase, event.time])).toEqual([['began', 30_400], ['cancelled', 30_400]]);
  expect(events.at(-1)!.velocity).toEqual({ x: 0, y: 0 });
  arena.dispose();
});

test('an axis-locked pan reports no movement across its axis, in delta as in offset', () => {
  const element = document.createElement('div'); document.body.append(element);
  const pan = panRecognizer({ axis: 'lock' }); const events: GestureEvent<'pan'>[] = []; pan.subscribe((event) => events.push(event));
  const arena = new GestureArena(element, [pan]); const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(20, 5, 16); stream.move(40, 9, 32); stream.up(50, 12, 48);

  expect(events.every((event) => event.offset.y === 0 && event.delta.y === 0)).toBe(true);
  // Deltas after the first event add up to the travel since it.
  const travelled = events.slice(1).reduce((sum, event) => sum + event.delta.x, 0);
  expect(travelled).toBe(events.at(-1)!.offset.x - events[0].offset.x);
  arena.dispose();
});

// ---- arbitration --------------------------------------------------------------

test('a claim in a child cancels every arena on an ancestor, not only the newest', () => {
  const outer = document.createElement('div'); const inner = document.createElement('div'); outer.append(inner); document.body.append(outer);
  const pans = [panRecognizer(), panRecognizer(), panRecognizer()]; const began: number[] = [];
  pans.forEach((pan, index) => pan.subscribe((event) => { if (event.phase === 'began') began.push(index); }));
  const first = new GestureArena(outer, [pans[0]]); const second = new GestureArena(outer, [pans[1]]); const third = new GestureArena(outer, [pans[2]]);
  // Disposing the newest must not unregister the others.
  third.dispose();
  const innerPan = panRecognizer(); const innerArena = new GestureArena(inner, [innerPan]); const stream = pointer(inner);
  stream.down(0, 0, 0); stream.move(20, 0, 20); stream.up(30, 0, 40);

  expect(innerPan.state).toBe('ended');
  expect(began).toEqual([]);
  innerArena.dispose(); first.dispose(); second.dispose();
});

/**
 * A pointer as a browser delivers it: once an element has asked for capture, every later event of
 * the pointer is dispatched at that element, and when several ask, the last one gets it. (The
 * capture that installPointerEvents provides records the request but does not move the events.)
 */
function capturingPointer(pressed: Element) {
  let captor = pressed; const asked: Element[] = [];
  const capture = Element.prototype.setPointerCapture;
  const spy = vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(function (this: Element, id: number) { captor = this; asked.push(this); capture.call(this, id); });
  const send = (kind: 'down' | 'move' | 'up', x: number, y: number, t: number) => {
    const event = new PointerEvent(`pointer${kind}`, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', clientX: x, clientY: y, button: 0, buttons: kind === 'up' ? 0 : 1, isPrimary: true });
    Object.defineProperty(event, 'timeStamp', { value: t });
    (kind === 'down' ? pressed : captor).dispatchEvent(event);
  };
  return { asked, send, restore: () => spy.mockRestore() };
}

test('an ancestor arena does not take pointer capture away from the element that was pressed', () => {
  const outer = document.createElement('div'); const inner = document.createElement('div'); outer.append(inner); document.body.append(outer);
  const outerPan = panRecognizer(); const innerPan = panRecognizer(); const events: string[] = [];
  outerPan.subscribe((event) => events.push(`outer:${event.phase}`)); innerPan.subscribe((event) => events.push(`inner:${event.phase}`));
  const outerArena = new GestureArena(outer, [outerPan]); const innerArena = new GestureArena(inner, [innerPan]);
  const stream = capturingPointer(inner);
  stream.send('down', 0, 0, 0); stream.send('move', 20, 0, 16); stream.send('move', 40, 0, 32); stream.send('up', 40, 0, 48);
  stream.restore();

  // Regression: both arenas asked for capture, the ancestor last, so in a browser it received every
  // later event and the pressed element's arena none: the outer pan ran and the inner never began.
  expect(stream.asked).toEqual([inner]);
  expect(events).toEqual(['inner:began', 'inner:changed', 'inner:changed', 'inner:ended']);
  innerArena.dispose(); outerArena.dispose();
});

test('nested pans on different axes each get the drag along their own axis', () => {
  const outer = document.createElement('div'); const inner = document.createElement('div'); outer.append(inner); document.body.append(outer);
  const vertical = panRecognizer({ axis: 'y' }); const horizontal = panRecognizer({ axis: 'x' }); const events: string[] = [];
  vertical.subscribe((event) => events.push(`outer:${event.phase}`)); horizontal.subscribe((event) => events.push(`inner:${event.phase}`));
  const outerArena = new GestureArena(outer, [vertical]); const innerArena = new GestureArena(inner, [horizontal]);

  let stream = capturingPointer(inner);
  stream.send('down', 0, 0, 0); stream.send('move', 20, 2, 16); stream.send('up', 40, 3, 32); stream.restore();
  expect(events).toEqual(['inner:began', 'inner:changed', 'inner:ended']);

  // The inner pan yields a vertical drag, and the outer one still hears the pointer to take it.
  events.length = 0; stream = capturingPointer(inner);
  stream.send('down', 0, 0, 100); stream.send('move', 2, 20, 116); stream.send('up', 3, 40, 132); stream.restore();
  expect(events).toEqual(['outer:began', 'outer:changed', 'outer:ended']);
  innerArena.dispose(); outerArena.dispose();
});

test.each(['mouse', 'touch', 'pen'] as const)('pan and swipe in one arena settle the same way for a %s pointer', (type) => {
  const element = document.createElement('div'); document.body.append(element);
  const pan = panRecognizer(); const swipe = swipeRecognizer(); const events: string[] = [];
  pan.subscribe((event) => events.push(`pan:${event.phase}`)); swipe.subscribe((event) => events.push(`swipe:${event.phase}`));
  const arena = new GestureArena(element, [pan, swipe]); const stream = pointer(element, { type });
  stream.down(0, 0, 0); stream.move(20, 0, 10); stream.move(60, 0, 20); stream.up(80, 0, 30);

  // Regression: a mouse got the pan (it claimed at 3px) and touch got only the swipe (it claimed at 10px with priority).
  expect(events).toEqual(['pan:began', 'pan:changed', 'pan:changed', 'pan:ended']);
  expect(swipe.state).toBe('cancelled');
  arena.dispose();
});

test.each(['mouse', 'touch', 'pen'] as const)('a swipe is decided at release for a %s pointer', (type) => {
  const element = document.createElement('div'); document.body.append(element);
  const swipe = swipeRecognizer(); const horizontal = swipeRecognizer({ axis: 'x' }); const vertical = swipeRecognizer({ axis: 'y' });
  const seen: string[] = []; const claims: string[] = [];
  swipe.subscribe((event) => seen.push(`any:${event.phase}`)); horizontal.subscribe((event) => seen.push(`x:${event.phase}`)); vertical.subscribe((event) => seen.push(`y:${event.phase}`));
  element.addEventListener('dhaakon-motion:arena', (event) => claims.push((event as CustomEvent).detail.kind));
  // Each in an arena of its own, so that one being recognized does not cancel the others.
  const arenas = [swipe, horizontal, vertical].map((recognizer) => new GestureArena(element, [recognizer]));
  const stream = pointer(element, { type });

  // A fast flick to the right.
  stream.down(0, 0, 0); stream.move(20, 2, 10); stream.move(60, 4, 20); stream.up(80, 5, 30);
  expect(seen).toEqual(['any:ended', 'x:ended']);

  // The same path, slowly, is not a swipe.
  seen.length = 0;
  stream.down(0, 0, 1000); stream.move(20, 2, 1300); stream.move(60, 4, 1600); stream.up(80, 5, 1900);
  expect(seen).toEqual([]);
  expect(claims).toEqual([]);
  arenas.forEach((arena) => arena.dispose());
});

test('a swipe in its own arena reports alongside a pan on the same element', () => {
  const element = document.createElement('div'); document.body.append(element);
  const pan = panRecognizer({ axis: 'x' }); const swipe = swipeRecognizer({ axis: 'x' }); const events: string[] = [];
  pan.subscribe((event) => events.push(`pan:${event.phase}`)); swipe.subscribe((event) => events.push(`swipe:${event.phase}`));
  const panArena = new GestureArena(element, [pan]); const swipeArena = new GestureArena(element, [swipe]);
  // Both work along x, so the element still scrolls vertically.
  expect(element.style.touchAction).toBe('pan-y');
  const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(20, 0, 10); stream.move(60, 0, 20); stream.up(80, 0, 30);

  expect(events.filter((event) => event.startsWith('pan:'))).toEqual(['pan:began', 'pan:changed', 'pan:changed', 'pan:ended']);
  expect(events.filter((event) => event.startsWith('swipe:'))).toEqual(['swipe:ended']);
  panArena.dispose(); swipeArena.dispose();
  expect(element.style.touchAction).toBe('');
});

// ---- wheel --------------------------------------------------------------------

test('the wheel recognizer listens passively unless asked not to', () => {
  /** Whether a subscriber that calls preventDefault() during the wheel event actually stops it. */
  const prevents = (recognizer: Recognizer<'wheel'>) => {
    const element = document.createElement('div'); document.body.append(element);
    recognizer.subscribe((event) => { if (event.phase === 'began') event.preventDefault(); });
    const arena = new GestureArena(element, [recognizer]);
    const event = new WheelEvent('wheel', { deltaY: 20, cancelable: true });
    element.dispatchEvent(event); arena.dispose();
    return event.defaultPrevented;
  };
  vi.useFakeTimers();
  // Regression: the listener was always { passive: false }, which keeps wheel scrolling on the main thread.
  expect(prevents(wheelRecognizer())).toBe(false);
  expect(prevents(wheelRecognizer({ passive: false }))).toBe(true);
});

// ---- sharing the pointer with the page ------------------------------------------

/** A mouse click as a browser sends it after a press and release, or with `detail` 0 the one made by the keyboard or `click()`. */
function click(target: Element, t: number, detail = 1) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, detail });
  Object.defineProperty(event, 'timeStamp', { value: t });
  target.dispatchEvent(event);
  return event;
}

test.each([
  ['hover', () => [hoverRecognizer()]], ['press', () => [pressRecognizer()]], ['tap', () => [tapRecognizer()]], ['long press', () => [longPressRecognizer()]],
  ['pan', () => [panRecognizer()]], ['swipe', () => [swipeRecognizer()]], ['pinch', () => [pinchRecognizer()]], ['rotate', () => [rotateRecognizer()]],
] as Array<[string, () => Recognizer[]]>)('a press that comes to nothing in an arena with a %s leaves the click to what was pressed', (_name, recognizers) => {
  const element = document.createElement('div'); const button = document.createElement('button'); element.append(button); document.body.append(element);
  const arena = new GestureArena(element, recognizers()); const stream = capturingPointer(button);
  stream.send('down', 0, 0, 0); stream.send('move', 1, 0, 10); stream.send('up', 1, 0, 20); stream.restore();
  // Regression: every press was captured at once. A browser sends a captured pointer's click to the
  // element that has it, so no button, link or label inside anything with a gesture could be clicked.
  expect(stream.asked).toEqual([]);
  expect(click(button, 21).defaultPrevented).toBe(false);
  arena.dispose();
});

test('a pan captures its own pointer, once it has begun', () => {
  const element = document.createElement('div'); document.body.append(element); const asked: number[] = [];
  const spy = vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation((id) => { asked.push(id); });
  const arena = new GestureArena(element, [panRecognizer()]); const first = pointer(element, { id: 1 }); const second = pointer(element, { id: 2 });
  first.down(0, 0, 0); second.down(90, 0, 5); first.move(5, 0, 10);
  expect(asked).toEqual([]);
  first.move(20, 0, 20); first.move(30, 0, 30);
  expect(asked).toEqual([1]);
  spy.mockRestore(); arena.dispose();
});

test('the click that ends a drag does nothing by itself, and the next one works', () => {
  vi.useFakeTimers();
  const link = document.createElement('a'); link.href = '#there'; document.body.append(link); const clicks: string[] = [];
  link.addEventListener('click', (event) => clicks.push(event.defaultPrevented ? 'ignored' : 'followed'));
  const arena = new GestureArena(link, [panRecognizer()]); const stream = pointer(link, { type: 'mouse' });
  stream.down(0, 0, 0); stream.up(0, 0, 10); click(link, 10);
  expect(clicks).toEqual(['followed']);
  // Regression: a link that had been dragged was followed.
  stream.down(0, 0, 1000); stream.move(40, 0, 1010); stream.up(40, 0, 1020); click(link, 1020);
  expect(clicks).toEqual(['followed', 'ignored']);
  // The keyboard's click is not the drag's, and neither is that of the next press.
  click(link, 1030, 0); stream.down(0, 0, 1040); stream.up(0, 0, 1050); click(link, 1050);
  expect(clicks).toEqual(['followed', 'ignored', 'followed', 'followed']);
  // A drag that no click comes from leaves nothing behind.
  stream.down(0, 0, 2000); stream.move(40, 0, 2010); stream.up(40, 0, 2020); vi.advanceTimersByTime(1000); click(link, 3020);
  expect(clicks.at(-1)).toBe('followed');
  arena.dispose();
});

test('the click that ends a drag is ignored in a closed shadow root too', () => {
  const host = document.createElement('div'); document.body.append(host); const link = document.createElement('a'); link.href = '#there'; host.attachShadow({ mode: 'closed' }).append(link);
  const arena = new GestureArena(link, [panRecognizer()]); const stream = pointer(link, { type: 'mouse' });
  stream.down(0, 0, 0); stream.up(0, 0, 10); expect(click(link, 10).defaultPrevented).toBe(false);
  // Outside the root an event comes from its host, and the path leaves out what is inside.
  stream.down(0, 0, 1000); stream.move(40, 0, 1010); stream.up(40, 0, 1020); expect(click(link, 1020).defaultPrevented).toBe(true);
  arena.dispose();
});

test.each(['the page', 'an open shadow root', 'a closed shadow root'])('the browser does not start its own drag and drop under a gesture that reads movement, in %s', (where) => {
  const element = document.createElement('div'); element.innerHTML = 'Some text <img alt=""> <span draggable="true"><b>A file</b></span>';
  const host = document.createElement('a'); host.href = '#around'; const around = document.createElement('div'); host.append(around); document.body.append(host);
  (where === 'the page' ? around : around.attachShadow({ mode: where === 'an open shadow root' ? 'open' : 'closed' })).append(element);
  const drags = (target: Node) => { const event = new Event('dragstart', { bubbles: true, cancelable: true, composed: true }); target.dispatchEvent(event); return !event.defaultPrevented; };
  const image = element.querySelector('img')!; const file = element.querySelector('b')!; const text = element.firstChild!;
  const stream = pointer(element, { type: 'mouse' });
  for (const recognizer of [panRecognizer(), swipeRecognizer(), pinchRecognizer()]) {
    const arena = new GestureArena(element, [recognizer]);
    expect([image, text, file, host].map(drags)).toEqual([true, true, true, true]);
    stream.down(0, 0, 0);
    // Regression: pressing on an image or a link and moving started a native drag, which cancelled the pointer after a few pixels.
    expect([image, text, host].map(drags)).toEqual([false, false, false]);
    // Something the page itself made draggable was meant to be dragged that way.
    expect(drags(file)).toBe(true);
    stream.up(0, 0, 10);
    expect([image, text, file, host].map(drags)).toEqual([true, true, true, true]);
    arena.dispose();
  }
  // A tap has no use for the movement.
  const arena = new GestureArena(element, [tapRecognizer()]); stream.down(0, 0, 20);
  expect(drags(image)).toBe(true);
  arena.dispose();
});

test('two arenas that need the movement keep native drags away until the last of them is let go of', () => {
  const first = document.createElement('div'); const second = document.createElement('div'); document.body.append(first, second);
  const arenas = [first, second].map((element) => new GestureArena(element, [panRecognizer()]));
  const drags = () => { const event = new Event('dragstart', { bubbles: true, cancelable: true }); first.dispatchEvent(event); return !event.defaultPrevented; };
  const a = pointer(first, { id: 1 }); const b = pointer(second, { id: 2 });
  a.down(0, 0, 0); b.down(0, 0, 0); a.up(0, 0, 10); expect(drags()).toBe(false);
  // Disposing counts as letting go.
  arenas[1].dispose(); expect(drags()).toBe(true);
  arenas[0].dispose();
});

// ---- a tap ----------------------------------------------------------------------

test('a drag is not a tap in any arena on the element or inside it', () => {
  const outer = document.createElement('div'); const element = document.createElement('div'); const inner = document.createElement('div'); outer.append(element); element.append(inner); document.body.append(outer); const events: string[] = [];
  const listen = (name: string, target: Element, recognizer: Recognizer) => { recognizer.subscribe((event) => { if (event.phase !== 'changed') events.push(`${name}:${event.phase}`); }); return new GestureArena(target, [recognizer]); };
  // Each in an arena of its own, as `onTap`, `onLongPress` and `drag` are. The pan propagates, so what is outside it is not its business.
  const arenas = [listen('inner tap', inner, tapRecognizer()), listen('inner press', inner, pressRecognizer()), listen('tap', element, tapRecognizer()), listen('pan', element, panRecognizer({ propagate: true })), listen('outer tap', outer, tapRecognizer())];
  const stream = pointer(inner, { type: 'mouse' });
  stream.down(0, 0, 0); stream.up(0, 0, 10);
  expect(events).toEqual(['inner press:began', 'inner tap:ended', 'inner press:ended', 'tap:ended', 'outer tap:ended']);
  events.length = 0;
  // Regression: 7px are a pan for a mouse and still within the reach of a tap, so both were reported.
  stream.down(0, 0, 1000); stream.move(7, 0, 1010); stream.up(7, 0, 1020);
  expect(events).toEqual(['inner press:began', 'pan:began', 'inner press:ended', 'pan:ended', 'outer tap:ended']);
  arenas.forEach((arena) => arena.dispose());
});

test('a long press is called off by a drag in another arena', () => {
  vi.useFakeTimers();
  const element = document.createElement('div'); document.body.append(element); const events: string[] = [];
  const longPress = longPressRecognizer({ duration: 400 }); longPress.subscribe((event) => events.push(event.phase));
  const arenas = [new GestureArena(element, [longPress]), new GestureArena(element, [panRecognizer()])]; const stream = pointer(element, { type: 'mouse' });
  stream.down(0, 0, 0); stream.move(7, 0, 10); vi.advanceTimersByTime(1000);
  expect(events).toEqual([]);
  stream.up(7, 0, 1010); arenas.forEach((arena) => arena.dispose());
});

test('two fingers are no tap and no long press', () => {
  vi.useFakeTimers();
  const element = document.createElement('div'); document.body.append(element); const events: string[] = [];
  const arenas = [tapRecognizer(), longPressRecognizer({ duration: 400 })].map((recognizer) => { recognizer.subscribe((event: GestureEvent) => events.push(`${event.kind}:${event.phase}`)); return new GestureArena(element, [recognizer]); });
  const a = pointer(element, { id: 1 }); const b = pointer(element, { id: 2 });
  // Regression: each finger that lifted was a tap.
  a.down(0, 0, 0); b.down(50, 0, 10); a.up(0, 0, 50); b.up(50, 0, 60);
  expect(events).toEqual([]);
  a.down(0, 0, 1000); b.down(50, 0, 1010); vi.advanceTimersByTime(600); a.up(0, 0, 1600); b.up(50, 0, 1610);
  expect(events).toEqual([]);
  // One finger after that is a tap again.
  a.down(0, 0, 3000); a.up(0, 0, 3010);
  expect(events).toEqual(['tap:ended']);
  arenas.forEach((arena) => arena.dispose());
});

test('a click that no pointer made is a tap, at the centre of the element', () => {
  const element = document.createElement('div'); const button = document.createElement('button'); element.append(button); document.body.append(element);
  element.getBoundingClientRect = () => ({ left: 100, top: 40, width: 60, height: 20 }) as DOMRect;
  const tap = tapRecognizer(); const events: GestureEvent<'tap'>[] = []; tap.subscribe((event) => events.push(event)); const arena = new GestureArena(element, [tap]); const stream = pointer(button, { type: 'mouse' });
  // Regression: Enter and Space on a button, and a screen reader's activation, were no tap.
  const native = click(button, 5000, 0);
  expect(events.map(({ phase, pointers, point, count }) => ({ phase, pointers, point, count }))).toEqual([{ phase: 'ended', pointers: 0, point: { x: 130, y: 50 }, count: 1 }]);
  expect(events[0].native).toBe(native);
  // The click after a pointer's tap is the same tap, and so is the second one that a label makes on its field.
  events.length = 0; stream.down(110, 50, 6000); stream.up(110, 50, 6010); click(button, 6010); click(button, 6011, 0);
  expect(events.map((event) => event.pointers)).toEqual([1]);
  arena.dispose(); click(button, 9000, 0);
  expect(events).toHaveLength(1);
});

// ---- several fingers ------------------------------------------------------------
// (The release is a sample like any other, so a gesture ends with a `changed` where it stands and then `ended`.)

test('a pan belongs to the finger that made it: another one neither moves it nor ends it', () => {
  const element = document.createElement('div'); document.body.append(element); const events: Array<[string, number, number]> = [];
  const pan = panRecognizer(); pan.subscribe((event) => events.push([event.phase, event.offset.x, event.delta.x]));
  const arena = new GestureArena(element, [pan]); const first = pointer(element, { id: 1 }); const second = pointer(element, { id: 2 });
  first.down(0, 0, 0); first.move(20, 0, 10); second.down(300, 0, 15); second.move(280, 0, 20); second.move(200, 0, 25);
  // Regression: the second finger's position was taken for the pan's, 280px away.
  expect(events).toEqual([['began', 20, 20]]);
  // Regression: this ended the pan. The first finger then went on changing it and ended it again.
  second.up(200, 0, 30); first.move(60, 0, 40); first.move(90, 0, 50); first.up(90, 0, 60);
  expect(events).toEqual([['began', 20, 20], ['changed', 60, 40], ['changed', 90, 30], ['changed', 90, 0], ['ended', 90, 0]]);
  arena.dispose();
});

test('a pan that has ended stays ended while another finger is still down, and the next press starts a new one', () => {
  const element = document.createElement('div'); document.body.append(element); const events: Array<[string, number]> = [];
  const pan = panRecognizer(); pan.subscribe((event) => events.push([event.phase, event.offset.x]));
  const arena = new GestureArena(element, [pan]); const first = pointer(element, { id: 1 }); const second = pointer(element, { id: 2 });
  first.down(0, 0, 0); first.move(20, 0, 10); second.down(300, 0, 15); first.up(20, 0, 20);
  second.move(340, 0, 30); second.move(400, 0, 40);
  expect(events).toEqual([['began', 20], ['changed', 20], ['ended', 20]]);
  first.down(0, 0, 50); first.move(30, 0, 60); second.up(400, 0, 65); first.up(30, 0, 70);
  expect(events.slice(3)).toEqual([['began', 30], ['changed', 30], ['ended', 30]]);
  arena.dispose();
});

test.each([['that came first', 1, 2], ['that came second', 2, 1]])('a finger resting on the element %s does not keep the other from panning', (_name, resting, moving) => {
  const element = document.createElement('div'); document.body.append(element); const events: Array<[string, number, number]> = [];
  const pan = panRecognizer(); pan.subscribe((event) => events.push([event.phase, event.offset.x, event.origin.x]));
  const arena = new GestureArena(element, [pan]); const streams = { 1: pointer(element, { id: 1 }), 2: pointer(element, { id: 2 }) } as Record<number, ReturnType<typeof pointer>>; const at = { 1: 0, 2: 200 } as Record<number, number>;
  streams[1].down(at[1], 0, 0); streams[2].down(at[2], 0, 5);
  // Both tremble before one of them goes anywhere. What counts is how far each has come from where it went down.
  streams[resting].move(at[resting] + 1, 0, 10); streams[moving].move(at[moving] + 6, 0, 15); streams[resting].move(at[resting], 0, 20); streams[moving].move(at[moving] + 12, 0, 25);
  expect(events).toEqual([['began', 12, at[moving]]]);
  streams[resting].up(at[resting], 0, 30); streams[moving].up(at[moving] + 20, 0, 35);
  expect(events.slice(1)).toEqual([['changed', 20, at[moving]], ['ended', 20, at[moving]]]);
  arena.dispose();
});

test('a finger that stays when the other lifts can still pan, if neither has yet', () => {
  const element = document.createElement('div'); document.body.append(element); const events: Array<[string, number]> = [];
  const pan = panRecognizer(); pan.subscribe((event) => events.push([event.phase, event.offset.x]));
  const arena = new GestureArena(element, [pan]); const first = pointer(element, { id: 1 }); const second = pointer(element, { id: 2 });
  first.down(0, 0, 0); second.down(200, 0, 5); first.up(0, 0, 10); second.move(230, 0, 20); second.up(230, 0, 30);
  expect(events).toEqual([['began', 30], ['changed', 30], ['ended', 30]]);
  arena.dispose();
});

test('a press ends with the finger that made it', () => {
  const element = document.createElement('div'); document.body.append(element); const events: string[] = [];
  const press = pressRecognizer(); press.subscribe((event) => events.push(event.phase));
  const arena = new GestureArena(element, [press]); const first = pointer(element, { id: 1 }); const second = pointer(element, { id: 2 });
  first.down(0, 0, 0); second.down(50, 0, 10); second.up(50, 0, 20);
  expect(events).toEqual(['began']);
  first.up(0, 0, 30);
  expect(events).toEqual(['began', 'changed', 'ended']);
  arena.dispose();
});

test('a cancelled finger takes only its own gesture with it', () => {
  const element = document.createElement('div'); document.body.append(element); const events: string[] = [];
  const pan = panRecognizer(); pan.subscribe((event) => events.push(event.phase));
  const arena = new GestureArena(element, [pan]); const first = pointer(element, { id: 1 }); const second = pointer(element, { id: 2 });
  first.down(0, 0, 0); first.move(20, 0, 10); second.down(300, 0, 15); second.cancel();
  first.move(30, 0, 30); first.cancel(); first.move(50, 0, 40);
  expect(events).toEqual(['began', 'changed', 'cancelled']);
  arena.dispose();
});

test('a pinch reports how its centre moves, not how one finger does', () => {
  const element = document.createElement('div'); document.body.append(element); const events: GestureEvent<'pinch'>[] = [];
  const pinch = pinchRecognizer(); pinch.subscribe((event) => events.push(event));
  const arena = new GestureArena(element, [pinch]); const a = pointer(element, { id: 1 }); const b = pointer(element, { id: 2 });
  a.down(100, 0, 0); b.down(200, 0, 0);
  // The fingers part evenly, and then both move 30px down.
  a.move(90, 0, 10); b.move(210, 0, 10); a.move(80, 0, 20); b.move(220, 0, 20);
  a.move(80, 30, 30); b.move(220, 30, 30); a.up(80, 30, 40); b.up(220, 30, 40);

  expect(events.map((event) => event.phase)).toEqual(['began', ...Array(6).fill('changed'), 'ended']);
  // Regression: `delta` was measured from the finger that had moved last, so it swung by half the span every time.
  expect(events.every((event) => Math.abs(event.delta.x) <= 5)).toBe(true);
  expect(events.reduce((sum, event) => sum + event.delta.x, 0)).toBeCloseTo(0, 9);
  expect(events.reduce((sum, event) => sum + event.delta.y, 0)).toBeCloseTo(30, 9);
  // Regression: the end was reported at one of the fingers.
  const ended = events.at(-1)!;
  expect([ended.point, ended.center, ended.offset, ended.scale]).toEqual([{ x: 150, y: 30 }, { x: 150, y: 30 }, { x: 0, y: 30 }, events.at(-2)!.scale]);
  arena.dispose();
});

test('putting a lifted finger back begins another pinch', () => {
  const element = document.createElement('div'); document.body.append(element); const events: Array<[string, number]> = [];
  const pinch = pinchRecognizer(); pinch.subscribe((event) => events.push([event.phase, Number(event.scale!.toFixed(2))]));
  const arena = new GestureArena(element, [pinch]); const a = pointer(element, { id: 1 }); const b = pointer(element, { id: 2 });
  a.down(0, 0, 0); b.down(100, 0, 0); b.move(150, 0, 10); b.up(150, 0, 20); a.move(10, 0, 25);
  expect(events).toEqual([['began', 1.5], ['changed', 1.5], ['ended', 1.5]]);
  // Regression: the second pinch went on with `changed`, without having begun.
  b.down(110, 0, 30); b.move(130, 0, 40); b.move(160, 0, 50); a.up(10, 0, 60); b.up(160, 0, 70);
  expect(events.slice(3)).toEqual([['began', 1.2], ['changed', 1.5], ['changed', 1.5], ['ended', 1.5]]);
  arena.dispose();
});

test('a pinch that is cancelled says what it had come to', () => {
  const element = document.createElement('div'); document.body.append(element); const events: Array<[string, number | undefined]> = [];
  const pinch = pinchRecognizer(); pinch.subscribe((event) => events.push([event.phase, event.scale]));
  const arena = new GestureArena(element, [pinch]); const a = pointer(element, { id: 1 }); const b = pointer(element, { id: 2 });
  a.down(0, 0, 0); b.down(100, 0, 0); b.move(150, 0, 10); b.cancel(); a.up(0, 0, 20);
  expect(events).toEqual([['began', 1.5], ['cancelled', 1.5]]);
  arena.dispose();
});

test('a rotation starts at nothing and adds up past the half turn, whatever way the fingers lie', () => {
  const element = document.createElement('div'); document.body.append(element); const turned: number[] = []; const phases: string[] = [];
  const rotate = rotateRecognizer(); rotate.subscribe((event) => { phases.push(event.phase); turned.push(event.rotation!); });
  const arena = new GestureArena(element, [rotate]); const a = pointer(element, { id: 1 }); const b = pointer(element, { id: 2 });
  // One finger turns around the other, starting just short of the angle where atan2 goes from 180 to -180.
  const at = (degrees: number) => [200 + 100 * Math.cos(degrees * Math.PI / 180), 200 + 100 * Math.sin(degrees * Math.PI / 180)] as const;
  a.down(200, 200, 0); b.down(...at(179), 0);
  for (let turn = 2; turn <= 540; turn += 2) b.move(...at(179 + turn), turn);
  b.up(...at(179 + 540), 541); a.up(200, 200, 541);
  // Regression: the first event said -354 degrees, and every pass of the half turn was another jump of 360.
  expect(phases[0]).toBe('began'); expect(turned[0]).toBeCloseTo(6, 6);
  expect(turned.slice(1, -2).every((value, index) => Math.abs(value - turned[index] - 2) < 1e-6)).toBe(true);
  expect(turned.at(-1)).toBeCloseTo(540, 6);
  arena.dispose();
});
