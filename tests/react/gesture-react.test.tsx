import React, { StrictMode, useRef, useState } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MotionValue } from '@dhaakon/motion';
import { tapRecognizer } from '@dhaakon/motion/gesture';
import { MotionConfig, Reveal, motion, useDragControls, useGesture, useVelocity } from '@dhaakon/motion/react';
import { installFrameDriver, installPointerEvents, ManualDriver, pointer } from '@dhaakon/motion/testing';
import { EditorLab, GestureGallery, Reorder } from '../../docs/src/GestureLabs';
import { MultiOutputLab } from '../../docs/src/ProductionLabs';

let restorePointers = () => {}; let restoreFrame = () => {}; let driver: ManualDriver;
beforeEach(() => { restorePointers = installPointerEvents(); driver = new ManualDriver(); restoreFrame = installFrameDriver(driver).restore; });
afterEach(() => { restorePointers(); restoreFrame(); });

test('motion drag writes transforms without a React render per frame', () => {
  let renders = 0;
  function Example() { renders += 1; return <motion.div data-testid="card" drag="x" dragMomentum={false}/>; }
  const view = render(<Example/>); const card = view.getByTestId('card'); const stream = pointer(card);
  act(() => { stream.down(0, 0, 0); stream.move(50, 0, 20); driver.step(20); });
  expect(card.style.transform).toContain('translateX(50px)'); expect(renders).toBe(1);
});

test('drag translation survives whileTap and whileDrag transitions through release', () => {
  const view = render(<motion.div data-testid="card" initial={{ scale: 1 }} animate={{ scale: 1 }} whileTap={{ scale: .95 }} whileDrag={{ scale: 1.1 }} transition={{ duration: 100 }} drag="x" dragMomentum={false}/>);
  const card = view.getByTestId('card'); const stream = pointer(card);
  act(() => { stream.down(0, 0, 0); stream.move(50, 0, 20); driver.step(20); });
  expect(card.style.transform).toContain('translateX(50px)');
  act(() => { driver.step(60); });
  expect(card.style.transform).toContain('translateX(50px)');
  act(() => { stream.up(50, 0, 60); driver.step(160); });
  expect(card.style.transform).toContain('translateX(50px)');
});

test('an axis-locked drag preserves perpendicular whileDrag transforms', () => {
  const view = render(<motion.div data-testid="card" initial={{ y: 0 }} animate={{ y: 0 }} whileDrag={{ y: -12 }} transition={{ duration: 100 }} drag="x" dragMomentum={false}/>);
  const card = view.getByTestId('card'); const stream = pointer(card);
  act(() => { stream.down(0, 0, 0); stream.move(40, 0, 20); driver.step(120); });
  expect(card.style.transform).toContain('translateX(40px)');
  expect(card.style.transform).toContain('translateY(-12px)');
});

test('whileTap does not override whileDrag after later pointer moves', () => {
  const view = render(<motion.div data-testid="card" initial={{ scale: 1 }} animate={{ scale: 1 }} whileTap={{ scale: .9 }} whileDrag={{ scale: 1.1 }} transition={{ duration: 100 }} drag="x" dragMomentum={false}/>);
  const card = view.getByTestId('card'); const stream = pointer(card);
  act(() => { stream.down(0, 0, 0); stream.move(20, 0, 20); driver.step(120); });
  expect(card.style.transform).toContain('scale(1.1)');
  act(() => { stream.move(40, 0, 140); driver.step(240); });
  expect(card.style.transform).toContain('scale(1.1)');
});

test('whileTap animates in and returns from the interrupted visual value', () => {
  const view = render(<motion.button data-testid="button" initial={{ scale: 1 }} animate={{ scale: 1 }} whileTap={{ scale: .8 }} transition={{ duration: 100 }}/>); const button = view.getByTestId('button'); const stream = pointer(button);
  act(() => { stream.down(0, 0, 0); driver.step(50); }); expect(button.style.transform).toContain('scale(');
  const pressed = button.style.transform;
  act(() => { stream.up(0, 0, 50); driver.step(150); });
  expect(pressed).not.toBe('scale(1)'); expect(button.style.transform).toContain('scale(1)');
});

