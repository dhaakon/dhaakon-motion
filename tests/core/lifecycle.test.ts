// What a timeline announces, and when: cues, onStart and onComplete, across laps, nesting,
// seeks, and handlers that move the playhead themselves.
import { describe, expect, test } from 'vitest';
import {
  SpringItem, Timeline, Track, Transport, Tween, renderFrames, type FillMode, type TimelineItem, type TransportOutput,
} from '@dhaakon/motion';
import { createTestScheduler } from '@dhaakon/motion/testing';

/** A clock to advance in 10 ms frames, and a log. */
function rig() {
  const { driver, scheduler } = createTestScheduler();
  const log: string[] = [];
  const run = (milliseconds: number, frame = 10) => { for (let time = 0; time < milliseconds; time += frame) driver.advance(frame); };
  const tween = (name: string, duration: number, options: object = {}) => new Tween<number>({
    name, from: 0, to: 1, duration, onStart: (self) => log.push(`${self.name} start`), onComplete: (self) => log.push(`${self.name} end ${self.value}`), ...options,
  });
  const settled = async (promise: Promise<unknown>) => { let done = false; void promise.then(() => { done = true; }); for (let i = 0; i < 4; i += 1) await null; return done; };
  return { driver, scheduler, log, run, tween, settled };
}

describe('onStart and onComplete of the tweens on a timeline', () => {
  test('are called as the playhead reaches their start and their end', () => {
    const { scheduler, log, run, tween } = rig();
    const timeline = new Timeline({ scheduler, onComplete: () => log.push('timeline end') }).add(tween('a', 100)).add(tween('b', 100, { delay: 30 }), 150);
    timeline.play(); run(120);
    expect(log).toEqual(['a start', 'a end 1']);
    run(400);
    expect(log).toEqual(['a start', 'a end 1', 'b start', 'b end 1', 'timeline end']);
  });

  test('on every lap, of the timeline or of a transport loop, however far apart the frames are', () => {
    for (const frame of [10, 70, 130]) {
      const { scheduler, log, run, tween } = rig();
      new Timeline({ scheduler, repeat: 2 }).add(tween('a', 50)).add(tween('b', 50)).play();
      run(10); run(400, frame);
      expect(log.filter((entry) => entry === 'a start')).toHaveLength(3);
      expect(log.filter((entry) => entry === 'b end 1')).toHaveLength(3);
      expect(log.slice(0, 8)).toEqual(['a start', 'a end 1', 'b start', 'b end 1', 'a start', 'a end 1', 'b start', 'b end 1']);
    }
    const { scheduler, log, run, tween } = rig();
    new Transport({ scheduler, loop: true }).add(tween('a', 100)).play();
    run(250);
    expect(log).toEqual(['a start', 'a end 1', 'a start', 'a end 1', 'a start']);
  });

  test('not backwards, and again when the playhead comes forward once more', () => {
    const { log, tween } = rig();
    const timeline = new Timeline().add(tween('a', 100), 50);
    timeline.sampleAt(200); timeline.sampleAt(0);
    expect(log).toEqual(['a start', 'a end 1']);
    timeline.sampleAt(100);
    expect(log).toEqual(['a start', 'a end 1', 'a start']);

    const back = rig();
    const transport = new Transport({ scheduler: back.scheduler, rate: -1 }).add(back.tween('a', 100));
    transport.play(); back.run(200);
    expect(transport.state).toBe('finished');
    expect(back.log).toEqual([]);
  });

  test('whatever the fill, inside a nested timeline, and for an item the playhead jumps over', () => {
    for (const fill of ['both', 'forwards', 'backwards', 'none'] as FillMode[]) {
      const { log, tween } = rig();
      const nested = new Timeline({ fill, onComplete: () => log.push('nested end') }).add(tween('a', 20, { fill })).cue('mid', 10, () => log.push('mid'));
      const timeline = new Timeline().add(nested, 100).add(new Tween({ duration: 500 }), 0);
      timeline.sampleAt(0);
      expect(log).toEqual([]);
      timeline.sampleAt(400);
      expect(log.map((entry) => entry.replace(/ \d$/, ''))).toEqual(['mid', 'a start', 'a end', 'nested end']);
    }
  });

  test('silently, when a seek skips cues, and not for what is added behind the playhead', () => {
    const { scheduler, log, run, tween } = rig();
    const transport = new Transport({ scheduler, duration: 1000 }).add(tween('a', 100));
    transport.seek(50, { cues: 'skip' });
    expect(log).toEqual([]);
    transport.seek(500, { cues: 'skip' });
    transport.add(tween('late', 100), 0);
    transport.add(new Timeline({ onComplete: () => log.push('late timeline') }).add(new Tween({ duration: 100 })).cue('late cue', 50, () => log.push('late cue')), 0);
    transport.play(); run(100);
    expect(log).toEqual([]);
  });

  test('a custom item gets the same calls', () => {
    const { log } = rig();
    const item: TimelineItem = { kind: 'light', totalDuration: 100, sampleAt: (time) => { log.push(`sample ${time}`); }, onStart: (self) => log.push(`start ${self.kind}`), onComplete: () => log.push('complete') };
    const timeline = new Timeline().add(item);
    timeline.sampleAt(0); timeline.sampleAt(100);
    expect(log).toEqual(['start light', 'sample 0', 'sample 100', 'complete']);
  });

  test('an offline range announces what lies in it, and nothing before it', async () => {
    const { log, tween } = rig();
    const timeline = new Timeline({ frameRate: 10 }).add(tween('a', 500)).add(tween('b', 500)).add(new Timeline({ onComplete: () => log.push('nested end') }).add(new Tween({ duration: 200 })), 0);
    await renderFrames(timeline, () => {}, { from: 500, to: 1000 });
    expect(log).toEqual(['a end 1', 'b start']);
  });
});

