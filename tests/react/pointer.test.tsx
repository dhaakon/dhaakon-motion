import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { GestureArena, createPointerSession, panRecognizer, pressRecognizer } from '@dhaakon/motion/gesture';
import { installPointerEvents, pointer } from '@dhaakon/motion/testing';

let restore = () => {};
beforeEach(() => { restore = installPointerEvents(); });
afterEach(() => restore());

test('PointerSession captures a normalized stream and restores touch-action', () => {
  const element = document.createElement('div'); element.style.touchAction = 'pan-y'; document.body.append(element);
  const samples: Array<{ id: number; x: number }> = []; const endings: boolean[] = [];
  const session = createPointerSession({ element, touchAction: 'none', onSample: (sample) => samples.push(sample), onEnd: (_sample, cancelled) => endings.push(cancelled) });
  expect(element.style.touchAction).toBe('none');
  const stream = pointer(element); stream.down(10, 20, 0); stream.move(30, 20, 16); stream.up(40, 20, 32);
  expect(samples.map(({ id, x }) => [id, x])).toEqual([[1, 10], [1, 30], [1, 40]]);
  expect(endings).toEqual([false]);
  session.dispose(); expect(element.style.touchAction).toBe('pan-y');
});

test('pointercancel is cancellation and multiple pointer histories stay independent', () => {
  const element = document.createElement('div'); document.body.append(element); const endings: boolean[] = [];
  const session = createPointerSession({ element, onSample: () => {}, onEnd: (_sample, cancelled) => endings.push(cancelled) });
  const first = pointer(element, { id: 1 }); const second = pointer(element, { id: 2 });
  first.down(0, 0, 0); second.down(10, 10, 0); first.move(5, 0, 10);
  expect(session.pointers.size).toBe(2); expect(session.pointers.get(1)?.length).toBe(2); expect(session.pointers.get(2)?.length).toBe(1);
  first.cancel(); expect(endings).toEqual([true]); expect(session.pointers.size).toBe(1);
  session.dispose(); expect(endings).toEqual([true, true]);
});

test('capture false listens for movement on document', () => {
  const element = document.createElement('div'); document.body.append(element); const xs: number[] = [];
  const session = createPointerSession({ element, capture: false, onSample: (sample) => xs.push(sample.x), onEnd: () => {} });
  pointer(element).down(1, 0, 0);
  const move = new PointerEvent('pointermove', { bubbles: true, pointerId: 1, pointerType: 'touch', clientX: 9, clientY: 0, buttons: 1 }); Object.defineProperty(move, 'timeStamp', { value: 10 }); document.dispatchEvent(move);
  expect(xs).toEqual([1, 9]); session.dispose();
});

const noop = { onSample: () => {}, onEnd: () => {} };

test.each([
  ['creation order', [0, 1]],
  ['reverse order', [1, 0]],
])('two sessions on an element give it back its own touch-action when disposed in %s', (_name, order) => {
  const element = document.createElement('div'); element.style.touchAction = 'pan-y'; document.body.append(element);
  const sessions = [createPointerSession({ element, ...noop }), createPointerSession({ element, ...noop })];
  expect(element.style.touchAction).toBe('none');

  // Regression: each session restored what it had found, so the first restored 'pan-y' under the
  // second, and the second then restored the 'none' the first had written.
  sessions[order[0]].dispose();
  expect(element.style.touchAction).toBe('none');
  sessions[order[1]].dispose();
  expect(element.style.touchAction).toBe('pan-y');
});

test('sessions on one element share the most restrictive touch-action they ask for', () => {
  const element = document.createElement('div'); document.body.append(element);
  const taps = createPointerSession({ element, touchAction: 'manipulation', ...noop });
  expect(element.style.touchAction).toBe('manipulation');
  const horizontal = createPointerSession({ element, touchAction: 'pan-y', ...noop });
  expect(element.style.touchAction).toBe('pan-y');
  const untouched = createPointerSession({ element, touchAction: 'inherit', ...noop });
  expect(element.style.touchAction).toBe('pan-y');
  const vertical = createPointerSession({ element, touchAction: 'pan-x', ...noop });
  expect(element.style.touchAction).toBe('none');

  vertical.dispose(); expect(element.style.touchAction).toBe('pan-y');
  untouched.dispose(); expect(element.style.touchAction).toBe('pan-y');
  horizontal.dispose(); expect(element.style.touchAction).toBe('manipulation');
  taps.dispose(); expect(element.style.touchAction).toBe('');
});

test('a touch-action the page sets while a session holds the element is the one left behind', () => {
  const element = document.createElement('div'); element.style.touchAction = 'pan-y'; document.body.append(element);
  const session = createPointerSession({ element, ...noop });
  element.style.touchAction = 'pan-x';
  session.dispose();
  expect(element.style.touchAction).toBe('pan-x');
});