test('tap callback fires without a delayed click path', () => {
  const phases: string[] = []; const view = render(<motion.button data-testid="button" onTap={(event) => phases.push(event.phase)}/>); const button = view.getByTestId('button'); const stream = pointer(button);
  act(() => { stream.down(0, 0, 0); stream.up(2, 0, 20); }); expect(phases).toEqual(['ended']);
});

test('useDragControls follows a separate handle pointer stream with the element listener disabled', () => {
  function Example() { const controls = useDragControls(); return <><button data-testid="handle" onPointerDown={(event) => controls.start(event.nativeEvent)}>HANDLE</button><motion.div data-testid="card" drag="x" dragListener={false} dragMomentum={false} dragControls={controls}/></>; }
  const view = render(<StrictMode><Example/></StrictMode>); const handle = view.getByTestId('handle'); const card = view.getByTestId('card');
  const dispatch = (target: Element, type: string, x: number, time: number, buttons: number) => { const event = new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'touch', clientX: x, clientY: 0, buttons }); Object.defineProperty(event, 'timeStamp', { value: time }); target.dispatchEvent(event); };
  act(() => { dispatch(card, 'pointerdown', 0, 0, 1); dispatch(card, 'pointermove', 15, 10, 1); driver.step(10); });
  expect(card.style.transform).not.toContain('translateX(15px)');
  act(() => { fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'touch', clientX: 0, clientY: 0, buttons: 1 }); dispatch(handle, 'pointermove', 30, 20, 1); driver.step(20); dispatch(handle, 'pointerup', 30, 25, 0); });
  expect(card.style.transform).toContain('translateX(30px)'); view.unmount();
});

test('the handle reorder demo changes its list order by drag and keyboard', () => {
  const view = render(<Reorder/>);
  const order = () => view.getAllByRole('listitem').map((row) => row.textContent?.replace('⠿', ''));
  expect(order()).toEqual(['CAMERA', 'GRAPHICS', 'AUDIO']);

  const first = view.getAllByRole('listitem')[0]; Object.defineProperty(first, 'offsetHeight', { value: 29 });
  const handle = view.getByRole('button', { name: 'Move CAMERA, position 1 of 3' }); const stream = pointer(handle);
  act(() => { stream.down(0, 0, 0); stream.move(0, 36, 20); driver.step(20); stream.up(0, 36, 30); });
  expect(order()).toEqual(['GRAPHICS', 'CAMERA', 'AUDIO']);

  act(() => { fireEvent.keyDown(view.getByRole('button', { name: 'Move CAMERA, position 2 of 3' }), { key: 'ArrowUp' }); });
  expect(order()).toEqual(['CAMERA', 'GRAPHICS', 'AUDIO']);
});

test('the reorder binding reads the latest index after a keyboard rerender', () => {
  const view = render(<Reorder/>);
  act(() => { fireEvent.keyDown(view.getByRole('button', { name: 'Move CAMERA, position 1 of 3' }), { key: 'ArrowDown' }); });
  expect(view.getAllByRole('listitem').map((row) => row.textContent?.replace('⠿', ''))).toEqual(['GRAPHICS', 'CAMERA', 'AUDIO']);

  const first = view.getAllByRole('listitem')[0]; Object.defineProperty(first, 'offsetHeight', { value: 29 });
  const handle = view.getByRole('button', { name: 'Move GRAPHICS, position 1 of 3' }); const stream = pointer(handle);
  act(() => { stream.down(0, 0, 0); stream.move(0, 36, 20); driver.step(20); stream.up(0, 36, 30); });
  expect(view.getAllByRole('listitem').map((row) => row.textContent?.replace('⠿', ''))).toEqual(['CAMERA', 'GRAPHICS', 'AUDIO']);
});

test('the fader demo keeps its displayed and accessible levels in sync with pointer movement', () => {
  const view = render(<GestureGallery/>);
  const slider = view.getByRole('slider', { name: 'Intensity level' });
  const fader = slider.closest('.bound-fader');
  expect(slider.getAttribute('aria-valuenow')).toBe('62');
  expect(fader?.textContent).toContain('062 / 100');

  const stream = pointer(slider);
  act(() => { stream.down(0, 0, 0); stream.move(0, 24, 20); });
  expect(slider.getAttribute('aria-valuenow')).toBe('42');
  expect(fader?.textContent).toContain('042 / 100');

  act(() => { fireEvent.keyDown(slider, { key: 'ArrowUp' }); });
  expect(slider.getAttribute('aria-valuenow')).toBe('47');
  expect(fader?.textContent).toContain('047 / 100');
});