describe('nested timelines on a repeating parent', () => {
  const build = (direction: 'normal' | 'alternate') => {
    const { scheduler, log, run } = rig();
    const sign = (value: number) => (value > 0 ? '+' : '-');
    const child = new Timeline({ onComplete: () => log.push('done') }).add(new Tween({ duration: 500 }))
      .cue('zero', 0, (event) => log.push(`zero${sign(event.direction)}`)).cue('mid', 250, (event) => log.push(`mid${sign(event.direction)}`)).cue('end', 500, (event) => log.push(`end${sign(event.direction)}`));
    return { child, log, run, parent: new Timeline({ scheduler, repeat: 2, direction, onComplete: () => log.push('all done') }) };
  };

  test('play every cue and complete on every lap; wrapping is not moving backwards', () => {
    for (const start of [0, 500]) {
      const { child, parent, log, run } = build('normal');
      parent.add(child, start).add(new Tween({ duration: 1000 }), 0).play();
      run(3100, 16);
      const lap = ['zero+', 'mid+', 'end+', 'done'];
      expect(log).toEqual([...lap, ...lap, ...lap, 'all done']);
    }
  });

  test('play backwards on an alternate lap', () => {
    const { child, parent, log, run } = build('alternate');
    parent.add(child, 0).add(new Tween({ duration: 1000 }), 0).play();
    run(3100, 16);
    expect(log).toEqual(['zero+', 'mid+', 'end+', 'done', 'end-', 'mid-', 'zero+', 'mid+', 'end+', 'done', 'all done']);
  });

  test('a cue at the start of a timeline two levels down waits for the playhead', () => {
    const { log, tween } = rig();
    const inner = new Timeline().add(tween('a', 100)).cue('zero', 0, () => log.push('zero'));
    const timeline = new Timeline().add(new Timeline().add(inner), 500);
    timeline.sampleAt(0); timeline.sampleAt(499);
    expect(log).toEqual([]);
    timeline.sampleAt(500);
    expect(log).toEqual(['zero', 'a start']);
  });

  test('a timeline placed on a frame reaches its exact end at its parent\'s end', () => {
    for (let start = 1; start < 40; start += 1) for (const length of [7, 13, 100]) {
      let completed = 0; let value = 0;
      const child = new Timeline({ onComplete: () => { completed += 1; } }).add(new Tween<number>({ from: 0, to: 100, duration: `${length}f`, onUpdate: (next) => { value = next; } }));
      const parent = new Timeline({ frameRate: 30 }).add(child, `${start}f`);
      parent.sampleAt(0); parent.sampleAt(parent.totalDuration / 2); parent.sampleAt(parent.totalDuration);
      expect([start, length, completed, value]).toEqual([start, length, 1, 100]);
    }
  });
});

