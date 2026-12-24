import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MotionValue, Timeline, Transport, Tween, rubberband, scheduler } from '@dhaakon/motion';
import { drag, installDragKeyboard, press, scrub, transformGesture } from '@dhaakon/motion/gesture';
import { installFrameDriver, installPointerEvents, ManualDriver, pointer } from '@dhaakon/motion/testing';

let restorePointers = () => {}; let restoreFrame = () => {}; let driver: ManualDriver;
beforeEach(() => { restorePointers = installPointerEvents(); const installed = installFrameDriver(new ManualDriver()); driver = installed.driver; restoreFrame = installed.restore; });
afterEach(() => { restorePointers(); restoreFrame(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

/** jsdom has no layout: give an element a box on the x axis (and a fixed 100px of height). */
function box(element: Element, left: () => number, width: number) {
  Object.defineProperty(element, 'getBoundingClientRect', { value: () => ({ left: left(), right: left() + width, top: 0, bottom: 100, width, height: 100, x: left(), y: 0, toJSON() {} }) });
}
/** The attributes on an element, apart from its inline style. */
function attributes(element: Element) { return element.getAttributeNames().filter((name) => name !== 'style').sort(); }
function key(element: Element, name: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
  element.dispatchEvent(event);
  return event;
}

test('drag coalesces many pointer moves into one frame write', () => {
  const element = document.createElement('div'); document.body.append(element); const x = new MotionValue<number>(0); let writes = 0; x.subscribe(() => writes += 1);
  const control = drag(x, element, { axis: 'x', momentum: false }); const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(20, 0, 10); stream.move(40, 0, 20); stream.move(60, 0, 30);
  expect(x.get()).toBe(0); scheduler.flush(32);
  expect(x.get()).toBe(60); expect(writes).toBe(1); stream.up(60, 0, 40); control.dispose();
});

test('immediate drag writes every event and rubberbands beyond bounds', () => {
  const element = document.createElement('div'); document.body.append(element); const x = new MotionValue<number>(0); let writes = 0; x.subscribe(() => writes += 1);
  const control = drag(x, element, { axis: 'x', bounds: { min: 0, max: 100 }, immediate: true, momentum: false }); const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(50, 0, 10); stream.move(160, 0, 20);
  expect(writes).toBe(2); expect(x.get()).toBeGreaterThan(100); expect(x.get()).toBeLessThan(160); control.dispose();
});

test('snap chooses the point nearest the projected fling endpoint', () => {
  const element = document.createElement('div'); document.body.append(element); const x = new MotionValue<number>(0); let target = -1;
  const control = drag(x, element, { axis: 'x', immediate: true, momentum: false, snap: [0, 100], onEnd: (_event, outcome) => { target = outcome.target; } }); const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(40, 0, 40); stream.up(40, 0, 40);
  expect(target).toBe(100); control.dispose();
});

describe('the spring after a drag starts at the speed of the drag', () => {
  /** Drag at `speed` px/ms for 12 frames of 16 ms and let go `after` ms behind the last. Each frame shows what the pointer did before it. */
  const release = (speed: number, after: number, options: Parameters<typeof drag>[2]) => {
    const element = document.createElement('div'); document.body.append(element); const x = new MotionValue<number>(0); const spring = vi.spyOn(x, 'spring');
    const control = drag(x, element, { axis: 'x', ...options }); const stream = pointer(element); const start = driver.now(); const at = () => driver.now() - start;
    stream.down(0, 0, at());
    for (let frame = 0; frame < 12; frame += 1) { driver.advance(16); stream.move(at() * speed, 0, at()); }
    driver.time += after; stream.move(at() * speed, 0, at()); stream.up(at() * speed, 0, at());
    const { initialVelocity } = spring.mock.results[0].value; control.dispose();
    return initialVelocity as number;
  };

  test.each([0.2, 1, 4, 8, 15])('when it is let go %d ms behind a frame', (after) => {
    // Regression: what had moved since the frame counted as moved in this time, up to 80 px/ms, and the element shot past its snap point.
    expect(release(1, after, { snap: [0, 300] })).toBeCloseTo(1, 6);
    expect(release(-2, after, { snap: [-600, 0] })).toBeCloseTo(-2, 6);
  });

  test('and past a bound at that of the element, which lags behind the pointer there', () => {
    const at = (offset: number) => rubberband(offset, 0, 100, 0.4, 300);
    expect(release(1, 0.2, { bounds: { min: 0, max: 100 }, elastic: 0.4 })).toBeCloseTo(at(192.2) - at(191.2), 6);
    expect(release(1, 0.2, { bounds: { min: 0, max: 100 }, snap: [0, 100], elastic: false })).toBe(0);
  });

  test('unless `snapTransition` says otherwise', () => {
    expect(release(1, 4, { snap: [0, 300], snapTransition: { velocity: 0 } })).toBe(0);
  });

  test('also after a flick that is over within a frame', () => {
    const element = document.createElement('div'); document.body.append(element); const x = new MotionValue<number>(0); const spring = vi.spyOn(x, 'spring');
    const control = drag(x, element, { axis: 'x', snap: [0, 300] }); const stream = pointer(element);
    stream.down(0, 0, 0); stream.move(12, 0, 6); stream.move(24, 0, 12); stream.up(24, 0, 12);
    expect(spring.mock.results[0].value.initialVelocity).toBeCloseTo(2, 6); control.dispose();
  });
});

test('keyboard controls, when asked for, expose slider semantics and support accelerated steps', () => {
  const element = document.createElement('div'); document.body.append(element); const value = new MotionValue<number>(20);
  const control = drag(value, element, { axis: 'x', bounds: { min: 0, max: 100 }, momentum: false, keyboard: true, step: 2, ariaLabel: 'Level' });
  expect(element.getAttribute('role')).toBe('slider'); expect(element.getAttribute('aria-label')).toBe('Level');
  expect(element.getAttribute('tabindex')).toBe('0'); expect(element.getAttribute('aria-orientation')).toBe('horizontal');
  expect([element.getAttribute('aria-valuemin'), element.getAttribute('aria-valuenow'), element.getAttribute('aria-valuemax')]).toEqual(['0', '20', '100']);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true })); expect(value.get()).toBe(40);
  expect(element.getAttribute('aria-valuenow')).toBe('40');
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); expect(value.get()).toBe(100);
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })); expect(value.get()).toBe(0);
  control.dispose();
  // Everything the binding wrote is taken off again.
  expect(attributes(element)).toEqual([]);
});

