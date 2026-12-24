import React from 'react';
import { test, expect, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import {
  Transport, Sequence, Track, Tween, Cue, Marker, Region,
  MotionConfig, useTransport, useCue, usePlayhead, useSceneState, useTransportState,
} from '@dhaakon/motion/react';
import { MotionValue, Transport as CoreTransport } from '@dhaakon/motion';
import { createTestScheduler } from '@dhaakon/motion/testing';

async function flush() {
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}

function Probe({ onTransport }: { onTransport: (t: CoreTransport) => void }) {
  const transport = useTransport();
  onTransport(transport);
  return null;
}

test('useTransport throws a helpful error outside <Transport>', () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => render(<Probe onTransport={() => {}} />)).toThrow(/useTransport\(\)/);
  spy.mockRestore();
});

test('<Transport> provides a transport instance, idle until autoplay/paused controls it', async () => {
  let seen: CoreTransport | null = null;
  render(<Transport><Probe onTransport={(t) => { seen = t; }} /></Transport>);
  expect(seen).not.toBeNull();
  expect(seen!.state).toBe('idle');
});

test('an owned boolean loop uses the duration registered by declarative children', async () => {
  const { driver, scheduler } = createTestScheduler();
  const value = new MotionValue<number>(0);
  let seen: CoreTransport | null = null;
  render(
    <Transport scheduler={scheduler} loop autoplay respectReducedMotion={false}>
      <Tween target={value} from={0} to={1} duration={100} easing="linear" />
      <Probe onTransport={(transport) => { seen = transport; }} />
    </Transport>,
  );
  await flush();

  expect(seen!.duration).toBe(100);
  act(() => { driver.advance(50); });
  expect(seen!.time).toBe(50);
  expect(value.get()).toBeCloseTo(.5, 6);
  act(() => { driver.advance(75); });
  expect(seen!.time).toBe(25);
  expect(value.get()).toBeCloseTo(.25, 6);
});

test('<Sequence> registers its children in declaration order, matching an imperative build', async () => {
  const { scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler });
  const a = new MotionValue<number>(0);
  const b = new MotionValue<number>(0);
  const c = new MotionValue<number>(0);

  render(
    <Transport transport={transport}>
      <Sequence name="show">
        <Tween target={a} from={0} to={1} duration={100} />
        <Tween target={b} from={0} to={1} duration={100} at=">" />
        <Tween target={c} from={0} to={1} duration={100} at=">" />
      </Sequence>
    </Transport>,
  );
  await flush();

  const show = transport.root.items[0];
  expect(show.item.name).toBe('show');
  const inspected = transport.root.inspect();
  const showNode = inspected.children[0];
  expect(showNode.children.map((child) => child.start)).toEqual([0, 100, 200]);
});

test('<Sequence> given a removed option names its replacement', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  // Regression: a type error, but silently ignored in plain JavaScript.
  expect(() => render(<Transport><Sequence {...({ yoyo: true } as object)}><Tween target={() => {}} from={0} to={1} /></Sequence></Transport>)).toThrow(/Sequence option "yoyo" was removed in 1\.0; use direction: 'alternate'/);
  quiet.mockRestore();
});

test('declarative Tween timing fields inherit the nearest Transport frame rate', async () => {
  const { scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, frameRate: 24 });
  const value = new MotionValue<number>(0);
  render(
    <Transport transport={transport}>
      <Sequence name="timecode-show" repeatDelay="6f">
        <Tween target={value} from={0} to={1} duration="24f" delay="12f" />
      </Sequence>
    </Transport>,
  );
  await flush();
  const sequence = transport.root.items[0].item;
  expect(sequence.totalDuration).toBeCloseTo(1500, 6);
  expect(transport.duration).toBeCloseTo(1500, 6);
});

test('a rebuild after a prop change preserves the playhead', async () => {
  const { scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 2000 }); // larger than any content, so seek(1200) below isn't clamped
  const a = new MotionValue<number>(0);

  function App({ duration }: { duration: number }) {
    return (
      <Transport transport={transport}>
        <Sequence name="show">
          <Tween target={a} from={0} to={1} duration={duration} />
        </Sequence>
      </Transport>
    );
  }

  const { rerender } = render(<App duration={100} />);
  await flush();
  transport.seek(1200);
  expect(transport.time).toBe(1200);

  rerender(<App duration={200} />); // changes the Tween's key, forcing a rebuild
  await flush();
  expect(transport.time).toBe(1200); // rebuild re-seeks to where the playhead was, not back to 0
});

test('unmounting a child removes it; unmounting the root detaches everything', async () => {
  const { scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler });
  const a = new MotionValue<number>(0);

  function App({ showChild }: { showChild: boolean }) {
    return (
      <Transport transport={transport}>
        <Sequence name="show">{showChild && <Tween target={a} from={0} to={1} duration={100} />}</Sequence>
      </Transport>
    );
  }

  const { rerender, unmount } = render(<App showChild />);
  await flush();
  expect(transport.root.inspect().children[0].children.length).toBe(1);

  rerender(<App showChild={false} />);
  await flush();
  expect(transport.root.inspect().children[0].children.length).toBe(0);

  unmount();
  await flush();
  expect(transport.root.items.length).toBe(0);
});