test('text selection comes back after overlapping sessions stop preventing scroll', () => {
  const element = document.createElement('div'); document.body.append(element);
  const first = createPointerSession({ element, ...noop });
  first.preventScroll(true);
  expect(element.style.webkitUserSelect).toBe('none');

  // Regression: a session created now remembered 'none' as the element's own value and put it back.
  const second = createPointerSession({ element, ...noop });
  second.preventScroll(true);
  first.preventScroll(false);
  expect(element.style.webkitUserSelect).toBe('none');
  second.preventScroll(false);
  expect(element.style.webkitUserSelect).toBe('');

  second.preventScroll(true);
  first.dispose(); second.dispose();
  expect(element.style.webkitUserSelect).toBe('');
});

test('a cancelled pointer ends where it was last seen, not where the cancel event says', () => {
  const element = document.createElement('div'); document.body.append(element);
  const xs: number[] = []; const endings: Array<{ x: number; y: number; t: number; cancelled: boolean }> = [];
  const session = createPointerSession({ element, onSample: (sample) => xs.push(sample.x), onEnd: ({ x, y, t }, cancelled) => endings.push({ x, y, t, cancelled }) });
  const stream = pointer(element); stream.down(10, 20, 0); stream.move(30, 20, 16);

  // Browsers do not promise a position on pointercancel; this one has none.
  const cancel = new PointerEvent('pointercancel', { bubbles: true, pointerId: 1, pointerType: 'touch' });
  Object.defineProperty(cancel, 'timeStamp', { value: 40 });
  element.dispatchEvent(cancel);

  expect(xs).toEqual([10, 30]);
  expect(endings).toEqual([{ x: 30, y: 20, t: 16, cancelled: true }]);
  session.dispose();
});

/** One pointer event on whatever is under the pointer, the way a browser sends it when nothing has captured the pointer. */
function send(target: Element, kind: 'down' | 'over' | 'move' | 'up', x: number, t: number, id = 1) {
  const event = new PointerEvent(`pointer${kind}`, { bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType: 'mouse', clientX: x, clientY: 0, button: 0, buttons: kind === 'up' ? 0 : 1 });
  Object.defineProperty(event, 'timeStamp', { value: t });
  target.dispatchEvent(event);
}

test('a session captures a pointer when it goes down, unless capture is false', () => {
  const asked = vi.spyOn(Element.prototype, 'setPointerCapture');
  const element = document.createElement('div'); document.body.append(element);
  const uncaptured = createPointerSession({ element, capture: false, ...noop });
  send(element, 'down', 0, 0); send(element, 'up', 0, 10);
  expect(asked).not.toHaveBeenCalled(); uncaptured.dispose();
  const session = createPointerSession({ element, ...noop });
  send(element, 'down', 0, 20);
  expect(asked.mock.calls).toEqual([[1]]);
  session.dispose(); asked.mockRestore();
});

test('a session follows its pointer over other elements, even ones that keep the events to themselves', () => {
  const element = document.createElement('div'); const elsewhere = document.createElement('div'); document.body.append(element, elsewhere);
  elsewhere.addEventListener('pointermove', (event) => event.stopPropagation()); elsewhere.addEventListener('pointerup', (event) => event.stopPropagation());
  const xs: number[] = []; const endings: boolean[] = [];
  const session = createPointerSession({ element, capture: false, onSample: (sample) => xs.push(sample.x), onEnd: (_sample, cancelled) => endings.push(cancelled) });
  send(element, 'down', 0, 0); send(elsewhere, 'move', 50, 10); send(elsewhere, 'up', 60, 20);
  // Regression: the listeners were behind those of the page, so the release was never seen.
  expect(xs).toEqual([0, 50, 60]); expect(endings).toEqual([false]); expect(session.pointers.size).toBe(0);
  // Only a pointer that went down on the element is the session's.
  send(elsewhere, 'down', 0, 30); send(element, 'move', 5, 40);
  expect(xs).toEqual([0, 50, 60]); session.dispose();
});

test('the inner of two nested sessions hears a pointer first, whatever the outer one is already following', () => {
  const outer = document.createElement('div'); const inner = document.createElement('div'); outer.append(inner); document.body.append(outer); const heard: string[] = [];
  const outerSession = createPointerSession({ element: outer, capture: false, onSample: (sample) => heard.push(`outer ${sample.id}`), onEnd: () => {} });
  const innerSession = createPointerSession({ element: inner, capture: false, onSample: (sample) => heard.push(`inner ${sample.id}`), onEnd: () => {} });
  send(outer, 'down', 0, 0, 2); send(inner, 'down', 0, 5, 1); heard.length = 0;
  send(inner, 'move', 10, 10, 1);
  expect(heard).toEqual(['inner 1', 'outer 1']);
  outerSession.dispose(); innerSession.dispose();
});