test('the pull-to-refresh demo reports its threshold and springs back after release', async () => {
  const view = render(<GestureGallery/>);
  const pull = view.getByText(/PULL TO REFRESH/);
  const stream = pointer(pull);
  act(() => { stream.down(0, 0, 0); stream.move(0, 60, 20); driver.step(20); });
  expect(pull.textContent).toContain('RELEASE TO REFRESH');
  expect(pull.style.transform).toContain('translateY(60px)');

  await act(async () => { stream.up(0, 60, 32); await Promise.resolve(); driver.step(2000); });
  expect(pull.textContent).toContain('PULL TO REFRESH');
  expect(pull.style.transform).toContain('translateY(0px)');
});

test('the carousel demo handles horizontal wheel paging but leaves vertical scrolling alone', () => {
  const view = render(<GestureGallery/>);
  const rail = view.getByRole('slider', { name: 'Carousel position' });
  const horizontal = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 90, deltaY: 0 });
  act(() => { rail.dispatchEvent(horizontal); });
  expect(horizontal.defaultPrevented).toBe(true);
  expect(rail.style.transform).toBe('translateX(-90px)');
  expect(rail.getAttribute('aria-valuenow')).toBe('-90');

  const vertical = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 0, deltaY: 90 });
  act(() => { rail.dispatchEvent(vertical); });
  expect(vertical.defaultPrevented).toBe(false);
  expect(rail.style.transform).toBe('translateX(-90px)');
});

test('timeline editor keyboard movement uses the same ten-pixel grid as pointer snapping', () => {
  const view = render(<EditorLab/>);
  const marker = view.getByRole('slider', { name: 'CAMERA marker' });
  expect(marker.getAttribute('aria-valuenow')).toBe('18');
  act(() => { fireEvent.keyDown(marker, { key: 'ArrowRight' }); });
  expect(marker.getAttribute('aria-valuenow')).toBe('28');
});

test('the swipe demo uses projected velocity when deciding dismissal', () => {
  const view = render(<GestureGallery/>);
  const row = view.getByRole('slider', { name: 'Dismiss item' });
  const stream = pointer(row);
  act(() => { stream.down(0, 0, 0); stream.move(-24, 0, 12); stream.up(-24, 0, 16); });
  expect(view.getByText('RELEASED')).toBeTruthy();
});

test('the multi-output control label reflects whether every output is playing', () => {
  const view = render(<MultiOutputLab/>);
  const pause = view.getByRole('button', { name: 'Pause every output' });
  act(() => { fireEvent.click(pause); });
  const play = view.getByRole('button', { name: 'Play every output' });
  act(() => { fireEvent.click(play); });
  expect(view.getByRole('button', { name: 'Pause every output' })).toBeTruthy();
});

test('motion elements ask for no more touch-action than their gestures need, and give it back', () => {
  const view = render(<>
    <motion.button data-testid="tap" style={{ touchAction: 'pan-y pinch-zoom' }} onTap={() => {}} whileTap={{ scale: .9 }}/>
    <motion.div data-testid="drag" drag="x" onTap={() => {}} whileTap={{ scale: .9 }}/>
    <motion.div data-testid="free" drag/>
    <motion.div data-testid="hover" whileHover={{ scale: 1.1 }}/>
  </>);
  const tap = view.getByTestId('tap'); const drag = view.getByTestId('drag');
  // Regression: any gesture prop set touch-action: none, so a tappable element could not be scrolled from.
  expect(tap.style.touchAction).toBe('manipulation');
  // A press, a tap and a drag binding share the element: the strictest of the three applies.
  expect(drag.style.touchAction).toBe('pan-y');
  expect(view.getByTestId('free').style.touchAction).toBe('none');
  // (jsdom reports a touch-action that was never written as undefined.)
  expect(view.getByTestId('hover').style.touchAction ?? '').toBe('');
  view.unmount();
  expect(tap.style.touchAction).toBe('pan-y pinch-zoom');
  expect(drag.style.touchAction).toBe('');
});

