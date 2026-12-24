import { afterEach, beforeEach, expect, test } from 'vitest';
import { MotionValue } from '@dhaakon/motion';
import { drag, gestureToTrack, record, replay, type GestureRecording, type GestureSample } from '@dhaakon/motion/gesture';
import { installPointerEvents, ManualDriver, pointer } from '@dhaakon/motion/testing';

let restore = () => {};
beforeEach(() => { restore = installPointerEvents(); });
afterEach(() => { restore(); document.body.innerHTML = ''; });

test('record captures a portable pointer data trail and replay reproduces the drag', async () => {
  const source = document.createElement('div'); const target = document.createElement('div'); document.body.append(source, target);
  Object.defineProperty(source, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 100, height: 100 }) });
  Object.defineProperty(target, 'getBoundingClientRect', { value: () => ({ left: 0, top: 0, width: 100, height: 100 }) });
  const recorder = record(source, { normalize: true, frameRate: 24 }); const stream = pointer(source);
  stream.down(0, 0, 0); stream.move(25, 10, 20); stream.move(75, 20, 40); stream.up(100, 30, 60); const recording = recorder.stop();
  expect(recording.$schema).toBe('dhaakon-motion/gesture/2'); expect(recording.coordinates).toBe('normalized'); expect(recording.samples).toHaveLength(4); expect(recording.samples[2].x).toBe(.75);
  const x = new MotionValue<number>(0); const binding = drag(x, target, { axis: 'x', immediate: true, momentum: false });
  await replay(recording, target, { driver: new ManualDriver() }); expect(x.get()).toBe(100); binding.dispose();
});

test('gestureToTrack quantizes to frames and simplifies a dense stroke', () => {
  const recording: GestureRecording = { $schema: 'dhaakon-motion/gesture/1', samples: Array.from({ length: 200 }, (_, index) => ({ id: 1, type: 'pen', kind: index === 0 ? 'down' as const : index === 199 ? 'up' as const : 'move' as const, x: index, y: index * .5 + Math.sin(index / 20), t: index * 4 })) };
  const track = gestureToTrack(recording, { frameRate: 24, axis: 'both', simplify: 2 });
  expect(track.keyframes.length).toBeLessThanOrEqual(12);
  expect(track.keyframes.every((keyframe) => Math.abs(keyframe.at / (1000 / 24) - Math.round(keyframe.at / (1000 / 24))) < 1e-8)).toBe(true);
  expect(track.valueAt(track.duration)).toEqual({ x: 199, y: recording.samples[199].y });
});


/** jsdom has no layout: give an element a box. */
function box(element: Element, left: number, top: number, width: number, height: number) {
  Object.defineProperty(element, 'getBoundingClientRect', { value: () => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON() {} }) });
}
/** Replay onto a fresh element with the given box and return where each pointer event landed. */
async function landings(recording: GestureRecording, left: number, top: number, width: number, height: number) {
  const target = document.createElement('div'); document.body.append(target); box(target, left, top, width, height);
  const points: Array<[number, number]> = [];
  for (const name of ['pointerdown', 'pointermove', 'pointerup']) target.addEventListener(name, (event) => points.push([(event as PointerEvent).clientX, (event as PointerEvent).clientY]));
  await replay(recording, target, { driver: new ManualDriver() });
  return points;
}
const stroke = (points: Array<[number, number]>): GestureSample[] => points.map(([x, y], index) => ({ id: 1, type: 'touch', kind: index === 0 ? 'down' : index === points.length - 1 ? 'up' : 'move', x, y, t: index * 16 }));