describe('a handler that moves the playhead', () => {
  test('play() in a timeline\'s onComplete starts it over, with a new finished promise', async () => {
    const { scheduler, log, run, settled } = rig();
    const states: string[] = []; const promises: Promise<unknown>[] = [];
    const timeline = new Timeline({ scheduler, onComplete: () => { log.push('complete'); promises.push(timeline.finished); if (log.length < 3) timeline.play(); } }).add(new Tween({ duration: 100 }));
    timeline.play();
    timeline.rootTransport!.attach({ onStateChange: (state) => { states.push(state); } });
    run(150);
    expect(timeline.state).toBe('playing');
    expect(timeline.rootTransport!.time).toBeLessThan(100);
    run(850);
    expect(log).toHaveLength(3);
    expect(states).toEqual(['finished', 'playing', 'finished', 'playing', 'finished']);
    expect(new Set(promises).size).toBe(3);
    for (const promise of promises) expect(await settled(promise)).toBe(true);
    expect(scheduler.size).toBe(0);
  });

  test('stop() then play(), seek() and reverse() in onComplete each do what they say', () => {
    const outcome = (act: (timeline: Timeline) => void) => {
      const { scheduler, run } = rig();
      let completed = 0; const times: number[] = [];
      const timeline = new Timeline({ scheduler, onComplete: () => { completed += 1; if (completed < 3) act(timeline); } }).add(new Tween({ duration: 100 }));
      timeline.play();
      timeline.rootTransport!.subscribe((info) => { times.push(info.time); });
      run(1000);
      return { completed, state: timeline.state, time: timeline.rootTransport!.time, times };
    };
    expect(outcome((timeline) => { timeline.stop(); timeline.play(); })).toMatchObject({ completed: 3, state: 'finished', time: 100 });
    expect(outcome((timeline) => { timeline.stop(); })).toMatchObject({ completed: 1, state: 'idle', time: 0 });
    // The run is over by then: the playhead is parked where it is put, and an output is not shown the end after it.
    const parked = outcome((timeline) => { timeline.seek(0); });
    expect(parked).toMatchObject({ completed: 1, state: 'paused', time: 0 });
    expect(parked.times.at(-1)).toBe(0);
    const reversed = outcome((timeline) => { timeline.reverse(); });
    expect(reversed).toMatchObject({ completed: 1, state: 'finished', time: 0 });
    expect(reversed.times).toContain(50);
  });

  test('a cue that seeks back loops from there, each pass once', () => {
    const { scheduler, log, run } = rig();
    const timeline = new Timeline({ scheduler }).add(new Tween({ duration: 1000 })).cue('early', 100, (event) => log.push(`early ${event.direction}`));
    timeline.cue('back', 500, (event) => { log.push(`back ${event.direction}`); if (log.length < 6) timeline.seek(0); });
    timeline.play(); run(3000);
    expect(log).toEqual(['early 1', 'back 1', 'early -1', 'early 1', 'back 1', 'early -1', 'early 1', 'back 1']);
    expect(timeline.state).toBe('finished');
  });

  test('a cue on the very end can loop by hand too', () => {
    const { scheduler, run } = rig();
    let laps = 0;
    const timeline = new Timeline({ scheduler }).add(new Tween({ duration: 100 }));
    timeline.cue('again', 100, () => { laps += 1; if (laps < 4) timeline.seek(0); });
    timeline.play(); run(1000);
    expect(laps).toBe(4);
    expect(timeline.state).toBe('finished');
  });

  test('stop() from a cue at a loop point leaves the transport at 0', () => {
    const { scheduler, run } = rig();
    const transport = new Transport({ scheduler, loop: [50, 100] }).add(new Tween({ duration: 200 }));
    transport.root.cue('stop', 100, () => { transport.stop(); });
    transport.play(); run(150);
    expect([transport.state, transport.time]).toEqual(['idle', 0]);
  });
});

