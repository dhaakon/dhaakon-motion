// Which cues a movement of the playhead fires, checked against a model that works them out from
// the layout alone: played or sought, forwards or backwards, across laps and nesting.
import { describe, expect, test } from 'vitest';
import { Timeline, Transport, Tween } from '@dhaakon/motion';
import { createTestScheduler } from '@dhaakon/motion/testing';

interface Layout {
  duration: number; repeat: number; repeatDelay: number; alternate: boolean;
  tweens: { at: number; duration: number }[];
  cues: { name: string; at: number }[];
  nested: { at: number; layout: Layout }[];
}
type Crossing = { time: number; name: string; forward: boolean };
const lengthOf = ({ duration, repeat, repeatDelay }: Layout) => duration * (repeat + 1) + repeatDelay * repeat;

/** Every crossing below a layout as its own time runs from start to end. */
function crossings({ duration, repeat, repeatDelay, alternate, cues, nested }: Layout): Crossing[] {
  const lap: Crossing[] = [
    ...cues.map(({ name, at }) => ({ time: at, name, forward: true })),
    ...nested.flatMap(({ at, layout }) => crossings(layout).map((crossing) => ({ ...crossing, time: at + crossing.time }))),
  ];
  return Array.from({ length: repeat + 1 }, (_, index) => {
    const start = index * (duration + repeatDelay);
    const reversed = alternate && index % 2 === 1;
    return lap.map(({ time, name, forward }) => ({ name, time: start + (reversed ? duration - time : time), forward: forward !== reversed }));
  }).flat();
}
const between = (all: Crossing[], from: number, to: number) =>
  all.filter(({ time }) => time > Math.min(from, to) && time < Math.max(from, to)).map(({ name, forward }) => name + (forward === to > from ? '+' : '-')).sort();

function random(seed: number) {
  let state = seed;
  const next = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
  const integer = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  return { integer, pick: <T>(...options: T[]) => options[integer(0, options.length - 1)] };
}
/** Everything sits on a multiple of 10 ms, and cues 3 ms after one, so that no cue lies on an edge. */
function randomLayout(seed: number): Layout {
  const { integer, pick } = random(seed);
  let names = 0;
  const layout = (depth: number): Layout => {
    const nested = Array.from({ length: depth < 2 ? integer(depth ? 0 : 1, 2) : 0 }, () => ({ at: integer(0, 30) * 10, layout: layout(depth + 1) }));
    const cues = Array.from({ length: integer(1, 2) }, () => ({ name: `c${(names += 1)}`, at: integer(0, 20) * 10 + 3 }));
    const duration = Math.max(integer(5, 25) * 10, ...cues.map(({ at }) => at + 7), ...nested.map((item) => item.at + lengthOf(item.layout)));
    return { duration, repeat: integer(0, 2), repeatDelay: pick(0, 40), alternate: pick(true, false), tweens: [{ at: 0, duration }], cues, nested };
  };
  return layout(0);
}
function build(layout: Layout, fired: string[]): Timeline {
  const timeline = new Timeline({ repeat: layout.repeat, repeatDelay: layout.repeatDelay, direction: layout.alternate ? 'alternate' : 'normal' });
  for (const { at, duration } of layout.tweens) timeline.add(new Tween({ duration }), at);
  for (const item of layout.nested) timeline.add(build(item.layout, fired), item.at);
  for (const { name, at } of layout.cues) timeline.cue(name, at, ({ direction }) => fired.push(name + (direction > 0 ? '+' : '-')));
  return timeline;
}
function rig(layout: Layout) {
  const { driver, scheduler } = createTestScheduler();
  const fired: string[] = [];
  const transport = new Transport({ scheduler, root: build(layout, fired) });
  return { transport, fired, play() { transport.play(); while (transport.state === 'playing') driver.advance(7); } };
}