test('drag leaves the keyboard and ARIA alone unless keyboard is set', () => {
  const element = document.createElement('div'); document.body.append(element); const value = new MotionValue<number>(20);
  // Regression: this much was enough to make the element a focusable slider that swallowed keys.
  const control = drag(value, element, { axis: 'x', bounds: { min: 0, max: 100 }, momentum: false, step: 2, ariaLabel: 'Level' });
  expect(attributes(element)).toEqual([]);
  for (const name of ['ArrowRight', 'Home', 'End', 'Escape', ' ', 'Enter']) expect(key(element, name).defaultPrevented).toBe(false);
  expect(value.get()).toBe(20);
  control.dispose();
});

test('a draggable button with keyboard control is still a button', () => {
  const button = document.createElement('button'); document.body.append(button); const value = new MotionValue<number>(20);
  const control = drag(value, button, { axis: 'x', bounds: { min: 0, max: 100 }, momentum: false, keyboard: true, step: 5 });
  // Regression: role="slider" replaced the button's own role, and Space and Enter were swallowed
  // to toggle aria-grabbed, so the button could not be activated from the keyboard.
  expect(attributes(button)).toEqual([]);
  expect(key(button, ' ').defaultPrevented).toBe(false);
  expect(key(button, 'Enter').defaultPrevented).toBe(false);
  expect(button.hasAttribute('aria-grabbed')).toBe(false);
  // The arrow keys it was asked for still work.
  expect(key(button, 'ArrowRight').defaultPrevented).toBe(true);
  expect(value.get()).toBe(25);
  control.dispose();
});

test('keyboard control never replaces a role the element already has', () => {
  const tab = document.createElement('div'); tab.setAttribute('role', 'tab'); document.body.append(tab);
  const thumb = document.createElement('div'); thumb.setAttribute('role', 'scrollbar'); thumb.setAttribute('aria-valuemax', '1'); document.body.append(thumb);
  const first = drag(new MotionValue<number>(0), tab, { bounds: { min: 0, max: 100 }, keyboard: true });
  const second = drag(new MotionValue<number>(30), thumb, { axis: 'y', bounds: { min: 0, max: 100 }, keyboard: true });
  // A role with no value range gets the keys and nothing else.
  expect(tab.getAttribute('role')).toBe('tab');
  expect(attributes(tab)).toEqual(['role', 'tabindex']);
  // A range role the author chose is kept and filled in.
  expect(thumb.getAttribute('role')).toBe('scrollbar');
  expect([thumb.getAttribute('aria-valuemin'), thumb.getAttribute('aria-valuenow'), thumb.getAttribute('aria-valuemax'), thumb.getAttribute('aria-orientation')]).toEqual(['0', '30', '100', 'vertical']);
  first.dispose(); second.dispose();
  expect(attributes(tab)).toEqual(['role']);
  expect(thumb.getAttribute('role')).toBe('scrollbar'); expect(thumb.getAttribute('aria-valuemax')).toBe('1'); expect(thumb.hasAttribute('aria-valuenow')).toBe(false);
});

test('keyboard control leaves shortcuts, handled keys and typing in a nested field alone', () => {
  const element = document.createElement('div'); const field = document.createElement('input'); element.append(field); document.body.append(element);
  const value = new MotionValue<number>(20);
  const control = drag(value, element, { bounds: { min: 0, max: 100 }, keyboard: true, step: 5 });
  expect(key(element, 'ArrowLeft', { altKey: true }).defaultPrevented).toBe(false);
  expect(key(element, 'ArrowRight', { metaKey: true }).defaultPrevented).toBe(false);
  expect(key(field, 'ArrowRight').defaultPrevented).toBe(false);
  expect(key(field, 'Home').defaultPrevented).toBe(false);
  expect(value.get()).toBe(20);
  control.dispose();
});

