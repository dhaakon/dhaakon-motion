// Regression tests for the 1.0 contract. Each block pins down one defect found by the
// pre-1.0 audit, stated as the behaviour that is now guaranteed.
import { describe, test, expect, expectTypeOf, vi } from 'vitest';
import {
  Tween, Timeline, Transport, Track, MotionValue, InertiaItem, SpringItem, FrameScheduler,
  interpolate, writeStyle, readStyle, styleFor, styleTrack, spring, cubicBezier, Easing, frameRate, FrameRates, frameToMs,
  framesToTimecode, formatTimecode, parseTimecode, loadSheet, saveSheet, validateSheet, migrateSheet,
  type CueSheet,
} from '@dhaakon/motion';
import { createTestScheduler, ManualDriver } from '@dhaakon/motion/testing';

describe('loop boundaries are frame-exact', () => {
  test.each([24, 30, 60, 25, 29.97, 23.976, 59.94])('a looping tween and track start each lap on its first value at %sfps', (fps) => {
    const rate = frameRate(fps);
    for (let frames = 2; frames <= 40; frames += 1) {
      const tween = new Tween<number>({ from: 0, to: 100, duration: `${frames}f`, frameRate: fps, repeat: Infinity, easing: 'linear' });
      let trackValue = -1;
      const track = new Track<number>({ frameRate: fps, repeat: Infinity, easing: 'linear', apply: (value) => { trackValue = value; },
        keyframes: [{ at: '0f', value: 0 }, { at: `${frames}f`, value: 100 }] });
      for (let lap = 1; lap <= 200; lap += 1) {
        const time = frameToMs(lap * frames, rate);
        tween.sampleAt(time); track.sampleAt(time);
        if (tween.value > 1e-6 || trackValue > 1e-6) throw new Error(`${fps}fps, ${frames}-frame loop, frame ${lap * frames}: tween=${tween.value} track=${trackValue}`);
      }
    }
  });

  test('a snapped transport never shows a looping tween\'s end frame at a lap start', () => {
    const { driver, scheduler } = createTestScheduler();
    const seen: number[] = [];
    const transport = new Transport({ scheduler, frameRate: 24, snap: true });
    transport.add(new Tween<number>({ from: 0, to: 100, duration: '5f', repeat: Infinity, easing: 'linear', onUpdate: (value) => seen.push(Math.round(value)) }));
    transport.play(); driver.step(0);
    for (let frame = 1; frame <= 60; frame += 1) driver.step(frameToMs(frame, frameRate(24)) + 0.01);
    expect(new Set(seen)).toEqual(new Set([0, 20, 40, 60, 80]));
  });

  test('a finite repeat still ends on its end value', () => {
    const tween = new Tween<number>({ from: 0, to: 100, duration: 100, repeat: 2, easing: 'linear' });
    tween.sampleAt(300);
    expect(tween.value).toBe(100);
    tween.sampleAt(200);
    expect(tween.value).toBe(0);
  });
});

describe('tween contract', () => {
  test('constructing with `to` leaves the to() method intact', () => {
    const tween = new Tween<number>({ from: 0, to: 100 });
    expect(typeof tween.to).toBe('function');
    tween.to({ to: 5 });
    expect(tween.toValue).toBe(5);
  });

  test('options are a whitelist: unknown keys never become instance properties', () => {
    const tween = new Tween({ from: 0, to: 1, sampleAt: 'nope', bogus: 1 } as any) as any;
    expect(typeof tween.sampleAt).toBe('function');
    expect('bogus' in tween).toBe(false);
  });

  test('removed options fail loudly, naming the replacement', () => {
    expect(() => new Tween({ yoyo: true } as any)).toThrow(/direction: 'alternate'/);
    expect(() => new Tween({ ease: 'linear' } as any)).toThrow(/easing/);
    expect(() => new Tween({ onEnd: () => {} } as any)).toThrow(/onComplete/);
    expect(() => new Timeline({ yoyo: true } as any)).toThrow(/direction: 'alternate'/);
  });

  test('timing and repeat are validated instead of clamped or left as NaN', () => {
    expect(() => new Tween({ duration: NaN })).toThrow(/duration/);
    expect(() => new Tween({ duration: -1 })).toThrow(/duration/);
    expect(() => new Tween({ delay: Infinity })).toThrow(/delay/);
    expect(() => new Tween({ repeat: -2 })).toThrow(/repeat/);
    expect(() => new Tween({ repeat: 1.5 })).toThrow(/repeat/);
    expect(() => new Tween({ direction: 'sideways' as any })).toThrow(/direction/);
    expect(new Tween({ duration: Infinity, repeat: Infinity }).totalDuration).toBe(Infinity);
    expect(() => new Transport({ rate: NaN })).toThrow(/rate/);
    expect(() => new Transport({ loop: [200, 100], duration: 300 })).toThrow(/loop/);
    expect(() => cubicBezier(1.5, 0, 0.5, 1)).toThrow(/between 0 and 1/);
  });

  test('finished settles on stop and cancel, and is renewed by the next run', async () => {
    const { driver, scheduler } = createTestScheduler();
    const tween = new Tween<number>({ from: 0, to: 1, duration: 100, scheduler }).play();
    const first = tween.finished;
    tween.stop();
    expect(await first).toBe(tween);
    expect(tween.state).toBe('idle');
    tween.play();
    expect(tween.finished).not.toBe(first);
    const second = tween.finished;
    tween.cancel();
    await second;
    expect(tween.state).toBe('cancelled');
    tween.play(); driver.step(0); driver.step(200);
    await tween.finished;
    expect(tween.state).toBe('finished');
  });

  test('a promise taken before the first play resolves when that run ends', async () => {
    const { driver, scheduler } = createTestScheduler();
    const tween = new Tween<number>({ from: 0, to: 1, duration: 100, scheduler });
    const promise = tween.finished;
    tween.stop(); // nothing is running: must not settle it
    let settled = false; void promise.then(() => { settled = true; });
    await Promise.resolve(); await Promise.resolve();
    expect(settled).toBe(false);
    tween.play(); driver.step(0); driver.step(200);
    await promise;
    expect(tween.finished).toBe(promise);
  });

  test('cancelling before an autoplay microtask keeps it from starting', async () => {
    const { scheduler } = createTestScheduler();
    const tween = new Tween<number>({ from: 0, to: 1, duration: 100, scheduler, autoplay: true });
    tween.cancel();
    const item = new SpringItem<number>({ from: 0, to: 1, scheduler, autoplay: true });
    item.cancel();
    await Promise.resolve(); await Promise.resolve();
    expect(tween.isAnimating).toBe(false);
    expect(item.isAnimating).toBe(false);
    expect(scheduler.size).toBe(0);
  });
});