test('a draggable motion element is a slider only when dragKeyboard is set', () => {
  const view = render(<>
    <motion.button data-testid="plain" drag="x" dragBounds={{ min: 0, max: 100 }} dragMomentum={false}/>
    <motion.div data-testid="keyed" drag="x" dragKeyboard dragBounds={{ min: 0, max: 100 }} dragMomentum={false}/>
  </>);
  const plain = view.getByTestId('plain'); const keyed = view.getByTestId('keyed');
  expect(plain.hasAttribute('role')).toBe(false); expect(plain.hasAttribute('aria-valuenow')).toBe(false);
  expect(fireEvent.keyDown(plain, { key: ' ' })).toBe(true);
  expect(fireEvent.keyDown(plain, { key: 'ArrowRight' })).toBe(true);

  expect(keyed.getAttribute('role')).toBe('slider'); expect(keyed.getAttribute('tabindex')).toBe('0');
  // fireEvent returns false when the event was cancelled: the arrow is handled, Enter is not.
  act(() => { expect(fireEvent.keyDown(keyed, { key: 'ArrowRight', shiftKey: true })).toBe(false); });
  expect(keyed.getAttribute('aria-valuenow')).toBe('10');
  expect(keyed.style.transform).toContain('translateX(10px)');
  expect(fireEvent.keyDown(keyed, { key: 'Enter' })).toBe(true);
});

// ---- who moves what ---------------------------------------------------------------

const quick = { duration: 100, easing: 'linear' } as const;
/** The whole frames of `duration`, inside React's `act`. */
const run = (duration: number) => act(() => { for (let time = 0; time < duration; time += 10) driver.advance(10); });
/** The mouse moving onto an element, or off it. */
const hover = (element: Element, on = true) => act(() => { element.dispatchEvent(new PointerEvent(on ? 'pointerenter' : 'pointerleave', { pointerType: 'mouse', pointerId: 9 })); });
const setup = (Element: typeof motion.div, props: React.ComponentProps<typeof motion.div>, wrap: (child: React.ReactNode) => React.ReactNode = (child) => child) => {
  const tree = (extra = {}) => wrap(<Element data-testid="t" transition={quick} {...props} {...extra}/>);
  const view = render(<>{tree()}</>); const element = view.getByTestId('t');
  return { element, style: element.style, render: (extra: React.ComponentProps<typeof motion.div>) => view.rerender(<>{tree(extra)}</>), view };
};

describe.each([['', (child: React.ReactNode) => child], [' in StrictMode', (child: React.ReactNode) => <StrictMode>{child}</StrictMode>]] as const)('states%s', (_name, wrap) => {
  test('a state goes back to what `animate` says when it ends, not to what it said when the element was mounted', () => {
    const { element, style, render } = setup(motion.div, { initial: { x: 0, opacity: 1 }, animate: { x: 0, opacity: 1 }, whileHover: { opacity: .5 } }, wrap);
    run(200); render({ animate: { x: 200, opacity: .8 } }); run(200);
    expect([style.transform, style.opacity]).toEqual(['translateX(200px)', '0.8']);
    // Regression: both hovering and leaving animated everything to the first target, x: 0 and opacity: 1.
    hover(element); run(200); expect([style.transform, style.opacity]).toEqual(['translateX(200px)', '0.5']);
    hover(element, false); run(200); expect([style.transform, style.opacity]).toEqual(['translateX(200px)', '0.8']);
  });

  test('a change of `animate` during a state is there when the state ends, and leaves the state alone until then', () => {
    const { element, style, render } = setup(motion.div, { initial: { x: 0, opacity: 1 }, animate: { x: 0, opacity: 1 }, whileHover: { opacity: .5 } }, wrap);
    run(200); hover(element); run(200); render({ animate: { x: 100, opacity: .2 } }); run(50);
    expect(style.opacity).toBe('0.5'); run(150);
    expect([style.transform, style.opacity]).toEqual(['translateX(100px)', '0.5']);
    hover(element, false); run(200); expect(style.opacity).toBe('0.2');
  });

  test('a state that starts while `animate` is still running does not touch what it does not set', () => {
    const { element, style } = setup(motion.div, { initial: { x: 0, opacity: 0 }, animate: { x: 100, opacity: 1 }, whileHover: { opacity: .5 } }, wrap);
    run(50); expect(style.transform).toBe('translateX(50px)');
    // Regression: the state animated `x` to its target as well, over its own 100ms, and the two took turns.
    hover(element); const seen: string[] = []; for (let step = 0; step < 5; step += 1) { run(10); seen.push(style.transform); }
    expect(seen).toEqual([60, 70, 80, 90, 100].map((x) => `translateX(${x}px)`));
    run(100); expect(style.opacity).toBe('0.5');
    hover(element, false); run(200); expect([style.transform, style.opacity]).toEqual(['translateX(100px)', '1']);
  });
});