test('keyboard control reads the bounds when a key is pressed, not when it was bound', () => {
  const element = document.createElement('div'); document.body.append(element); const value = new MotionValue<number>(20);
  let max = 100;
  const control = drag(value, element, { bounds: () => ({ min: 0, max }), momentum: false, keyboard: true });
  key(element, 'End'); expect(value.get()).toBe(100);
  // Regression: the bounds were read once, at bind time.
  max = 250;
  key(element, 'End'); expect(value.get()).toBe(250);
  expect(element.getAttribute('aria-valuemax')).toBe('250');
  // The default step is 1% of the range as it is now.
  key(element, 'ArrowLeft'); expect(value.get()).toBe(247.5);
  control.dispose();
});

test('keyboard control follows bounds that only become measurable later', () => {
  const container = document.createElement('div'); const item = document.createElement('div'); container.append(item); document.body.append(container);
  const x = new MotionValue<number>(0); box(container, () => 0, 500); box(item, () => x.get(), 100);
  let mounted: Element | null = null;
  const control = drag(x, item, { axis: 'x', bounds: () => mounted, momentum: false, keyboard: true });
  // Nothing to measure yet: not a slider, and no limits.
  expect(item.hasAttribute('role')).toBe(false);
  mounted = container;
  key(item, 'End'); expect(x.get()).toBe(400);
  expect([item.getAttribute('role'), item.getAttribute('aria-valuemin'), item.getAttribute('aria-valuemax')]).toEqual(['slider', '0', '400']);
  key(item, 'Home'); expect(x.get()).toBe(0);
  control.dispose();
});

test('Escape is taken only when there is something to cancel', async () => {
  const element = document.createElement('div'); document.body.append(element); const value = new MotionValue<number>(5);
  // Used directly, with fixed limits and no cancel handler: Escape is not ours.
  const changes: number[] = [];
  const uninstall = installDragKeyboard(element, value, { min: 0, max: 10, step: 1, onChange: (next) => changes.push(next) });
  expect(key(element, 'Escape').defaultPrevented).toBe(false);
  key(element, 'ArrowUp'); key(element, 'ArrowDown', { shiftKey: true });
  expect(changes).toEqual([6, 0]);
  uninstall();
  expect(attributes(element)).toEqual([]);

  // Through drag(), Escape sends the value back to where the last drag began.
  value.set(40);
  const control = drag(value, element, { bounds: { min: 0, max: 100 }, immediate: true, momentum: false, keyboard: true, step: 5, reducedMotion: true });
  const stream = pointer(element); stream.down(0, 0, 0); stream.move(20, 0, 16); stream.up(20, 0, 32);
  key(element, 'ArrowRight'); expect(value.get()).toBe(65);
  expect(key(element, 'Escape').defaultPrevented).toBe(true);
  // The spring back starts on the next microtask.
  await Promise.resolve();
  for (let frame = 0; frame < 300; frame += 1) driver.advance(16);
  expect(value.get()).toBeCloseTo(40, 3);
  control.dispose();
});

test('element bounds hold for a second drag that starts where the first one ended', () => {
  const container = document.createElement('div'); const item = document.createElement('div'); container.append(item); document.body.append(container);
  const x = new MotionValue<number>(0);
  // A 100px item that sits at the left edge of a 500px container and is moved by x.
  box(container, () => 40, 500); box(item, () => 40 + x.get(), 100);
  const control = drag(x, item, { axis: 'x', bounds: container, elastic: false, immediate: true, momentum: false }); const stream = pointer(item);

  stream.down(0, 0, 0); stream.move(300, 0, 20); stream.up(300, 0, 40);
  expect(x.get()).toBe(300);
  // Regression: the limits were offsets from the item's current box ([-300, 100] here) compared
  // against the absolute value, so this drag of +50 landed on 100.
  stream.down(300, 0, 100); stream.move(350, 0, 120); stream.up(350, 0, 140);
  expect(x.get()).toBe(350);
  // The container's edges are where they were all along.
  stream.down(350, 0, 200); stream.move(600, 0, 220); stream.up(600, 0, 240);
  expect(x.get()).toBe(400);
  stream.down(400, 0, 300); stream.move(-600, 0, 320); stream.up(-600, 0, 340);
  expect(x.get()).toBe(0);
  control.dispose();
});

test('a bounds function may return an element', () => {
  const container = document.createElement('div'); const item = document.createElement('div'); container.append(item); document.body.append(container);
  const y = new MotionValue<number>(0);
  const rect = (top: () => number, height: number) => ({ value: () => ({ left: 0, right: 100, top: top(), bottom: top() + height, width: 100, height, x: 0, y: top(), toJSON() {} }) });
  Object.defineProperty(container, 'getBoundingClientRect', rect(() => 0, 300)); Object.defineProperty(item, 'getBoundingClientRect', rect(() => y.get(), 100));
  const control = drag(y, item, { axis: 'y', bounds: () => container, elastic: false, immediate: true, momentum: false }); const stream = pointer(item);
  stream.down(0, 0, 0); stream.move(0, 150, 20); stream.up(0, 150, 40);
  stream.down(0, 150, 100); stream.move(0, 400, 120); stream.up(0, 400, 140);
  expect(y.get()).toBe(200);
  control.dispose();
});

