import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MotionValue } from '@dhaakon/motion';
import {
  GestureArena, drag, longPressRecognizer, panRecognizer, pinchRecognizer, pressRecognizer, transformGesture, type Recognizer,
} from '@dhaakon/motion/gesture';
import { installFrameDriver, installPointerEvents, pointer } from '@dhaakon/motion/testing';

// A pointer moves one thing at a time: who gets it when elements with gestures are inside one another,
// when several fingers are down, and when a handler puts an end to it all.

const undo: Array<() => void> = [];
let frame = () => {};
beforeEach(() => { undo.push(installPointerEvents()); const { driver, restore } = installFrameDriver(); undo.push(restore); frame = () => driver.advance(16); });
afterEach(() => { undo.splice(0).reverse().forEach((run) => run()); vi.useRealTimers(); document.body.innerHTML = ''; });

const box = (parent: Node = document.body) => parent.appendChild(document.createElement('div'));
/** A value that a drag along x moves at once. */
const draggable = (element: Element, options: Parameters<typeof drag>[2] = {}) => {
  const x = new MotionValue<number>(0); const controls = drag(x, element, { axis: 'x', momentum: false, immediate: true, ...options });
  undo.push(() => controls.dispose()); return x;
};
const zoomable = (element: Element) => {
  const values = { x: new MotionValue<number>(0), y: new MotionValue<number>(0), scale: new MotionValue<number>(1) };
  const binding = transformGesture(element, { ...values, scaleBounds: [.1, 10] }); undo.push(() => binding.dispose()); return values;
};
const arena = (element: Element, ...recognizers: Recognizer[]) => { const made = new GestureArena(element, recognizers); undo.push(() => made.dispose()); return made; };
/** What a recognizer reports, as `name:phase` or, for a pan, with how far it says it has gone. */
const listen = (seen: string[], name: string, recognizer: Recognizer) => { recognizer.subscribe((event) => { seen.push(`${name}:${event.phase}${recognizer.kind === 'pan' ? ` ${event.offset.x}` : ''}`); }); return recognizer; };