describe('motion value', () => {
  test('a literal initial value widens', () => {
    const number = new MotionValue(0);
    expectTypeOf(number).toEqualTypeOf<MotionValue<number>>();
    number.set(5);
    expectTypeOf(new MotionValue('a')).toEqualTypeOf<MotionValue<string>>();
    expectTypeOf(new MotionValue(false)).toEqualTypeOf<MotionValue<boolean>>();
    expectTypeOf(new MotionValue({ x: 0, y: 0 })).toEqualTypeOf<MotionValue<{ x: number; y: number }>>();
    expect(number instanceof MotionValue).toBe(true);
  });

  test('inertia is scalar: a vector is rejected rather than silently standing still', () => {
    expect(() => new InertiaItem({ from: { x: 0, y: 0 } as any, velocity: 1 })).toThrow(/single number/);
    const vector = new MotionValue({ x: 0, y: 0 });
    // @ts-expect-error decay() is only available on MotionValue<number>
    expect(() => vector.decay({ velocity: 1 })).toThrow(/single number/);
  });
});

describe('timeline fill', () => {
  test('two tweens in sequence on one target hand over: the active one wins', () => {
    let x = -1; const writes: string[] = [];
    const a = new Tween<number>({ from: 0, to: 100, duration: 1000, easing: 'linear', onUpdate: (value) => { x = value; writes.push('a'); } });
    const b = new Tween<number>({ from: 100, to: 200, duration: 1000, easing: 'linear', onUpdate: (value) => { x = value; writes.push('b'); } });
    const timeline = new Timeline().add(a).add(b);
    timeline.sampleAt(0); expect(x).toBe(0);
    timeline.sampleAt(500); expect(x).toBe(50);
    timeline.sampleAt(1500); expect(x).toBe(150);
    timeline.sampleAt(2500); expect(x).toBe(200);
    timeline.sampleAt(500); expect(x).toBe(50);
    timeline.sampleAt(0); expect(x).toBe(0);
  });

  test('an item is written while active and once as it is left, not on every frame', () => {
    const counts = { a: 0, b: 0 };
    const a = new Tween<number>({ from: 0, to: 1, duration: 100, onUpdate: () => { counts.a += 1; } });
    const b = new Tween<number>({ from: 0, to: 1, duration: 100, onUpdate: () => { counts.b += 1; } });
    const timeline = new Timeline().add(a, 0).add(b, 1000);
    for (let time = 0; time <= 2000; time += 10) timeline.sampleAt(time);
    expect(counts.a).toBe(11); // 11 active samples; the last was its end state, so leaving writes nothing more
    expect(counts.b).toBe(12); // one start-state write up front, then 11 active samples
  });

  test('the initial state and a seek across an item both land on the right value', () => {
    let x = -1;
    const timeline = new Timeline()
      .add(new Tween<number>({ from: 10, to: 20, duration: 100, easing: 'linear', onUpdate: (value) => { x = value; } }), 500)
      .add(new Tween<number>({ from: 20, to: 30, duration: 100, easing: 'linear', onUpdate: (value) => { x = value; } }), 700);
    timeline.sampleAt(0); expect(x).toBe(10);      // held at the first item's start
    timeline.sampleAt(900); expect(x).toBe(30);    // jumped across both: the later end wins
    timeline.sampleAt(650); expect(x).toBe(20);    // between them: the earlier item's end
    timeline.sampleAt(0); expect(x).toBe(10);
  });

  test('fill modes choose which out-of-range writes happen', () => {
    const run = (fill: 'none' | 'forwards' | 'backwards' | 'both') => {
      const seen: number[] = [];
      const timeline = new Timeline()
        .add(new Tween<number>({ from: 1, to: 2, duration: 100, easing: 'linear', fill, onUpdate: (value) => seen.push(value) }), 100)
        .add(new Tween({ duration: 400 }), 0);
      timeline.sampleAt(0); const before = seen.length;
      timeline.sampleAt(150); timeline.sampleAt(300);
      return { before, last: seen.at(-1) };
    };
    expect(run('both')).toEqual({ before: 1, last: 2 });
    expect(run('forwards')).toEqual({ before: 0, last: 2 });
    expect(run('backwards')).toEqual({ before: 1, last: 1.5 });
    expect(run('none')).toEqual({ before: 0, last: 1.5 });
  });

  test('a nested timeline completes once per arrival at its end, and its callbacks stop when it is left', () => {
    let completes = 0; let updates = 0;
    const child = new Timeline({ onComplete: () => { completes += 1; }, onUpdate: () => { updates += 1; } })
      .add(new Tween({ from: 0, to: 1, duration: 100 }));
    const root = new Timeline().add(child).add(new Tween({ from: 0, to: 1, duration: 900 }));
    for (let time = 0; time <= 1000; time += 100) root.sampleAt(time);
    expect(completes).toBe(1);
    expect(updates).toBe(2);
    root.sampleAt(50); root.sampleAt(500);
    expect(completes).toBe(2);
  });

  test('a nested cue at the child\'s own start fires when the child is reached, not when the parent starts', () => {
    const fired: number[] = [];
    const child = new Timeline().add(new Tween({ from: 0, to: 1, duration: 100 }));
    const root = new Timeline().add(new Tween({ from: 0, to: 1, duration: 1000 })).add(child, 500);
    let rootTime = 0;
    child.cue('child start', 0, () => fired.push(rootTime));
    for (rootTime = 0; rootTime <= 1000; rootTime += 100) root.sampleAt(rootTime);
    expect(fired).toEqual([500]);
    // Leaving backwards and coming in again fires it again.
    rootTime = 200; root.sampleAt(200); rootTime = 550; root.sampleAt(550);
    expect(fired).toEqual([500, 550]);
  });
});

