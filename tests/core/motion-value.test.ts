import { describe, expect, test } from 'vitest';
import { MotionValue } from '@dhaakon/motion';
import { createTestScheduler, installFrameDriver } from '@dhaakon/motion/testing';

test('MotionValue derives scalar and component velocity from timestamped writes', () => {
  const scalar = new MotionValue<number>(0);
  scalar.set(0, 0); scalar.set(40, 40);
  expect(scalar.velocity).toBe(1);
  expect(scalar.updatedAt).toBe(40);

  const vector = new MotionValue({ x: 0, y: 5 });
  vector.set({ x: 0, y: 5 }, 0); vector.set({ x: 20, y: -5 }, 10);
  expect(vector.velocity).toEqual({ x: 2, y: -1 });
});

test('setWithVelocity preserves analytic velocity and a tween hands velocity to physics', () => {
  const value = new MotionValue<number>(0);
  value.setWithVelocity(10, 2.5, 40);
  expect(value.velocity).toBe(2.5);

  const { driver, scheduler } = createTestScheduler();
  value.set(0, 0);
  value.animate(300, { duration: 300, easing: 'linear', scheduler });
  driver.step(150);
  expect(value.get()).toBe(150);
  expect(value.velocity).toBeCloseTo(1, 6);
});

test('starting a new physics animation cancels the previous one', () => {
  const { driver, scheduler } = createTestScheduler();
  const value = new MotionValue<number>(0);
  const spring = value.spring(100, { scheduler });
  driver.step(40);
  const grabbed = value.get();
  const inertia = value.decay({ scheduler, velocity: 1 });
  expect(spring.isAnimating).toBe(false);
  expect(value.get()).toBe(grabbed);
  value.stop();
  expect(inertia.isAnimating).toBe(false);
});

test('a value that has stood still for 50 ms has no velocity', async () => {
  const { driver, restore } = installFrameDriver();
  try {
    const value = new MotionValue(0);
    driver.time = 100; value.set(0);
    driver.time = 116; value.set(100);
    expect(value.velocity).toBe(6.25);
    driver.time = 160;
    expect(value.velocity).toBe(6.25);
    driver.time = 616;
    expect(value.velocity).toBe(0);
    // What takes over from here starts from rest.
    const glide = value.decay();
    expect(glide.initialVelocity).toBe(0);
    value.stop();
    value.setWithVelocity(50, 3);
    driver.time = 1200;
    expect(value.velocity).toBe(0);
    expect(value.spring(50).totalDuration).toBe(0);
    value.stop();
  } finally { restore(); }
});

describe('velocity is measured over 8 ms or more', () => {
  const written = (writes: Array<[value: number, time: number]>) => { const value = new MotionValue<number>(writes[0][0]); for (const [next, time] of writes) value.set(next, time); return value; };

  test('a write right behind a frame does not count as the distance since that frame in no time', () => {
    // Regression: this was 40 units per millisecond, the last 8 divided by 0.2 ms.
    expect(written([[0, 0], [16, 16], [32, 32], [40, 32.2]]).velocity).toBeCloseTo(24 / 16.2, 9);
  });

  test('writes that arrive in bursts, a few to a frame, have the speed they move at', () => {
    const samples = Array.from({ length: 40 }, (_, index): [number, number] => [index * 4, Math.floor(index / 4) * 16 + (index % 4) * 0.01]);
    // Regression: 400.
    expect(written(samples).velocity).toBeCloseTo(1, 9);
  });

  test('a burst after standing still says nothing about speed', () => {
    // Regression: 4000 units per second for a wheel that turned four notches at once.
    expect(written([[1, 0], [1, 100], [1.4, 900], [1.8, 900.1], [2.2, 900.2]]).velocity).toBe(0);
    expect(written([[1, 0], [1.4, 0.1], [1.8, 0.2]]).velocity).toBe(0);
  });

  test('writes closer together than that add up', () => {
    const value = new MotionValue<number>(0); value.set(0, 0);
    for (let time = 2; time <= 100; time += 2) { value.set(time * 3, time); expect(value.velocity).toBeCloseTo(time < 8 ? 0 : 3, 9); }
    // It turned round 12 ms ago, and what was before that has no part in it.
    for (let time = 102; time <= 112; time += 2) value.set(300 - (time - 100), time);
    expect(value.velocity).toBeCloseTo(-1, 9);
  });

  test('frames that are far apart still have a speed when something follows close behind', () => {
    expect(written([[0, 0], [47, 47], [52, 52]]).velocity).toBeCloseTo(1, 9);
    expect(written([[0, 0], [51, 51], [56, 56]]).velocity).toBe(0);
  });

  test('a time that goes backwards starts over', () => {
    const value = written([[0, 100], [16, 116], [20, 10]]); expect(value.velocity).toBe(0);
    value.set(40, 20); expect(value.velocity).toBe(2);
  });
});

test('an animation in progress keeps its velocity however far apart its frames are', () => {
  const { driver, restore } = installFrameDriver();
  try {
    const value = new MotionValue<number>(0);
    value.animate(1000, { duration: 1000, easing: 'linear' });
    driver.step(100); driver.time = 400; // no frame for 300 ms
    expect(value.velocity).toBeCloseTo(1, 6);
    const spring = value.spring(0);
    expect(spring.initialVelocity).toBeCloseTo(1, 6);
    value.stop();
  } finally { restore(); }
});