describe('of two draggable elements, one inside the other', () => {
  test('a finger moves only the inner one, also when another finger lands on the outer one', () => {
    const outer = box(); const inner = box(outer); const [canvas, card] = [draggable(outer), draggable(inner)];
    const a = pointer(inner, { id: 1 }); const b = pointer(outer, { id: 2 });
    a.down(0, 0, 0); a.move(20, 0, 10); expect([canvas.get(), card.get()]).toEqual([0, 20]);
    b.down(300, 0, 20); a.move(50, 0, 30);
    // Regression: the outer drag began with the first finger, all the way from where that had gone down.
    expect([canvas.get(), card.get()]).toEqual([0, 50]);
    b.move(270, 0, 40); expect([canvas.get(), card.get()]).toEqual([-30, 50]);
    a.up(50, 0, 50); b.up(270, 0, 60);
  });

  test('the outer one goes on with its finger while another drags the inner one', () => {
    const outer = box(); const inner = box(outer); const [canvas, card] = [draggable(outer), draggable(inner)];
    const a = pointer(outer, { id: 1 }); const b = pointer(inner, { id: 2 });
    a.down(0, 0, 0); a.move(40, 0, 10); b.down(100, 0, 20); b.move(130, 0, 30); frame(); frame();
    // Regression: the inner drag cancelled the outer one, which sprang back to where it had begun.
    expect([canvas.get(), card.get()]).toEqual([40, 30]);
    a.move(60, 0, 40); expect([canvas.get(), card.get()]).toEqual([60, 30]);
  });

  test('a finger that drags the outer one does not start the inner one when another finger lands there', () => {
    const outer = box(); const inner = box(outer); const [canvas, card] = [draggable(outer, { threshold: 5 }), draggable(inner, { threshold: 60 })];
    const a = pointer(inner, { id: 1 }); const b = pointer(inner, { id: 2 });
    a.down(0, 0, 0); a.move(40, 0, 10); b.down(100, 0, 20); a.move(90, 0, 30);
    expect([canvas.get(), card.get()]).toEqual([90, 0]);
  });

  test.each(['open', 'closed'] as const)('it makes no difference that the inner one is in a shadow root (%s)', (mode) => {
    const outer = box(); const inner = box(outer.attachShadow({ mode })); const [canvas, card] = [draggable(outer), draggable(inner)];
    const a = pointer(inner); a.down(0, 0, 0); a.move(30, 0, 10);
    expect([canvas.get(), card.get()]).toEqual([0, 30]);
  });

  test('nor that the outer one is around the slot it is shown in', () => {
    const host = box(); const root = host.attachShadow({ mode: 'open' }); const outer = box(root); outer.append(document.createElement('slot'));
    const inner = box(host); const [canvas, card] = [draggable(outer), draggable(inner)];
    const a = pointer(inner); a.down(0, 0, 0); a.move(30, 0, 10);
    expect([canvas.get(), card.get()]).toEqual([0, 30]);
  });

  test('both move if the inner one propagates', () => {
    const outer = box(); const inner = box(outer); const [canvas, card] = [draggable(outer), draggable(inner, { propagate: true })];
    const a = pointer(inner, { id: 1 }); const b = pointer(inner, { id: 2 });
    a.down(0, 0, 0); a.move(20, 0, 10); a.move(30, 0, 20); expect([canvas.get(), card.get()]).toEqual([30, 30]);
    b.down(100, 0, 30); a.move(40, 0, 40); expect([canvas.get(), card.get()]).toEqual([40, 40]);
  });

  test('a recognizer that is settled on with the press keeps the outer one out', () => {
    const outer = box(); const inner = box(outer); const canvas = draggable(outer); const seen: string[] = [];
    const pan = listen(seen, 'card', panRecognizer()); const made = arena(inner, pan); inner.addEventListener('pointerdown', () => made.settle(pan));
    const a = pointer(inner); a.down(0, 0, 0); a.move(30, 0, 10); a.up(30, 0, 20);
    expect(seen).toEqual(['card:began 30', 'card:changed 30', 'card:ended 30']); expect(canvas.get()).toBe(0);
  });
});