describe('timeline structure', () => {
  test('reading state or finished does not stop a timeline from being nested or adopted', () => {
    const child = new Timeline().add(new Tween({ from: 0, to: 1, duration: 100 }));
    expect(child.state).toBe('idle');
    void child.finished;
    expect(() => new Timeline().add(child)).not.toThrow();
    const other = new Timeline().add(new Tween({ from: 0, to: 1, duration: 100 }));
    void other.finished;
    expect(() => new Transport({ root: other })).not.toThrow();
  });

  test('a timeline that really was played still cannot be nested, until its transport is disposed', () => {
    const { scheduler } = createTestScheduler();
    const played = new Timeline({ scheduler }).add(new Tween({ from: 0, to: 1, duration: 100 })).play();
    expect(() => new Timeline().add(played)).toThrow(/own transport/);
    played.rootTransport!.dispose();
    expect(() => new Timeline().add(played)).not.toThrow();
  });

  test('remove() gives later items the positions a fresh build would', () => {
    const a = new Tween({ from: 0, to: 1, duration: 100 });
    const b = new Tween({ from: 0, to: 1, duration: 200 });
    const c = new Tween({ from: 0, to: 1, duration: 50 });
    const timeline = new Timeline().add(a).add(b).add(c, '>');
    timeline.remove(b);
    expect(timeline.items.map((entry) => entry.start)).toEqual([0, 100]);
    timeline.bindFrameRate(30);
    expect(timeline.items.map((entry) => entry.start)).toEqual([0, 100]);
    expect(timeline.duration).toBe(150);
  });

  test('refresh() picks up a child whose duration changed after it was added', () => {
    const tween = new Tween({ from: 0, to: 1, duration: 100 });
    const timeline = new Timeline().add(tween).add(new Tween({ from: 0, to: 1, duration: 50 }));
    tween.setDuration(1000);
    expect(timeline.refresh().duration).toBe(1050);
  });

  test('a numeric string position is milliseconds unless a label has that name', () => {
    const timeline = new Timeline().add(new Tween({ from: 0, to: 1, duration: 100 }), '500');
    expect(timeline.items[0].start).toBe(500);
    timeline.marker('250', 40).add(new Tween({ from: 0, to: 1, duration: 10 }), '250');
    expect(timeline.items[1].start).toBe(40);
    expect(() => timeline.add(new Tween({ duration: 1 }), NaN)).toThrow(/position/);
  });

  test('replaceOwned rebuilds one owner\'s placements and leaves everyone else\'s where they were', () => {
    const owner = {};
    const foreign = new Tween({ name: 'foreign', from: 0, to: 1, duration: 5000 });
    const timeline = new Timeline();
    let fired = 0;
    timeline.replaceOwned(owner, () => { timeline.add(new Tween({ name: 'one', duration: 100 })); });
    timeline.add(foreign, 250).marker('hand', 400).cue('note', 300, () => { fired += 1; });
    timeline.replaceOwned(owner, () => {
      timeline.add(new Tween({ name: 'two', duration: 200 }));
      timeline.add(new Tween({ name: 'three', duration: 50 }));      // follows "two", not the foreign item
      timeline.add(new Tween({ name: 'at-hand', duration: 10 }), 'hand'); // a label placed by someone else
    });
    const layout = Object.fromEntries(timeline.items.map((entry) => [entry.item.name, entry.start]));
    expect(layout).toEqual({ foreign: 250, two: 0, three: 200, 'at-hand': 400 });
    timeline.sampleAt(350);
    expect(fired).toBe(1);
    const before = timeline.revision;
    timeline.replaceOwned(owner, () => {});
    expect(timeline.items.map((entry) => entry.item.name)).toEqual(['foreign']);
    expect(timeline.revision).toBeGreaterThan(before);
  });

  test('revision rises through parents when a nested timeline changes', () => {
    const child = new Timeline(); const root = new Timeline().add(child);
    const before = root.revision;
    child.add(new Tween({ duration: 10 }));
    expect(root.revision).toBeGreaterThan(before);
  });
});