describe('finishing', () => {
  test('a timeline of zero-length items finishes on its first frame; an empty one waits for contents', async () => {
    const { scheduler, log, run, settled, tween } = rig();
    const timeline = new Timeline({ scheduler, onComplete: () => log.push('timeline end') }).add(tween('set', 0));
    timeline.play(); const { finished } = timeline;
    run(20);
    expect(timeline.state).toBe('finished');
    expect(await settled(finished)).toBe(true);
    expect(log).toEqual(['set start', 'set end 1', 'timeline end']);
    timeline.stop();
    expect(log).toHaveLength(3);

    const waiting = rig();
    const empty = new Timeline({ scheduler: waiting.scheduler, onComplete: () => waiting.log.push('end') });
    empty.play(); waiting.run(50);
    expect([empty.state, waiting.log]).toEqual(['playing', []]);
    empty.add(new Tween({ duration: 100 })); waiting.run(200);
    expect([empty.state, waiting.log]).toEqual(['finished', ['end']]);
  });

  test('whatever an item, an output or a listener throws', async () => {
    const { scheduler, run, settled } = rig();
    const errors: string[] = []; const fail = (name: string) => () => { throw new Error(name); };
    const siblings: number[] = [];
    const transport = new Transport({ scheduler });
    transport.onError = (error) => errors.push((error as Error).message);
    transport.add(new Tween({ duration: 50, onStart: fail('onStart'), onUpdate: fail('onUpdate'), onComplete: fail('onComplete') }), 0)
      .add(new Timeline({ onUpdate: fail('nested onUpdate'), onComplete: fail('nested onComplete') }).add(new Tween({ duration: 50 })), 0)
      .add(new Tween<number>({ from: 0, to: 1, duration: 50, onUpdate: (value) => siblings.push(value) }), 0);
    const seen: string[] = [];
    transport.attach({ onStateChange: fail('onStateChange'), onSeek: fail('onSeek'), onRateChange: fail('onRateChange'), onDetach: fail('onDetach') });
    transport.attach({ onStateChange: (state) => { seen.push(state); }, onSeek: () => { seen.push('seek'); }, onRateChange: () => { seen.push('rate'); }, onDetach: () => { seen.push('detach'); } });
    transport.play(); const { finished } = transport;
    run(100);
    expect(transport.state).toBe('finished');
    expect(await settled(finished)).toBe(true);
    expect(scheduler.size).toBe(0);
    expect(siblings.at(-1)).toBe(1);
    transport.setRate(2).seek(0);
    transport.dispose();
    expect(seen).toEqual(['playing', 'finished', 'rate', 'paused', 'seek', 'detach']);
    expect([...new Set(errors)].sort()).toEqual(['nested onComplete', 'nested onUpdate', 'onComplete', 'onDetach', 'onRateChange', 'onSeek', 'onStart', 'onStateChange', 'onUpdate']);
    new Timeline().add(transport.root); // let go of, although an output threw while being detached
  });

  test('an offline render stops at the error, and a direct sampleAt() throws it', async () => {
    const failing = () => new Timeline({ frameRate: 10 }).add(new Tween({ duration: 1000, onUpdate: () => { throw new Error('draw failed'); } }));
    await expect(renderFrames(failing(), () => {})).rejects.toThrow('draw failed');
    expect(() => failing().sampleAt(100)).toThrow('draw failed');
  });
});

describe('contents that change under a playhead at rest', () => {
  test('are written, at the root and in a nested timeline that has ended', () => {
    const writes: number[] = [];
    const item = (to: number) => new Tween<number>({ from: 0, to, duration: 300, onUpdate: (value) => writes.push(value) });
    const { scheduler } = rig();
    const transport = new Transport({ scheduler, duration: 2000 }).add(item(1));
    transport.seek(1000); transport.seek(1100);
    transport.root.clear(); writes.length = 0;
    transport.add(item(7)); transport.seek(1200);
    expect(writes).toEqual([7]);
    transport.seek(1300);
    expect(writes).toEqual([7]);

    const nested = new Timeline().add(item(1));
    const timeline = new Timeline().add(nested, 0).add(new Tween({ duration: 1000 }), 0);
    timeline.sampleAt(500); writes.length = 0;
    nested.clear().add(item(9)); timeline.refresh();
    timeline.sampleAt(510); timeline.sampleAt(520);
    expect(writes).toEqual([9]);
  });

  test('replacing one owner\'s items past the end writes the new ones', () => {
    const writes: number[] = []; const owner = {};
    const place = (timeline: Timeline, to: number) => timeline.replaceOwned(owner, () => { timeline.add(new Tween<number>({ from: 0, to, duration: 100, onUpdate: (value) => writes.push(value) })); });
    const { scheduler } = rig();
    const transport = new Transport({ scheduler, duration: 1000 });
    place(transport.root, 1); transport.seek(400); transport.seek(500); writes.length = 0;
    place(transport.root, 5); transport.seek(500);
    expect(writes).toEqual([5]);
  });
});

test('a cue at 0 fires again after stop(), and once per run', () => {
  const { scheduler, log, run, tween } = rig();
  const timeline = new Timeline({ scheduler }).add(tween('a', 100)).cue('zero', 0, () => log.push('zero'));
  timeline.play(); run(200);
  timeline.stop(); expect(log).toEqual(['zero', 'a start', 'a end 1']);
  timeline.play(); run(200);
  timeline.play(); run(200);
  expect(log.filter((entry) => entry === 'zero')).toHaveLength(3);
  expect(log.filter((entry) => entry === 'a start')).toHaveLength(3);
});