test('reducedMotion overrides the media query in both directions', () => {
  const fling = (reducedMotion: boolean | undefined, systemPrefersReduced: boolean) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: systemPrefersReduced && query.includes('prefers-reduced-motion') }));
    const element = document.createElement('div'); document.body.append(element); const x = new MotionValue<number>(0);
    const control = drag(x, element, { axis: 'x', bounds: { min: 0, max: 100 }, immediate: true, reducedMotion }); const stream = pointer(element);
    stream.down(0, 0, 0); stream.move(20, 0, 16); stream.move(40, 0, 32); stream.move(160, 0, 48);
    const stretched = x.get();
    stream.up(160, 0, 48);
    const released = x.get();
    control.dispose(); x.stop();
    return { stretched, released };
  };
  // Motion allowed: the value rubberbands past its limit and is left there for a spring to bring back.
  for (const [option, system] of [[undefined, false], [false, false], [false, true]] as const) {
    const { stretched, released } = fling(option, system);
    expect(stretched).toBeGreaterThan(100); expect(stretched).toBeLessThan(160); expect(released).toBe(stretched);
  }
  // Motion reduced: a hard stop at the limit, with nothing left to animate.
  for (const [option, system] of [[undefined, true], [true, true], [true, false]] as const) {
    expect(fling(option, system)).toEqual({ stretched: 100, released: 100 });
  }
});

test('scrub maps pointer distance to exact transport frames', () => {
  const element = document.createElement('div'); document.body.append(element); const root = new Timeline({ frameRate: 24 }).add(new Tween({ duration: 2000 })); const transport = new Transport({ root, frameRate: 24 });
  const control = scrub(transport, element, { pixelsPerFrame: 10, momentum: false, snapToFrames: true }); const stream = pointer(element);
  stream.down(0, 0, 0); stream.move(240, 0, 100); expect(transport.frame).toBe(24); stream.up(240, 0, 110); expect(transport.frame).toBe(24); control.dispose(); transport.dispose();
});

test('wheel zoom preserves the point beneath the cursor', () => {
  const element = document.createElement('div'); Object.defineProperty(element, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, x: 0, y: 0, toJSON() {} }) }); document.body.append(element);
  const scale = new MotionValue<number>(1); const x = new MotionValue<number>(0); const y = new MotionValue<number>(0); const binding = transformGesture(element, { scale, x, y });
  element.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 50, clientY: 75, cancelable: true }));
  expect(scale.get()).toBeGreaterThan(1); expect((50 - x.get()) / scale.get()).toBeCloseTo(50, 6); expect((75 - y.get()) / scale.get()).toBeCloseTo(75, 6); binding.dispose();
});

/** A ten-second transport with a scrub binding of one pixel per millisecond, already flung to the right. */
async function flungScrub(options: Parameters<typeof scrub>[2] = {}) {
  const element = document.createElement('div'); document.body.append(element);
  const root = new Timeline({ frameRate: 24 }).add(new Tween({ duration: 10_000 })); const transport = new Transport({ root, frameRate: 24 });
  const control = scrub(transport, element, { pixelsPerMs: 1, ...options }); const stream = pointer(element);
  transport.play();
  stream.down(0, 0, 0); stream.move(100, 0, 16); stream.move(200, 0, 32); stream.up(300, 0, 48);
  // The fling starts on the next microtask and moves on the frames after it.
  await Promise.resolve();
  driver.advance(16); driver.advance(16);
  return { element, transport, control, stream };
}

test('scrub flings the playhead on after release and resumes when the fling comes to rest', async () => {
  const { transport, control } = await flungScrub({ resumeAfter: true });
  expect(transport.state).toBe('paused');
  expect(transport.time).toBeGreaterThan(300);
  const coasting = transport.time;
  driver.advance(16);
  expect(transport.time).toBeGreaterThan(coasting);
  for (let frame = 0; frame < 400 && transport.state !== 'playing'; frame += 1) { driver.advance(16); await Promise.resolve(); }
  expect(transport.state).toBe('playing');
  control.dispose(); transport.dispose();
});

test('scrub stops its fling on dispose and never moves or resumes the transport afterwards', async () => {
  const { transport, control } = await flungScrub({ resumeAfter: true });
  const time = transport.time;
  control.dispose();
  // Regression: the fling was not retained, so it kept seeking and, at rest, called transport.play().
  for (let frame = 0; frame < 400; frame += 1) { driver.advance(16); await Promise.resolve(); }
  expect(transport.time).toBe(time);
  expect(transport.state).toBe('paused');
  transport.dispose();
});

test('a new scrub catches the fling of the last one and still resumes afterwards', async () => {
  const { transport, control, stream } = await flungScrub({ resumeAfter: true });
  // Grab again while coasting, drag back 100px, and let go without speed.
  stream.down(0, 0, 1000); stream.move(-50, 0, 1100);
  const caughtAt = transport.time + 50;
  stream.move(-100, 0, 1200);
  expect(transport.time).toBeCloseTo(caughtAt - 100, 6);
  // Regression: the old fling was still running here and kept pulling the playhead its own way.
  driver.advance(16); driver.advance(16);
  expect(transport.time).toBeCloseTo(caughtAt - 100, 6);
  stream.up(-100, 0, 1400);
  for (let frame = 0; frame < 20 && transport.state !== 'playing'; frame += 1) { await Promise.resolve(); driver.advance(16); await Promise.resolve(); }
  // The transport was playing before the first grab, so it plays again now.
  expect(transport.state).toBe('playing');
  control.dispose(); transport.dispose();
});