describe('cues at lap starts', () => {
  test('a cue at 0 fires on every lap of a repeating timeline, like one at the end', () => {
    const { driver, scheduler } = createTestScheduler();
    const counts = { zero: 0, mid: 0, end: 0 };
    const timeline = new Timeline({ repeat: 2, scheduler }).add(new Tween({ from: 0, to: 1, duration: 100, easing: 'linear' }));
    timeline.cue('zero', 0, () => { counts.zero += 1; }).cue('mid', 50, () => { counts.mid += 1; }).cue('end', 100, () => { counts.end += 1; });
    timeline.play();
    for (let time = 0; time <= 400; time += 10) driver.step(time);
    expect(counts).toEqual({ zero: 3, mid: 3, end: 3 });
  });

  test('a cue on a transport loop\'s start fires on every lap', () => {
    const { driver, scheduler } = createTestScheduler();
    let downbeat = 0;
    const transport = new Transport({ scheduler, loop: true });
    transport.add(new Tween({ from: 0, to: 1, duration: 100, easing: 'linear' }));
    transport.root.cue('downbeat', 0, () => { downbeat += 1; });
    transport.play();
    for (let time = 0; time <= 350; time += 10) driver.step(time);
    expect(downbeat).toBe(4); // laps starting at 0, 100, 200 and 300
  });
});

describe('transport', () => {
  test('loop: true follows content added after construction', () => {
    const { driver, scheduler } = createTestScheduler();
    const transport = new Transport({ scheduler, loop: true });
    transport.add(new Tween({ from: 0, to: 1, duration: 1000, easing: 'linear' }));
    expect(transport.loop).toEqual([0, 1000]);
    transport.play();
    const times: number[] = [];
    for (let time = 0; time <= 1500; time += 250) { driver.step(time); times.push(transport.time); }
    expect(times).toEqual([0, 250, 500, 750, 0, 250, 500]);
  });

  test('seeking after the end and playing carries on from there; playing at the end starts over', () => {
    const { driver, scheduler } = createTestScheduler();
    const transport = new Transport({ scheduler });
    transport.add(new Tween({ from: 0, to: 1, duration: 1000, easing: 'linear' }));
    transport.play(); driver.step(0); driver.step(1200);
    expect(transport.state).toBe('finished');
    transport.seek(500);
    expect(transport.state).toBe('paused');
    transport.play();
    expect(transport.time).toBe(500);
    driver.step(driver.time + 100);
    expect(transport.time).toBe(600);
    driver.step(driver.time + 1000);
    expect(transport.state).toBe('finished');
    transport.play();
    expect(transport.time).toBe(0);
  });

  test('a throwing subscriber is reported and does not stop the transport from finishing', async () => {
    const { driver, scheduler } = createTestScheduler();
    const transport = new Transport({ scheduler });
    const errors: unknown[] = []; transport.onError = (error) => { errors.push(error); };
    let healthy = 0;
    transport.add(new Tween({ from: 0, to: 1, duration: 100, easing: 'linear' }));
    transport.subscribe(() => { throw new Error('boom'); });
    transport.subscribe(() => { healthy += 1; });
    transport.play(); driver.step(0); driver.step(200);
    expect(transport.state).toBe('finished');
    expect(errors).toHaveLength(2);
    expect(healthy).toBe(2);
    expect(scheduler.size).toBe(0);
  });

  test('finished settles on stop, and dispose releases the root for reuse', async () => {
    const { scheduler } = createTestScheduler();
    const root = new Timeline().add(new Tween({ from: 0, to: 1, duration: 100 }));
    const transport = new Transport({ root, scheduler }).play();
    const run = transport.finished;
    transport.stop();
    expect(await run).toBe(transport);
    expect(transport.state).toBe('idle');
    transport.dispose();
    expect(root.rootTransport).toBeUndefined();
    expect(() => new Transport({ root, scheduler })).not.toThrow();
  });

  test('chase nudges the rate without announcing a rate change', () => {
    const { driver, scheduler } = createTestScheduler();
    const transport = new Transport({ scheduler, duration: 10000 });
    let announcements = 0;
    transport.attach({ onRateChange: () => { announcements += 1; } });
    transport.play(); driver.step(0);
    for (let tick = 1; tick <= 10; tick += 1) { driver.step(tick * 16); transport.chase(tick * 16 + 3); }
    expect(announcements).toBe(0);
    expect(transport.rate).not.toBe(1);
  });
});

