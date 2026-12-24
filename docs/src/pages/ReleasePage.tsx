import { routes } from '../routes';
import { AudioExhibit, MidiExhibit } from '../labs/release/AdapterExhibits';
import { DeclarativeExhibit, GestureExhibit, RetargetExhibit } from '../labs/release/ReactExhibits';
import {
  HandoverExhibit,
  InterpolateExhibit,
  SheetExhibit,
  StyleUnitsExhibit,
} from '../labs/release/TimelineExhibits';
import {
  ExactTimeExhibit,
  LagSmoothingExhibit,
  LapCueExhibit,
  LoopBeforeContentExhibit,
  LoopBoundaryExhibit,
} from '../labs/release/TimingExhibits';
import '../labs/release/release.css';

const STATS = [
  { value: '40+', label: 'reproduced defects fixed', was: 'found by auditing 0.8.0' },
  { value: '990+', label: 'tests, all passing', was: '365 in 0.8' },
  { value: '335 kB', label: 'published tarball', was: '599 kB in 0.8' },
  { value: '69 kB', label: 'one Wasm binary', was: 'two copies of 183 kB' },
  { value: '0', label: 'dependency advisories', was: '8 in 0.8' },
];

const FACTS: Array<[string, string, string]> = [
  [
    'Types for CommonJS TypeScript projects',
    'Every entry resolved to ES-module declarations and failed with TS1479.',
    'Each entry has its own .d.cts; a check in the release gate resolves all ten from both module systems.',
  ],
  [
    'React Server Components',
    'Importing the React entry from a server file failed.',
    'Components exported by name, such as Reveal and Transport, render from a server file; motion.* and the hooks belong in a client file. initial is rendered into server markup.',
  ],
  [
    'Compiled engine and Wasm',
    'Infinite repeats returned the end value on a third or more of frame-aligned lap starts; Wasm failures were bare strings.',
    'Polynomial and Bezier easings are bit-identical across JavaScript, compiled JavaScript and Wasm; errors are typed; auto falls back.',
  ],
  [
    'Wasm provenance',
    "The published binary embedded the build machine's paths, and nothing proved it matched the Rust source.",
    'Paths are remapped, and verify:wasm proves the committed binary is what the committed source builds.',
  ],
  [
    'Validation',
    'NaN durations produced NaN values; negative and fractional repeats were accepted.',
    'Invalid timing throws a RangeError; removed options name their replacement.',
  ],
  [
    'Release gate',
    'Type check and unit tests. No lint, no formatting, no CI.',
    'One command: types, lint, format, Wasm provenance, tests, build, built-output tests, tarball check. A CI workflow runs it.',
  ],
];

const groups: Array<{ id: string; eyebrow: string; title: string }> = [
  { id: 'timing', eyebrow: 'A / TIME', title: 'Frames, loops and the clock' },
  { id: 'timelines', eyebrow: 'B / COMPOSITION', title: 'Timelines, values and show files' },
  { id: 'react', eyebrow: 'C / INTERFACE', title: 'React and gestures' },
  { id: 'adapters', eyebrow: 'D / OUTPUTS', title: 'MIDI and audio' },
];

export default function ReleasePage() {
  const section = (index: number) => {
    const group = groups[index];
    return (
      <header className="release-section" id={group.id}>
        <span>{group.eyebrow}</span>
        <h2>{group.title}</h2>
      </header>
    );
  };
  return (
    <div className="release">
      <div className="release-intro">
        <div>
          <p className="eyebrow">RELEASE / 1.0.0 / CORRECTNESS AND CONTRACT</p>
          <h2>
            The same engine.
            <br />
            <em>Now it is exact.</em>
          </h2>
          <p>
            Every panel below runs this build in your browser. Where 0.8 behaved differently, its
            behaviour is reconstructed beside it, so you can see the defect and the fix on the same
            input.
          </p>
          <nav className="release-jump" aria-label="Sections">
            {groups.map((group) => (
              <a key={group.id} href={`#${group.id}`}>
                {group.title} ↘
              </a>
            ))}
            <a href="#package">Package and engine ↘</a>
            <a href="#capabilities">Everything it does ↘</a>
          </nav>
        </div>
        <dl className="release-stats">
          {STATS.map((stat) => (
            <div key={stat.label}>
              <dt>{stat.label}</dt>
              <dd>
                <strong>{stat.value}</strong>
                <small>{stat.was}</small>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {section(0)}
      <div className="release-grid">
        <LoopBoundaryExhibit />
        <LoopBeforeContentExhibit />
        <LagSmoothingExhibit />
        <LapCueExhibit />
        <ExactTimeExhibit />
      </div>

      {section(1)}
      <div className="release-grid">
        <HandoverExhibit />
        <InterpolateExhibit />
        <StyleUnitsExhibit />
        <SheetExhibit />
      </div>

      {section(2)}
      <div className="release-grid">
        <DeclarativeExhibit />
        <RetargetExhibit />
        <GestureExhibit />
      </div>

      {section(3)}
      <div className="release-grid">
        <MidiExhibit />
        <AudioExhibit />
      </div>

      <header className="release-section" id="package">
        <span>E / PACKAGE</span>
        <h2 id="package-title">Package and engine</h2>
      </header>
      <div
        className="release-facts-wrap"
        role="region"
        aria-labelledby="package-title"
        tabIndex={0}
      >
        <table className="release-facts">
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col">0.8</th>
              <th scope="col">1.0</th>
            </tr>
          </thead>
          <tbody>
            {FACTS.map(([area, was, now]) => (
              <tr key={area}>
                <th scope="row">{area}</th>
                <td>{was}</td>
                <td>{now}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="route-note">
        There are breaking changes. The migration table is in <code>CHANGELOG.md</code>, which ships
        in the package; the <a href="/api">API reference ↗</a> is generated from this build.
      </p>

      <header className="release-section" id="capabilities">
        <span>F / THE WHOLE SYSTEM</span>
        <h2>Everything it does</h2>
      </header>
      <div className="route-cards">
        {routes
          .filter((route) => route.path !== '/' && route.path !== '/release')
          .map((route, index) => (
            <a href={route.path} key={route.path}>
              <span>
                {String(index + 1).padStart(2, '0')} / {route.group}
              </span>
              <h2>{route.label} ↗</h2>
              <p>{route.description}</p>
            </a>
          ))}
      </div>
    </div>
  );
}