test('scrub with reducedMotion settles at once instead of flinging', async () => {
  const { transport, control } = await flungScrub({ reducedMotion: true });
  expect(transport.time).toBe(300);
  driver.advance(16); driver.advance(16);
  expect(transport.time).toBe(300);
  control.dispose(); transport.dispose();
});

test('a handle with a press binding is released when the drag it started ends', () => {
  const handle = document.createElement('button'); const card = document.createElement('div'); document.body.append(handle, card);
  const x = new MotionValue<number>(0);
  const pressed = press(handle); const control = drag(x, card, { axis: 'x', dragListener: false, immediate: true, momentum: false });
  handle.addEventListener('pointerdown', (event) => control.start(event));

  // As a browser does it: later events go to the element that last asked for capture.
  let captor: Element = handle; const asked: Element[] = [];
  const capture = Element.prototype.setPointerCapture;
  const spy = vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(function (this: Element, id: number) { captor = this; asked.push(this); capture.call(this, id); });
  const send = (kind: 'down' | 'move' | 'up', clientX: number, t: number) => {
    const event = new PointerEvent(`pointer${kind}`, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', clientX, clientY: 0, button: 0, buttons: kind === 'up' ? 0 : 1, isPrimary: true });
    Object.defineProperty(event, 'timeStamp', { value: t });
    (kind === 'down' ? handle : captor).dispatchEvent(event);
  };
  send('down', 0, 0);
  expect(pressed.isPressed.get()).toBe(true);
  send('move', 30, 16); send('move', 60, 32); send('up', 60, 48);
  spy.mockRestore();

  expect(x.get()).toBe(60);
  // The draggable takes the pointer once it is a drag, and from then on its events go there.
  // Regression: the handle's press binding then never saw the pointer lift and stayed pressed.
  expect(asked).toEqual([card]);
  expect(pressed.isPressed.get()).toBe(false);
  pressed.dispose(); control.dispose();
});

test('an item larger than its bounds can be dragged from its first edge to its last', () => {
  const viewport = document.createElement('div'); const track = document.createElement('div'); viewport.append(track); document.body.append(viewport);
  const x = new MotionValue<number>(0); box(viewport, () => 10, 300); box(track, () => 10 + x.get(), 900);
  const control = drag(x, track, { axis: 'x', bounds: viewport, momentum: false, immediate: true, elastic: false, keyboard: true }); const stream = pointer(track);
  // Regression: the room was measured as [0, -600], a range with its ends the wrong way round, and every drag went back to 0.
  stream.down(400, 0, 0); stream.move(300, 0, 10); stream.move(220, 0, 20); stream.up(220, 0, 30);
  expect(x.get()).toBe(-180);
  // Measured again from where it is now, and no further than the last item.
  stream.down(400, 0, 100); stream.move(-400, 0, 110); expect(x.get()).toBe(-600); stream.up(-400, 0, 120);
  key(track, 'Home'); expect(x.get()).toBe(-600); key(track, 'End'); expect(x.get()).toBe(0);
  expect([track.getAttribute('aria-valuemin'), track.getAttribute('aria-valuemax')]).toEqual(['-600', '0']);
  control.dispose();
});

test('cancel() calls off a drag in progress, and only that', async () => {
  const element = document.createElement('div'); document.body.append(element); const x = new MotionValue<number>(0); const starts: number[] = [];
  const control = drag(x, element, { axis: 'x', momentum: false, immediate: true, onStart: () => starts.push(x.get()) }); const stream = pointer(element);
  const rest = async () => { await Promise.resolve(); for (let frame = 0; frame < 200; frame += 1) driver.advance(16); };
  stream.down(0, 0, 0); stream.move(100, 0, 10); stream.up(100, 0, 20);
  // Regression: the value went back to where the last drag had started, however long ago that was.
  control.cancel(); await rest(); expect(x.get()).toBe(100);
  stream.down(0, 0, 1000); stream.move(50, 0, 1010); expect(x.get()).toBe(150);
  control.cancel(); expect(control.isDragging.get()).toBe(false); await rest(); expect(x.get()).toBe(100);
  // Neither does the rest of that press count.
  stream.move(80, 0, 1020); stream.up(80, 0, 1030); expect(x.get()).toBe(100);
  // Called between the press and the first move, it stops the drag from starting.
  stream.down(0, 0, 2000); control.cancel(); stream.move(60, 0, 2010); stream.up(60, 0, 2020);
  expect(x.get()).toBe(100); expect(starts).toEqual([0, 100]);
  control.dispose();
});

// ---- transformGesture -----------------------------------------------------------

type Point = [number, number];
interface Layout { left: number; top: number; width: number; height: number; origin: Point; border?: number }
/**
 * What a browser would make of an element with the inline transform `translate() rotate() scale()`:
 * its box, its computed style, and where on the page a point of it is.
 */
function layOut(element: HTMLElement, { left, top, width, height, origin: [ox, oy], border = 0 }: Layout) {
  const matrix = () => {
    const read = (name: string) => (new RegExp(`${name}\\(([^)]*)\\)`).exec(element.style.transform)?.[1] ?? '').split(',').map((part) => parseFloat(part) || 0);
    const [x, y = 0] = read('translate'); const [degrees] = read('rotate'); const scale = read('scale')[0] || 1;
    const cos = Math.cos(degrees * Math.PI / 180) * scale; const sin = Math.sin(degrees * Math.PI / 180) * scale;
    return [cos, sin, -sin, cos, x, y];
  };
  const toPage = ([px, py]: Point): Point => { const [a, b, c, d, e, f] = matrix(); return [left + ox + e + a * (px - ox) + c * (py - oy), top + oy + f + b * (px - ox) + d * (py - oy)]; };
  const toElement = ([px, py]: Point): Point => { const [a, b, c, d, e, f] = matrix(); const dx = px - left - ox - e; const dy = py - top - oy - f; const area = a * d - b * c; return [ox + (d * dx - c * dy) / area, oy + (a * dy - b * dx) / area]; };
  Object.defineProperties(element, { offsetWidth: { value: width }, offsetHeight: { value: height }, clientLeft: { value: border }, clientTop: { value: border } });
  element.getBoundingClientRect = () => {
    const corners = ([[0, 0], [width, 0], [0, height], [width, height]] as Point[]).map(toPage); const xs = corners.map(([x]) => x); const ys = corners.map(([, y]) => y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) } as DOMRect;
  };
  const real = globalThis.getComputedStyle;
  vi.stubGlobal('getComputedStyle', (target: Element) => target === element ? { transform: element.style.transform ? `matrix(${matrix().join(', ')})` : 'none', transformOrigin: `${ox}px ${oy}px` } : real(target));
  return { toPage, toElement };
}