describe('two fingers', () => {
  test('zoom a picture without moving the strip around it or the card on it', () => {
    const strip = box(); const picture = box(strip); const card = box(picture);
    const [stripX, zoom, cardX] = [draggable(strip), zoomable(picture), draggable(card)];
    const a = pointer(card, { id: 1 }); const b = pointer(picture, { id: 2 });
    a.down(100, 0, 0); b.down(200, 0, 10);
    for (let step = 1; step <= 5; step += 1) { a.move(100 - step * 10, 0, 10 + step * 10); b.move(200 + step * 10, 0, 10 + step * 10); }
    expect(zoom.scale.get()).toBeCloseTo(2, 6); expect([stripX.get(), cardX.get()]).toEqual([0, 0]);
    // Nor with the finger that is left when the other lifts.
    b.up(250, 0, 70); a.move(0, 0, 80); expect([stripX.get(), cardX.get()]).toEqual([0, 0]);
  });

  test('do not zoom when one of them is already dragging something inside', () => {
    const map = box(); const card = box(map); const [zoom, cardX] = [zoomable(map), draggable(card)];
    const a = pointer(card, { id: 1 }); const b = pointer(map, { id: 2 });
    a.down(100, 0, 0); a.move(130, 0, 10); b.down(300, 0, 20); b.move(400, 0, 30); a.move(140, 0, 40);
    expect([cardX.get(), zoom.scale.get(), zoom.x.get()]).toEqual([40, 1, 0]);
  });

  test('that are recognized as a pinch take an element from a drag inside that has not begun', () => {
    const map = box(); const card = box(map); const seen: string[] = []; const cardX = draggable(card);
    arena(map, listen(seen, 'map', pinchRecognizer()));
    const a = pointer(card, { id: 1 }); const b = pointer(card, { id: 2 });
    a.down(100, 0, 0); b.down(200, 0, 0); a.move(96, 0, 10); b.move(204, 0, 10); a.move(60, 0, 20); b.move(240, 0, 20);
    // Regression: the card was dragged from its tenth pixel on, and that cancelled the pinch.
    expect(seen).toEqual(['map:began', 'map:changed', 'map:changed']); expect(cardX.get()).toBe(0);
  });

  test('take over from the one that pans the same map, from where it has got to', () => {
    const map = box(); const zoom = zoomable(map); const controls = drag({ x: zoom.x, y: zoom.y }, map, { momentum: false }); undo.push(() => controls.dispose());
    const [a, b, c] = [1, 2, 3].map((id) => pointer(map, { id }));
    a.down(100, 0, 0); a.move(140, 0, 10); frame(); expect(zoom.x.get()).toBe(40);
    // The point between the fingers is 150 into the content.
    b.down(240, 0, 20); expect(controls.isDragging.get()).toBe(false); expect(zoom.x.get()).toBe(40);
    for (let step = 1; step <= 4; step += 1) {
      a.move(140 - step * 10, 0, 20 + step * 10); b.move(240 + step * 10, 0, 20 + step * 10); frame();
      // Regression: the drag went on writing the same values, and what was between the fingers ran away.
      expect(zoom.x.get() + 150 * zoom.scale.get()).toBeCloseTo(190, 6);
    }
    // A third finger does not start the drag again.
    c.down(0, 0, 70); c.move(50, 0, 80); frame(); expect(zoom.x.get() + 150 * zoom.scale.get()).toBeCloseTo(190, 6);
    // The next touch does.
    a.up(100, 0, 90); b.up(280, 0, 90); c.up(50, 0, 90); const from = zoom.x.get();
    a.down(0, 0, 200); a.move(20, 0, 210); frame(); expect(zoom.x.get()).toBe(from + 20);
  });
});

test('a pan with a finger that was part of an earlier gesture starts from where that left it', () => {
  const element = box(); const seen: string[] = []; arena(element, listen(seen, 'pan', panRecognizer()), listen(seen, 'pinch', pinchRecognizer()));
  const [a, b, c] = [1, 2, 3].map((id) => pointer(element, { id }));
  a.down(0, 0, 0); b.down(100, 0, 0); b.move(106, 0, 10); b.move(200, 0, 20); a.up(0, 0, 30);
  expect(seen).toEqual(['pinch:began', 'pinch:changed', 'pinch:changed', 'pinch:ended']); seen.length = 0;
  c.down(200, 300, 40); b.move(204, 0, 50); expect(seen).toEqual([]);
  // Regression: it was measured from where the finger had gone down for the pinch, so it began at 104.
  b.move(212, 0, 60); expect(seen[0]).toBe('pan:began 12');
});