test.each([['an element', motion.div, { initial: { opacity: 0, y: 40 }, whileInView: { opacity: 1, y: 0 } }], ['Reveal', Reveal as unknown as typeof motion.div, {}]])('a state on %s that was revealed keeps it revealed', (_name, Element, props) => {
  const { element, style } = setup(Element, { ...props, whileHover: { scale: 1.1 } });
  run(200); expect(style.opacity).toBe('1');
  // Regression: hovering animated the element back to how it was before it was revealed, which is invisible.
  hover(element); run(200); expect([style.opacity, style.transform]).toEqual(['1', 'translateY(0px) scale(1.1)']);
  hover(element, false); run(200); expect([style.opacity, style.transform]).toEqual(['1', 'translateY(0px) scale(1)']);
});

test('a state whose style changes while it is on goes to the new one, and still ends', () => {
  const { element, style, render } = setup(motion.div, { whileHover: { scale: 1.1 } });
  hover(element); run(200); expect(style.transform).toBe('scale(1.1)');
  render({ whileHover: { scale: 1.3 } }); run(200); expect(style.transform).toBe('scale(1.3)');
  // Regression: the gesture was bound anew and had forgotten that the pointer was there, so the element stayed large.
  hover(element, false); run(200); expect(style.transform).toBe('scale(1)');
  hover(element); run(200); render({ whileHover: undefined }); run(200); expect(style.transform).toBe('scale(1)');
});

test('a drag, a tap, focus and a hover come in that order where they set the same key', () => {
  const { element, style } = setup(motion.button as unknown as typeof motion.div, { tabIndex: 0, whileHover: { scale: 1.1, opacity: .9 }, whileFocus: { scale: 1.2 }, whileTap: { scale: 1.3 }, whileDrag: { scale: 1.4 }, drag: 'x', dragMomentum: false });
  const stream = pointer(element, { type: 'mouse' }); const scale = () => /scale\((.*)\)/.exec(style.transform)?.[1];
  hover(element); run(200); expect(scale()).toBe('1.1');
  act(() => element.focus()); run(200); expect(scale()).toBe('1.2');
  act(() => stream.down(0, 0, 0)); run(200); expect(scale()).toBe('1.3');
  act(() => stream.move(20, 0, 10)); run(200); expect([scale(), style.opacity]).toEqual(['1.4', '0.9']);
  act(() => stream.up(20, 0, 20)); run(200); expect(scale()).toBe('1.2');
  act(() => element.blur()); run(200); expect(scale()).toBe('1.1');
  hover(element, false); run(200); expect(scale()).toBe('1');
});

test('a key that only a state sets is the page\'s again afterwards', () => {
  const sheet = document.createElement('style'); sheet.textContent = '.card { opacity: .9 } .card.dim { opacity: .4 }'; document.head.append(sheet);
  const { element, style, render } = setup(motion.div, { className: 'card', whileHover: { opacity: .5, width: 200 }, style: { width: 160 } });
  hover(element); run(200); expect([style.opacity, style.width]).toEqual(['0.5', '200px']);
  hover(element, false); run(50); expect(style.opacity).toBe('0.7'); run(150);
  // Regression: what had been measured when the element was mounted stayed on it for good, over any change of class or style.
  expect([style.opacity, style.width, getComputedStyle(element).opacity]).toEqual(['', '160px', '0.9']);
  render({ className: 'card dim', style: { width: 80 } }); expect(getComputedStyle(element).opacity).toBe('0.4');
  hover(element); run(200); hover(element, false); run(50); expect([style.opacity, style.width]).toEqual(['0.45', '140px']); run(150);
  expect([style.opacity, style.width]).toEqual(['', '80px']);
  // Changed while the state is on, it is still where the way back leads.
  hover(element); run(200); render({ className: 'card', style: { width: 80 } }); hover(element, false); run(50); expect(style.opacity).toBe('0.7'); run(150);
  sheet.remove();
});