describe('scheduler lag smoothing', () => {
  test('a long gap between frames is absorbed: time carries on from where it was', () => {
    const driver = new ManualDriver();
    const scheduler = new FrameScheduler(driver).lagSmoothing(500, 33);
    let cues = 0;
    const transport = new Transport({ scheduler, loop: true });
    transport.add(new Tween({ from: 0, to: 1, duration: 100, easing: 'linear' }));
    transport.root.cue('hit', 50, () => { cues += 1; });
    transport.play(); driver.step(0); driver.step(16);
    const before = cues;
    driver.step(16 + 10 * 60 * 1000); // the tab was hidden for ten minutes
    expect(cues - before).toBeLessThanOrEqual(1);
    expect(transport.time).toBeCloseTo(49, 0);
    driver.step(driver.time + 16);
    expect(transport.time).toBeCloseTo(65, 0);
  });

  test('the first frame after an idle scheduler is not a stall', () => {
    const driver = new ManualDriver();
    const scheduler = new FrameScheduler(driver).lagSmoothing(500, 33);
    const first = new Tween<number>({ from: 0, to: 1, duration: 100, easing: 'linear', scheduler }).play();
    driver.step(0); driver.step(100);
    expect(first.state).toBe('finished');
    driver.time = 60000; // nothing ran for a minute
    const second = new Tween<number>({ from: 0, to: 1, duration: 100, easing: 'linear', scheduler }).play();
    driver.step(60016); driver.step(60050);
    expect(second.value).toBeCloseTo(0.5, 6);
  });

  test('a scheduler you construct has it off; the shared one has it on', async () => {
    expect(new FrameScheduler(new ManualDriver()).lag).toEqual([0, 0]);
    const { scheduler } = await import('@dhaakon/motion');
    expect(scheduler.lag).toEqual([500, 33]);
  });
});

describe('time and timecode', () => {
  test('drop-frame and non-drop timecode wrap at 24 hours', () => {
    const df = FrameRates['29.97df'];
    const perDay = 17982 * 144;
    expect(formatTimecode(framesToTimecode(perDay - 1, df))).toBe('23:59:59;29');
    expect(formatTimecode(framesToTimecode(perDay, df))).toBe('00:00:00;00');
    expect(formatTimecode(framesToTimecode(perDay + 100, df))).toBe('00:00:03;10');
    expect(formatTimecode(framesToTimecode(-1, df))).toBe('23:59:59;29');
    const ndf = FrameRates['30'];
    expect(formatTimecode(framesToTimecode(30 * 3600 * 25, ndf))).toBe('01:00:00:00');
    expect(formatTimecode(framesToTimecode(-1, ndf))).toBe('23:59:59:29');
    expect(() => parseTimecode('24:00:00:00', ndf)).toThrow(/hours/);
  });

  test('decimal spellings of the 1000/1001 rates resolve to the exact ratio', () => {
    expect(frameRate({ num: 23.976 })).toMatchObject({ num: 24000, den: 1001 });
    expect(frameRate(23.98)).toMatchObject({ num: 24000, den: 1001 });
    expect(frameRate('29.97')).toMatchObject({ num: 30000, den: 1001 });
    expect(frameRate(12.5)).toMatchObject({ num: 25, den: 2 });
  });
});

describe('easing', () => {
  test('a spring\'s damping keeps mattering above critical', () => {
    const critical = 2 * Math.sqrt(170);
    const atCritical = spring({ stiffness: 170, damping: critical });
    const overdamped = spring({ stiffness: 170, damping: critical * 4 });
    expect(overdamped(0.2)).toBeLessThan(atCritical(0.2));
    for (let step = 1; step <= 20; step += 1) expect(overdamped(step / 20)).toBeGreaterThanOrEqual(overdamped((step - 1) / 20));
    expect(overdamped(0)).toBe(0); expect(overdamped(1)).toBeCloseTo(1, 12);
    const nearCritical = spring({ stiffness: 170, damping: critical * (1 + 1e-6) });
    expect(nearCritical(0.3)).toBeCloseTo(atCritical(0.3), 5);
    // A very large ratio must not cancel the slow decay rate to zero.
    const extreme = spring({ stiffness: 1e-6, damping: 1e6, mass: 1e-6 });
    expect(extreme(1)).toBe(1);
    expect(extreme(0.5)).toBeGreaterThan(0);
  });

  test('polynomial easings keep their endpoints and shape', () => {
    for (const name of ['easeInQuad', 'easeOutQuad', 'easeInOutQuad', 'easeInCubic', 'easeOutCubic', 'easeInOutCubic', 'easeInQuart', 'easeOutQuart', 'easeInOutQuart', 'easeOutBack'] as const) {
      expect(Easing[name](0)).toBeCloseTo(0, 12);
      expect(Easing[name](1)).toBeCloseTo(1, 12);
    }
    expect(Easing.easeInCubic(0.5)).toBe(0.125);
    expect(Easing.easeOutQuart(0.5)).toBe(0.9375);
    expect(Easing.easeInOutCubic(0.25)).toBe(0.0625);
  });
});