describe('a handler of the first event', () => {
  test('can call the gesture off', () => {
    const element = box(); const seen: string[] = []; const pan = listen(seen, 'pan', panRecognizer()); const made = arena(element, pan);
    let refuse = true; pan.subscribe((event) => { if (event.phase === 'began' && refuse) made.cancel(); });
    const a = pointer(element); a.down(0, 0, 0); a.move(20, 0, 10); a.move(40, 0, 20); a.up(40, 0, 30);
    // Regression: it won all the same, and went on with `changed` and `ended`.
    expect(seen).toEqual(['pan:began 20', 'pan:cancelled 20']);
    refuse = false; seen.length = 0; a.down(0, 0, 100); a.move(20, 0, 110); expect(seen).toEqual(['pan:began 20']);
  });

  test('can refuse a drag, which then moves nothing', () => {
    const element = box(); const x = new MotionValue<number>(5); const onMove = vi.fn(); const onEnd = vi.fn();
    const controls = drag(x, element, { onStart: () => controls.cancel(), onMove, onEnd }); undo.push(() => controls.dispose());
    const a = pointer(element); a.down(0, 0, 0); a.move(20, 0, 10); frame(); a.move(40, 0, 20); frame(); a.up(40, 0, 30); frame();
    expect(x.get()).toBe(5); expect(controls.isDragging.get()).toBe(false);
    expect(onMove).not.toHaveBeenCalled(); expect(onEnd).not.toHaveBeenCalled();
  });

  test('can dispose of the arena, which leaves nothing behind', () => {
    const element = box(); const seen: string[] = []; const pan = listen(seen, 'pan', panRecognizer()); const press = listen(seen, 'press', pressRecognizer());
    const made = arena(element, press, pan); pan.subscribe((event) => { if (event.phase === 'began') made.dispose(); });
    const a = pointer(element); a.down(0, 0, 0);
    // One event that brings three samples, of which the first is enough.
    const at = (x: number) => { const event = new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'touch', clientX: x, buttons: 1 }); Object.defineProperty(event, 'timeStamp', { value: x }); return event; };
    const move = at(40); Object.defineProperty(move, 'getCoalescedEvents', { value: () => [at(20), at(30), at(40)] }); element.dispatchEvent(move);
    // Regression: the samples after the first came as a new press.
    expect(seen).toEqual(['press:began', 'press:changed', 'pan:began 20', 'press:cancelled', 'pan:cancelled 20']);
    expect(made.session.pointers.size).toBe(0);
    // Regression: the page could not be scrolled by touch any more, and no text in the element selected.
    const touch = new Event('touchmove', { bubbles: true, cancelable: true }); document.body.dispatchEvent(touch);
    expect(touch.defaultPrevented).toBe(false); expect(element.style.userSelect).toBe('');
  });

  test('can end it before the recognizers that come later in the list have begun', () => {
    vi.useFakeTimers();
    const element = box(); const seen: string[] = []; const press = listen(seen, 'press', pressRecognizer()); const hold = listen(seen, 'hold', longPressRecognizer());
    const made = arena(element, press, hold); press.subscribe((event) => { if (event.phase === 'began') made.dispose(); });
    pointer(element).down(0, 0, 0); vi.advanceTimersByTime(1000);
    // Regression: the long press was reported by an arena that was gone.
    expect(seen).toEqual(['press:began', 'press:cancelled']);
  });
});

test('settling without a pointer down does nothing', () => {
  const element = box(); const seen: string[] = []; const pan = listen(seen, 'pan', panRecognizer()); arena(element, pan).settle(pan);
  const touch = new Event('touchmove', { bubbles: true, cancelable: true }); document.body.dispatchEvent(touch); expect(touch.defaultPrevented).toBe(false);
  const a = pointer(element); a.down(0, 0, 0); a.move(20, 0, 10); expect(seen).toEqual(['pan:began 20']);
});

test.each(['open', 'closed'] as const)('a drag of an element by what is in its shadow root (%s) survives the end of the touch\'s own capture', (mode) => {
  const element = box(); const content = box(element.attachShadow({ mode })); const x = draggable(element);
  // The browser gives every touch to what it lands on, and takes it away when the drag asks for it.
  let captor: Element | undefined = content; const has = vi.spyOn(Element.prototype, 'hasPointerCapture').mockImplementation(function (this: Element) { return captor === this; }); undo.push(() => has.mockRestore());
  const lost = (from: Element) => from.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, composed: true, pointerId: 1, pointerType: 'touch' }));
  const a = pointer(content); a.down(0, 0, 0); a.move(20, 0, 10); captor = element; lost(content);
  // Regression: from outside the shadow root that looks like a loss of the element's own, and the drag was cancelled.
  a.move(50, 0, 20); expect(x.get()).toBe(50);
  // When the element itself loses the pointer, the drag is over.
  captor = undefined; lost(element); a.move(80, 0, 30); expect(x.get()).toBe(50);
});