test.each([
  ['a property the page wrote as part of a shorthand', { background: 'rgb(0, 0, 255)' }, { backgroundColor: 'rgb(255, 0, 0)' }, 'background-color', 'rgb(0, 0, 255)', 'rgb(255, 0, 0)'],
  ['a shorthand over a property the page wrote', { marginLeft: 8 }, { margin: '20px' }, 'margin-left', '8px', '20px'],
])('a state that sets %s gives it back', (_name, style, whileHover, property, before, during) => {
  const { element, style: inline } = setup(motion.div, { whileHover, style }); const written = inline.cssText;
  expect(inline.getPropertyValue(property)).toBe(before);
  hover(element); run(200); expect(inline.getPropertyValue(property)).toBe(during);
  hover(element, false); run(200); expect(inline.getPropertyValue(property)).toBe(before);
  expect(getComputedStyle(element).getPropertyValue(property)).toBe(before); expect(inline.length).toBe(Object.assign(document.createElement('i'), { style: written }).style.length);
});

test('what the page writes inline itself is what a state gives back, also when it writes it meanwhile', () => {
  const { element, style, render } = setup(motion.div, { whileHover: { width: 200, opacity: .5 }, style: { width: 100 } }); style.setProperty('opacity', '0.9', 'important');
  hover(element); run(200); expect([style.width, style.opacity]).toEqual(['200px', '0.5']);
  hover(element, false); run(200); expect([style.width, style.opacity, style.getPropertyPriority('opacity')]).toEqual(['100px', '0.9', 'important']);
  // While the state is at rest.
  hover(element); run(200); render({ style: { width: 120 } }); hover(element, false); run(50); expect(style.width).toBe('160px'); run(150); expect(style.width).toBe('120px');
  // On the way there.
  hover(element); run(50); render({ style: { width: 140 } }); run(150); expect(style.width).toBe('200px'); hover(element, false); run(200); expect(style.width).toBe('140px');
});

test('a state that comes back before the last one has gone still ends where it began', () => {
  const { element, style } = setup(motion.div, { whileHover: { width: 200 }, style: { width: 100 } });
  hover(element); run(200); hover(element, false); run(30); expect(style.width).toBe('170px');
  hover(element); run(200); expect(style.width).toBe('200px');
  hover(element, false); run(200); expect(style.width).toBe('100px');
});

test('with motion reduced a state is on and off at once', () => {
  const { element, style } = setup(motion.div, { style: { width: 100 }, animate: { opacity: 1 }, whileHover: { width: 200, opacity: .5 } }, (child) => <MotionConfig reducedMotion="always">{child}</MotionConfig>);
  hover(element); expect([style.width, style.opacity]).toEqual(['200px', '0.5']);
  hover(element, false); expect([style.width, style.opacity]).toEqual(['100px', '1']);
});

test('an element that is focused when it appears is in its focus state', () => {
  const { style } = setup(motion.input as unknown as typeof motion.div, { autoFocus: true, whileFocus: { scale: 1.2 } } as React.ComponentProps<typeof motion.div>);
  run(200); expect(style.transform).toBe('scale(1.2)');
});

test('a state transition runs once, whatever the transition repeats', () => {
  const { element, style } = setup(motion.div, { whileHover: { scale: 2 }, transition: { ...quick, repeat: Infinity, direction: 'reverse' } });
  hover(element); run(50); expect(style.transform).toBe('scale(1.5)'); run(1000); expect(style.transform).toBe('scale(2)');
});

