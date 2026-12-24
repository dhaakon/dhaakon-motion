import { readFileSync } from 'node:fs';
import { describe, test, expect } from 'vitest';
import { Timeline, Transport, Tween } from '@dhaakon/motion';
import {
  createTestScheduler, fakeAudioContext, fakeOfflineAudioContext, fakeAudioBuffer,
  type FakeAudioContext, type FakeAudioNode,
} from '@dhaakon/motion/testing';
import { AudioClip, audioOutput, renderAudio, audioClock, type AudioClipOptions, type AudioOutputOptions } from '@dhaakon/motion/audio';

/** A clip over a fake buffer `seconds` long. */
function makeClip(context: FakeAudioContext, seconds: number, options: Partial<AudioClipOptions> = {}) {
  return new AudioClip({ context: context as never, buffer: fakeAudioBuffer(seconds) as never, ...options });
}

/** An empty root on a transport with a live audio output attached. */
function rig(options: AudioOutputOptions = {}) {
  const { driver, scheduler: loop } = createTestScheduler();
  const context = fakeAudioContext();
  const timeline = new Timeline();
  const transport = new Transport({ scheduler: loop, root: timeline, duration: 10000 });
  const detach = transport.attach(audioOutput(context as never, options));
  const clip = (seconds: number, clipOptions: Partial<AudioClipOptions> = {}) => makeClip(context, seconds, clipOptions);
  /** Move the frame driver and the audio clock to the same instant, as they move together in a browser. */
  const step = (ms: number) => { context.currentTime = ms / 1000; driver.step(ms); };
  return { driver, context, timeline, transport, detach, clip, step };
}