describe('interpolate', () => {
  test('lengths, bare numbers against lengths, and unitless zero', () => {
    expect(interpolate<any>('100px', 200, 0.5)).toBe('150px');
    expect(interpolate<any>(0, '50%', 0.5)).toBe('25%');
    expect(interpolate('0', '10px', 0.5)).toBe('5px');
    expect(interpolate('10px', '50%', 0.5)).toBe('10px'); // different units cannot be mixed: hold, then switch
    expect(interpolate('10px', '50%', 1)).toBe('50%');
  });

  test('strings that differ only in their numbers', () => {
    expect(interpolate('10px 20px', '30px 40px', 0.5)).toBe('20px 30px');
    expect(interpolate('translateX(0px) rotate(0deg)', 'translateX(100px) rotate(90deg)', 0.5)).toBe('translateX(50px) rotate(45deg)');
    expect(interpolate('0 0 0 rgba(0, 0, 0, 0)', '0 4px 8px rgba(0, 0, 0, 0.5)', 0.5)).toBe('0 0 0 rgba(0, 0, 0, 0)'); // text differs ("0" vs "4px")
    expect(interpolate('url(a1.png)', 'url(a2.png)', 0.5)).toBe('url(a1.png)'); // digits in a name are not quantities
    expect(interpolate('"Plex 300"', '"Plex 600"', 0.5)).toBe('"Plex 300"');
  });

  test('colours: hex, rgb and hsl', () => {
    expect(interpolate('#000000', '#ffffff', 0.5)).toBe('rgba(128, 128, 128, 1)');
    expect(interpolate('hsl(0 100% 50%)', 'hsl(120 100% 50%)', 0)).toBe('rgba(255, 0, 0, 1)');
    expect(interpolate('hsl(0, 100%, 50%)', 'rgb(0, 0, 255)', 1)).toBe('rgba(0, 0, 255, 1)');
    expect(interpolate('red', 'blue', 0.5)).toBe('red'); // named colours are not parsed: use hex, rgb() or hsl()
  });

  test('arrays of different length and hostile keys', () => {
    expect(interpolate<any>([0, 0], [10, 10, 10], 0.5)).toEqual([5, 5, 10]);
    const mixed = interpolate<any>({ a: 0 }, JSON.parse('{"a": 10, "__proto__": {"polluted": true}}'), 0.5);
    expect(mixed).toEqual({ a: 5 });
    expect(({} as any).polluted).toBeUndefined();
  });
});

describe('DOM styles', () => {
  const fakeNode = () => {
    const declared: Record<string, string> = {};
    return { declared, node: { style: { setProperty: (key: string, value: string) => { declared[key] = value; }, transform: '' } } as unknown as HTMLElement };
  };

  test('numbers become pixels only where a length is meant', () => {
    const { node, declared } = fakeNode();
    writeStyle(node, { '--progress': 0.5, fillOpacity: 0.5, order: 2, flex: 1, aspectRatio: 1.5, zIndex: 3, width: 120, x: 10, rotate: 45, scale: 2 });
    expect(declared).toEqual({ '--progress': '0.5', 'fill-opacity': '0.5', order: '2', flex: '1', 'aspect-ratio': '1.5', 'z-index': '3', width: '120px' });
    expect(node.style.transform).toBe('translateX(10px) rotate(45deg) scale(2)');
  });

  test('styleFor makes the same declarations as a style object', () => {
    expect(styleFor({ y: 28, opacity: 0, width: 10, '--p': 1 })).toEqual({ transform: 'translateY(28px)', opacity: '0', width: '10px', '--p': '1' });
  });

  test('readStyle recovers transform keys that writeStyle put on the element', () => {
    const { node } = fakeNode();
    writeStyle(node, { x: 100, rotate: 45, scale: 1.5 });
    const original = globalThis.getComputedStyle;
    (globalThis as any).getComputedStyle = () => ({ getPropertyValue: (key: string) => ({ opacity: '0.5', width: '120px', color: 'rgb(1, 2, 3)' } as Record<string, string>)[key] ?? '' });
    try {
      expect(readStyle(node, { x: 0, y: 0, rotate: 0, scale: 1, scaleX: 1, opacity: 1, width: 300, color: '#000' }))
        .toEqual({ x: 100, y: 0, rotate: 45, scale: 1.5, scaleX: 1, opacity: 0.5, width: 120, color: 'rgb(1, 2, 3)' });
    } finally { (globalThis as any).getComputedStyle = original; }
  });
});