type Render = (write: () => void) => void;
/** When an app puts the values on the page: in the subscription, as React does after an event or a frame, or once in the next frame. */
const renderers: Record<string, Render> = {
  'at once': (write) => write(),
  'after the task': (write) => queueMicrotask(write),
  'in a task of its own': (write) => { setTimeout(write); },
  'in the next frame': (write) => { scheduler.add(() => { write(); return false; }); },
};
const task = () => new Promise((done) => setTimeout(done));
const settle = async () => { for (let pass = 0; pass < 3; pass += 1) { await task(); driver.advance(16); await task(); } };

/** A `transformGesture` on something 200 by 100 at (50, 30), whose values are written either on the element or on content inside it. */
function zoomable(arrangement: string, options: Parameters<typeof transformGesture>[1] = {}, render: Render = renderers['at once']) {
  const element = document.createElement('div'); const content = document.createElement('div'); element.append(content); document.body.append(element);
  const origins: Record<string, Point> = { 'the element, around its centre': [100, 50], 'the element, around its corner': [0, 0], 'the element, around a point of its own': [30, 90] };
  const own = origins[arrangement]; const border = own ? 0 : 5;
  const viewport = { left: 50, top: 30, width: 200, height: 100 };
  const moving = own ? element : content;
  // Content sits inside the viewport's border.
  layOut(element, { ...viewport, origin: own ?? [100, 50], border });
  const page = own ? layOut(element, { ...viewport, origin: own }) : layOut(content, { left: 55, top: 35, width: 190, height: 90, origin: [0, 0] });
  const [scale, rotation, x, y] = [1, 0, 0, 0].map((value) => new MotionValue<number>(value));
  const write = () => { moving.style.transform = `translate(${x.get()}px, ${y.get()}px) rotate(${rotation.get()}deg) scale(${scale.get()})`; };
  for (const value of [scale, rotation, x, y]) value.subscribe(() => render(write));
  const binding = transformGesture(element, { scale, rotation, x, y, ...options });
  /** Which point of the content the values put somewhere. The page may be behind them. */
  const byValues = (point: Point) => { const shown = moving.style.transform; write(); const found = page.toElement(point); moving.style.transform = shown; return found; };
  return { element, scale, rotation, x, y, binding, byValues, ...page, a: pointer(element, { id: 1 }), b: pointer(element, { id: 2 }) };
}
const arrangements = ['the element, around its centre', 'the element, around its corner', 'the element, around a point of its own', 'the content of a viewport'];
// jsdom keeps six digits of a number in a style, which is a hundredth of a pixel here.
const near = ([x, y]: Point, [wantedX, wantedY]: Point) => { expect(x).toBeCloseTo(wantedX, 1); expect(y).toBeCloseTo(wantedY, 1); };
/** Let a spring that was just started run for this many frames. (It starts on the next microtask.) */
const frames = async (count: number, each: () => void = () => {}) => { await Promise.resolve(); for (let frame = 0; frame < count; frame += 1) { driver.advance(16); each(); } };

