import { describe, expect, test } from 'vitest';
import { InertiaItem, SpringItem, Timeline, loadSheet, projectFling, rubberband, saveSheet, snapTo, stiffnessFor } from '@dhaakon/motion';
import { createTestScheduler } from '@dhaakon/motion/testing';

test('closed-form spring starts continuously and settles at its target', () => {
  const spring = new SpringItem({ from: 10, to: 100, velocity: 1.25, stiffness: 170, damping: 26 });
  spring.sampleAt(0);
  expect(spring.value).toBeCloseTo(10, 8);
  expect(spring.velocity).toBeCloseTo(1.25, 8);
  expect(spring.totalDuration).toBeGreaterThan(0);
  spring.sampleAt(spring.totalDuration);
  expect(spring.value).toBe(100);
  expect(spring.velocity).toBe(0);
});

test('inertia projection, snapping, and sampling share the exponential endpoint', () => {
  expect(projectFling(20, 1, 325)).toBe(345);
  expect(snapTo([0, 100, 200, 300], 20, .8, 325)).toBe(300);
  const inertia = new InertiaItem({ from: 20, velocity: 1, power: 1, timeConstant: 325 });
  inertia.sampleAt(inertia.totalDuration);
  expect(inertia.value).toBeCloseTo(345, 6);
});

test('rubberband is monotonic and remains within one dimension of the boundary', () => {
  const values = [101, 120, 180, 400].map((value) => rubberband(value, 0, 100, .55, 300));
  expect(values).toEqual([...values].sort((a, b) => a - b));
  expect(values.every((value) => value > 100 && value < 400)).toBe(true);
});

test('physics items are timeline-scrubbable and round-trip through cue sheets', () => {
  const target = { set: (_value: number) => {} };
  const timeline = loadSheet({
    $schema: 'dhaakon-motion/cue-sheet/2', frameRate: 24,
    items: [
      { type: 'spring', target: 'x', from: 0, to: 100, velocity: 1 },
      { type: 'inertia', target: 'y', from: 0, velocity: .5, power: 1 },
    ],
  }, { targets: { x: target.set, y: target.set } });
  expect(timeline).toBeInstanceOf(Timeline);
  timeline.sampleAt(timeline.duration / 2);
  const saved = saveSheet(timeline);
  expect(saved.items.map((item) => item.type)).toEqual(['spring', 'inertia']);
  expect(saveSheet(loadSheet(saved, { targets: { x: target.set, y: target.set } }))).toEqual(saved);
});

describe('a spring looks the same whatever its scale', () => {
  const shape = (options: Partial<ConstructorParameters<typeof SpringItem<number>>[0]>, to: number) => {
    const spring = new SpringItem<number>({ from: 0, to, ...options });
    let peak = 0;
    for (let time = 0; time <= spring.totalDuration; time += 1) { spring.sampleAt(time); peak = Math.max(peak, spring.value); }
    return { duration: spring.totalDuration, overshoot: peak / to - 1 };
  };
  test.each([[300, 10], [200, 8], [400, 15], [170, 26]])('stiffness %i, damping %i', (stiffness, damping) => {
    const large = shape({ stiffness, damping }, 100);
    for (const to of [1, 0.2]) {
      const small = shape({ stiffness, damping }, to);
      expect(small.duration).toBeCloseTo(large.duration, 0);
      expect(small.overshoot).toBeCloseTo(large.overshoot, 6);
    }
  });

  test('a spring over 0..1 rings: opacity and scale used to stop at the first pass near the target', () => {
    const { duration, overshoot } = shape({ stiffness: 300, damping: 10 }, 1);
    expect(overshoot).toBeCloseTo(0.388, 2);
    expect(duration).toBeGreaterThan(1000);
  });

  test('each channel of a vector is held to its own travel', () => {
    const both = new SpringItem({ from: { x: 0, opacity: 0 }, to: { x: 100, opacity: 1 }, stiffness: 300, damping: 10 });
    expect(both.totalDuration).toBeCloseTo(shape({ stiffness: 300, damping: 10 }, 100).duration, 0);
    both.sampleAt(both.totalDuration - 1);
    expect(Math.abs((both.value as { opacity: number }).opacity - 1)).toBeLessThan(2e-4);
  });

  test('explicit rest thresholds are still absolute', () => {
    expect(shape({ restDelta: 1, restSpeed: 1 }, 1).duration).toBe(0);
    expect(shape({ restDelta: 0.5, restSpeed: 0.5 }, 100).duration).toBeLessThan(shape({}, 100).duration);
  });

  test('a spring that has nowhere to go and is not moving takes no time', () => {
    expect(new SpringItem({ from: 5, to: 5 }).totalDuration).toBe(0);
    expect(new SpringItem({ from: 5, to: 5, velocity: 0.01 }).totalDuration).toBeGreaterThan(500);
  });
});