describe('over a frame, which would get its events', () => {
  // jsdom has neither layout nor pointer capture: what is under the pointer, and which element has captured it.
  let under: Element | null = null; let captor: Element | null = null; const whole = document.documentElement; let element: HTMLElement; let frame: HTMLElement;
  beforeEach(() => {
    captor = null; document.elementFromPoint = () => under;
    vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(function (this: Element) { captor = this; });
    vi.spyOn(Element.prototype, 'releasePointerCapture').mockImplementation(function (this: Element) { if (captor === this) captor = null; });
    vi.spyOn(Element.prototype, 'hasPointerCapture').mockImplementation(function (this: Element) { return captor === this; });
    element = document.createElement('div'); frame = document.createElement('iframe'); document.body.append(element, frame);
  });
  afterEach(() => { vi.restoreAllMocks(); Reflect.deleteProperty(document, 'elementFromPoint'); element.remove(); frame.remove(); });
  /** An element that knows when it is pressed, with the mouse down on it. */
  const start = (options = {}) => {
    const phases: string[] = []; const recognizer = pressRecognizer(); recognizer.subscribe(({ phase }) => phases.push(phase));
    const arena = new GestureArena(element, [recognizer], options); send(element, 'down', 0, 0); return { phases, arena };
  };

  test('a pointer that nothing has captured is held by the page, and let go of when it is back', () => {
    const { phases, arena } = start(); expect(captor).toBeNull();
    under = frame; send(frame, 'over', 1, 10); expect(captor).toBe(whole);
    send(whole, 'move', 2, 20); expect(captor).toBe(whole);
    // Back on the element, a click on what is under it must reach that again.
    under = element; send(whole, 'move', 1, 30); expect(captor).toBeNull();
    under = frame; send(frame, 'over', 1, 40); expect(captor).toBe(whole);
    expect(phases.at(-1)).toBe('changed'); send(whole, 'up', 2, 50); expect(phases.at(-1)).toBe('ended'); arena.dispose();
  });

  test.each(['open', 'closed'] as const)('a frame in a shadow root (%s) is one too', (mode) => {
    const host = document.createElement('div'); const root = host.attachShadow({ mode }); const inner = document.createElement('iframe'); root.append(inner); document.body.append(host); Object.assign(root, { elementFromPoint: () => (under === host ? inner : null) });
    // From outside a closed one nobody can tell, so there the element is in it as well.
    if (mode === 'closed') root.append(element);
    const { arena } = start(); under = host;
    send(inner, 'over', 1, 10); send(whole, 'move', 2, 20); expect(captor).toBe(whole);
    under = null; send(whole, 'move', 1, 30); expect(captor).toBeNull();
    arena.dispose(); host.remove();
  });

  test('a gesture that is recognized there takes it for its element', () => {
    const pan = panRecognizer(); const arena = new GestureArena(element, [pan]); const phases: string[] = []; pan.subscribe(({ phase }) => phases.push(phase));
    send(element, 'down', 0, 0); under = frame; send(frame, 'over', 2, 10); send(whole, 'move', 30, 20); expect(captor).toBe(element);
    send(element, 'move', 40, 30); send(element, 'up', 40, 40); expect(phases).toEqual(['began', 'changed', 'changed', 'ended']); arena.dispose();
  });

  test('unless the session never captures, or the pointer is not its own', () => {
    const { arena } = start({ capture: false }); under = frame; send(frame, 'over', 1, 10); expect(captor).toBeNull(); arena.dispose();
    const other = start(); send(frame, 'over', 1, 10, 2); expect(captor).toBeNull(); other.arena.dispose();
  });
});

test('a mouse that comes back with its button up was let go of where nobody could see it', () => {
  const element = document.createElement('div'); document.body.append(element); const endings: Array<{ x: number; cancelled: boolean }> = [];
  const listen = vi.spyOn(document, 'addEventListener');
  const session = createPointerSession({ element, onSample: () => {}, onEnd: ({ x }, cancelled) => endings.push({ x, cancelled }) });
  send(element, 'down', 5, 0);
  // An event made in a test is not trusted and need not say anything about buttons, so this one is handed over directly.
  const move = listen.mock.calls.find(([name]) => name === 'pointermove')![1] as (event: unknown) => void; listen.mockRestore();
  const moved = { isTrusted: true, pointerId: 1, pointerType: 'mouse', clientX: 90, clientY: 0, timeStamp: 10 };
  move({ ...moved, clientX: 20, buttons: 1 }); expect(endings).toEqual([]);
  move({ ...moved, buttons: 0 });
  expect(endings).toEqual([{ x: 20, cancelled: true }]); expect(session.pointers.size).toBe(0);
  session.dispose();
});
