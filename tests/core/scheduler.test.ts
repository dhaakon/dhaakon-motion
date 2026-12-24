import { test, expect } from 'vitest';
import { Tween } from '@dhaakon/motion';
import { FrameScheduler } from '@dhaakon/motion';
import { ManualDriver, createTestScheduler } from '@dhaakon/motion/testing';

test('many tweens share one requested animation frame', () => {
  const { driver, scheduler: loop } = createTestScheduler();
  new Tween({ from: 0, to: 1, duration: 100, scheduler: loop }).play();
  new Tween({ from: 0, to: 1, duration: 100, scheduler: loop }).play();
  expect(loop.size).toBe(2);
  expect(driver.requests).toBe(1);
});

test('setDriver swaps the time source without losing active tasks', () => {
  const first = new ManualDriver();
  const loop = new FrameScheduler(first);
  const seen: number[] = [];
  loop.add((time) => { seen.push(time); return true; });
  first.step(10);
  expect(seen).toEqual([10]);

  const second = new ManualDriver();
  loop.setDriver(second);
  first.step(999); // the old driver no longer has a pending callback; this is a no-op
  expect(seen).toEqual([10]);
  second.step(20);
  expect(seen).toEqual([10, 20]);
});

test('nor does the frame after it, which can still have been due before that', () => {
  const clock = wallClock();
  const scheduler = new FrameScheduler(clock).lagSmoothing(500, 33);
  clock.time = 900;
  const frames: number[] = [];
  scheduler.now(); scheduler.add((time) => { frames.push(time); });
  clock.frame(901, 603); clock.frame(910, 887); clock.frame(912, 903); clock.frame(920); // as Chrome stamps them after 300 ms of work
  expect(frames).toEqual([900, 900, 903, 920]);
});

/** A driver whose clock runs on between frames, as a browser's does during a long task. */
function wallClock() {
  let callback: ((time: number) => void) | null = null;
  const clock = {
    time: 0,
    now: () => clock.time,
    request: (next: (time: number) => void) => { callback = next; return 1; },
    cancel: () => { callback = null; },
    /** Run the pending frame at `time`, stamped with `stamp`: the time the frame was due. */
    frame(time: number, stamp = time) { clock.time = time; const run = callback; callback = null; run?.(stamp); },
  };
  return clock;
}

test.each([[550], [2000], [60000]])('an animation started at the end of a %i ms stall begins on the next frame', (stall) => {
  const clock = wallClock();
  const scheduler = new FrameScheduler(clock).lagSmoothing(500, 33);
  const running = new Tween<number>({ from: 0, to: 1, duration: 1000, repeat: Infinity, scheduler }).play();
  clock.frame(16); clock.frame(32);
  clock.time = 32 + stall; // a long task, or a hidden tab
  const late = new Tween<number>({ from: 0, to: 100, duration: 300, easing: 'linear', scheduler }).play();
  clock.frame(clock.time + 16);
  expect(running.elapsed).toBeCloseTo(32 + 33 - 16 + 16, -1); // the stall itself is still smoothed over
  clock.frame(clock.time + 100);
  expect(late.value).toBeGreaterThan(30); // 100 ms into 300, give or take the first frame
  expect(late.elapsed).toBeLessThanOrEqual(116);
});

test('scheduler time never goes back, nor past what the next frame reports', () => {
  const clock = wallClock();
  const scheduler = new FrameScheduler(clock).lagSmoothing(500, 33);
  const frames: number[] = [];
  scheduler.add((time) => { frames.push(time); });
  clock.frame(16); clock.frame(32);
  clock.time = 400; const before = scheduler.now(); // not a stall yet
  clock.time = 5000; const during = scheduler.now();
  clock.frame(5010);
  clock.time = 5020; const after = scheduler.now();
  expect(before).toBe(400);
  expect(during).toBe(400);
  expect(frames.at(-1)).toBe(400);
  expect(after).toBe(410);
});

test('a first frame stamped with the time it was due does not start an animation in its past', () => {
  const clock = wallClock();
  const scheduler = new FrameScheduler(clock).lagSmoothing(500, 33);
  clock.time = 900;
  const tween = new Tween<number>({ from: 0, to: 100, duration: 200, easing: 'linear', scheduler }).play();
  clock.frame(905, 420); // held up by the same long task that called play()
  expect(tween.elapsed).toBe(0);
  clock.frame(1000);
  expect(tween.value).toBe(50);
});