describe('transforms written one property at a time', () => {
  const element = () => {
    const style = { transform: '', setProperty(key: 'transform', value: string) { style[key] = value; } };
    return { style } as unknown as HTMLElement;
  };

  test('are always composed in the same order, however the keys were written', () => {
    const node = element();
    writeStyle(node, { scale: 1.5, x: 100 });
    // Moving after scaling would move 1.5 times as far.
    expect(node.style.transform).toBe('translateX(100px) scale(1.5)');
    writeStyle(node, { rotate: 10, y: 5 });
    expect(node.style.transform).toBe('translateX(100px) translateY(5px) rotate(10deg) scale(1.5)');
    expect(styleFor({ scale: 1.5, x: 100, rotate: 10, y: 5 }).transform).toBe(node.style.transform);
  });

  test('two tracks on one element keep each other\'s transforms', () => {
    const node = element();
    const timeline = new Timeline()
      .add(styleTrack(node, [{ at: 0, value: { x: 0 } }, { at: 100, value: { x: 100 }, easing: 'linear' }]), 0)
      .add(styleTrack(node, [{ at: 0, value: { rotate: 0 } }, { at: 100, value: { rotate: 90 }, easing: 'linear' }]), 0);
    timeline.sampleAt(0); timeline.sampleAt(50);
    expect(node.style.transform).toBe('translateX(50px) rotate(45deg)');
  });

  test('a transform someone else put on the element is not brought back or stacked on', () => {
    const node = element();
    writeStyle(node, { x: 100, rotate: 45 });
    node.style.transform = 'translateX(7px)';
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
    expect(readStyle(node, { x: 0, rotate: 0 })).toEqual({ x: 7, rotate: 0 });
    vi.unstubAllGlobals();
    writeStyle(node, { scale: 2 });
    expect(node.style.transform).toBe('translateX(7px) scale(2)');
    node.style.transform = '';
    writeStyle(node, { y: 3 });
    expect(node.style.transform).toBe('translateY(3px)');
  });

  test('a complete transform replaces the parts', () => {
    const node = element();
    writeStyle(node, { x: 100 });
    writeStyle(node, { transform: 'rotate(5deg)' });
    expect(node.style.transform).toBe('rotate(5deg)');
  });
});