describe('a cue fires whenever the playhead crosses it, and only then', () => {
  const layouts = Array.from({ length: 120 }, (_, index) => {
    const layout = randomLayout(index + 1);
    const { integer } = random(index + 1000);
    const position = () => integer(0, lengthOf(layout) / 10 - 1) * 10 + 6;
    return { layout, all: crossings(layout), length: lengthOf(layout), here: position(), there: position() };
  });
  type Case = (typeof layouts)[number];
  const movements: Record<string, (rigged: ReturnType<typeof rig>, spot: Case) => [from: number, to: number]> = {
    'played from start to end': ({ play }, { length }) => { play(); return [-1, length]; },
    'played backwards from the end': ({ transport, play }, { length }) => { transport.setRate(-1); play(); return [length + 1, 0]; },
    'sought first thing': ({ transport }, { there }) => { transport.seek(there); return [-1, there]; },
    'sought after a stop': ({ transport, fired }, { here, there }) => { transport.seek(here); transport.stop(); fired.length = 0; transport.seek(there); return [-1, there]; },
    'sought from anywhere to anywhere': ({ transport, fired }, { here, there }) => { transport.seek(here, { cues: 'skip' }); fired.length = 0; transport.seek(there); return [here, there]; },
    'sought there and back': ({ transport, fired }, { here, there }) => { transport.seek(there); transport.seek(here); fired.length = 0; transport.seek(there); return [here, there]; },
  };
  for (const [name, move] of Object.entries(movements)) {
    test(name, () => {
      for (const spot of layouts) {
        const rigged = rig(spot.layout);
        const [from, to] = move(rigged, spot);
        expect({ ...spot, all: undefined, fired: [...rigged.fired].sort() }).toEqual({ ...spot, all: undefined, fired: between(spot.all, from, to) });
      }
    });
  }
});

describe('an edit under the playhead is not a movement', () => {
  const lap = (duration = 1000) => new Tween<number>({ duration });
  /** Played 200 ms into the sixth lap, with cues on either side of the playhead. */
  function sixthLap(target: 'root' | 'nested') {
    const { driver, scheduler } = createTestScheduler();
    const fired: string[] = [];
    const cue = (timeline: Timeline, name: string, at: number) => timeline.cue(name, at, ({ direction }) => fired.push(name + (direction > 0 ? '+' : '-')));
    const timeline = new Timeline({ repeat: 9 }).add(lap(), 0);
    cue(timeline, 'early', 100); cue(timeline, 'middle', 500); cue(timeline, 'late', 900);
    const root = target === 'root' ? timeline : new Timeline().add(timeline, 0);
    const transport = new Transport({ scheduler, root });
    const run = (milliseconds: number) => { for (let time = 0; time < milliseconds; time += 10) driver.advance(10); };
    transport.play(); driver.advance(0); run(5200); fired.length = 0;
    return { timeline, root, transport, fired, cue, run };
  }
  const edits: Record<string, (rigged: ReturnType<typeof sixthLap>) => void> = {
    'a longer item': ({ timeline }) => timeline.add(lap(1500), 0),
    'a longer repeatDelay': ({ timeline }) => timeline.configure({ repeatDelay: 1000 }),
    'another direction': ({ timeline }) => timeline.configure({ direction: 'alternate' }),
    'other contents': ({ timeline, cue }) => { timeline.clear().add(lap(700), 0); cue(timeline, 'new', 50); },
  };
  for (const target of ['root', 'nested'] as const) {
    test.each(Object.entries(edits))(`%s of a repeating ${target} timeline fires nothing by itself`, (_, edit) => {
      const rigged = sixthLap(target);
      edit(rigged); rigged.root.refresh();
      rigged.run(20);
      expect(rigged.fired).toEqual([]);
    });
  }

  test('playback goes on from the same time in the new layout', () => {
    const { timeline, fired, run, transport } = sixthLap('root');
    timeline.add(lap(1500), 0); // 5200 ms is now 700 ms into the fourth lap.
    run(1000);
    expect([transport.time, fired]).toEqual([6200, ['late+', 'early+']]);
  });

  test('a nested timeline that is moved does not fire what it is moved across', () => {
    const { driver, scheduler } = createTestScheduler();
    const fired: string[] = [];
    const first = new Tween<number>({ duration: 100 });
    const nested = new Timeline().add(lap()).cue('nested', 150, () => fired.push('nested'));
    const root = new Timeline().add(first).add(nested);
    new Transport({ scheduler, root }).play();
    driver.advance(0); driver.advance(200); // 100 ms into the nested timeline,
    first.configure({ duration: 10 }); root.refresh(); // which makes it 190 ms.
    driver.advance(10);
    expect(fired).toEqual([]);
  });
});

test('a nested onComplete is reported when a backward run plays an alternate lap forwards', () => {
  const { driver, scheduler } = createTestScheduler();
  let completed = 0;
  const nested = new Timeline({ onComplete: () => { completed += 1; } }).add(new Tween({ duration: 100 }));
  const root = new Timeline({ repeat: 1, direction: 'alternate' }).add(nested, 200).add(new Tween({ duration: 1000 }), 0);
  const transport = new Transport({ scheduler, root, rate: -1 });
  transport.play();
  while (transport.state === 'playing') driver.advance(150);
  expect(completed).toBe(1);
});