test('StrictMode double-invocation produces the same tree and fires cues once', async () => {
  const { driver, scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler });
  const a = new MotionValue<number>(0);
  const fires: string[] = [];

  render(
    <React.StrictMode>
      <Transport transport={transport}>
        <Sequence name="show">
          <Tween target={a} from={0} to={1} duration={100} />
          <Cue name="mid" at={50} onFire={() => fires.push('mid')} />
        </Sequence>
      </Transport>
    </React.StrictMode>,
  );
  await flush();

  const nonStrictScheduler = createTestScheduler();
  const nonStrictTransport = new CoreTransport({ scheduler: nonStrictScheduler.scheduler });
  const b = new MotionValue<number>(0);
  render(
    <Transport transport={nonStrictTransport}>
      <Sequence name="show">
        <Tween target={b} from={0} to={1} duration={100} />
        <Cue name="mid" at={50} onFire={() => {}} />
      </Sequence>
    </Transport>,
  );
  await flush();

  expect(transport.root.inspect()).toEqual(nonStrictTransport.root.inspect());

  transport.seek(0);
  transport.seek(60);
  expect(fires).toEqual(['mid']);
});

test('useCue fires exactly once when stepped across', async () => {
  const { driver, scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 200 });
  const fires: number[] = [];

  function CueUser() {
    useCue(100, (e) => fires.push(e.time));
    return null;
  }
  render(<Transport transport={transport}><CueUser /></Transport>);
  await flush();

  transport.play();
  driver.step(50);
  expect(fires).toEqual([]);
  driver.step(150);
  expect(fires).toEqual([100]);
});

test('a controlled `paused` prop toggles play/pause reactively', async () => {
  const { driver, scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 1000 });

  function App({ paused }: { paused: boolean }) {
    return <Transport transport={transport} paused={paused} />;
  }
  const { rerender } = render(<App paused={false} />);
  await flush();
  expect(transport.state).toBe('playing');

  rerender(<App paused />);
  await flush();
  expect(transport.state).toBe('paused');

  rerender(<App paused={false} />);
  await flush();
  expect(transport.state).toBe('playing');
});

test('usePlayhead publishes a trailing update for rapid paused seeks', async () => {
  const { scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 1000, frameRate: 24 });

  function Readout() {
    const playhead = usePlayhead({ fps: 30 });
    return <output data-testid="frame">{playhead.frame}</output>;
  }

  const view = render(<Transport transport={transport}><Readout /></Transport>);
  await flush();
  act(() => {
    transport.seekFrame(1);
    transport.seekFrame(2);
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 45)); });
  expect(view.getByTestId('frame').textContent).toBe('2');
});

test('usePlayhead updates at no more than `fps` React renders per second', async () => {
  const { driver, scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 10_000 });
  let renders = 0;
  let wallNow = 0;
  const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => wallNow);

  function Readout() {
    usePlayhead({ fps: 10 }); // one update per 100ms of wall time, at most
    renders += 1;
    return null;
  }
  render(<Transport transport={transport}><Readout /></Transport>);
  await flush();
  renders = 0; // ignore mount renders

  act(() => { transport.play(); });
  // 60 ticks of 16ms transport time, and (since this test controls performance.now() directly) 16ms
  // of wall time each: 60 * 16ms = 960ms of wall time, throttled to at most 1 update per 100ms.
  act(() => {
    for (let i = 0; i < 60; i += 1) { wallNow += 16; driver.advance(16); }
  });
  expect(renders).toBeLessThanOrEqual(10);
  expect(renders).toBeGreaterThan(0);

  perfSpy.mockRestore();
});

test('useSceneState captures targets and writes them back via applyScene', () => {
  const x = new MotionValue<number>(0);
  let api: ReturnType<typeof useSceneState> | null = null;
  function App() {
    api = useSceneState({ x });
    return null;
  }
  render(<App />);
  expect(api![0]).toEqual({ x: 0 });
  act(() => { api![1]({ x: 42 }); });
  expect(x.get()).toBe(42);
});

test('<Track> writes interpolated keyframe values as the transport plays', async () => {
  const { driver, scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 200 });
  const energy = new MotionValue<number>(0);

  render(
    <Transport transport={transport}>
      <Track target={energy} keyframes={[{ at: 0, value: 0 }, { at: 100, value: 10, easing: 'linear' }]} />
    </Transport>,
  );
  await flush();

  transport.play();
  driver.step(50);
  expect(energy.get()).toBeCloseTo(5, 6);
});

