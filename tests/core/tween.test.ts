import { readFileSync } from 'node:fs';
import { describe, test, expect } from 'vitest';
import { Tween, Timeline, Transport, FrameScheduler, steps, validateSheet } from '@dhaakon/motion';
import { ManualDriver, createTestScheduler, recordValues } from '@dhaakon/motion/testing';

test('tween accounts for delay, pause, resume, and completion', async () => {
  const driver = new ManualDriver();
  const loop = new FrameScheduler(driver);
  const tween = new Tween({ from: 0, to: 10, duration: 100, delay: 20, easing: 'linear', scheduler: loop }).play();
  const values = recordValues(tween);

  driver.step(50);
  expect(tween.state).toBe('running');
  expect(tween.value).toBe(3);

  tween.pause();
  driver.step(80);
  expect(tween.value).toBe(3);

  tween.play();
  driver.step(150);
  expect(tween.value).toBe(10);
  expect(tween.state).toBe('finished');

  expect(await tween.finished).toBe(tween);
  expect(values.length).toBeGreaterThanOrEqual(2);
});

test('alternate direction returns to its starting value', () => {
  const tween = new Tween({ from: 0, to: 10, duration: 100, repeat: 1, direction: 'alternate' });
  tween.sampleAt(100);
  expect(tween.value).toBe(10);
  tween.sampleAt(200);
  expect(tween.value).toBe(0);
});

test('infinite repeat remains finite and stays on the frame loop', () => {
  const driver = new ManualDriver();
  const loop = new FrameScheduler(driver);
  const tween = new Tween({ from: 0, to: 1, duration: 1000, repeat: Infinity, direction: 'alternate', easing: 'linear', scheduler: loop }).play();
  driver.step(500);
  expect(tween.value).toBe(0.5);
  expect(tween.state).toBe('running');
  driver.step(1500);
  expect(tween.value).toBe(0.5);
  expect(tween.state).toBe('running');
  expect(Number.isFinite(tween.value)).toBe(true);
  expect(loop.size).toBe(1);
});

test('infinite repeat can seek and reverse within its current cycle', () => {
  const driver = new ManualDriver();
  const loop = new FrameScheduler(driver);
  const tween = new Tween({ from: 0, to: 1, duration: 1000, repeat: Infinity, direction: 'alternate', easing: 'linear', scheduler: loop }).play();
  tween.seek(0.78);
  expect(tween.value).toBe(0.78);
  expect(Number.isFinite(tween.elapsed)).toBe(true);
  tween.reverse();
  expect(Math.abs(tween.value - 0.78)).toBeLessThan(1e-10);
  expect(Number.isFinite(tween.elapsed)).toBe(true);
  driver.step(100);
  expect(tween.value).toBeLessThan(0.78);
  expect(Number.isFinite(tween.value)).toBe(true);
});

test('frameAt reports the elapsed active time in frames', () => {
  const tween = new Tween({ from: 0, to: 1, duration: 1000, easing: 'linear' });
  tween.seekTime(500);
  expect(tween.frameAt(60)).toBe(30);
});

test('all tween clock fields accept TimeInput with an explicit frame rate', () => {
  const tween = new Tween({
    from: 0, to: 1, frameRate: 24,
    duration: '24f', delay: '00:00:00:12', repeat: 1, repeatDelay: '6f',
  });
  expect(tween.duration).toBeCloseTo(1000, 6);
  expect(tween.delay).toBeCloseTo(500, 6);
  expect(tween.repeatDelay).toBeCloseTo(250, 6);
  expect(tween.totalDuration).toBeCloseTo(2750, 6);
});

test('a tween inherits and re-resolves against its Transport frame rate', () => {
  const tween = new Tween({ from: 0, to: 1, duration: '24f', delay: '12f', repeatDelay: '6f' });
  const root = new Timeline().add(tween);
  expect(tween.duration).toBeCloseTo(400, 6); // standalone/default timeline timebase is 60fps
  const transport = new Transport({ root, frameRate: 24 });
  expect(tween.frameRate).toMatchObject({ num: 24, den: 1 });
  expect(tween.duration).toBeCloseTo(1000, 6);
  expect(tween.delay).toBeCloseTo(500, 6);
  expect(root.duration).toBeCloseTo(1500, 6);
  transport.dispose();
});

test('an explicit tween rate wins over an inherited nested timeline rate', () => {
  const inherited = new Tween({ duration: '24f' });
  const explicit = new Tween({ duration: '24f', frameRate: 48 });
  const nested = new Timeline().add(inherited).add(explicit, 0);
  const root = new Timeline().add(nested);
  const transport = new Transport({ root, frameRate: 24 });
  expect(inherited.duration).toBeCloseTo(1000, 6);
  expect(explicit.duration).toBeCloseTo(500, 6);
  expect(nested.duration).toBeCloseTo(1000, 6);
  expect(root.duration).toBeCloseTo(1000, 6);
  transport.dispose();
});

test('configure and setDuration keep authored TimeInput values re-bindable', () => {
  const tween = new Tween({ duration: '30f', frameRate: 30 });
  tween.configure({ delay: '15f', repeatDelay: '3f' });
  expect(tween.delay).toBe(500);
  expect(tween.repeatDelay).toBe(100);
  tween.setDuration('24f', 24);
  expect(tween.duration).toBe(1000);
});

test('drop-frame SMPTE can be authored before the drop-frame Transport exists', () => {
  const tween = new Tween({ duration: '00:00:00;18', delay: '6f' });
  expect(tween.frameRate).toMatchObject({ num: 30000, den: 1001, dropFrame: true });
  const root = new Timeline().add(tween);
  const transport = new Transport({ root, frameRate: '59.94df' });
  expect(tween.frameRate).toMatchObject({ num: 60000, den: 1001, dropFrame: true });
  expect(tween.duration).toBeCloseTo(18 * 1001 / 60, 6);
  transport.dispose();
});