describe('audioOutput', () => {
  test('playing from inside a clip starts its source that far into the buffer', () => {
    const { context, timeline, transport, clip } = rig();
    timeline.add(clip(2), 100);
    transport.seek(600); // 500ms into a clip that starts at 100ms
    transport.play();
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].started).toBe(true);
    expect(context.sources[0].startTime).toBe(0);
    expect(context.sources[0].startOffset).toBeCloseTo(0.5, 6);
  });

  test('a large seek reads as drift and restarts the source at the new position', () => {
    const { context, timeline, transport, clip, step } = rig();
    timeline.add(clip(2), 100);
    transport.play();
    step(600);
    expect(context.sources).toHaveLength(1);
    transport.seek(1100);
    expect(context.sources[0].stopped).toBe(true);
    expect(context.sources).toHaveLength(2);
    expect(context.sources[1].started).toBe(true);
    expect(context.sources[1].startOffset).toBeCloseTo(1, 6);
  });

  test('pause stops the source', () => {
    const { context, timeline, transport, clip, step } = rig();
    timeline.add(clip(2), 100);
    transport.play();
    step(600);
    transport.pause();
    expect(context.sources[0].stopped).toBe(true);
    expect(context.sources[0].stopTime).toBeCloseTo(0.6, 6);
  });

  test('paused seeking never starts an audible source', () => {
    const { context, timeline, transport, clip } = rig();
    timeline.add(clip(2), 100);
    transport.seek(600);
    expect(context.sources).toHaveLength(0);
    transport.dispose();
  });

  test('audio drift at double speed uses the inverse playback rate', () => {
    const { driver, context, timeline, transport, clip } = rig();
    timeline.add(clip(2), 100);
    transport.setRate(2).play();
    context.currentTime = .1;
    driver.step(100);
    context.currentTime = .2;
    driver.step(200);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].playbackRate.value).toBe(2);
    transport.setRate(1);
    expect(context.sources[0].stopped).toBe(true);
    transport.dispose();
  });

  test('drift beyond the threshold restarts the source', () => {
    const { driver, context, timeline, transport, clip, step } = rig();
    timeline.add(clip(2), 100);
    transport.play();
    step(600);
    context.currentTime = 1.15; // the audio clock jumps half a second independently of the transport's own clock
    driver.step(650);
    expect(context.sources).toHaveLength(2);
    expect(context.sources[0].stopped).toBe(true);
    expect(context.sources[1].startOffset).toBeCloseTo(0.55, 6);
  });

  test('a non-positive rate stops every voice (no reverse audio)', () => {
    const { context, timeline, transport, clip, step } = rig();
    timeline.add(clip(2), 100);
    transport.play();
    step(600);
    transport.setRate(-1);
    expect(context.sources[0].stopped).toBe(true);
    step(700);
    expect(context.sources).toHaveLength(1);
  });

  test('a suspended context is not sent a new source on every tick, and playback is put right once it runs', () => {
    const { driver, context, timeline, transport, clip } = rig();
    timeline.add(clip(2), 0);
    context.state = 'suspended';
    transport.play();
    for (const ms of [16, 100, 500]) driver.step(ms); // the frame clock moves on; the audio clock stands still
    expect(context.sources).toHaveLength(1);
    context.state = 'running';
    driver.step(516);
    expect(context.sources).toHaveLength(2);
    expect(context.sources[0].stopped).toBe(true);
    expect(context.sources[1].startOffset).toBeCloseTo(0.516, 6);
  });

  test('known limitation: a clip inside a timeline that repeats sounds on its first lap only', () => {
    const { context, timeline, transport, clip, step } = rig();
    const nested = new Timeline({ repeat: 2 });
    nested.add(new Tween({ from: 0, to: 1, duration: 1000 }), 0).add(clip(0.5), 200);
    timeline.add(nested, 0); // laps start at 0, 1000 and 2000ms
    transport.play();
    for (let ms = 100; ms <= 3000; ms += 100) step(ms);
    expect(context.sources.map((source) => source.startTime)).toEqual([expect.closeTo(0.2, 9)]);
  });

  // The clip list used to be read once, on attach.
  describe('clips added or removed while attached', () => {
    test('a clip added after attach is scheduled', () => {
      const { context, timeline, transport, clip, step } = rig();
      transport.play();
      step(16);
      timeline.add(clip(1), 500);
      step(416);
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].startTime).toBeCloseTo(0.5, 6);
    });

    test('a clip added to a nested timeline after attach is scheduled', () => {
      const { context, timeline, transport, clip, step } = rig();
      const nested = new Timeline();
      nested.add(new Tween({ from: 0, to: 1, duration: 2000 }), 0);
      timeline.add(nested, 1000);
      transport.play();
      step(16);
      nested.add(clip(1), 200); // 1200ms on the transport
      step(1150);
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].startTime).toBeCloseTo(1.2, 6);
    });

    test('removing a clip stops its voice and leaves the others playing', () => {
      const { context, timeline, transport, clip, step } = rig();
      const removed = clip(2); const kept = clip(2);
      timeline.add(removed, 0).add(kept, 0);
      transport.play();
      step(100);
      timeline.remove(removed);
      step(116);
      const voiceOf = (target: AudioClip) => context.sources.filter((source) => source.buffer === target.buffer);
      expect(voiceOf(removed).map((source) => source.stopped)).toEqual([true]);
      expect(voiceOf(kept).map((source) => source.stopped)).toEqual([false]);
      step(1000);
      expect(context.sources).toHaveLength(2);
    });

    test('an unrelated edit to the tree does not restart a playing voice', () => {
      const { context, timeline, transport, clip, step } = rig();
      timeline.add(clip(2), 0);
      transport.play();
      step(100);
      timeline.add(new Tween({ from: 0, to: 1, duration: 300 }), 0);
      timeline.cue('marker', 900, () => {});
      step(116);
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].stopped).toBe(false);
    });
  });

  // `lookahead` used to be an option that did nothing: every clip started on a tick, part-way in.
  describe('lookahead', () => {
    test('a clip that is coming up is scheduled at the exact context time it is due', () => {
      const { context, timeline, transport, clip, step } = rig();
      timeline.add(clip(2), 500);
      transport.play();
      step(384); // 116ms ahead: outside the default 100ms window
      expect(context.sources).toHaveLength(0);
      step(416); // 84ms ahead
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].startTime).toBeCloseTo(0.5, 9);
      expect(context.sources[0].startOffset).toBe(0); // the whole attack, not whatever is left by the next tick
      expect(context.sources[0].startDuration).toBeCloseTo(2, 9);
      // Reaching and passing the clip's start is not drift: the scheduled voice is the right one.
      for (const ms of [432, 500, 516, 1000]) step(ms);
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].stopped).toBe(false);
    });

    test('the lead time is divided by the playback rate', () => {
      const { context, timeline, transport, clip, step } = rig();
      timeline.add(clip(2), 500);
      transport.setRate(2).play();
      step(208); // the playhead is at 416ms, 84ms of transport time ahead: 42ms away at double speed
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].startTime).toBeCloseTo(0.25, 9);
      expect(context.sources[0].playbackRate.value).toBe(2);
      step(300);
      expect(context.sources).toHaveLength(1);
    });

    test('a clip at the position playback starts from begins on its first sample', () => {
      const { driver, context, timeline, transport, clip } = rig();
      timeline.add(clip(2), 0);
      context.currentTime = 3;
      transport.play();
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].startTime).toBe(3);
      expect(context.sources[0].startOffset).toBe(0);
      context.currentTime = 3.016;
      driver.step(16);
      expect(context.sources).toHaveLength(1);
    });

    test('lookahead: 0 starts a clip on the first tick at or after its start, that far in', () => {
      const { context, timeline, transport, clip, step } = rig({ lookahead: 0 });
      timeline.add(clip(2), 500);
      transport.play();
      step(496);
      expect(context.sources).toHaveLength(0);
      step(512);
      expect(context.sources).toHaveLength(1);
      expect(context.sources[0].startTime).toBeCloseTo(0.512, 9);
      expect(context.sources[0].startOffset).toBeCloseTo(0.012, 9);
    });

    test('a source scheduled ahead is cancelled when playback pauses or seeks away first', () => {
      const { context, timeline, transport, clip, step } = rig();
      timeline.add(clip(2), 500);
      transport.play();
      step(416);
      transport.pause();
      expect(context.sources[0].stopped).toBe(true);
      transport.play(); // still 84ms ahead: scheduled again
      expect(context.sources).toHaveLength(2);
      expect(context.sources[1].startTime).toBeCloseTo(0.5, 9);
      transport.seek(0);
      expect(context.sources[1].stopped).toBe(true);
      expect(context.sources).toHaveLength(2);
    });
  });

  // Voices used to be keyed by clip, so two placements of one clip shared a voice.
  describe('one clip placed more than once', () => {
    test('each placement has its own voice', () => {
      const { context, timeline, transport, clip } = rig();
      const shared = clip(2);
      timeline.add(shared, 0).add(shared, 500);
      transport.seek(600);
      transport.play();
      expect(context.sources).toHaveLength(2);
      expect(context.sources.map((source) => source.startOffset).sort()).toEqual([0.1, 0.6].map((value) => expect.closeTo(value, 6)));
    });

    test('the second placement starts while the first is still playing, and outlives it', () => {
      const { context, timeline, transport, clip, step } = rig();
      const shared = clip(2);
      timeline.add(shared, 0).add(shared, 500);
      transport.play();
      step(416);
      step(600);
      expect(context.sources.map((source) => [source.startTime, source.stopped])).toEqual([[0, false], [expect.closeTo(0.5, 9), false]]);
      step(2016); // past the end of the first placement only
      expect(context.sources.map((source) => source.stopped)).toEqual([true, false]);
      expect(context.sources).toHaveLength(2);
    });
  });

  test('a live source is bounded to its clip: a duration shorter than the buffer, a loop folded into the buffer', () => {
    const { context, timeline, transport, clip } = rig();
    timeline.add(clip(2, { duration: 500 }), 0);
    timeline.add(clip(1.5, { loop: true, duration: 6000 }), 0);
    transport.seek(200);
    transport.play();
    expect(context.sources.map((source) => [source.loop, source.startOffset, source.startDuration])).toEqual([
      [false, expect.closeTo(0.2, 9), expect.closeTo(0.3, 9)],
      [true, expect.closeTo(0.2, 9), expect.closeTo(5.8, 9)],
    ]);
    transport.pause().seek(2000);
    transport.play(); // the short clip is over; the loop is 2s in, which is 0.5s into its second pass
    expect(context.sources).toHaveLength(3);
    expect([context.sources[2].loop, context.sources[2].startOffset, context.sources[2].startDuration]).toEqual([true, expect.closeTo(0.5, 9), expect.closeTo(4, 9)]);
  });

  test('a transport loop plays a clip again on every lap', () => {
    const { context, timeline, transport, clip, step } = rig();
    timeline.add(clip(0.5), 200);
    transport.setLoop([0, 1000]);
    transport.play();
    for (const ms of [116, 500, 716, 1000, 1116]) step(ms); // the second lap starts at 1000ms
    expect(context.sources.map((source) => [source.startTime, source.startOffset])).toEqual([
      [expect.closeTo(0.2, 9), 0],
      [expect.closeTo(1.2, 9), 0],
    ]);
    expect(context.sources.map((source) => source.stopped)).toEqual([true, false]);
  });

  test('a clip that starts at or after the end of the loop is never heard', () => {
    const { context, timeline, transport, clip, step } = rig();
    timeline.add(clip(1), 0).add(clip(1), 1000).add(clip(1), 1500);
    transport.setLoop([0, 1000]);
    transport.play();
    for (let time = 0; time <= 3500; time += 20) step(time);
    // One source for each lap of the clip inside the loop, and none for the other two.
    expect(context.sources).toHaveLength(4);
    transport.setLoop(false);
    step(3520);
    for (let time = 3540; time <= 4600; time += 20) step(time);
    expect(context.sources.length).toBeGreaterThan(4); // the loop is off, so the playhead gets there
  });

  test('a chase() rate correction is followed by the playback rate, without restarting the voice', () => {
    const { context, timeline, transport, clip, step } = rig();
    timeline.add(clip(5), 0);
    transport.play();
    step(600);
    transport.chase(605); // 5ms behind the external clock: the rate is nudged to 1.05 without onRateChange
    expect(transport.rate).toBeCloseTo(1.05, 9);
    for (const ms of [616, 700, 1600]) step(ms);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].stopped).toBe(false);
    expect(context.sources[0].playbackRate.value).toBeCloseTo(1.05, 9);
  });
});

