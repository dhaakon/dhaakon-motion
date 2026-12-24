import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FrameRates,
  FrameScheduler,
  Timeline,
  Transport,
  Tween,
  formatTimecode,
  frameRate,
  frameToMs,
  frames,
  framesToTimecode,
} from '@dhaakon/motion';
import { useReducedMotion } from '@dhaakon/motion/react';
import { ManualDriver } from '@dhaakon/motion/testing';
import { control } from '../../components/Demo';
import { Choice, Exhibit, Figure } from './Exhibit';

/** The 0.8 lap fold, kept here only to draw the comparison: the floor of an inexact quotient. */
function legacyLoopProgress(time: number, duration: number) {
  const iteration = Math.floor(time / duration);
  return Math.min(duration, Math.max(0, time - iteration * duration)) / duration;
}

const RATES = [24, 30, 60, 29.97, 25] as const;
const LAPS = 200;

export function LoopBoundaryExhibit() {
  const [fps, setFps] = useState<(typeof RATES)[number]>(24);
  const [length, setLength] = useState(5);
  const laps = useMemo(() => {
    const rate = frameRate(fps);
    const tween = new Tween<number>({
      from: 0,
      to: 100,
      duration: `${length}f`,
      frameRate: fps,
      repeat: Infinity,
      easing: 'linear',
    });
    return Array.from({ length: LAPS }, (_, index) => {
      const frame = (index + 1) * length;
      const time = frameToMs(frame, rate);
      tween.sampleAt(time);
      // A lap start should read the first value. More than halfway means it read the last.
      return { frame, now: tween.value > 50, was: legacyLoopProgress(time, tween.duration) > 0.5 };
    });
  }, [fps, length]);
  const wasCount = laps.filter((lap) => lap.was).length;
  const nowCount = laps.filter((lap) => lap.now).length;
  const strip = (key: 'was' | 'now') => (
    <div className="rx-strip" aria-hidden="true">
      {laps.map((lap) => (
        <i
          key={lap.frame}
          className={lap[key] ? 'is-flash' : undefined}
          title={`frame ${lap.frame}`}
        />
      ))}
    </div>
  );
  return (
    <Exhibit
      wide
      kicker="01 / LOOPS"
      title="Every lap starts on its first frame"
      was={`At ${fps} fps, ${wasCount} of ${LAPS} lap starts of a ${length}-frame loop sampled the last frame instead: a one-frame flash.`}
      now={`${nowCount} of ${LAPS}. One lap rule, shared by the JavaScript engine, the compiled evaluator and the Rust kernel.`}
    >
      <div className="rx-controls">
        <Choice
          label="FRAME RATE"
          options={RATES}
          value={fps}
          onChange={setFps}
          format={(rate) => `${rate}`}
        />
        <label className="rx-range">
          <small>LOOP LENGTH · {length} FRAMES</small>
          <input
            type="range"
            min={2}
            max={12}
            value={length}
            onChange={(event) => setLength(Number(event.target.value))}
          />
        </label>
      </div>
      <div className="rx-rows">
        <div>
          <small>0.8 · RECONSTRUCTED · {wasCount} FLASHES</small>
          {strip('was')}
        </div>
        <div>
          <small>1.0 · THIS BUILD · {nowCount} FLASHES</small>
          {strip('now')}
        </div>
      </div>
      <p className="rx-caption">
        Each cell is the first frame of one lap, {LAPS} laps in a row. Orange means the lap opened
        on its end value. Try 25 fps: its frame times are exact in binary, so it never showed the
        bug.
      </p>
    </Exhibit>
  );
}

