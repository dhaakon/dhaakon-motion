import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Timeline,
  Transport,
  Tween,
  interpolate,
  loadSheet,
  migrateSheet,
  saveSheet,
  styleFor,
  type MotionStyle,
  type MotionValueShape,
} from '@dhaakon/motion';
import { control } from '../../components/Demo';
import { Choice, Exhibit, Figure } from './Exhibit';

/** Two tweens in sequence on one value, with the count of writes each sample makes. */
function buildHandover() {
  const state = { x: 0, writes: 0 };
  const write = (value: number) => {
    state.x = value;
    state.writes += 1;
  };
  const timeline = new Timeline()
    .add(new Tween<number>({ from: 0, to: 100, duration: 1000, easing: 'linear', onUpdate: write }))
    .add(
      new Tween<number>({ from: 100, to: 200, duration: 1000, easing: 'linear', onUpdate: write }),
    );
  return { timeline, state };
}
/** 0.8 sampled every item on every frame, in list order, so the last one in the list won. */
const legacyHandover = (time: number) =>
  time < 1000 ? 100 : Math.min(200, 100 + (time - 1000) / 10);

function countCompletions() {
  let completions = 0;
  const child = new Timeline({ onComplete: () => (completions += 1) }).add(
    new Tween({ from: 0, to: 1, duration: 100 }),
  );
  const root = new Timeline().add(child).add(new Tween({ from: 0, to: 1, duration: 900 }));
  for (let time = 0; time <= 1000; time += 100) root.sampleAt(time);
  return completions;
}