test('<Marker> and <Region> register into the tree and fire in both directions', async () => {
  const { scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 200 });
  const events: string[] = [];

  render(
    <Transport transport={transport}>
      <Marker name="verse" at={20} />
      <Region name="chorus" from={50} to={150} onEnter={() => events.push('enter')} onExit={() => events.push('exit')} />
    </Transport>,
  );
  await flush();

  expect(transport.root.markers.map((m) => m.name)).toEqual(['verse']);
  transport.seek(0);
  transport.seek(100);
  transport.seek(200);
  expect(events).toEqual(['enter', 'exit']);
});

test('useTransportState updates only when state/rate/duration/frameRate actually change', async () => {
  const { driver, scheduler } = createTestScheduler();
  const transport = new CoreTransport({ scheduler, duration: 1000 });
  let renders = 0;
  const seenStates: string[] = [];

  function Readout() {
    const { state } = useTransportState();
    renders += 1;
    seenStates.push(state);
    return null;
  }
  render(<Transport transport={transport}><Readout /></Transport>);
  await flush();

  act(() => { transport.play(); }); // idle -> playing: a real change, must render
  const afterPlay = renders;
  expect(seenStates.at(-1)).toBe('playing');

  act(() => { driver.step(10); driver.step(20); driver.step(30); }); // ticks alone: no state/rate/duration change
  expect(renders).toBe(afterPlay);

  act(() => { transport.pause(); });
  expect(renders).toBe(afterPlay + 1);
  expect(seenStates.at(-1)).toBe('paused');
});

test.each([[true], [[0, 100]], [undefined]] as const)('reduced motion parks a transport with loop=%j on its last instant, not on its first', async (loop) => {
  const { driver, scheduler } = createTestScheduler();
  const value = new MotionValue<number>(0); let seen: CoreTransport | null = null;
  const tree = (reducedMotion: 'always' | 'never') => (
    <MotionConfig reducedMotion={reducedMotion}>
      <Transport scheduler={scheduler} loop={loop as [number, number]} autoplay>
        <Tween target={value} from={0} to={1} duration={100} easing="linear" />
        <Probe onTransport={(transport) => { seen = transport; }} />
      </Transport>
    </MotionConfig>
  );
  const view = render(tree('always'));
  await flush();
  expect([seen!.state, seen!.time, value.get()]).toEqual(['idle', 100, 1]);
  // The loop is still set: it plays on, and round, once motion is allowed.
  view.rerender(tree('never')); await flush();
  act(() => { driver.advance(30); });
  expect([seen!.state, Math.round(seen!.time)]).toEqual(['playing', 30]);
  act(() => { driver.advance(100); });
  expect(seen!.state).toBe(loop ? 'playing' : 'finished');
});

test.each([[false], [true]])('a <Cue at={0}> fires as an autoplay transport starts, once (StrictMode: %s)', async (strict) => {
  const { driver, scheduler } = createTestScheduler(); const fired: string[] = [];
  const Wrapper = strict ? React.StrictMode : React.Fragment;
  const tree = (label: string) => (
    <Wrapper>
      <Transport scheduler={scheduler} autoplay respectReducedMotion={false}>
        <Tween target={() => {}} from={0} to={1} duration={100} />
        <Cue name="zero" at={0} onFire={(event) => { fired.push(`zero ${event.direction}`); }} />
        <Cue name={label} at={50} onFire={() => { fired.push(label); }} />
      </Transport>
    </Wrapper>
  );
  const view = render(tree('middle')); await flush();
  act(() => { driver.advance(16); });
  expect(fired).toEqual(['zero 1']);
  // A rebuild on the way re-registers everything; what has fired stays fired.
  view.rerender(tree('renamed')); await flush();
  act(() => { driver.advance(16); driver.advance(100); });
  expect(fired).toEqual(['zero 1', 'renamed']);
});

test('<Tween> calls onStart and onComplete as the playhead passes, and a rebuild does not repeat them', async () => {
  const { driver, scheduler } = createTestScheduler(); const log: string[] = [];
  const tree = (to: number) => (
    <Transport scheduler={scheduler} autoplay respectReducedMotion={false}>
      <Tween target={() => {}} from={0} to={1} duration={100} name="first" onStart={(tween) => { log.push(`${tween.name} start ${to}`); }} onComplete={(tween) => { log.push(`${tween.name} end ${to}`); }} />
      <Tween target={() => {}} from={0} to={to} duration={100} onComplete={() => { log.push('second end'); }} />
    </Transport>
  );
  const view = render(tree(1)); await flush();
  act(() => { driver.advance(16); driver.advance(34); });
  expect(log).toEqual(['first start 1']);
  view.rerender(tree(2)); await flush();
  act(() => { driver.advance(60); });
  expect(log).toEqual(['first start 1', 'first end 2']); // the handler of the latest render
  view.rerender(tree(3)); await flush();
  act(() => { driver.advance(200); });
  expect(log).toEqual(['first start 1', 'first end 2', 'second end']);
});