describe('timeline options', () => {
  test('are copied: loop() and configure() change one timeline, not the object it was built from', () => {
    const shared = { name: 'shared' };
    new Timeline(shared).loop();
    new Timeline(shared).configure({ repeat: 4, name: 'other' });
    expect(shared).toEqual({ name: 'shared' });
    expect(new Timeline(shared).totalDuration).toBe(0);
  });

  test('stop() or pause() before the autoplay microtask keeps it from starting, and so does nesting', async () => {
    const { scheduler } = rig();
    const uncaught: unknown[] = []; const listen = (error: unknown) => { uncaught.push(error); };
    process.on('uncaughtException', listen);
    const make = () => new Timeline({ autoplay: true, scheduler }).add(new Tween({ duration: 100 }));
    const stopped = make().stop(); const paused = make().pause(); const nested = make(); const plays = make();
    const parent = new Timeline({ scheduler }).add(nested);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    process.off('uncaughtException', listen);
    expect([stopped, paused, parent, plays].map((timeline) => timeline.state)).toEqual(['idle', 'idle', 'idle', 'playing']);
    expect(uncaught).toEqual([]);
  });

  test('that make no sense are refused', () => {
    const plain = (options: object) => () => new Timeline(options as never);
    expect(plain({ repeatDelay: NaN })).toThrow(RangeError);
    expect(plain({ repeatDelay: -5 })).toThrow(RangeError);
    expect(plain({ fill: 'forward' })).toThrow(/fill must be one of none, forwards, backwards, both/);
    expect(plain({ direction: 'reverse' })).toThrow(/direction must be one of normal, alternate/);
    expect(plain({ ease: 'linear' })).toThrow(/ease the items/);
    expect(plain({ onBegin: () => {} })).toThrow(/cue at 0/);
    expect(plain({ onEnd: () => {} })).toThrow(/onComplete/);
    expect(() => new Timeline().configure({ repeatDelay: NaN })).toThrow(RangeError);
    // A drop-frame literal is fine before a rate is known, as it is on a tween.
    expect(new Timeline({ repeat: 1, repeatDelay: '00:00:01;00' }).add(new Tween({ duration: 1000 })).totalDuration).toBeCloseTo(3001, 6);
    const keyframes = [{ at: 0, value: 0 }];
    expect(() => new Track({ keyframes, apply: () => {}, direction: 'yoyo' as never })).toThrow(/direction must be one of/);
    expect(() => new Track({ keyframes, apply: () => {}, fill: 'sideways' as never })).toThrow(/fill must be one of/);
    expect(() => new Track({ keyframes, apply: () => {}, yoyo: true } as never)).toThrow(/direction: 'alternate'/);
    expect(() => new SpringItem({ from: 0, to: 1, fill: 'sideways' as never })).toThrow(/fill must be one of/);
  });

  test('a position must be a time: infinity is refused, a negative number is the start', () => {
    const tween = () => new Tween({ duration: 10 });
    expect(() => new Timeline().add(tween(), Infinity)).toThrow(RangeError);
    expect(() => new Timeline().marker('a', Infinity)).toThrow(RangeError);
    expect(() => new Timeline().cue('a', NaN, () => {})).toThrow(RangeError);
    expect(() => new Timeline().region('a', 0, Infinity)).toThrow(RangeError);
    expect(new Timeline().add(tween(), -100).items[0].start).toBe(0);
    // Behind an endless item there is no time left, which is a layout and not a mistake in the call.
    const behind = new Timeline().add(new Tween({ duration: 10, repeat: Infinity })).add(tween());
    behind.replaceOwned({}, () => {});
    expect(behind.items[1].start).toBe(Infinity);
  });
});

test('seekToMarker lands exactly on the marker, and fires a cue placed there', () => {
  for (const rate of [24, 25, 29.97, 60]) {
    const timeline = new Timeline({ frameRate: rate }).add(new Tween({ duration: '300f' }));
    const hits = new Set<number>();
    for (let frame = 1; frame < 300; frame += 1) timeline.marker(`m${frame}`, `${frame}f`).cue(`c${frame}`, `${frame}f`, () => hits.add(frame));
    for (let frame = 1; frame < 300; frame += 1) {
      timeline.stop(); hits.clear();
      timeline.seekToMarker(`m${frame}`);
      expect([rate, frame, timeline.rootTransport!.frame, hits.has(frame)]).toEqual([rate, frame, frame, true]);
    }
  }
});