describe('AudioClip', () => {
  // `offset` and `duration` used to take milliseconds only.
  test('offset and duration accept time literals', () => {
    const context = fakeAudioContext();
    const clip = makeClip(context, 4, { offset: '0.5s', duration: '00:00:02:00' });
    expect(clip.offset).toBe(500);
    expect(clip.totalDuration).toBe(2000);
    expect(makeClip(context, 4, { offset: '250ms' }).totalDuration).toBe(3750);
    expect(makeClip(context, 4, { offset: 1000 }).totalDuration).toBe(3000);
  });

  test('frame literals resolve at a provisional 60 fps, then at the frame rate of the timeline the clip is added to', () => {
    const context = fakeAudioContext();
    const clip = makeClip(context, 4, { offset: '12f', duration: '24f' });
    expect([clip.offset, clip.totalDuration]).toEqual([200, 400]);
    const timeline = new Timeline({ frameRate: 24 }).add(clip, 0);
    expect([clip.offset, clip.totalDuration]).toEqual([500, 1000]);
    expect(timeline.duration).toBe(1000);
  });

  test("a transport's frame rate reaches a clip already on its root, and the layout follows", () => {
    const { scheduler: loop } = createTestScheduler();
    const context = fakeAudioContext();
    const first = makeClip(context, 4, { duration: '24f' });
    const second = makeClip(context, 4, { offset: '12f' });
    const timeline = new Timeline().add(first, 0).add(second); // second follows first
    expect(timeline.items.map((entry) => [entry.start, entry.end])).toEqual([[0, 400], [400, 4200]]);
    const transport = new Transport({ scheduler: loop, root: timeline, frameRate: 24 });
    expect(timeline.items.map((entry) => [entry.start, entry.end])).toEqual([[0, 1000], [1000, 4500]]);
    transport.attach(audioOutput(context as never));
    transport.seek(1000);
    transport.play();
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].startOffset).toBeCloseTo(0.5, 9);
  });
});