describe.each(arrangements)('a transform on %s', (arrangement) => {
  test('keeps what is between the fingers between them while they spread, turn and move', () => {
    const { a, b, toPage, toElement, scale, rotation, binding } = zoomable(arrangement);
    // Two gestures, so that the second starts from something already moved, scaled and turned.
    for (const [t, from] of [[0, [100, 60]], [1000, [170, 90]]] as Array<[number, Point]>) {
      const [startScale, startRotation] = [scale.get(), rotation.get()];
      a.down(from[0] - 20, from[1], t); b.down(from[0] + 20, from[1], t);
      const under = toElement(from);
      for (let step = 1; step <= 10; step += 1) {
        const centre: Point = [from[0] + step * 3, from[1] - step * 2]; const angle = step * 4 * Math.PI / 180; const reach = 20 + step * 2;
        a.move(centre[0] - reach * Math.cos(angle), centre[1] - reach * Math.sin(angle), t + step * 10);
        b.move(centre[0] + reach * Math.cos(angle), centre[1] + reach * Math.sin(angle), t + step * 10);
        // Regression: written on the element itself, the transform moved the box it was measured from, and the content ran away.
        near(toPage(under), centre);
        if (t) continue;
        expect(scale.get()).toBeCloseTo(startScale * reach / 20, 6); expect(rotation.get()).toBeCloseTo(startRotation + step * 4, 6);
      }
      if (!t) { b.up(130 + 40 * Math.cos(40 * Math.PI / 180), 40 + 40 * Math.sin(40 * Math.PI / 180), 200); a.up(0, 0, 210); expect(scale.get()).toBeCloseTo(2, 6); }
    }
    binding.dispose();
  });

  test('keeps what is under the cursor there when the wheel zooms', () => {
    const { element, toPage, toElement, scale, binding } = zoomable(arrangement);
    for (const [cursor, deltaY] of [[[80, 50], -100], [[80, 50], -100], [[200, 110], -200], [[60, 100], 150], [[230, 40], -120]] as Array<[Point, number]>) {
      const under = toElement(cursor); const before = scale.get();
      element.dispatchEvent(new WheelEvent('wheel', { deltaY, clientX: cursor[0], clientY: cursor[1], cancelable: true }));
      expect(scale.get()).not.toBe(before); near(toPage(under), cursor);
    }
    binding.dispose();
  });

  test('keeps what was double-clicked in place all the way in and all the way out', async () => {
    const { element, toPage, toElement, scale, x, y, binding } = zoomable(arrangement, { doubleTapZoom: 3 });
    for (const [cursor, target] of [[[80, 50], 3], [[210, 100], 1]] as Array<[Point, number]>) {
      const under = toElement(cursor); const seen = new Set<number>();
      element.dispatchEvent(new MouseEvent('dblclick', { clientX: cursor[0], clientY: cursor[1] }));
      // Regression: `x` and `y` were set at once to where they belong at the end, and only the scale was animated.
      await frames(200, () => { seen.add(scale.get()); near(toPage(under), cursor); });
      expect(seen.size).toBeGreaterThan(10); expect(scale.get()).toBe(target);
    }
    // The values are the app's again: nothing goes on following the scale.
    const [left, top] = [x.get(), y.get()]; scale.set(2); expect([x.get(), y.get()]).toEqual([left, top]);
    binding.dispose();
  });

  test('springs from the speed of the fingers or the wheel, however their events are bunched', async () => {
    const { element, a, b, scale, binding } = zoomable(arrangement, { scaleBounds: [1, 4] }); let [least, most] = [1, 1];
    scale.subscribe(() => { least = Math.min(least, scale.get()); most = Math.max(most, scale.get()); });
    // Pinched together at 1 px/4 ms, four samples to a frame, and the last finger lifts a pixel further on.
    a.down(60, 60, 0); b.down(180, 60, 0); let reach = 180;
    for (let frame = 0; frame < 12; frame += 1) { driver.advance(16); for (let sample = 0; sample < 4; sample += 1) { reach -= 1; b.move(reach, 60, driver.now()); } }
    driver.time += 0.1; b.up(reach - 1, 60, driver.now()); a.up(60, 60, driver.now());
    const pinched = scale.get(); await frames(200);
    // Regression: that pixel counted as moved in 0.1 ms, and the content shrank to a fifth before it came back.
    expect(least).toBeGreaterThan(pinched - 0.03); expect(scale.get()).toBe(1);
    for (let turn = 0; turn < 4; turn += 1) { driver.time += 0.1; element.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 100, clientY: 60, cancelable: true })); }
    const zoomed = scale.get(); element.dispatchEvent(new MouseEvent('dblclick', { clientX: 100, clientY: 60 })); await frames(200);
    // Regression: the double click on the way back to 1 went by way of 100.
    expect(most).toBe(zoomed); expect(scale.get()).toBe(1);
    binding.dispose();
  });

  test('springs back around the fingers when it was pinched past its limits', async () => {
    for (const reach of [5, 100]) {
      const { a, b, toPage, toElement, scale, binding } = zoomable(arrangement, { scaleBounds: [1, 3] });
      a.down(80, 60, 0); b.down(120, 60, 0); const under = toElement([100, 60]);
      a.move(110 - reach, 70, 10); b.move(110 + reach, 70, 10);
      const limit = reach === 5 ? 1 : 3;
      expect(Math.sign(scale.get() - limit)).toBe(reach === 5 ? -1 : 1);
      b.up(110 + reach, 70, 20);
      await frames(200, () => near(toPage(under), [110, 70]));
      // Regression: it stayed as small as it had been pinched.
      expect(scale.get()).toBe(limit);
      a.up(110 - reach, 70, 5000); binding.dispose(); vi.unstubAllGlobals(); document.body.innerHTML = '';
    }
  });

  test.each(Object.keys(renderers))('is recognized for what it is in the first gesture when it is rendered %s', async (when) => {
    const { element, toPage, toElement, binding } = zoomable(arrangement, {}, renderers[when]);
    const under = toElement([80, 50]);
    element.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: 80, clientY: 50, cancelable: true })); await settle();
    near(toPage(under), [80, 50]);
    binding.dispose();
  });

  test.each(Object.keys(renderers))('zooms where it was double-clicked, also when that is the first gesture and it is rendered %s', async (when) => {
    const { element, toPage, toElement, scale, binding } = zoomable(arrangement, {}, renderers[when]);
    const under = toElement([80, 50]); const off: number[] = [];
    element.dispatchEvent(new MouseEvent('dblclick', { clientX: 80, clientY: 50 }));
    for (let frame = 0; frame < 90; frame += 1) { driver.advance(16); await task(); const [x, y] = toPage(under); off.push(Math.hypot(x - 80, y - 50)); }
    // Regression: the page was compared with the newest values while it still showed the ones before, so
    // the content flew off and jumped back when the zoom came to rest.
    expect(Math.max(...off.slice(4))).toBeLessThan(.1);
    expect(scale.get()).toBeCloseTo(2, 3);
    binding.dispose();
  });

  test.each(Object.keys(renderers))('stays between fingers that never stand still, on a map that is rendered %s', async (when) => {
    const { element, x, y, scale, a, b, toPage, byValues, binding } = zoomable(arrangement, {}, renderers[when]);
    const pan = drag({ x, y }, element, { momentum: false });
    const next = async () => { driver.advance(16); await task(); };
    a.down(80, 60, 0);
    for (let step = 1; step <= 5; step += 1) { await next(); a.move(80 + step * 8, 60 + step * 5, step * 16); }
    b.down(160, 85, 81);
    const under = byValues([140, 85]);
    for (let step = 1; step <= 8; step += 1) { await next(); a.move(120 - step * 9, 85 + step * 4, 81 + step * 16); b.move(160 + step * 12, 85 + step * 4, 81 + step * 16); }
    // Past the bounds, so it springs back around the point that the fingers have just reached.
    b.up(256, 117, 210); a.up(48, 117, 211);
    for (let frame = 0; frame < 90; frame += 1) await next();
    // Regression: where the content was, was worked out from what the page still showed and from values it did not show yet.
    near(toPage(under), [152, 117]); expect(scale.get()).toBeCloseTo(4, 3);
    pan.dispose(); binding.dispose();
  });
});