export function LoopBeforeContentExhibit() {
  const bar = useRef<HTMLDivElement>(null);
  const readout = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(!reduced);
  useEffect(() => {
    // Looping is asked for while the transport is still empty: the 0.8 failure case.
    const transport = new Transport({ loop: true });
    transport.add(
      new Tween<number>({
        from: 0,
        to: 1,
        duration: 1800,
        easing: 'easeInOutCubic',
        onUpdate: (value) => bar.current?.style.setProperty('--p', String(value)),
      }),
    );
    const unsubscribe = transport.subscribe((info) => {
      if (readout.current)
        readout.current.textContent = `${String(Math.round(info.time)).padStart(4, '0')} ms`;
    });
    if (playing) transport.play();
    return () => {
      unsubscribe();
      transport.dispose();
    };
  }, [playing]);
  return (
    <Exhibit
      kicker="02 / LOOPS"
      title="loop: true, then add the content"
      was="The loop region was measured once, at construction, on an empty transport: [0, 0]. The playhead never left 0."
      now="The region follows the duration at the end of each lap, so content added later is looped too."
    >
      <div className="rx-rows">
        <div>
          <small>0.8 · RECONSTRUCTED · 0000 ms</small>
          <div className="rx-bar" style={{ ['--p' as string]: 0 }} />
        </div>
        <div>
          <small>
            1.0 · LIVE · <code ref={readout}>0000 ms</code>
          </small>
          <div className="rx-bar" ref={bar} />
        </div>
      </div>
      <div className="lab-controls">
        {control(playing ? 'Pause' : 'Play', () => setPlaying((value) => !value), !playing)}
        <span>
          new Transport({'{'} loop: true {'}'}).add(tween).play()
        </span>
      </div>
    </Exhibit>
  );
}

function simulateGap(minutes: number, smoothing: boolean) {
  const driver = new ManualDriver();
  const scheduler = new FrameScheduler(driver);
  if (smoothing) scheduler.lagSmoothing(500, 33);
  let cues = 0;
  let samples = 0;
  const transport = new Transport({ scheduler, loop: true });
  transport.add(
    new Tween<number>({
      from: 0,
      to: 1,
      duration: 100,
      easing: 'linear',
      onUpdate: () => (samples += 1),
    }),
  );
  transport.root.cue('hit', 50, () => (cues += 1));
  transport.play();
  driver.step(0);
  driver.step(16);
  const before = { cues, samples };
  // One frame arrives after the tab has been hidden for `minutes`.
  driver.step(16 + minutes * 60_000);
  const result = { cues: cues - before.cues, samples: samples - before.samples };
  transport.dispose();
  return result;
}

export function LagSmoothingExhibit() {
  const [minutes, setMinutes] = useState<1 | 10 | 60>(10);
  const [result, setResult] = useState(() => ({
    off: simulateGap(10, false),
    on: simulateGap(10, true),
  }));
  const run = (next: 1 | 10 | 60) => {
    setMinutes(next);
    setResult({ off: simulateGap(next, false), on: simulateGap(next, true) });
  };
  return (
    <Exhibit
      kicker="03 / SCHEDULER"
      title="Coming back to a hidden tab"
      was={`The first frame back advanced by the whole gap. On a 100 ms loop that is ${result.off.cues.toLocaleString()} cue callbacks, and ${result.off.samples.toLocaleString()} samples, in one tick.`}
      now="The shared scheduler treats a gap over 500 ms as 33 ms: the show carries on from where it was. scheduler.lagSmoothing(0) turns it off, and a transport on its own clock follows that clock."
    >
      <div className="rx-controls">
        <Choice
          label="TIME AWAY"
          options={[1, 10, 60] as const}
          value={minutes}
          onChange={run}
          format={(value) => `${value} min`}
        />
      </div>
      <div className="rx-figures">
        <Figure
          label="CUES IN ONE TICK · SMOOTHING OFF"
          value={result.off.cues.toLocaleString()}
          tone="bad"
        />
        <Figure
          label="CUES IN ONE TICK · 1.0 DEFAULT"
          value={result.on.cues.toLocaleString()}
          tone="good"
        />
      </div>
      <p className="rx-caption">
        Run in this page on a manual clock: a looping transport with one cue, one frame, then one
        frame {minutes} minute{minutes === 1 ? '' : 's'} later.
      </p>
    </Exhibit>
  );
}

