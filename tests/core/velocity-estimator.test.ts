import { expect, test } from 'vitest';
import { VelocityEstimator } from '@dhaakon/motion/gesture';

test('weighted least-squares estimator recovers constant velocity with timestamp jitter', () => {
  const estimator = new VelocityEstimator();
  [0, 16.4, 32.1, 49.2, 65.7, 83.1].forEach((t) => estimator.push(2 * t, -.5 * t, t));
  expect(estimator.velocity(83.1).x).toBeCloseTo(2, 4);
  expect(estimator.velocity(83.1).y).toBeCloseTo(-.5, 4);
});

test('lift rule zeroes stale velocity after a pause', () => {
  const estimator = new VelocityEstimator();
  estimator.push(0, 0, 0); estimator.push(40, 0, 40);
  expect(estimator.velocity(40).x).toBeCloseTo(1, 6);
  expect(estimator.velocity(101)).toEqual({ x: 0, y: 0 });

  estimator.push(40, 0, 121); // pointer-up sample after an 81ms stationary pause
  expect(estimator.velocity(121)).toEqual({ x: 0, y: 0 });
});

test('a clock that is behind the newest sample gives that sample\'s velocity, not NaN', () => {
  const estimator = new VelocityEstimator();
  // event.timeStamp half a minute into the life of a page.
  [0, 16, 32, 48].forEach((elapsed) => estimator.push(2 * elapsed, -elapsed, 30_000 + elapsed));
  const atNewest = estimator.velocity(30_048);
  expect(atNewest.x).toBeCloseTo(2, 6);
  expect(atNewest.y).toBeCloseTo(-1, 6);

  // Regression: velocity(0) weighted these samples by exp(750), which is Infinity, and returned NaN.
  expect(estimator.velocity(0)).toEqual(atNewest);
  expect(estimator.velocity(30_040)).toEqual(atNewest);
  expect(estimator.velocity(Number.NaN)).toEqual(atNewest);
  expect(estimator.velocity(-Infinity)).toEqual(atNewest);
});