describe('cue sheets, version 2', () => {
  const base = { $schema: 'dhaakon-motion/cue-sheet/2' as const };

  test('an endless repeat survives JSON text', () => {
    const timeline = new Timeline({ repeat: Infinity }).add(new Tween({ from: 0, to: 1, duration: 100, repeat: Infinity }));
    const text = JSON.stringify(saveSheet(timeline));
    expect(text).toContain('"repeat":"infinite"');
    const loaded = loadSheet(text);
    expect(loaded.totalDuration).toBe(Infinity);
    expect((loaded.items[0].item as Tween<number>).repeat).toBe(Infinity);
  });

  test('a tween\'s direction and fill are honoured on load and kept on save', () => {
    const sheet: CueSheet = { ...base, items: [{ type: 'tween', name: 't', from: 0, to: 1, duration: 100, repeat: 1, direction: 'alternate-reverse', fill: 'forwards', easing: 'linear' }] };
    const timeline = loadSheet(sheet);
    const tween = timeline.items[0].item as Tween<number>;
    expect(tween.direction).toBe('alternate-reverse');
    expect(tween.fill).toBe('forwards');
    expect(saveSheet(timeline, { source: 'runtime' }).items[0]).toMatchObject({ direction: 'alternate-reverse', fill: 'forwards' });
  });

  test('unknown keys are errors, with a path', () => {
    const result = validateSheet({ ...base, duration: 5000, items: [{ type: 'tween', from: 0, to: 1, yoyo: true }, { type: 'spring', from: 0, to: 1, autoplay: true }] });
    expect(result.ok).toBe(false);
    const paths = (result as { errors: Array<{ path: string }> }).errors.map((error) => error.path);
    expect(paths).toEqual(expect.arrayContaining(['$.duration', '$.items[0].yoyo', '$.items[1].autoplay']));
    expect(validateSheet({ ...base, items: [{ type: 'custom', anything: 1 }] }, { allowExtensions: true }).ok).toBe(true);
  });

  test('unknown keys in a frame rate and in a spring easing are errors as well, and version 1 loses them', () => {
    const frameRate = { num: 30000, denom: 1001 };
    const items = [{ type: 'tween', from: 0, to: 1, duration: 100, easing: ['spring', { stifness: 900, damping: 9 }] }, { type: 'timeline', frameRate: { num: 25, name: 'PAL' }, items: [{ type: 'track', keyframes: [{ at: 0, value: 0 }, { at: 100, value: 1, easing: ['spring', { dampng: 5 }] }] }] }];
    const result = validateSheet({ ...base, frameRate, items });
    // Regression: `denom` was ignored, and 30000/1001 became 30000 frames per second.
    expect((result as { errors: Array<{ path: string }> }).errors.map((error) => error.path)).toEqual(['$.frameRate.denom', '$.items[0].easing[1].stifness', '$.items[1].frameRate.name', '$.items[1].items[0].keyframes[1].easing[1].dampng']);
    const upgraded = migrateSheet({ $schema: 'dhaakon-motion/cue-sheet/1', frameRate, items }) as any;
    expect([upgraded.frameRate, upgraded.items[0].easing, upgraded.items[1].frameRate, upgraded.items[1].items[0].keyframes[1].easing]).toEqual([{ num: 30000 }, ['spring', { damping: 9 }], { num: 25 }, ['spring', {}]]);
    expect(validateSheet(upgraded).ok).toBe(true);
    expect(validateSheet({ ...base, frameRate: { num: 30000, den: 1001, dropFrame: true, fps: 29.97, label: '29.97df' }, items: [{ ...items[0], easing: ['spring', { stiffness: 900, damping: 9, mass: 1 }] }] }).ok).toBe(true);
  });

  test('the velocity of a spring has to be a value, like where it goes from and to', () => {
    const spring = (velocity: unknown) => validateSheet({ ...base, items: [{ type: 'spring', from: { x: 0 }, to: { x: 1 }, velocity }] }).ok;
    // `null` is what JSON makes of Infinity and NaN.
    expect([null, { x: null }, [null]].map(spring)).toEqual([false, false, false]);
    expect([undefined, 0, 2, { x: 2 }].map(spring)).toEqual([true, true, true, true]);
  });

  test('nothing but its named fields reaches a spring or inertia item', async () => {
    const { scheduler: shared } = await import('@dhaakon/motion');
    const x = new MotionValue(0);
    const legacy = { $schema: 'dhaakon-motion/cue-sheet/1', items: [{ type: 'spring', target: 'x', from: 0, to: 100, autoplay: true }] };
    const size = shared.size;
    loadSheet(legacy as any, { targets: { x } });
    await Promise.resolve(); await Promise.resolve();
    expect(shared.size).toBe(size);
  });

  test('an inertia item can turn its bounce off or tune it', () => {
    expect(validateSheet({ ...base, items: [{ type: 'inertia', from: 0, velocity: 1, bounce: false }] }).ok).toBe(true);
    expect(validateSheet({ ...base, items: [{ type: 'inertia', from: 0, velocity: 1, max: 10, bounce: { stiffness: 200, damping: 20 } }] }).ok).toBe(true);
    expect(validateSheet({ ...base, items: [{ type: 'inertia', from: 0, velocity: 1, bounce: 0.5 }] }).ok).toBe(false);
    expect(validateSheet({ ...base, items: [{ type: 'inertia', from: 0, velocity: 1, bounce: { springy: 1 } }] }).ok).toBe(false);
  });

  test('a version 1 sheet is upgraded: yoyo becomes a direction, dead keys go', () => {
    const legacy = { $schema: 'dhaakon-motion/cue-sheet/1', duration: 5000, frameRate: 24,
      items: [{ type: 'tween', from: 0, to: 1, duration: '12f', repeat: 1, yoyo: true, misspelt: 1 }, { type: 'timeline', items: [{ type: 'tween', from: 0, to: 1, yoyo: true }] }] };
    const upgraded = migrateSheet(legacy) as CueSheet;
    expect(upgraded.$schema).toBe('dhaakon-motion/cue-sheet/2');
    expect(upgraded).not.toHaveProperty('duration');
    expect(upgraded.items[0]).toEqual({ type: 'tween', from: 0, to: 1, duration: '12f', repeat: 1, direction: 'alternate' });
    expect((upgraded.items[1] as any).items[0].direction).toBe('alternate');
    expect(legacy.items[0]).toHaveProperty('yoyo'); // the input is not modified
    const timeline = loadSheet(legacy as any);
    expect((timeline.items[0].item as Tween<number>).direction).toBe('alternate');
    expect(saveSheet(timeline).$schema).toBe('dhaakon-motion/cue-sheet/2');
    expect(migrateSheet(upgraded)).toBe(upgraded);
  });

  test('the published JSON Schema names the same format', async () => {
    const { readFileSync } = await import('node:fs');
    const schema = JSON.parse(readFileSync(new URL('../../schemas/cue-sheet-2.schema.json', import.meta.url), 'utf8'));
    expect(schema.properties.$schema.const).toBe('dhaakon-motion/cue-sheet/2');
    expect(Object.keys(schema.$defs)).toEqual(expect.arrayContaining(['tween', 'track', 'timeline', 'spring', 'inertia']));
    // It has to take what plays: values can be arrays of arrays. Regression: only the validator said so.
    const from = [[0, 0], [10, 20]]; const to = [[2, 4], [30, 40]]; const seen: unknown[] = [];
    loadSheet({ ...base, items: [{ type: 'tween', target: 'points', from, to, duration: 100, easing: 'linear' }] } as any, { targets: { points: (value) => seen.push(value) } }).seek(0.5);
    expect(seen.at(-1)).toEqual([[1, 2], [20, 30]]);
    expect(schema.$defs.value.oneOf).toContainEqual({ type: 'array', items: { $ref: '#/$defs/value' } });
  });
});

test('console is not spammed by the contract tests', () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  new Tween({ from: 0, to: 1 }).sampleAt(10);
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});