function countLapCues() {
  const driver = new ManualDriver();
  const scheduler = new FrameScheduler(driver);
  const counts = { start: 0, middle: 0, end: 0 };
  const timeline = new Timeline({ repeat: 3, scheduler }).add(
    new Tween({ from: 0, to: 1, duration: 100, easing: 'linear' }),
  );
  timeline
    .cue('start', 0, () => (counts.start += 1))
    .cue('middle', 50, () => (counts.middle += 1))
    .cue('end', 100, () => (counts.end += 1));
  timeline.play();
  for (let time = 0; time <= 500; time += 10) driver.step(time);
  timeline.rootTransport?.dispose();
  return counts;
}

export function LapCueExhibit() {
  const counts = useMemo(countLapCues, []);
  const row = (label: string, was: number, now: number) => (
    <tr>
      <th scope="row">{label}</th>
      <td className={was < 4 ? 'is-bad' : undefined}>{'●'.repeat(was) + '○'.repeat(4 - was)}</td>
      <td>{'●'.repeat(now) + '○'.repeat(4 - now)}</td>
    </tr>
  );
  return (
    <Exhibit
      kicker="04 / CUES"
      title="A cue on the downbeat fires on every lap"
      was="A cue at time 0 fired on the first lap only, while one at the end fired on all of them. The same was true of a transport loop's start."
      now="A lap that sets off from 0 has not passed 0 yet, so the cue there fires each time."
    >
      <table className="rx-table">
        <thead>
          <tr>
            <th scope="col">CUE · 4 LAPS</th>
            <th scope="col">0.8</th>
            <th scope="col">1.0 · LIVE</th>
          </tr>
        </thead>
        <tbody>
          {row('at 0', 1, counts.start)}
          {row('at 50%', 4, counts.middle)}
          {row('at the end', 4, counts.end)}
        </tbody>
      </table>
    </Exhibit>
  );
}

export function ExactTimeExhibit() {
  const facts = useMemo(() => {
    const second = new Timeline({ frameRate: 24 }).add(
      new Tween({ from: 0, to: 1, duration: '24f' }),
    );
    const halfOpen = [...frames(second, { frameRate: 24 })].length;
    const withEnd = [...frames(second, { frameRate: 24, includeEnd: true })].length;
    second.rootTransport?.dispose();
    const dropFrame = FrameRates['29.97df'];
    const perDay = 17982 * 144;
    const stamp = (frame: number) => formatTimecode(framesToTimecode(frame, dropFrame));
    return {
      halfOpen,
      withEnd,
      codes: [perDay - 1, perDay, perDay + 100].map((frame) => ({ frame, now: stamp(frame) })),
    };
  }, []);
  const legacyCodes = ['23:59:59;29', '24:00:00;00', '24:00:03;10'];
  return (
    <Exhibit
      kicker="05 / FRAMES"
      title="One second is twenty-four frames"
      was="Offline ranges were closed, so a one-second timeline at 24 fps rendered 25 frames. Drop-frame timecode past midnight printed hour 24 for 86 seconds, then jumped back."
      now="Ranges are half-open like loop regions (includeEnd adds the last still), and timecode is a 24-hour clock."
    >
      <div className="rx-figures">
        <Figure label="frames(timeline) · 1 s AT 24 FPS" value={facts.halfOpen} tone="good" />
        <Figure label="WITH includeEnd" value={facts.withEnd} />
      </div>
      <table className="rx-table">
        <thead>
          <tr>
            <th scope="col">29.97 DF FRAME</th>
            <th scope="col">0.8</th>
            <th scope="col">1.0 · LIVE</th>
          </tr>
        </thead>
        <tbody>
          {facts.codes.map((code, index) => (
            <tr key={code.frame}>
              <th scope="row">{code.frame.toLocaleString()}</th>
              <td className={index > 0 ? 'is-bad' : undefined}>{legacyCodes[index]}</td>
              <td>{code.now}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Exhibit>
  );
}