test('an offline range that starts on a later lap includes the cue at the lap start', async () => {
  const count = async (from: number, to: number) => {
    let fired = 0;
    const timeline = new Timeline({ repeat: 3, frameRate: 30 }).add(new Tween({ duration: 1000 })).cue('zero', 0, () => { fired += 1; });
    await renderFrames(timeline, () => {}, { from, to });
    return fired;
  };
  expect([await count(0, 1000), await count(1000, 2000), await count(2000, 3000), await count(3000, 4000), await count(0, 4000)]).toEqual([1, 1, 1, 1, 4]);
});

describe('transport playback', () => {
  test('play() from before a loop region runs up to it, then loops; and from beyond it backwards', () => {
    const { scheduler, run } = rig();
    const transport = new Transport({ scheduler, loop: [1000, 2000] }).add(new Tween({ duration: 3000 }));
    const times: number[] = []; transport.play();
    for (let i = 0; i < 12; i += 1) { run(200, 200); times.push(transport.time); }
    expect(times).toEqual([200, 400, 600, 800, 1000, 1200, 1400, 1600, 1800, 1000, 1200, 1400]);
    transport.pause().setRate(-1).seek(2600); transport.play(); times.length = 0;
    for (let i = 0; i < 10; i += 1) { run(200, 200); times.push(transport.time); }
    expect(times).toEqual([2400, 2200, 2000, 1800, 1600, 1400, 1200, 1000, 1800, 1600]);
  });

  test('a transport at rest on the end it would play towards starts from the other one', () => {
    const { scheduler, run } = rig();
    const backwards = new Transport({ scheduler, rate: -1 }).add(new Tween({ duration: 500 }));
    backwards.play(); run(100);
    expect([backwards.state, backwards.time]).toEqual(['playing', 400]);
    const sought = new Transport({ scheduler }).add(new Tween({ duration: 500 })).seek(500);
    sought.play(); run(100);
    expect([sought.state, sought.time]).toEqual(['playing', 100]);
    // Snapping rounds the time shown at the end down to a frame. It is still the end.
    const snapped = new Transport({ scheduler, snap: true, frameRate: 24, duration: 1010 }).add(new Tween({ duration: 1010 }));
    snapped.play(); run(1100);
    expect([snapped.state, snapped.time]).toEqual(['finished', 1000]);
    snapped.play(); run(200);
    expect(snapped.state).toBe('playing');
    expect(snapped.time).toBeLessThan(250);
  });

  test('chase() follows a clock at the same speed without a single jump, snapped or not', () => {
    for (const snap of [false, true]) {
      const { driver, scheduler } = createTestScheduler();
      let seeks = 0; let worst = 0;
      const transport = new Transport({ scheduler, frameRate: 24, snap }).add(new Tween({ duration: 60000 }));
      transport.attach({ onSeek: () => { seeks += 1; } } satisfies TransportOutput);
      transport.play();
      for (let time = 1000 / 60; time < 5000; time += 1000 / 60) { driver.step(time); transport.chase(time); worst = Math.max(worst, Math.abs(time - transport.time)); }
      expect([snap, seeks]).toEqual([snap, 0]);
      expect(worst).toBeLessThan(snap ? 1000 / 24 : 0.001);
    }
  });

  test('chase() comes to rest when the clock it follows runs past the end', () => {
    const { driver, scheduler } = createTestScheduler();
    let cues = 0; const states: string[] = [];
    const transport = new Transport({ scheduler }).add(new Tween({ duration: 500 }));
    transport.root.cue('mid', 250, () => { cues += 1; });
    transport.attach({ onStateChange: (state) => { states.push(state); } });
    for (let time = 0; time < 1500; time += 16) { driver.step(time); transport.chase(time + 5); }
    expect([cues, states]).toEqual([1, ['playing', 'finished']]);
    transport.chase(100); // the other clock has been rewound
    expect(transport.state).toBe('playing');
    expect(transport.time).toBe(100);
  });

  test('a change of rate counts from the moment it is made', () => {
    const { driver, scheduler } = createTestScheduler();
    const transport = new Transport({ scheduler, frameRate: 10, snap: true }).add(new Tween({ duration: 60000 }));
    transport.play(); driver.step(150);
    expect(transport.time).toBe(100);
    driver.time = 190; transport.setRate(2); // 190 ms at 1x
    driver.step(300); // and 110 ms at 2x
    expect(transport.time).toBe(400);
  });
});