export function HandoverExhibit() {
  const rig = useMemo(buildHandover, []);
  const completions = useMemo(countCompletions, []);
  const [view, setView] = useState({ time: 0, x: 0, writes: 0 });
  const [playing, setPlaying] = useState(false);
  const sample = (time: number) => {
    const before = rig.state.writes;
    rig.timeline.sampleAt(time);
    setView({ time, x: rig.state.x, writes: rig.state.writes - before });
  };
  // The first sample also writes each item's resting state; show the steady state after it.
  useEffect(() => {
    rig.timeline.sampleAt(0);
    sample(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!playing) return;
    // A separate timeline plays the scrubber, so the one under test is only ever sampled.
    const transport = new Transport({ duration: 2000 });
    const unsubscribe = transport.subscribe((info) => sample(info.time));
    transport.play();
    void transport.finished.then(() => setPlaying(false));
    return () => {
      unsubscribe();
      transport.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const legacy = legacyHandover(view.time);
  return (
    <Exhibit
      kicker="06 / TIMELINES"
      title="Items in sequence hand over instead of fighting"
      was={`Every item was sampled on every frame, wherever the playhead was, so the later tween overwrote the earlier one: 2 writes a frame and the wrong value for the whole first half. A nested timeline's onComplete fired on every frame after its end (10 times in an 11-sample run).`}
      now={`An item is sampled while the playhead is inside it, and once as the playhead leaves. onComplete fired ${completions} time in the same run. The fill option chooses which out-of-range writes happen.`}
    >
      <div className="rx-track" aria-hidden="true">
        <span className="rx-track-seam" />
        <i className="rx-dot rx-dot--was" style={{ left: `${legacy / 2}%` }} />
        <i className="rx-dot rx-dot--now" style={{ left: `${view.x / 2}%` }} />
      </div>
      <label className="rx-range rx-range--wide">
        <small>
          PLAYHEAD · {String(Math.round(view.time)).padStart(4, '0')} ms · TWEEN A 0–1000, TWEEN B
          1000–2000
        </small>
        <input
          type="range"
          min={0}
          max={2000}
          step={10}
          value={view.time}
          onChange={(event) => {
            setPlaying(false);
            sample(Number(event.target.value));
          }}
        />
      </label>
      <div className="rx-figures">
        <Figure
          label="x · 0.8 RECONSTRUCTED"
          value={legacy.toFixed(0)}
          tone={Math.abs(legacy - view.x) > 0.5 ? 'bad' : undefined}
        />
        <Figure label="x · 1.0 LIVE" value={view.x.toFixed(0)} tone="good" />
        <Figure label="WRITES THIS SAMPLE" value={view.writes} />
      </div>
      <div className="lab-controls">
        {control(playing ? 'Stop' : 'Play through', () => setPlaying((value) => !value), !playing)}
        <span>new Timeline().add(a).add(b)</span>
      </div>
    </Exhibit>
  );
}

const PAIRS: Array<{ from: MotionValueShape; to: MotionValueShape; note: string }> = [
  { from: '100px', to: 200, note: 'a length against a bare number' },
  { from: '0', to: '50%', note: 'a unitless zero against any unit' },
  { from: '10px 20px', to: '30px 40px', note: 'strings that differ only in their numbers' },
  {
    from: 'translateX(0px) rotate(0deg)',
    to: 'translateX(120px) rotate(90deg)',
    note: 'a transform list',
  },
  { from: 'hsl(14 100% 56%)', to: 'hsl(70 100% 63%)', note: 'hsl() colours' },
];

export function InterpolateExhibit() {
  const [progress, setProgress] = useState(0.5);
  return (
    <Exhibit
      kicker="07 / VALUES"
      title="More values tween; fewer snap"
      was="Each of these held its start value until the very end, then jumped."
      now="interpolate mixes a number against a length, strings that differ only in their numbers and colours, and hsl() colours."
    >
      <label className="rx-range rx-range--wide">
        <small>PROGRESS · {progress.toFixed(2)}</small>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={progress}
          onChange={(event) => setProgress(Number(event.target.value))}
        />
      </label>
      <table className="rx-table rx-table--values">
        <thead>
          <tr>
            <th scope="col">FROM → TO</th>
            <th scope="col">0.8</th>
            <th scope="col">1.0 · LIVE</th>
          </tr>
        </thead>
        <tbody>
          {PAIRS.map((pair) => {
            const now = String(interpolate(pair.from, pair.to, progress));
            const was = String(progress < 1 ? pair.from : pair.to);
            return (
              <tr key={pair.note}>
                <th scope="row">
                  {String(pair.from)} → {String(pair.to)}
                  <small>{pair.note}</small>
                </th>
                <td className={progress > 0 && progress < 1 ? 'is-bad' : undefined}>{was}</td>
                <td>
                  {now.startsWith('rgba') && (
                    <i className="rx-swatch" style={{ background: now }} />
                  )}
                  {now}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Exhibit>
  );
}

const AUTHORED: MotionStyle = {
  '--progress': 0.5,
  order: 2,
  flex: 1,
  fillOpacity: 0.5,
  width: 120,
  x: 24,
};
/** The whole of the 0.8 unitless list. Everything else, custom properties included, got "px". */
const LEGACY_UNITLESS = new Set([
  'opacity',
  'zIndex',
  'fontWeight',
  'lineHeight',
  'scale',
  'scaleX',
  'scaleY',
  'flexGrow',
  'flexShrink',
]);

export function StyleUnitsExhibit() {
  const now = useMemo(() => styleFor(AUTHORED), []);
  const rows = Object.entries(AUTHORED).filter(([key]) => key !== 'x');
  return (
    <Exhibit
      kicker="08 / DOM"
      title="Pixels only where a length is meant"
      was="writeStyle appended px to every number it did not recognise, custom properties included. The browser discards order: 2px and fill-opacity: 0.5px."
      now="It knows the unitless properties and never suffixes a custom property. styleFor returns the same declarations as an object, which is how initial reaches server-rendered markup."
    >
      <table className="rx-table">
        <thead>
          <tr>
            <th scope="col">AUTHORED</th>
            <th scope="col">0.8</th>
            <th scope="col">1.0 · LIVE</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, value]) => {
            const was = LEGACY_UNITLESS.has(key) ? String(value) : `${value}px`;
            return (
              <tr key={key}>
                <th scope="row">
                  {key}: {String(value)}
                </th>
                <td className={was !== now[key] ? 'is-bad' : undefined}>{was}</td>
                <td>{now[key]}</td>
              </tr>
            );
          })}
          <tr>
            <th scope="row">x: 24</th>
            <td>translateX(24px)</td>
            <td>{now.transform}</td>
          </tr>
        </tbody>
      </table>
    </Exhibit>
  );
}

const LEGACY_SHEET = {
  $schema: 'dhaakon-motion/cue-sheet/1',
  duration: 5000,
  frameRate: 24,
  items: [
    {
      type: 'tween',
      name: 'pulse',
      from: 0,
      to: 1,
      duration: '12f',
      repeat: 1,
      yoyo: true,
      colour: 'red',
    },
  ],
};

function roundTrip() {
  const timeline = new Timeline({ name: 'ambient', repeat: Infinity, frameRate: 24 }).add(
    new Tween({
      name: 'pulse',
      from: 0,
      to: 1,
      duration: '12f',
      repeat: 1,
      direction: 'alternate',
    }),
  );
  const text = JSON.stringify(saveSheet(timeline, { source: 'runtime' }), null, 1);
  const loaded = loadSheet(text);
  return {
    text,
    verdict: `loads back: totalDuration ${loaded.totalDuration === Infinity ? '∞' : loaded.totalDuration}`,
  };
}
function upgrade() {
  const upgraded = migrateSheet(LEGACY_SHEET);
  loadSheet(LEGACY_SHEET as never);
  return {
    text: JSON.stringify(upgraded, null, 1),
    verdict: 'a version 1 file: yoyo became a direction, dead keys were dropped, and it loads',
  };
}

export function SheetExhibit() {
  const [mode, setMode] = useState<'round trip' | 'upgrade v1'>('round trip');
  const result = useMemo(() => (mode === 'round trip' ? roundTrip() : upgrade()), [mode]);
  const pre = useRef<HTMLPreElement>(null);
  return (
    <Exhibit
      kicker="09 / CUE SHEETS"
      title="A show file that survives JSON"
      was="repeat: Infinity became null in JSON and the sheet then refused to load. A tween's direction validated and was ignored. A misspelt key was silently dropped; a spring item carrying autoplay started playing by itself."
      now="Schema version 2: repeat: 'infinite', a fill on every item, a direction that is honoured, unknown keys rejected with a path, and a published JSON Schema. Version 1 files are upgraded on load."
    >
      <div className="rx-controls">
        <Choice
          label="SHOW"
          options={['round trip', 'upgrade v1'] as const}
          value={mode}
          onChange={setMode}
        />
      </div>
      <pre className="rx-code" ref={pre} tabIndex={0}>
        {result.text}
      </pre>
      <p className="rx-caption">{result.verdict}</p>
    </Exhibit>
  );
}