describe('a spring given a duration', () => {
  test.each([[200, 0], [500, 0], [500, 0.3], [500, 1], [1000, 0.6]])('of %i ms with bounce %d runs for exactly that long and has settled by then', (duration, bounce) => {
    for (const to of [1, 100]) {
      const spring = new SpringItem<number>({ from: 0, to, duration, bounce });
      expect(spring.totalDuration).toBe(duration);
      spring.sampleAt(duration - 0.001);
      expect(Math.abs(spring.value - to) / to).toBeLessThanOrEqual(0.00101);
      // It uses the time it was given, rather than arriving early and waiting.
      spring.sampleAt(duration * 0.4);
      expect(Math.abs(spring.value - to) / to).toBeGreaterThan(0.01);
    }
  });

  test('stiffnessFor is the stiffness of that spring', () => {
    for (const bounce of [0, 0.2, 0.7]) {
      const damping = 2 * (1 - bounce * 0.82) * Math.sqrt(stiffnessFor(600, bounce, 2) * 2);
      const given = new SpringItem<number>({ from: 0, to: 1, duration: 600, bounce, mass: 2 });
      const built = new SpringItem<number>({ from: 0, to: 1, stiffness: stiffnessFor(600, bounce, 2), damping, mass: 2 });
      for (const time of [50, 150, 300]) { given.sampleAt(time); built.sampleAt(time); expect(given.value).toBeCloseTo(built.value, 9); }
    }
  });
});

test.each([[0.005], [0.2], [1], [3]])('a glide at %d units/ms comes to rest without a jump on its last frame', (velocity) => {
  const glide = new InertiaItem({ from: 0, velocity });
  let previous = 0;
  for (let time = 0; time < glide.totalDuration; time += 1000 / 60) { glide.sampleAt(time); previous = glide.value; }
  glide.sampleAt(glide.totalDuration);
  expect(glide.value).toBeCloseTo(velocity * 0.8 * 325, 9); // the default power and time constant
  expect(glide.value - previous).toBeLessThan(0.02);
  expect(glide.velocity).toBe(0);
});

test('an onUpdate that cancels or throws ends a physics run instead of being called for ever', async () => {
  const { driver, scheduler } = createTestScheduler();
  const errors: unknown[] = []; scheduler.onError = (error) => errors.push(error);
  let calls = 0;
  const failing = new SpringItem<number>({ from: 0, to: 1, duration: 100, scheduler, onUpdate: () => { calls += 1; throw new Error('draw failed'); } }).play();
  for (let i = 0; i <= 20; i += 1) driver.step(i * 16);
  await failing.finished;
  expect(failing.state).toBe('finished');
  expect(errors).toHaveLength(calls);
  expect(scheduler.size).toBe(0);

  const cancelled = new SpringItem<number>({ from: 0, to: 1, duration: 100, scheduler, onUpdate: () => { if (cancelled.elapsed >= 100) cancelled.cancel(); } }).play();
  for (let i = 0; i <= 20; i += 1) driver.advance(16);
  expect(cancelled.state).toBe('cancelled');
});