test('a pinch stops what is still moving, and takes over from there', async () => {
  const { a, b, element, scale, x, binding } = zoomable('the element, around its centre');
  element.dispatchEvent(new MouseEvent('dblclick', { clientX: 80, clientY: 50 })); await frames(5);
  const [size, left] = [scale.get(), x.get()]; expect(size).toBeGreaterThan(1); expect(size).toBeLessThan(2);
  a.down(80, 60, 0); b.down(120, 60, 0); await frames(20);
  // Regression: the zoom went on under the fingers.
  expect([scale.get(), x.get()]).toEqual([size, left]);
  binding.dispose();
});

test('a transform gesture takes hold of only the values it is given', () => {
  const still = zoomable('the element, around its centre', { rotation: undefined, scale: undefined }); still.a.down(80, 60, 0); still.b.down(120, 60, 0);
  still.a.move(70, 90, 10); still.b.move(150, 80, 10);
  // Moved, but by the centre of the fingers alone.
  expect([still.scale.get(), still.rotation.get(), still.x.get(), still.y.get()]).toEqual([1, 0, 10, 25]);
  // With no scale there is nothing to zoom, and the wheel is the page's.
  const wheel = new WheelEvent('wheel', { deltaY: -100, clientX: 80, clientY: 50, cancelable: true }); still.element.dispatchEvent(wheel);
  still.element.dispatchEvent(new MouseEvent('dblclick', { clientX: 80, clientY: 50 }));
  expect(wheel.defaultPrevented).toBe(false); expect(still.x.get()).toBe(10);
  still.binding.dispose();
});

test('a transform gesture captures nothing until there are two fingers', () => {
  const asked: number[] = []; const spy = vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation((id) => { asked.push(id); });
  const { a, b, binding } = zoomable('the content of a viewport');
  a.down(80, 60, 0); a.move(90, 60, 10); expect(asked).toEqual([]);
  b.down(120, 60, 20); expect(asked).toEqual([1, 2]);
  binding.dispose(); spy.mockRestore();
});

test('with motion reduced, a transform gesture stops hard at its limits and zooms in one step', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { a, b, element, scale, toPage, toElement, binding } = zoomable('the element, around its centre', { scaleBounds: [1, 3] });
  a.down(80, 60, 0); b.down(120, 60, 0); a.move(0, 60, 10); b.move(200, 60, 10); expect(scale.get()).toBe(3); a.up(0, 60, 20); b.up(200, 60, 20);
  const under = toElement([80, 50]); element.dispatchEvent(new MouseEvent('dblclick', { clientX: 80, clientY: 50 }));
  expect(scale.get()).toBe(1); near(toPage(under), [80, 50]);
  binding.dispose();
});

test('a transform gesture that is disposed of halfway leaves the values where they are', async () => {
  const { a, b, scale, binding } = zoomable('the element, around its centre'); a.down(80, 60, 0); b.down(120, 60, 0); a.move(95, 60, 10); b.move(105, 60, 10);
  const size = scale.get(); expect(size).toBeLessThan(1); binding.dispose(); await frames(50);
  expect(scale.get()).toBe(size);
});