test('record says which coordinate space it wrote', () => {
  const element = document.createElement('div'); document.body.append(element); box(element, 100, 50, 200, 100);
  const take = (normalize: boolean) => {
    const recorder = record(element, { normalize }); const stream = pointer(element);
    stream.down(150, 75, 0); stream.move(400, 20, 16); stream.up(100.5, 50.5, 32);
    return recorder.stop();
  };
  const client = take(false);
  expect(client.$schema).toBe('dhaakon-motion/gesture/2'); expect(client.coordinates).toBe('client');
  expect(client.samples.map(({ x, y }) => [x, y])).toEqual([[150, 75], [400, 20], [100.5, 50.5]]);
  const normalized = take(true);
  expect(normalized.coordinates).toBe('normalized');
  expect(normalized.samples.map(({ x, y }) => [x, y])).toEqual([[.25, .25], [1.5, -.3], [.0025, .005]]);
});

test('a normalized recording replays samples that left the element in the right place', async () => {
  const source = document.createElement('div'); document.body.append(source); box(source, 100, 50, 200, 100);
  const recorder = record(source, { normalize: true }); const stream = pointer(source);
  // Down inside, out past the right edge, then up above and left of the element.
  stream.down(150, 75, 0); stream.move(400, 20, 16); stream.up(60, 40, 32);
  const recording = recorder.stop();
  // Regression: only samples inside 0..1 were scaled; the others (1.5, -0.3) were dispatched as pixels.
  expect(await landings(recording, 100, 50, 200, 100)).toEqual([[150, 75], [400, 20], [60, 40]]);
  // The same gesture on an element half the size, somewhere else.
  expect(await landings(recording, 10, 20, 100, 50)).toEqual([[35, 32.5], [160, 5], [-10, 15]]);
});

test('a client-space recording replays samples near the viewport origin where they were', async () => {
  const source = document.createElement('div'); document.body.append(source); box(source, 0, 0, 200, 100);
  const recorder = record(source); const stream = pointer(source);
  stream.down(120, 60, 0); stream.move(.5, .5, 16); stream.up(1, 0, 32);
  const recording = recorder.stop();
  // Regression: (0.5, 0.5) and (1, 0) fell in 0..1 and were stretched over the target as fractions of it.
  expect(await landings(recording, 300, 300, 200, 100)).toEqual([[120, 60], [.5, .5], [1, 0]]);
});

test('normalized samples are placed in the box the target has when the replay starts', async () => {
  const target = document.createElement('div'); document.body.append(target);
  // A target that follows the pointer, as a dragged element does.
  let left = 100; const xs: number[] = [];
  Object.defineProperty(target, 'getBoundingClientRect', { value: () => ({ left, top: 0, right: left + 100, bottom: 100, width: 100, height: 100, x: left, y: 0, toJSON() {} }) });
  target.addEventListener('pointermove', (event) => { xs.push((event as PointerEvent).clientX); left = (event as PointerEvent).clientX - 50; });
  const recording: GestureRecording = { $schema: 'dhaakon-motion/gesture/2', coordinates: 'normalized', samples: stroke([[.5, .5], [.75, .5], [1, .5], [1.25, .5], [1.25, .5]]) };
  await replay(recording, target, { driver: new ManualDriver() });
  expect(xs).toEqual([175, 200, 225]);
});

test('a /1 recording is read in one coordinate space, decided from where the pointer went down', async () => {
  const element = { width: 200, height: 100 };
  // Written by record({ normalize: true }): pressed inside the element, dragged out of it.
  const normalized: GestureRecording = { $schema: 'dhaakon-motion/gesture/1', element, samples: stroke([[.25, .25], [1.5, -.3], [.5, .5]]) };
  expect(await landings(normalized, 100, 50, 200, 100)).toEqual([[150, 75], [400, 20], [200, 100]]);
  // Written by record(): pressed somewhere on the page, passing the viewport's top-left pixel on the way.
  const client: GestureRecording = { $schema: 'dhaakon-motion/gesture/1', element, samples: stroke([[120, 60], [.5, .5], [1, 0]]) };
  expect(await landings(client, 100, 50, 200, 100)).toEqual([[120, 60], [.5, .5], [1, 0]]);
  // Hand-written, without an element size: there is nothing to be a fraction of.
  const bare: GestureRecording = { $schema: 'dhaakon-motion/gesture/1', samples: stroke([[.25, .25], [.5, .5], [.75, .75]]) };
  expect(await landings(bare, 100, 50, 200, 100)).toEqual([[.25, .25], [.5, .5], [.75, .75]]);
});