test('`animate` starts a key that `initial` leaves out from where the element is', () => {
  const { style } = setup(motion.div, { initial: { opacity: 0 }, animate: { opacity: 1, x: 100 } });
  // Regression: `x` had nothing to start from and was at 100 from the first frame.
  run(50); expect([style.opacity, style.transform]).toEqual(['0.5', 'translateX(50px)']);
});

// ---- drag and animate -------------------------------------------------------------

test('a drag starts from where `animate` has moved the element', () => {
  const { element, style, render } = setup(motion.div, { drag: 'x', dragMomentum: false, initial: { x: 0 }, animate: { x: 0 } }); const stream = pointer(element, { type: 'mouse' });
  render({ animate: { x: 200 } }); run(200); expect(style.transform).toBe('translateX(200px)');
  // Regression: the drag still counted from 0, and the element jumped there.
  act(() => { stream.down(0, 0, 0); stream.move(10, 0, 10); }); run(10); expect(style.transform).toBe('translateX(210px)');
  act(() => stream.up(10, 0, 20)); run(200); expect(style.transform).toBe('translateX(210px)');
  render({ animate: { x: 50 } }); run(200); expect(style.transform).toBe('translateX(50px)');
  act(() => { stream.down(0, 0, 1000); stream.move(-20, 0, 1010); stream.up(-20, 0, 1020); }); run(20); expect(style.transform).toBe('translateX(30px)');
});

test('a drag takes an axis from an animation in progress, and `animate` takes it back from a glide', async () => {
  const { element, style, render } = setup(motion.div, { drag: 'x', initial: { x: 0 }, animate: { x: 100 } }); const stream = pointer(element, { type: 'mouse' }); const x = () => parseFloat(style.transform.slice('translateX('.length));
  run(50); act(() => { stream.down(0, 0, 0); stream.move(5, 0, 10); }); run(10); const caught = x(); expect(caught).toBeGreaterThan(50); expect(caught).toBeLessThan(75);
  run(200); expect(x()).toBe(caught);
  // (A glide starts on the next microtask.)
  await act(async () => { stream.move(25, 0, 20); stream.move(45, 0, 30); stream.up(65, 0, 40); }); run(50); const gliding = x(); run(50); expect(x()).toBeGreaterThan(gliding);
  render({ animate: { x: -40 } }); run(100); expect(x()).toBe(-40); run(1000); expect(x()).toBe(-40);
});

test('a drag that follows a transform from the page begins there', () => {
  const { element, style } = setup(motion.div, { drag: 'x', dragMomentum: false, style: { transform: 'translateX(50px)' } }); const stream = pointer(element, { type: 'mouse' });
  act(() => { stream.down(0, 0, 0); stream.move(10, 0, 10); }); run(10); expect(style.transform).toBe('translateX(60px)');
});

test('a render in the middle of a drag, with other options, does not interrupt it', () => {
  const drags: number[] = [];
  function Example() {
    const [count, setCount] = useState(0);
    // Written inline, every one of these is new on each render.
    return <motion.div data-testid="t" drag="x" dragMomentum={{ timeConstant: 200 }} dragBounds={{ min: 0, max: 1000 - count }} dragElastic={count % 2 ? .1 : .2} dragSnap={(value) => Math.round(value / (count ? 100 : 7)) * (count ? 100 : 7)}
      whileDrag={{ opacity: 1 - count / 100 }} onDrag={(event) => { drags.push(event.offset.x); setCount((value) => value + 1); }}/>;
  }
  const view = render(<Example/>); const element = view.getByTestId('t'); const stream = pointer(element, { type: 'mouse' });
  act(() => stream.down(0, 0, 0)); for (let step = 1; step <= 5; step += 1) act(() => stream.move(step * 20, 0, step * 16)); run(10);
  // Regression: the binding was disposed of and made again by the first of them, without the pointer.
  expect(drags).toEqual([20, 40, 60, 80, 100]); expect(element.style.transform).toBe('translateX(100px)');
  act(() => { stream.move(100, 0, 1000); stream.up(100, 0, 1200); }); run(2000);
  // And the snap is the one of the last render.
  expect(element.style.transform).toBe('translateX(100px)');
});