describe('controls called from a tween\'s own callbacks', () => {
  const rig = () => {
    const { driver, scheduler } = createTestScheduler();
    const run = (milliseconds: number) => { for (let i = 0; i < milliseconds; i += 10) driver.advance(10); };
    return { driver, scheduler, run };
  };

  test('play() in onComplete runs it again', async () => {
    const { scheduler, run } = rig();
    let runs = 0;
    const promises: Promise<unknown>[] = [];
    const tween = new Tween<number>({ from: 0, to: 100, duration: 100, easing: 'linear', scheduler, onComplete: (self) => { runs += 1; promises.push(self.finished); if (runs < 3) self.play(); } }).play();
    run(150);
    expect(runs).toBe(1);
    expect(tween.isAnimating).toBe(true);
    expect(tween.value).toBeLessThan(100);
    run(850);
    expect(runs).toBe(3);
    expect(tween.state).toBe('finished');
    expect(scheduler.size).toBe(0);
    expect(new Set(promises).size).toBe(3); // a promise for each run
    await Promise.all(promises);
  });

  test.each([['cancel', 'cancelled'], ['pause', 'paused'], ['stop', 'idle']] as const)('%s() in onStart is honoured', (method, state) => {
    const { scheduler, run } = rig();
    let completed = 0;
    const tween = new Tween<number>({ from: 0, to: 1, duration: 100, scheduler, onStart: (self) => { self[method](); }, onComplete: () => { completed += 1; } }).play();
    run(300);
    expect(tween.state).toBe(state);
    expect(completed).toBe(0);
    expect(scheduler.size).toBe(0);
  });

  test('pause() from the onUpdate of the last frame keeps it from completing', () => {
    const { scheduler, run } = rig();
    let completed = 0;
    const tween = new Tween<number>({ from: 0, to: 1, duration: 100, scheduler, onUpdate: (_value, progress, self) => { if (progress === 1) self.pause(); }, onComplete: () => { completed += 1; } }).play();
    run(300);
    expect(tween.state).toBe('paused');
    expect(completed).toBe(0);
  });

  test('a callback that throws is called once, and the run still settles', async () => {
    const { scheduler, run } = rig();
    const errors: string[] = []; scheduler.onError = (error) => errors.push((error as Error).message);
    const tween = new Tween<number>({ from: 0, to: 1, duration: 100, scheduler, onComplete: () => { throw new Error('from onComplete'); } }).play();
    run(300);
    await tween.finished;
    expect(errors).toEqual(['from onComplete']);
    expect(scheduler.size).toBe(0);

    const drawing = new Tween<number>({ from: 0, to: 1, duration: 50, scheduler, onUpdate: () => { throw new Error('from onUpdate'); } }).play();
    run(300);
    await drawing.finished;
    expect(drawing.state).toBe('finished');
    expect(scheduler.size).toBe(0);
  });
});

describe('reverse() turns round where the tween is', () => {
  const at = (options: object, time: number) => {
    const tween = new Tween<number>({ from: 0, to: 100, duration: 100, easing: 'linear', ...options });
    tween.seekTime(time);
    const before = tween.value;
    tween.reverse();
    return { tween, before, after: tween.value };
  };

  test.each([0, 1, 2, 3])('on an alternating tween with repeat %i', (repeat) => {
    for (let time = 0; time <= 100 * (repeat + 1); time += 10) {
      const { before, after } = at({ repeat, direction: 'alternate' }, time);
      expect(after).toBeCloseTo(before, 9);
    }
  });

  test('during a repeat delay', () => {
    const { before, after } = at({ repeat: 1, repeatDelay: 50 }, 120);
    expect(before).toBe(100);
    expect(after).toBe(100);
  });

  test('and then retraces every value, lap by lap, back to the start', () => {
    const options = { from: 0, to: 100, duration: 100, repeat: 2, repeatDelay: 30, direction: 'alternate' as const, delay: 40, easing: 'linear' as const };
    const there = new Tween<number>(options);
    const back = new Tween<number>(options);
    back.seekTime(270); back.reverse();
    for (let step = 0; step <= 230; step += 5) {
      there.sampleAt(270 - step);
      back.sampleAt(back.elapsed + step);
      expect(back.value).toBeCloseTo(there.value, 9);
    }
  });
});

test('a zero-duration tween holds its start value through its delay', () => {
  const tween = new Tween<number>({ from: 0, to: 100, duration: 0, delay: 500 });
  expect([0, 499, 500].map((time) => tween.sampleAt(time))).toEqual([0, 0, 100]);
});

test('a step count that is not a positive integer is refused, by the easing, the sheet validator and the schema alike', () => {
  const schema = JSON.parse(readFileSync(new URL('../../schemas/cue-sheet-2.schema.json', import.meta.url), 'utf8'));
  const counts: object[] = [];
  JSON.stringify(schema, (_key, value) => { if (value?.prefixItems?.[0]?.const === 'steps') counts.push(value.prefixItems[1]); return value; });
  expect(counts).toEqual([expect.objectContaining({ type: 'integer', minimum: 1 })]);
  for (const count of [0, -2, 1.5, NaN]) {
    expect(() => steps(count)).toThrow(/steps count must be/);
    expect(() => new Tween({ easing: ['steps', count] })).toThrow(/steps count must be/);
    expect(validateSheet({ $schema: 'dhaakon-motion/cue-sheet/2', items: [{ type: 'tween', from: 0, to: 1, easing: ['steps', count] }] }).ok).toBe(false);
  }
  expect(steps(4)(0.5)).toBe(0.5);
});
