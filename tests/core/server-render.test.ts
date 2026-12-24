import { expect, test } from 'vitest';
import { createElement, useRef } from 'react';
import { renderToString } from 'react-dom/server';
import { MotionValue } from '@dhaakon/motion';
import {
  Reveal, motion, useDrag, useDragControls, useGesture, useInView, useIsHovered, useIsPressed, useMotionValue, useMotionValueState, usePinch, useScrub, useTween, useVelocity,
} from '@dhaakon/motion/react';

// This project runs in Node, as a server does. The React tests have a DOM, and cannot see what needs one.
test('there is no DOM here', () => { expect([typeof document, typeof Element, typeof window]).toEqual(['undefined', 'undefined', 'undefined']); });

const x = new MotionValue<number>(5);
const hooks: Record<string, () => unknown> = {
  useMotionValue: () => useMotionValueState(useMotionValue(5)),
  useTween: () => useTween(5, 10).value,
  useInView: () => useInView()[1],
  // Regression: comparing `bounds` with `Element` threw "Element is not defined", so no page with a drag could be rendered.
  useDrag: () => useDrag(useRef<HTMLElement>(null), x, { axis: 'x' }).isDragging.get(),
  'useDrag with bounds': () => useDrag(useRef<HTMLElement>(null), x, { axis: 'x', bounds: { min: 0, max: 100 }, snap: [0, 100] }).isDragging.get(),
  useDragControls: () => typeof useDragControls().start,
  useGesture: () => useGesture(useRef<HTMLElement>(null), () => [], [x, () => {}]),
  usePinch: () => usePinch(useRef<HTMLElement>(null), { x }),
  useScrub: () => useScrub(useRef<HTMLElement>(null)),
  useVelocity: () => useVelocity(x).get(),
  useIsPressed: () => useIsPressed(useRef<HTMLElement>(null)),
  useIsHovered: () => useIsHovered(useRef<HTMLElement>(null)),
};
test.each(Object.keys(hooks))('%s renders on a server', (name) => {
  const Probe = () => { const result = hooks[name](); return createElement('i', null, String(result)); };
  expect(renderToString(createElement(Probe))).toMatch(/^<i>.*<\/i>$/);
});

test('a motion element with every gesture renders on a server, in its first state', () => {
  const everything = { initial: { opacity: 0, x: 4 }, animate: { opacity: 1, x: 0 }, whileHover: { scale: 1.1 }, whileTap: { scale: 0.9 }, whileFocus: { opacity: 0.8 }, whileDrag: { opacity: 0.5 }, drag: true, dragBounds: { min: 0, max: 10 }, onTap() {}, onPinch() {}, onPan() {}, onLongPress() {} };
  expect(renderToString(createElement(motion.div, everything, 'card'))).toBe('<div style="opacity:0;transform:translateX(4px)">card</div>');
  expect(renderToString(createElement(Reveal, null, 'card'))).toContain('opacity:0');
});