test('replay refuses a recording it cannot place', async () => {
  const target = document.createElement('div'); document.body.append(target);
  const samples = stroke([[0, 0], [1, 1]]);
  await expect(replay({ $schema: 'dhaakon-motion/gesture/3', samples } as unknown as GestureRecording, target)).rejects.toThrow(/unsupported \$schema/);
  await expect(replay({ $schema: 'dhaakon-motion/gesture/2', samples } as unknown as GestureRecording, target)).rejects.toThrow(/"coordinates" must be/);
});

test('a pointer that went down on the element is recorded to its release, wherever it goes', () => {
  const element = document.createElement('div'); const elsewhere = document.createElement('div'); document.body.append(element, elsewhere);
  const recorder = record(element);
  const outside = pointer(elsewhere, { id: 2 }); const inside = pointer(element, { id: 1 });
  outside.down(500, 0, 0); outside.move(510, 0, 5);
  inside.down(10, 0, 10);
  // Off the element, a pointer that nothing has captured sends its events to what is under it.
  elsewhere.addEventListener('pointermove', (event) => event.stopPropagation());
  const off = pointer(elsewhere, { id: 1 }); off.move(300, 0, 20); off.up(320, 0, 30); off.move(330, 0, 40);
  outside.up(510, 0, 50);
  expect(recorder.stop().samples.map(({ id, kind, x }) => [id, kind, x])).toEqual([[1, 'down', 10], [1, 'move', 300], [1, 'up', 320]]);
  inside.down(10, 0, 60);
  expect(recorder.stop().samples).toHaveLength(3);
});

test.each(['open', 'closed'] as const)('an element in a shadow root (%s) is recorded like any other, each event once', (mode) => {
  const host = document.createElement('div'); const elsewhere = document.createElement('div'); document.body.append(host, elsewhere);
  const element = document.createElement('div'); const child = document.createElement('div'); element.append(child); host.attachShadow({ mode }).append(element);
  child.addEventListener('pointermove', (event) => event.stopPropagation());
  const recorder = record(element); const on = pointer(child); const off = pointer(elsewhere);
  on.move(5, 0, 0); on.down(10, 0, 10); on.move(20, 0, 20); off.move(300, 0, 30); on.move(30, 0, 40); off.up(320, 0, 50); off.move(330, 0, 60); on.move(40, 0, 70);
  expect(recorder.stop().samples.map(({ kind, x }) => `${kind} ${x}`)).toEqual(['move 5', 'down 10', 'move 20', 'move 300', 'move 30', 'up 320', 'move 40']);
  on.down(10, 0, 80); off.up(10, 0, 90); expect(recorder.stop().samples).toHaveLength(7);
});

test('an element outside the document is recorded too, each event once', () => {
  const element = document.createElement('div'); const recorder = record(element); const stream = pointer(element);
  stream.move(5, 0, 0); stream.down(10, 0, 10); stream.move(20, 0, 20); stream.up(20, 0, 30);
  expect(recorder.stop().samples.map(({ kind }) => kind)).toEqual(['move', 'down', 'move', 'up']);
});

test('replayed events reach the page out of a shadow root, as real ones do', async () => {
  const host = document.createElement('div'); document.body.append(host); const element = document.createElement('div'); host.attachShadow({ mode: 'open' }).append(element);
  const x = new MotionValue<number>(0); const binding = drag(x, element, { axis: 'x', immediate: true, momentum: false });
  await replay({ $schema: 'dhaakon-motion/gesture/2', coordinates: 'client', samples: stroke([[0, 0], [20, 0], [60, 0], [60, 0]]) }, element, { driver: new ManualDriver() });
  expect(x.get()).toBe(60); binding.dispose();
});