describe('renderAudio', () => {
  const offline = () => fakeOfflineAudioContext(44100 * 10, 44100);
  const starts = (context: FakeAudioContext) => context.sources.map((source) => [source.startTime, source.startOffset, source.startDuration]);

  test('schedules each clip at its start, in seconds', async () => {
    const context = offline();
    const timeline = new Timeline().add(makeClip(context, 1), 250);
    await renderAudio(timeline, context as never);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].startTime).toBeCloseTo(0.25, 6);
    expect(context.sources[0].startOffset).toBe(0);
  });

  // Every source used to start at the top of its buffer and run to the end of it, whatever the export range.
  test('an export that starts inside a clip starts that far into its buffer', async () => {
    const context = offline();
    const timeline = new Timeline().add(makeClip(context, 4), 0);
    await renderAudio(timeline, context as never, { from: 2000 });
    expect(starts(context)).toEqual([[0, 2, 2]]);
  });

  test("the clip's own offset is added to the distance into it", async () => {
    const context = offline();
    const timeline = new Timeline().add(makeClip(context, 4, { offset: 500 }), 1000); // plays 1000..4500
    await renderAudio(timeline, context as never, { from: 2000 });
    expect(starts(context)).toEqual([[0, 1.5, 2.5]]);
  });

  test('a clip with a duration shorter than its buffer is cut at its own end', async () => {
    const context = offline();
    const timeline = new Timeline().add(makeClip(context, 2, { duration: 500 }), 250);
    await renderAudio(timeline, context as never);
    expect(starts(context)).toEqual([[0.25, 0, 0.5]]);
  });

  test('a clip that runs past `to` is cut there, and [from, to) is half-open', async () => {
    const context = offline();
    const timeline = new Timeline()
      .add(makeClip(context, 0.5), 0) // ends exactly at `from`: out
      .add(makeClip(context, 4), 1000) // 1000..5000: in, cut at 2000
      .add(makeClip(context, 1), 2000); // starts exactly at `to`: out
    await renderAudio(timeline, context as never, { from: 500, to: 2000 });
    expect(starts(context)).toEqual([[0.5, 0, 1]]);
  });

  test('a looping clip folds the distance into it into the loop', async () => {
    const context = offline();
    const timeline = new Timeline().add(makeClip(context, 1.5, { loop: true, duration: 6000 }), 0);
    await renderAudio(timeline, context as never, { from: 2000, to: 5000 });
    expect(context.sources[0].loop).toBe(true);
    expect(starts(context)).toEqual([[0, 0.5, 3]]);
  });

  test('a clip longer than a buffer that does not loop stops where the buffer does', async () => {
    const context = offline();
    const timeline = new Timeline().add(makeClip(context, 1, { duration: 3000 }), 0);
    await renderAudio(timeline, context as never);
    expect(starts(context)).toEqual([[0, 0, 1]]);
    const later = offline();
    await renderAudio(timeline, later as never, { from: 1500 });
    expect(later.sources).toHaveLength(0);
  });

  test('clips in a nested timeline are placed at their absolute position', async () => {
    const context = offline();
    const nested = new Timeline().add(makeClip(context, 2), 500);
    const timeline = new Timeline().add(nested, 1000);
    await renderAudio(timeline, context as never, { from: 2000 });
    expect(starts(context)).toEqual([[0, 0.5, 1.5]]);
  });

  // `from` and `to` used to take milliseconds only.
  test("`from` and `to` accept time literals, measured at the source's frame rate", async () => {
    const context = offline();
    const timeline = new Timeline({ frameRate: 24 }).add(makeClip(context, 4), 0);
    await renderAudio(timeline, context as never, { from: '48f', to: '00:00:03:00' });
    expect(starts(context)).toEqual([[0, 2, 1]]);

    const { scheduler: loop } = createTestScheduler();
    const viaTransport = offline();
    const transport = new Transport({ scheduler: loop, root: new Timeline().add(makeClip(viaTransport, 4), 0), frameRate: 25 });
    await renderAudio(transport, viaTransport as never, { from: '1s', to: '50f' });
    expect(starts(viaTransport)).toEqual([[0, 1, 1]]);
  });

  test("a clip's destination is used only when it belongs to the rendering context", async () => {
    const live = fakeAudioContext();
    const context = offline();
    const liveBus = live.createGain();
    const offlineBus = context.createGain();
    const timeline = new Timeline()
      .add(makeClip(live, 1, { destination: liveBus as never }), 0)
      .add(makeClip(live, 1, { destination: offlineBus as never }), 0);
    await renderAudio(timeline, context as never);
    const reaches = context.sources.map((source) => (source.outputs[0] as FakeAudioNode).outputs[0]);
    expect(reaches[0]).toBe(context.destination);
    expect(reaches[1]).toBe(offlineBus);
    expect(liveBus.outputs).toEqual([]);
  });
});

test("audioClock reads the AudioContext's own clock, in ms", () => {
  const context = fakeAudioContext();
  context.currentTime = 2.5;
  const clock = audioClock(context);
  expect(clock.now()).toBe(2500);
});

test('the adapter reaches the core only through the package entry, so a build shares one copy of the engine', () => {
  const source = readFileSync(new URL('../../src/audio.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
  expect(imports).toEqual(['@dhaakon/motion']);
});
