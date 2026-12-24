// Regression tests for the 1.0 React contract: one per defect the pre-1.0 audit reproduced.
import React, { useEffect, useRef } from 'react';
import { describe, test, expect, expectTypeOf } from 'vitest';
import { render, act } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import {
  Transport, Sequence, Track, Tween, Marker, Cue, MotionConfig, motion, Reveal,
  useTransport, useTransportState, useTween, useTimeline, useDrag, useMotionValue,
} from '@dhaakon/motion/react';
import { MotionValue, Timeline, Transport as CoreTransport, Tween as CoreTween, type TransportOutput } from '@dhaakon/motion';
import { createTestScheduler, installFrameDriver, installPointerEvents, pointer } from '@dhaakon/motion/testing';

async function flush() { await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }); }
function Probe({ onTransport }: { onTransport: (transport: CoreTransport) => void }) { onTransport(useTransport()); return null; }

describe('declarative composition', () => {
  test('an item can be placed at a marker declared before it', async () => {
    const { scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    let seen: CoreTransport | null = null;
    render(
      <Transport scheduler={scheduler}>
        <Marker name="drop" at={500} />
        <Tween target={value} from={0} to={1} duration={100} at="drop" />
        <Tween target={value} from={1} to={2} duration={50} at="drop+=200" />
        <Probe onTransport={(transport) => { seen = transport; }} />
      </Transport>,
    );
    await flush();
    expect(seen!.root.items.map((entry) => entry.start)).toEqual([500, 700]);
    expect(seen!.duration).toBe(750);
  });

  test('a rebuild that cannot resolve a position reaches the error boundary', async () => {
    const { scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    let caught = '';
    class Boundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
      state = { failed: false };
      static getDerivedStateFromError() { return { failed: true }; }
      componentDidCatch(error: Error) { caught = error.message; }
      render() { return this.state.failed ? null : this.props.children; }
    }
    const original = console.error; console.error = () => {};
    try {
      render(<Boundary><Transport scheduler={scheduler}><Tween target={value} from={0} to={1} at="nowhere" /></Transport></Boundary>);
      await flush();
    } finally { console.error = original; }
    expect(caught).toMatch(/Unknown timeline label: nowhere/);
  });

  test('items added by hand survive a declarative rebuild, and stay where they were put', async () => {
    const { scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    let seen: CoreTransport | null = null; let fired = 0;
    function Imperative() {
      const transport = useTransport();
      useEffect(() => {
        const clip = new CoreTween({ name: 'by-hand', from: 0, to: 1, duration: 5000 });
        transport.add(clip, 250);
        transport.root.cue('note', 100, () => { fired += 1; });
        return () => { transport.root.remove(clip); };
      }, [transport]);
      return null;
    }
    const tree = (duration: number) => (
      <Transport scheduler={scheduler}>
        <Tween target={value} from={0} to={1} duration={duration} />
        <Tween target={value} from={1} to={2} duration={10} />
        <Imperative />
        <Probe onTransport={(transport) => { seen = transport; }} />
      </Transport>
    );
    const view = render(tree(100));
    await flush();
    view.rerender(tree(200));
    await flush();
    const layout = seen!.root.items.map((entry) => [entry.item.name ?? entry.item.kind, entry.start]);
    expect(layout).toEqual(expect.arrayContaining([['by-hand', 250], ['tween', 0], ['tween', 200]]));
    act(() => { seen!.seek(150); });
    expect(fired).toBe(1);
  });

  test('rate, loop and a sequence\'s repeat follow their props', async () => {
    const { scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    let seen: CoreTransport | null = null;
    const tree = (rate: number, repeat: number, loop: boolean) => (
      <Transport scheduler={scheduler} rate={rate} loop={loop}>
        <Sequence repeat={repeat}><Tween target={value} from={0} to={1} duration={100} /></Sequence>
        <Probe onTransport={(transport) => { seen = transport; }} />
      </Transport>
    );
    const view = render(tree(1, 0, false));
    await flush();
    expect([seen!.rate, seen!.duration, seen!.loop]).toEqual([1, 100, null]);
    view.rerender(tree(2, 3, true));
    await flush();
    expect([seen!.rate, seen!.duration, seen!.loop]).toEqual([2, 400, [0, 400]]);
  });

  test('onFinish fires for every run, not just the first', async () => {
    const { driver, scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    let finishes = 0; let seen: CoreTransport | null = null;
    render(
      <Transport scheduler={scheduler} autoplay respectReducedMotion={false} onFinish={() => { finishes += 1; }}>
        <Tween target={value} from={0} to={1} duration={100} />
        <Probe onTransport={(transport) => { seen = transport; }} />
      </Transport>,
    );
    await flush();
    act(() => { driver.step(0); driver.step(200); });
    expect(finishes).toBe(1);
    act(() => { seen!.play(); driver.step(201); driver.step(500); });
    expect(finishes).toBe(2);
    act(() => { seen!.play(); seen!.stop(); });
    expect(finishes).toBe(2); // stopping is not finishing
  });

  test('reduced motion parks an autoplay transport at its end', async () => {
    const { scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    let seen: CoreTransport | null = null;
    render(
      <MotionConfig reducedMotion="always">
        <Transport scheduler={scheduler} autoplay>
          <Tween target={value} from={0} to={1} duration={100} easing="linear" />
          <Probe onTransport={(transport) => { seen = transport; }} />
        </Transport>
      </MotionConfig>,
    );
    await flush();
    expect(seen!.state).not.toBe('playing');
    expect(seen!.time).toBe(100);
    expect(value.get()).toBe(1);
  });

  test('useTransportState reports the duration once children have registered', async () => {
    const { scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    const durations: number[] = [];
    function Readout() { durations.push(useTransportState().duration); return null; }
    render(<Transport scheduler={scheduler}><Tween target={value} from={0} to={1} duration={100} /><Readout /></Transport>);
    await flush();
    expect(durations.at(-1)).toBe(100);
  });

  test('a track or tween writes to whichever target it has now, and calls the latest callbacks', async () => {
    const { scheduler } = createTestScheduler();
    const a = new MotionValue(0); const b = new MotionValue(0); const other = new MotionValue(0);
    const completed: string[] = [];
    let seen: CoreTransport | null = null;
    const tree = (target: MotionValue<number>, label: string) => (
      <Transport scheduler={scheduler}>
        <Track target={target} keyframes={[{ at: 0, value: 0 }, { at: 100, value: 10, easing: (t: number) => t }]} />
        <Tween target={other} from={0} to={1} duration={100} at={0} onStart={() => completed.push(label)} easing={(t: number) => t} />
        <Probe onTransport={(transport) => { seen = transport; }} />
      </Transport>
    );
    const view = render(tree(a, 'first'));
    await flush();
    const before = seen!.root.items.map((entry) => entry.item);
    view.rerender(tree(b, 'second'));
    await flush();
    expect(seen!.root.items.map((entry) => entry.item)).toEqual(before); // inline functions did not force a rebuild
    act(() => { seen!.seek(100); });
    expect([a.get(), b.get(), other.get()]).toEqual([0, 10, 1]);
  });

  test('outputs are swapped by identity, even under the same name', async () => {
    const { scheduler } = createTestScheduler();
    const log: string[] = [];
    const output = (id: string): TransportOutput => ({ name: 'same', onAttach: () => log.push(`attach ${id}`), onDetach: () => log.push(`detach ${id}`) });
    const first = output('first'); const second = output('second');
    const view = render(<Transport scheduler={scheduler} outputs={[first]} />);
    await flush();
    view.rerender(<Transport scheduler={scheduler} outputs={[second]} />);
    await flush();
    view.rerender(<Transport scheduler={scheduler} outputs={[second]} />);
    await flush();
    expect(log).toEqual(['attach first', 'detach first', 'attach second']);
    view.unmount();
    expect(log.filter((entry) => entry === 'detach second')).toHaveLength(1);
  });

  test('StrictMode leaves one copy of everything', async () => {
    const { driver, scheduler } = createTestScheduler();
    const value = new MotionValue(0);
    let fired = 0; let seen: CoreTransport | null = null;
    render(
      <React.StrictMode>
        <Transport scheduler={scheduler} autoplay respectReducedMotion={false}>
          <Marker name="m" at={10} />
          <Tween target={value} from={0} to={1} duration={100} easing="linear" at="m" />
          <Cue name="c" at={50} onFire={() => { fired += 1; }} />
          <Probe onTransport={(transport) => { seen = transport; }} />
        </Transport>
      </React.StrictMode>,
    );
    await flush();
    expect(seen!.root.items).toHaveLength(1);
    expect(seen!.root.cues).toHaveLength(1);
    act(() => { driver.step(0); driver.step(60); });
    expect(fired).toBe(1);
    expect(value.get()).toBeCloseTo(0.5, 6);
  });
});

describe('motion elements', () => {
  test('retargeting a transform continues from where the element is', async () => {
    const { driver, restore } = installFrameDriver();
    try {
      const view = render(<motion.div data-testid="box" animate={{ x: 100 }} transition={{ duration: 100, easing: 'linear' }} />);
      await flush();
      const node = view.getByTestId('box');
      act(() => { driver.step(0); driver.step(200); });
      expect(node.style.transform).toBe('translateX(100px)');
      view.rerender(<motion.div data-testid="box" animate={{ x: 200 }} transition={{ duration: 100, easing: 'linear' }} />);
      await flush();
      act(() => { driver.step(201); });
      expect(parseFloat(node.style.transform.replace('translateX(', ''))).toBeGreaterThanOrEqual(100);
      act(() => { driver.step(250); });
      expect(node.style.transform).toBe('translateX(150px)');
    } finally { restore(); }
  });

  test('an inline easing function does not restart the animation on re-render', async () => {
    const { driver, restore } = installFrameDriver();
    try {
      const tree = (label: string) => <motion.div data-testid="box" data-label={label} animate={{ x: 100 }} transition={{ duration: 100, easing: (t: number) => t }} />;
      const view = render(tree('a'));
      await flush();
      act(() => { driver.step(0); driver.step(50); });
      view.rerender(tree('b'));
      await flush();
      act(() => { driver.step(60); });
      expect(view.getByTestId('box').style.transform).toBe('translateX(60px)');
    } finally { restore(); }
  });

  test('`initial` is in the server-rendered markup, and survives re-renders on the client', async () => {
    const html = renderToString(<motion.div initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} style={{ color: 'red' }} />);
    expect(html).toContain('opacity:0');
    expect(html).toContain('translateY(28px)');
    expect(html).toContain('color:red');
    expect(renderToString(<Reveal>hello</Reveal>)).toContain('opacity:0');
    const { driver, restore } = installFrameDriver();
    try {
      const view = render(<motion.div data-testid="box" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 100, easing: 'linear' }} title="a" />);
      await flush();
      act(() => { driver.step(0); driver.step(200); });
      view.rerender(<motion.div data-testid="box" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 100, easing: 'linear' }} title="b" />);
      await flush();
      expect(view.getByTestId('box').style.opacity).toBe('1');
    } finally { restore(); }
  });

  test('every element React knows is typed, and the proxy is not a thenable', () => {
    expectTypeOf(motion.a).toBeFunction();
    expectTypeOf(motion.path).toBeFunction();
    expect((motion as unknown as { then?: unknown }).then).toBeUndefined();
    expect(motion.div).toBe(motion.div);
    // The gesture handler replaces the HTML drag event of the same name.
    const element = <motion.div drag onDragEnd={(event) => { expectTypeOf(event.velocity.x).toBeNumber(); }} />;
    expect(element).toBeTruthy();
  });
});

describe('hooks', () => {
  test('useTween advances with an inline easing function, and exposes controls', async () => {
    const { driver, restore } = installFrameDriver();
    try {
      const seen: number[] = []; let renders = 0;
      let controls: ReturnType<typeof useTween<number>>['controls'] | null = null;
      function Inline() {
        renders += 1;
        const result = useTween(0, 100, { duration: 1000, easing: (t: number) => t });
        controls = result.controls; seen.push(result.value);
        return <span>{result.value}</span>;
      }
      render(<Inline />);
      await flush();
      for (let time = 0; time <= 1000; time += 100) { act(() => { driver.step(time); }); await flush(); }
      expect(seen.at(-1)).toBe(100);
      expect(renders).toBeLessThan(30);
      expect(controls!.tween?.state).toBe('finished');
    } finally { restore(); }
  });

  test('useTween under reduced motion lands on the target without running anything', async () => {
    const { restore } = installFrameDriver();
    try {
      let value = -1; let controls: any;
      function Reduced() { const result = useTween(0, 100, { duration: 1000, repeat: Infinity }); value = result.value; controls = result.controls; return null; }
      render(<MotionConfig reducedMotion="always"><Reduced /></MotionConfig>);
      await flush();
      expect(value).toBe(100);
      expect(controls.tween).toBeNull();
    } finally { restore(); }
  });

  test('useMotionValue widens a literal', () => {
    function Typed() {
      const number = useMotionValue(0);
      expectTypeOf(number).toEqualTypeOf<MotionValue<number>>();
      const flag = useMotionValue(false);
      expectTypeOf(flag).toEqualTypeOf<MotionValue<boolean>>();
      return null;
    }
    render(<Typed />);
  });

  test('useTimeline returns the timeline itself once it exists, and halts it on unmount', async () => {
    const { scheduler } = createTestScheduler();
    const seen: Array<Timeline | null> = [];
    function Owner() {
      const timeline = useTimeline(() => new Timeline({ scheduler }).add(new CoreTween({ from: 0, to: 1, duration: 1000 })).play(), []);
      seen.push(timeline);
      return null;
    }
    const view = render(<Owner />);
    await flush();
    const timeline = seen.at(-1)!;
    expect(timeline).toBeInstanceOf(Timeline);
    expect(timeline.state).toBe('playing');
    view.unmount();
    expect(scheduler.size).toBe(0);
  });

  test('useDrag calls the callbacks of the latest render', async () => {
    const restorePointer = installPointerEvents();
    try {
      const calls: string[] = [];
      function Draggable({ label }: { label: string }) {
        const ref = useRef<HTMLDivElement | null>(null); const x = useMotionValue(0);
        const handle = useDrag(ref, x, { axis: 'x', momentum: false, immediate: true, onStart: () => { calls.push(label); } });
        expectTypeOf(handle.isDragging).toEqualTypeOf<MotionValue<boolean>>();
        return <div ref={ref} data-testid="d" />;
      }
      const view = render(<Draggable label="first" />);
      await flush();
      view.rerender(<Draggable label="second" />);
      await flush();
      const stream = pointer(view.getByTestId('d'), { type: 'mouse' });
      stream.down(0, 0, 0); stream.move(20, 0, 16); stream.up(20, 0, 32);
      expect(calls).toEqual(['second']);
    } finally { restorePointer(); }
  });
});