test('controls.cancel() after a drag leaves the element where it was put', async () => {
  let controls!: ReturnType<typeof useDragControls>;
  function Example() { controls = useDragControls(); return <motion.div data-testid="t" drag="x" dragMomentum={false} dragControls={controls}/>; }
  const element = render(<Example/>).getByTestId('t'); const stream = pointer(element, { type: 'mouse' });
  await act(async () => { stream.down(0, 0, 0); stream.move(100, 0, 10); stream.up(100, 0, 20); }); run(100);
  // Regression: it sprang back to where the drag had begun.
  await act(async () => controls.cancel()); run(1000);
  expect(element.style.transform).toBe('translateX(100px)');
});

// ---- taps and hooks ---------------------------------------------------------------

test('a drag is not a tap on the same element, and the keyboard taps a button', () => {
  const calls: string[] = [];
  const view = render(<motion.button data-testid="t" drag="x" dragMomentum={false} onTap={(event) => calls.push(`tap ${event.pointers}`)} onDragEnd={() => calls.push('drag')}/>); const button = view.getByTestId('t'); const stream = pointer(button, { type: 'mouse' });
  act(() => { stream.down(0, 0, 0); stream.move(7, 0, 10); stream.up(7, 0, 20); }); expect(calls).toEqual(['drag']);
  // What a browser makes of Enter or Space on a button: a click with no detail.
  fireEvent.click(button, { detail: 0 }); expect(calls).toEqual(['drag', 'tap 0']);
});

test('useGesture binds anew when a dependency changes, a function too, and only then', () => {
  const taps: string[] = []; let made = 0;
  function Example({ callback, other, extra = [] }: { callback: () => void; other?: unknown; extra?: unknown[] }) {
    const ref = useRef<HTMLDivElement>(null);
    useGesture(ref, () => { made += 1; const tap = tapRecognizer(); tap.subscribe(callback); return [tap]; }, [callback, other, ...extra]);
    return <div data-testid="t" ref={ref}/>;
  }
  const first = () => { taps.push('first'); }; const second = () => { taps.push('second'); };
  const view = render(<Example callback={first}/>); const stream = pointer(view.getByTestId('t')); const tap = (t: number) => { stream.down(0, 0, t); stream.up(0, 0, t + 10); };
  tap(0); view.rerender(<Example callback={first}/>); expect(made).toBe(1);
  // Regression: functions were left out of the comparison, so the callback stayed the first one.
  view.rerender(<Example callback={second}/>); tap(1000);
  expect(taps).toEqual(['first', 'second']); expect(made).toBe(2);
  // By identity, like React: NaN is NaN, an equal object is another one, and a symbol or a bigint is as good as any. The list may grow.
  view.rerender(<Example callback={second} other={NaN}/>); view.rerender(<Example callback={second} other={NaN}/>); expect(made).toBe(3);
  view.rerender(<Example callback={second} other={{}}/>); view.rerender(<Example callback={second} other={{}}/>); expect(made).toBe(5);
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  view.rerender(<Example callback={second} other={1n} extra={[Symbol('a')]}/>); expect(made).toBe(6); expect(error).not.toHaveBeenCalled(); error.mockRestore();
});

test('useVelocity comes to 0 when the value stands still', () => {
  const value = new MotionValue<number>(0); let velocity!: MotionValue<number>; const seen: number[] = [];
  function Example() { velocity = useVelocity(value) as MotionValue<number>; return null; }
  const view = render(<Example/>); velocity.subscribe(() => seen.push(velocity.get()));
  const idle = () => { const { requests } = driver; driver.advance(10); driver.advance(10); return driver.requests === requests; };
  act(() => { driver.advance(10); value.set(0); driver.advance(10); value.set(20); }); expect(velocity.get()).toBeCloseTo(2, 6);
  // Regression: nothing is written when a value stops, and the last velocity stayed.
  act(() => { for (let step = 0; step < 10; step += 1) driver.advance(10); }); expect(velocity.get()).toBe(0); expect(seen.at(-1)).toBe(0);
  // It stops looking then, and looks again when the value moves.
  expect(idle()).toBe(true);
  act(() => { value.set(20); driver.advance(10); value.set(10); }); expect(velocity.get()).toBeLessThan(0);
  view.unmount(); expect(idle()).toBe(true);
});
