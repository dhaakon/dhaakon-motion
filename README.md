# @dhaakon/motion

**A frame-accurate animation engine for the web**: tweens, timelines and a transport clock with SMPTE timecode, cues, deterministic offline rendering, gestures and physics. The core has no dependencies and no framework; React, Three.js, Web Audio, Web MIDI, CSS and gesture support are separate, optional entry points.

It began as the original `dhaak-anim` tween vocabulary and is now the motion layer for [dhaakon.com](https://dhaakon.com/). It is designed to sit beside [`@dhaakon/ui`](https://github.com/dhaakon/dhaakon-ui), which does not depend on it.

[Documentation and live playground](https://motion.dhaakon.com) · [npm](https://www.npmjs.com/package/@dhaakon/motion) · [API reference](https://motion.dhaakon.com/api) · [Architecture](https://github.com/dhaakon/dhaakon-motion/blob/main/docs/ARCHITECTURE.md) · [Changelog](CHANGELOG.md) · [UI kit](https://ui.dhaakon.com)

[![npm](https://img.shields.io/npm/v/@dhaakon/motion?color=ff5a1f)](https://www.npmjs.com/package/@dhaakon/motion) ![core deps](https://img.shields.io/badge/core%20dependencies-0-111) ![react](https://img.shields.io/badge/react-%E2%89%A518%20(optional)-111) ![license](https://img.shields.io/badge/license-MIT-111)

---

## Contents

- [Highlights](#highlights)
- [Explore the docs](#explore-the-docs)
- [Agent skill: Claude Code and Codex](#agent-skill-claude-code-and-codex)
- [Install](#install) · [Upgrading from 0.8](#upgrading-from-08)
- [CSS-first interfaces](#css-first-interfaces)
- [Core](#core) · [Timelines](#timelines) · [Transport](#transport) · [SMPTE timecode](#smpte-timecode-and-frame-rates)
- [Nested timelines, markers, and cues](#nested-timelines-markers-and-cues)
- [Deterministic offline rendering](#deterministic-offline-rendering)
- [Outputs: DOM, Three.js, Canvas, audio, MIDI](#outputs-dom-threejs-canvas-audio-midi)
- [Cue sheets and scene states](#cue-sheets-and-scene-states)
- [Testing compositions](#testing-compositions) · [Inspecting a timeline](#inspecting-a-timeline)
- [Touch, gestures, and physics](#touch-gestures-and-physics)
- [React](#react) · [Custom renderers and Three.js](#custom-renderers-and-threejs)
- [Entry points](#entry-points)
- [Development](#development) · [Project structure](#project-structure)
- [Experimental Rust / WebAssembly engine](#experimental-rust--webassembly-engine)
- [License](#license)

## Highlights

- **One clock for everything.** A `Transport` drives timelines and any number of outputs (DOM, Canvas, Three.js, Web Audio, MIDI, lighting) and draws each once per tick.
- **Broadcast time.** Frame rates from 23.976 to 60 including drop-frame, and time literals (`'00:00:01:00'`, `'12f'`, `'1.5s'`) for every timing option the engine takes.
- **Deterministic.** Seek, scrub, reverse and repeat without drift; render frame-exact offline output; test compositions with a manual frame driver.
- **Cues and regions** that fire correctly in both directions, on scrubs, seeks and loop turnovers.
- **Gestures and physics**: drag, pinch, scrub, momentum, springs and recordable performances that become animation tracks.
- **React without rerenders**: `motion.*` elements, `Reveal`, hooks and a declarative `<Transport>`/`<Sequence>` composition API.
- **No runtime dependencies** in the core; every integration is opt-in.

## Explore the docs

The [docs overview](https://motion.dhaakon.com) runs no demos; each feature has its own lazy-loaded route:

| Route | Topic |
| --- | --- |
| [/release](https://motion.dhaakon.com/release) | What changed in 1.0: fourteen live before-and-after exhibits, then a tour of every capability |
| [/tweens](https://motion.dhaakon.com/tweens) · [/timelines](https://motion.dhaakon.com/timelines) · [/transport](https://motion.dhaakon.com/transport) | Core building blocks |
| [/react](https://motion.dhaakon.com/react) · [/css-ui](https://motion.dhaakon.com/css-ui) | React API and CSS-first UI motion with Dhaakon UI |
| [/gestures](https://motion.dhaakon.com/gestures) · [/gesture-labs](https://motion.dhaakon.com/gesture-labs) | Interaction demos and production labs |
| [/cue-sheets](https://motion.dhaakon.com/cue-sheets) · [/svg-cue-sheet](https://motion.dhaakon.com/svg-cue-sheet) | JSON cue sheets and the 24fps SVG director's cut vs. offline MP4 |
| [/outputs](https://motion.dhaakon.com/outputs) · [/three](https://motion.dhaakon.com/three) · [/visuals](https://motion.dhaakon.com/visuals) | Renderers, Three.js and visual studies |
| [/offline-rendering](https://motion.dhaakon.com/offline-rendering) · [/inspector](https://motion.dhaakon.com/inspector) | Frame-exact export and the devtools overlay |
| [/production](https://motion.dhaakon.com/production) · [/rust/experimental](https://motion.dhaakon.com/rust/experimental) | Integrated productions and the opt-in Rust/Wasm engine |
| [/api](https://motion.dhaakon.com/api) · [/agent-skill](https://motion.dhaakon.com/agent-skill) | Every export of every entry point, with signatures; the coding-agent skill |

## Agent skill: Claude Code and Codex

[`skills/dhaakon-ui-motion/`](https://github.com/dhaakon/dhaakon-motion/tree/main/skills/dhaakon-ui-motion) is a version-controlled skill that teaches a coding agent how `@dhaakon/ui` and `@dhaakon/motion` fit together: which layer to choose, who owns each animated property, the accessibility contracts, and how to verify the result. It lives in the repository, not in the npm package. One canonical folder serves both tools; install it with a symlink so documentation and agent behavior cannot drift.

| | Claude Code | Codex |
| --- | --- | --- |
| Personal install | `~/.claude/skills/dhaakon-ui-motion` | `$CODEX_HOME/skills/dhaakon-ui-motion` (default `~/.codex`) |
| Per-project install | `.claude/skills/dhaakon-ui-motion` in the consumer repo | — |
| Invoke | `/dhaakon-ui-motion …`, or automatically when the task matches | `Use $dhaakon-ui-motion to …` |
| Display metadata | `SKILL.md` frontmatter | `agents/openai.yaml` |

```sh
# from a dhaakon-motion checkout
mkdir -p ~/.claude/skills "${CODEX_HOME:-$HOME/.codex}/skills"
ln -s "$PWD/skills/dhaakon-ui-motion" ~/.claude/skills/dhaakon-ui-motion
ln -s "$PWD/skills/dhaakon-ui-motion" "${CODEX_HOME:-$HOME/.codex}/skills/dhaakon-ui-motion"
```

Start a new agent session afterwards so skill discovery refreshes. Using the skill never grants permission to publish, deploy, push or upgrade packages. The full guide is on [ui.dhaakon.com](https://ui.dhaakon.com/#/agent-skill) and [motion.dhaakon.com](https://motion.dhaakon.com/agent-skill).

## Install

```sh
npm install @dhaakon/motion
# or: pnpm add @dhaakon/motion · yarn add @dhaakon/motion
```

The core has no runtime dependencies. There are two optional peers: `react` 18 or later for `/react`, and `three` for `/three`, which uses it for types only. Web Audio and Web MIDI need no npm package. Every entry point ships as ESM and CommonJS, each with its own type declarations, and runs on Node 20 or later as well as in browsers.

The opt-in Rust/Wasm evaluator ships inside the package behind `@dhaakon/motion/compiled`; nothing downloads or selects Wasm unless you import it. See [the compiled engine guide](https://github.com/dhaakon/dhaakon-motion/blob/main/docs/COMPILED-ENGINE.md) and the [experimental demos](https://motion.dhaakon.com/rust/experimental).

The docs site documents the current source, which can be ahead of the latest npm release. Check [the published version](https://www.npmjs.com/package/@dhaakon/motion) before relying on a newly documented API.

## Upgrading from 0.8

1.0 is a correctness and contract release with breaking changes. The [changelog](CHANGELOG.md#migration) has a table with the replacement for every one; the changes most code will meet are:

- `yoyo: true` is `direction: 'alternate'`, on tweens, timelines, `<Sequence>` and transitions.
- `ease`, `onBegin` and `onEnd` are `easing`, `onStart` and `onComplete`. A tween, track, timeline, `<Sequence>` or transition that is given a removed option throws an error naming its replacement.
- A timeline writes an item while the playhead is inside it and once as the playhead leaves it, not on every frame. See [Timelines](#timelines) and the `fill` option.
- Offline ranges are half-open: `renderFrames` over one second at 24 fps is 24 frames, not 25. Pass `includeEnd: true` for the old count.
- `finished` settles when a run is stopped or cancelled as well as when it completes; read `.state` to see which.
- Cue sheets are `dhaakon-motion/cue-sheet/2`. Version 1 sheets still load and are upgraded.
- React hooks return values, not refs: `useTimeline()` gives the timeline, `useTween().controls.play()` needs no `.current`.
- There is no default export and no `react-dom` peer.

## CSS-first interfaces

For ordinary interface state (a panel opening, a card entering) let the browser own the animation. `cssMotion` from `/react` and the framework-free `/css` entry play CSS values through Web Animations with shared timing tokens, named variants, interruption from the current computed value, and reduced-motion support. They are a separate path from the `motion`/`Transport` APIs below and from the opt-in Rust/Wasm evaluator.

<!-- check-samples: declare
declare const open: boolean;
-->
```tsx
import { createCssMotionTokens } from '@dhaakon/motion/css';
import { CssMotionConfig, cssMotion } from '@dhaakon/motion/react';

// Pass @dhaakon/ui's `tokens.motion`, or any object of this shape.
const tokens = createCssMotionTokens({
  duration: '200ms', durationFast: '120ms', durationSlow: '360ms',
  ease: 'cubic-bezier(0.16, 1, 0.3, 1)',
});
const variants = {
  closed: { opacity: 0, transform: 'translateY(8px)' },
  open: { opacity: 1, transform: 'translateY(0px)' },
};

<CssMotionConfig tokens={tokens}>
  <cssMotion.div
    initial={false}
    animate={open ? 'open' : 'closed'}
    variants={variants}
    transition={open ? 'surface.enter' : 'surface.exit'}
  />
</CssMotionConfig>;
```

See [the API, ownership rules and scope](https://github.com/dhaakon/dhaakon-motion/blob/main/docs/CSS-UI-MOTION.md) and the [/css-ui](https://motion.dhaakon.com/css-ui) page.

## Core

<!-- check-samples: declare
declare function render(value: { x: number; opacity: number; color: string }): void;
-->
```ts
import { Tween, Easing } from '@dhaakon/motion';

const tween = new Tween({
  from: { x: 0, opacity: 0, color: '#2d62ff' },
  to: { x: 240, opacity: 1, color: '#ff5a1f' },
  duration: 600,
  easing: Easing.dhaakon,
  onUpdate: (value) => render(value),
}).play();

tween.pause().play();
tween.reverse();
tween.seek(0.5);
await tween.finished;      // settles when the run ends, however it ends
console.log(tween.state);  // 'finished', 'cancelled', or 'idle' after stop()
```

`Tween` interpolates numbers, CSS unit strings, colors (hex, `rgb()`, `hsl()`), strings that differ only in their numbers and colors (a transform list, a shadow), arrays, and nested objects. Units count as text there, so write `'0px 0px 0px #000'` rather than `'0 0 0 #000'` to animate to `'0px 8px 24px #0003'`. Its timing options are `duration`, `delay`, `repeat`, `repeatDelay`, `direction` (`'normal'`, `'reverse'`, `'alternate'`, `'alternate-reverse'`), `easing` and `fill`; `onStart`, `onUpdate` and `onComplete` are its callbacks, and any of them may control the tween. The default easing is `dhaakon`, not `linear`. Timing values are validated: `NaN`, a negative time, or a negative or fractional `repeat` throws a `RangeError`.

Every active tween uses the same `FrameScheduler`, so a composition requests one animation frame instead of one per element. When more than 500 ms separate two frames, after a hidden tab or a long task, the shared scheduler carries on as if 33 ms had passed instead of jumping the whole gap (`scheduler.lagSmoothing(500, 33)`; pass `0` to turn it off).

`MotionValue` is the observable write target that tweens, tracks, springs and gestures share:

```ts
import { MotionValue, animate } from '@dhaakon/motion';

const x = new MotionValue(0);            // MotionValue<number>
const stop = x.subscribe(() => console.log(x.get(), x.velocity));
x.animate(100, { duration: 400 });       // a Tween
x.spring(0, { stiffness: 170 });         // carries the current velocity over
stop();

animate(0, 100, { duration: 400, onUpdate: (value) => x.set(value) });
```

A tween can also follow a `curve`, either a pair of values or a `Tween.Line` between two points:

```ts
import { Tween } from '@dhaakon/motion';

new Tween({ curve: [0, 100], onUpdate(value) {} }).play();
new Tween({ curve: new Tween.Line([0, 0], [100, 30]) }).play();
```

## Timelines

<!-- check-samples: declare
import { Timeline, type Tween } from '@dhaakon/motion';
declare const titleTween: Tween, bodyTween: Tween, actionTween: Tween;
-->
```ts
const sequence = new Timeline()
  .label('entrance')
  .add(titleTween, 'entrance')
  .add(bodyTween, 'entrance+=80')
  .add(actionTween, 'entrance+=160');

sequence.play();
```

A position can be milliseconds (`500` or `'500'`), a label, a label with an offset, `<` (the previous item's start) or `>` (its end), each of which also takes a `+=`/`-=` offset (`'<+=100'`, `'>-=00:00:00:06'`), or a frame or timecode literal (`'12f'`, `'00:00:01:00'`).

A timeline samples its children from its own clock. An item is written on every frame while the playhead is inside it, and once more as the playhead leaves it: its end state when leaving forwards, its start state when leaving backwards. The first time a timeline is sampled, what is still to come writes its start state as well. Two tweens in sequence on one target therefore hand over cleanly, and a long timeline writes only what is playing. `fill` on an item chooses which of those out-of-range writes happen: `'both'` (the default), `'forwards'`, `'backwards'` or `'none'`.

`remove()` re-resolves the items placed relative to the one removed; call `refresh()` after changing a child's duration. `configure()` changes `repeat`, `repeatDelay`, `direction`, `fill` and the callbacks after construction, `revision` increases whenever the tree changes, and `replaceOwned(owner, build)` rebuilds one owner's items while keeping everyone else's.

## Transport

A `Transport` is the clock authority a composition plays through. Timelines render into it, and any number of outputs (DOM, Three.js, Canvas, audio, hardware) attach to it and draw once per tick, after every value for that instant has been written.

<!-- check-samples: declare
import type { Tween } from '@dhaakon/motion';
declare const titleTween: Tween, bodyTween: Tween, externalMs: number;
-->
```ts
import { Transport, Timeline } from '@dhaakon/motion';

const show = new Timeline().add(titleTween, 0).add(bodyTween, '>');

const transport = new Transport({ root: show, frameRate: 24, loop: [0, '00:00:04:00'] });
transport.play();
transport.pause();
transport.seek('00:00:02:00');   // absolute time: a timecode, '12f', '1.5s', or plain ms
transport.step(1);               // ±1 frame, pauses first
transport.setRate(-1);           // plays backward
transport.chase(externalMs);     // follow an external clock (hard-seeks past a threshold, else nudges rate to converge)
transport.setLoop(false);
await transport.finished;        // settles when a run ends: at the end, on stop(), or on dispose()
```

`new Timeline().play()` works without one: a root timeline lazily owns a private `Transport`, and `play`/`pause`/`stop`/`reverse`/`seek` (a 0–1 progress) forward to it.

`transport.frame`, `.timecode`, `.progress`, `.duration` and `.state` read the current position; `snap: true` quantizes every rendered time to a frame boundary. A loop region is half-open, `[from, to)`, and playback that starts before it runs up to it first; `loop: true` loops the whole duration, whatever it is when each lap ends, and `transport.loop` reports the active region. `seek()` fires the cues it crosses, and the `onStart` and `onComplete` of what it passes, unless you pass `{ cues: 'skip' }`. A finished transport that is moved becomes `'paused'` and plays on from where it was put; `play()` at the very end starts over.

`transport.attach(output)` connects a `TransportOutput` (`onTick`, `onStateChange`, `onSeek`, `onRateChange`, `onAttach`/`onDetach`); `transport.subscribe(listener)` is a lighter per-tick hook without the output lifecycle. Anything an item, output, subscriber or cue handler throws goes to `transport.onError`, and the tick carries on; an offline render stops at the error instead.

## SMPTE timecode and frame rates

```ts
import { frameRate, parseTime, formatTime } from '@dhaakon/motion';

const rate = frameRate('29.97df');       // drop-frame, only legal at 29.97/59.94
parseTime('00:01:00;02', rate);          // 60060 — frame 1800, in ms
formatTime(60060, rate, 'timecode');     // '00:01:00;02'
formatTime(60000, rate, 'timecode');     // '00:00:59;28' — a wall-clock minute is 1798 frames
```

`FrameRates` has presets from `23.976` through `60`, including `29.97df`/`59.94df`; `frameRate()` also takes a number, a string or `{ num, den }`, and resolves `23.98`, `47.952` and `119.88` to their exact 1000/1001 ratios. `msToFrame`/`frameToMs` are the plain rational conversion (frame ↔ ms, no drop-frame correction: a frame's actual moment in time never changes); the drop-frame correction lives in `timecodeToFrames`/`framesToTimecode`, which only affects how a frame count is *displayed*. Timecode wraps at 24 hours. `tween.frameAt(rate)`/`.timecodeAt(rate)` and `timeline.frames`/`.timecode()` read the same way.

Tween clock fields use that same vocabulary directly:

```ts
import { Timeline, Transport, Tween } from '@dhaakon/motion';

const graphic = new Tween({
  from: 0,
  to: 1,
  delay: '6f',
  duration: '00:00:00:18',
  repeat: 1,
  repeatDelay: '4f',
});

const show = new Timeline().add(graphic);
new Transport({ root: show, frameRate: 24 });
```

`duration`, `delay`, and `repeatDelay` keep their authored form and resolve against the nearest timebase. A tween without `frameRate` inherits its containing timeline's or transport's rate when attached, even if it was constructed earlier. Set `frameRate` on the tween or a nested timeline to create an intentional local timebase. Runtime values such as `tween.duration` are always milliseconds.

Time literals are accepted wherever the engine takes a time: durations, delays, positions, seeks, loop regions, offline ranges, and audio clip offsets. The exceptions take plain milliseconds: CSS transitions (`/css`, `cssMotion`), gesture recognizer thresholds, and the audio output's `lookahead` and `driftThreshold`.

## Nested timelines, markers, and cues

Timelines nest: `.add()` accepts another `Timeline` (or a `Track`, see below) exactly like a `Tween`.

<!-- check-samples: declare
import { Timeline, type Tween } from '@dhaakon/motion';
declare const titleTween: Tween;
declare const dmx: { send(payload: unknown): void };
declare const light: { on(): void; off(): void };
-->
```ts
const intro = new Timeline({ name: 'intro', repeat: 1, direction: 'alternate' }).add(titleTween, 0);

const show = new Timeline({ name: 'show', frameRate: 24 })
  .label('verse', '00:00:02:00')
  .add(intro, 'verse')
  .marker('chorus', 'verse+=4s', { color: '#d9ff43' })
  .cue('blackout', 'chorus+=12f', (e) => dmx.send(e.payload), { payload: { channel: 1, value: 0 } })
  .region('spotlight', 'verse', 'chorus', { onEnter: () => light.on(), onExit: () => light.off() });
```

A cue fires forward and backward (`e.direction` says which) whenever the playhead crosses `at`, including on a scrub, a seek, or a repeat lap turning over. A cue at the start or the end of a repeating timeline fires exactly once per lap, not once per sample. A `region`'s `onEnter`/`onExit` are direction-paired at its two boundaries. `once: true` disarms a cue until the timeline is played from its start again, or until `timeline.reset()`. Going forwards, an item's `onStart` is called as the playhead reaches it and its `onComplete` at its end, once per lap and whatever its `fill`; so is a nested timeline's `onComplete`.

A nested timeline without its own `frameRate` inherits its parent's when it is added. Playing a nested timeline directly throws (`"is nested; control its root transport instead"`): control the whole composition through its root `Transport`.

## Deterministic offline rendering

<!-- check-samples: declare
import type { FrameInfo, Timeline } from '@dhaakon/motion';
declare const show: Timeline;
declare const encoder: { addFrame(image: string, frame: number): void };
declare const canvas: HTMLCanvasElement;
declare function drawOneFrame(info: FrameInfo): void;
-->
```ts
import { renderFrames, frames } from '@dhaakon/motion';

const { frames: count } = await renderFrames(show, (info) => {
  encoder.addFrame(canvas.toDataURL(), info.frame);
}, { frameRate: 24, to: '00:00:04:00' });   // frames 0 to 95

for (const info of frames(show, { frameRate: 24 })) drawOneFrame(info);
```

The range is half-open, `[from, to)`, like a loop region: four seconds at 24 fps is 96 frames, and the frame at `to` belongs to whatever comes next. Pass `includeEnd: true` to render it too, for a still of the end state.

`renderFrames` walks an integer frame index and seeks to `frameToMs(frame, rate)` each step. No time accumulates, so running it twice (or resuming it on the same `Transport` where a prior call left off) produces identical output. At any frame rate a cue fires exactly once, in order, with the first frame that has reached it. One that lies between the last frame and `to` therefore belongs to the range you render next on the same `Transport`, or to the frame that `includeEnd` adds. `OfflineTransport` never touches the scheduler or `performance.now`, and skips, with a warning, any attached output whose `supportsOffline` is `false`.

## Outputs: DOM, Three.js, Canvas, audio, MIDI

Every output implements `TransportOutput`; `transport.attach(output)` connects it.

<!-- check-samples: declare
import type { FrameInfo, Transport } from '@dhaakon/motion';
declare const transport: Transport;
declare const renderer: { drawFrame(info: FrameInfo): void };
declare const lightingDesk: { send(signal: unknown): void };
-->
```ts
import { drawOutput, signalOutput } from '@dhaakon/motion';

transport.attach(drawOutput((info) => renderer.drawFrame(info)));               // Canvas or any custom renderer
transport.attach(signalOutput((signal, cue) => lightingDesk.send(signal)));     // routes every fired cue's payload
```

<!-- check-samples: declare
import type * as THREE from 'three';
import type { Transport } from '@dhaakon/motion';
import type { ObjectKeyframeValue } from '@dhaakon/motion/three';
import type { Keyframe } from '@dhaakon/motion';
declare const transport: Transport;
declare const threeCamera: THREE.PerspectiveCamera, rig: THREE.Object3D;
declare const renderer: THREE.WebGLRenderer, scene: THREE.Scene;
declare const rigKeyframes: Keyframe<ObjectKeyframeValue>[];
-->
```ts
import { threeOutput, objectTrack, cameraTrack } from '@dhaakon/motion/three';

transport.add(cameraTrack(threeCamera, [
  { at: 0, value: { position: [0, 1, 9], fov: 44 } },
  { at: 4000, value: { position: [-3, 2, 5], fov: 30 }, easing: 'dhaakon' },
]), 0);
transport.add(objectTrack(rig, rigKeyframes), 0);
transport.attach(threeOutput({ renderer, scene, camera: threeCamera }));        // one render() per tick
```

`cameraTrack`, `objectTrack` and `uniformTrack` each return a `Track`, ready to add. `frameCapture(renderer)` captures the canvas after each offline frame.

<!-- check-samples: declare
declare const context: AudioContext, buffer: AudioBuffer;
-->
```ts
import { Transport } from '@dhaakon/motion';
import { audioClock, AudioClip, audioOutput } from '@dhaakon/motion/audio';

const transport = new Transport({ clock: audioClock(context) });                // audio becomes the master clock
transport.add(new AudioClip({ context, buffer, gain: 0.8 }), '1s');
transport.attach(audioOutput(context));                                         // schedules BufferSources; no reverse audio
```

<!-- check-samples: declare
import type { Timeline, Transport } from '@dhaakon/motion';
declare const show: Timeline, transport: Transport, midiAccess: MIDIAccess;
-->
```ts
import { midiOutput, noteCue } from '@dhaakon/motion/midi';

noteCue(show, '00:00:01:00', 60, { velocity: 100, duration: '200ms' });
const port = midiAccess.outputs.values().next().value;
if (port) transport.attach(midiOutput(port));
```

`audioOutput` gives every clip placement its own buffer source, timed against the context clock. A clip coming up within `lookahead` (100 ms by default) is scheduled ahead, so it starts on its first sample; a clip the playhead is already inside starts from the matching point in its buffer. Clips added, moved or removed while the output is attached are picked up, because the output follows `timeline.revision`. Audio never plays in reverse: a zero or negative rate stops every voice. For export, `renderAudio(show, offlineContext, { from, to })` renders exactly each clip's overlap with `[from, to)`.

`midiOutput` sends cue payloads shaped `{ midi: number[] }` and keeps track of the notes it has turned on. They are released when the transport pauses, stops, finishes, seeks or wraps a loop, and when the output is detached, so nothing is left sounding. Note-ons are sent only while the transport is playing, and a note-on crossed backwards ends its note instead of starting it.

One limitation remains: a clip inside a timeline that *repeats* sounds on that timeline's first lap only. Put the clip on the root, or loop with the `Transport`, which replays it on every lap.

The Three.js, Web Audio and Web MIDI entries add no runtime dependency: `three` is imported for its types only, and the other two use browser APIs.

## Cue sheets and scene states

A composition can be loaded from and saved to plain JSON:

```json
{
  "$schema": "dhaakon-motion/cue-sheet/2",
  "frameRate": 24,
  "markers": [{ "name": "verse", "at": "00:00:02:00" }],
  "cues": [{ "name": "blackout", "at": "verse+=12f", "payload": { "channel": 1 } }],
  "items": [
    { "type": "tween", "target": "camera", "from": 0, "to": 1, "duration": "24f", "repeat": "infinite", "direction": "alternate" }
  ]
}
```

<!-- check-samples: declare
import type { MotionValue } from '@dhaakon/motion';
declare const json: unknown;
declare const cameraSignal: MotionValue<number>;
declare const dmx: { send(payload: unknown): void };
-->
```ts
import { loadSheet, saveSheet, validateSheet } from '@dhaakon/motion';

const result = validateSheet(json);
if (!result.ok) throw new Error(result.errors.map((e) => `${e.path}: ${e.message}`).join('\n'));

const timeline = loadSheet(result.sheet, {
  targets: { camera: cameraSignal },
  cues: { blackout: (e) => dmx.send(e.payload) },
});
const authored = saveSheet(timeline);                         // the sheet as it was authored, literals intact
const resolved = saveSheet(timeline, { source: 'runtime' });  // the live graph, with times in milliseconds
```

`validateSheet` returns either `{ ok: true, sheet }` or `{ ok: false, errors }`, each error with a JSON path. Unknown keys are errors. Version 1 sheets (`.../cue-sheet/1`) still load: `loadSheet`, `validateSheet` and `migrateSheet` upgrade them. A JSON Schema for editors and other tools is published at `@dhaakon/motion/schemas/cue-sheet-2.schema.json`.

`saveSheet` on a loaded sheet returns a copy of what was authored, including cue payloads, regions and per-keyframe easings. `source: 'runtime'` serializes the live graph instead, which is what you want after editing it in code; that form cannot recover callbacks, or the state of extension items.

<!-- check-samples: declare
import type { MotionValue, SceneState } from '@dhaakon/motion';
declare const cameraSignal: MotionValue<number>, energyValue: MotionValue<number>;
declare const liveState: SceneState;
-->
```ts
import { captureScene, applyScene } from '@dhaakon/motion';

const rehearsal = captureScene({ camera: cameraSignal, energy: energyValue });
applyScene(liveState, { camera: cameraSignal, energy: energyValue }, { transition: { duration: 600, easing: 'dhaakon' } });
```

`loadSheet`'s `strict` option (default `true`) throws on a missing target or an unhandled item type, naming it with a JSON path; pass `strict: false` to warn and skip instead. `bindings.createItem` is the escape hatch for item types the core doesn't know (`'audio'`, built from `AudioClip`).

## Testing compositions

```ts
import { MotionValue, Timeline, Tween } from '@dhaakon/motion';
import { createTestScheduler, expectSample, snapshotTimeline } from '@dhaakon/motion/testing';

const { driver, scheduler } = createTestScheduler();
const x = new MotionValue(0);
const timeline = new Timeline({ scheduler }).add(
  new Tween({ name: 'x', from: 0, to: 100, duration: 1000, easing: 'linear', onUpdate: (value) => x.set(value) }),
  0,
);

timeline.play();
driver.step(500);                              // nothing moves until the driver says so
console.log(x.get());                          // 50

expectSample(timeline, 500, { x: 50 });        // throws with the ASCII timeline on mismatch
console.log(snapshotTimeline(timeline).ascii); // for a snapshot test
```

`ManualDriver` makes any `FrameScheduler` (and, via `installFrameDriver()`, the shared one that `motion.*` and `useTween` use) fully deterministic: nothing runs until `.step()`/`.advance()`. `sample()` and `expectSample()` read every item that has a value (tweens, tracks, springs, inertia), keyed by name. `fakeAudioContext()`/`fakeOfflineAudioContext()`/`fakeAudioBuffer()`/`fakeMidiPort()` stand in for Web Audio and MIDI: fake sources record when they were started and stopped, and the fake port's `notesOn` lists the notes still sounding. `pointer()`, `stroke()` and `fling()` produce deterministic pointer streams for gesture tests.

## Inspecting a timeline

<!-- check-samples: declare
import type { Timeline, Transport } from '@dhaakon/motion';
declare const timeline: Timeline, transport: Transport;
-->
```ts
timeline.inspect();     // { kind, name, start, end, duration, totalDuration, repeat, direction, children, markers, cues }
timeline.toAscii();     // a stable, human-readable rendering of the tree, its markers, and its cues
timeline.explain('verse+=12f'); // { ms, frame, timecode, base: 'verse', offset: 200 }
transport.trace();      // a ring-buffer TransportOutput recording every tick and the cues that fired
```

<!-- check-samples: declare
import type { Transport } from '@dhaakon/motion';
declare const transport: Transport;
-->
```ts
import { mountInspector } from '@dhaakon/motion/devtools';

const inspector = mountInspector(transport);   // a plain-DOM transport bar + timeline lanes overlay
inspector.unmount();
```

`/devtools` has no dependencies and is only loaded where you import it. Pass `{ gestures: true }` to add active pointer trails, velocity vectors, and the winning gesture-arena state to the inspector.

## Touch, gestures, and physics

The `/gesture` entry owns Pointer Events, coalesced sampling, weighted velocity estimation, nested gesture arbitration, bounds, rubberbanding, momentum, snapping, optional keyboard control, and recording. It has no dependencies. Values still flow through the same `MotionValue` and scheduler as every other renderer.

An element gets the `touch-action` its gestures need and no more: taps and presses take `manipulation`, a single-axis pan takes `pan-y` or `pan-x` so the page still scrolls the other way, and pinch, rotate and a free pan take `none`. Hover and wheel leave the element alone. An explicit `touchAction` option wins, and the element's own value comes back when the last binding is disposed.

A press takes nothing away from the page. Buttons, links and fields inside a draggable can be clicked as usual, because the pointer is captured only once a gesture has been recognized. From then on a tap or long press that was waiting is called off, and the click that ends the drag still reaches `onClick` but does not follow a link or submit a form. The browser's own drag and drop does not start under a pan, a swipe or a pinch, except from something marked `draggable="true"`. (`createPointerSession`, the layer below, captures on the press unless you pass `capture: false`.)

A pan, press, tap or long press follows one finger. Enter or Space on a button, a screen reader's click and `element.click()` are taps too, with `pointers: 0`.

<!-- check-samples: declare
import type { Transport } from '@dhaakon/motion';
declare const element: HTMLElement, programMonitor: HTMLElement, viewport: HTMLElement;
declare const transport: Transport;
declare const cameraX: MotionValue<number>, cameraY: MotionValue<number>;
declare const zoom: MotionValue<number>, rotation: MotionValue<number>;
-->
```ts
import { MotionValue } from '@dhaakon/motion';
import { drag, scrub, transformGesture } from '@dhaakon/motion/gesture';

const x = new MotionValue(0);
const card = drag(x, element, {
  axis: 'x', bounds: { min: -240, max: 240 }, elastic: .55,
  momentum: true, snap: [-240, 0, 240],
  keyboard: true, ariaLabel: 'Card position',
  cues: [{ at: [-120, 120], name: 'dismiss-line' }],
});

scrub(transport, programMonitor, {
  pixelsPerFrame: 4, snapToMarkers: true, resumeAfter: true,
});

transformGesture(viewport, {
  x: cameraX, y: cameraY, scale: zoom, rotation,
  scaleBounds: [1, 4], doubleTapZoom: 2.5,
});

card.dispose();
```

`transformGesture` keeps the point under the fingers or the cursor where it is. Apply its values as `translate(x, y) rotate(rotation) scale(scale)`, either to the element itself or to content inside it that starts at its top left corner and has `transform-origin: 0 0`, as with a map in a viewport. Only the values you pass take part.

`MotionValue.velocity` is expressed in units per millisecond, measured over at least 8 ms. It is 0 once the value has gone 50 ms without a write, unless an animation it started is still running. `setWithVelocity()`, `.spring()`, and `.decay()` preserve velocity across tween → grab → inertia → spring handoffs. `SpringItem` and `InertiaItem` are closed-form timeline items, so physics can be sought, nested, serialized in cue sheets, and rendered offline. `decay()` and `InertiaItem` are scalar: give each axis of a vector its own `MotionValue`.

Keyboard control is opt-in. With `keyboard: true` (`dragKeyboard` in React) a one-dimensional draggable becomes focusable and responds to the arrow keys (Shift for ten steps), Home and End, and Escape to go back. It becomes a `slider` only if it has no role already: a native control or an element with its own `role` keeps it. Space and Enter are left alone. Give it a name with `ariaLabel` (`aria-label` on a `motion` element).

Under reduced motion a drag drops its momentum, settling springs and rubberbanding, and a scrub drops its fling. The `prefers-reduced-motion` media query decides unless you pass `reducedMotion`; the React props pass the `MotionConfig` setting.

In one arena a pan always beats a swipe, because a swipe is only decided at release. Give a swipe its own arena when you want both. The wheel recognizer listens passively unless you ask for `wheelRecognizer({ passive: false })`.

A pointer moves one thing at a time. Of draggable elements inside one another the innermost gets it, and `propagate` on that one lets what is around it move along. Two fingers on a `transformGesture` are its own. It leaves one finger alone, so for a map add a `drag` of the same `x` and `y` on the same element: it lets go when the second finger lands.

React adds the same system without rerendering on each pointer move:

<!-- check-samples: declare
import { motion } from '@dhaakon/motion/react';
declare function log(value: number): void;
-->
```tsx
<motion.article
  aria-label="Card position"
  drag="x"
  dragBounds={{ min: -240, max: 240 }}
  dragElastic={.55}
  dragMomentum
  dragSnap={[-240, 0, 240]}
  dragKeyboard
  whileHover={{ y: -4 }}
  whileTap={{ scale: .96 }}
  whileDrag={{ rotate: 3 }}
  onDragEnd={({ velocity }) => log(velocity.x)}
/>;
```

The React entry also exports `useGesture`, `useDrag`, `usePinch`, `useScrub`, `useDragControls`, `useVelocity`, `useIsPressed`, and `useIsHovered`. `useDrag` returns `{ start, cancel, isDragging }`. `useGesture` takes a function that creates its recognizers, with dependencies that are compared like an effect's, so a re-render in the middle of a gesture does not replace them:

<!-- check-samples: declare
import { useRef } from 'react';
declare function select(): void;
-->
```tsx
import { tapRecognizer } from '@dhaakon/motion/gesture';
import { useGesture } from '@dhaakon/motion/react';

function Tile() {
  const ref = useRef<HTMLDivElement>(null);
  useGesture(ref, () => {
    const tap = tapRecognizer({ count: 2 });
    tap.subscribe((event) => { if (event.phase === 'ended') select(); });
    return [tap];
  }, []);
  return <div ref={ref} />;
}
```

Record a performance and turn it into portable animation data:

<!-- check-samples: declare
import type { Timeline } from '@dhaakon/motion';
declare const fader: HTMLElement, show: Timeline;
-->
```ts
import { record, replay, gestureToTrack } from '@dhaakon/motion/gesture';

const take = record(fader, { normalize: true, frameRate: 24 });
const recording = take.stop();          // { $schema: 'dhaakon-motion/gesture/2', coordinates: 'normalized', samples, … }
await replay(recording, fader);
const automation = gestureToTrack(recording, { frameRate: 24, axis: 'y', simplify: 2 });
show.add(automation, 'PERFORMER-IN');
```

A recording says which space its coordinates are in: `'normalized'` (fractions of the recorded element, so it fits an element of another size) or `'client'` (viewport pixels). Version 1 recordings, which did not say, are still read.

## React

<!-- check-samples: declare
declare function CourseCard(): React.JSX.Element;
import type React from 'react';
-->
```tsx
import { MotionConfig, motion } from '@dhaakon/motion/react';

<MotionConfig transition={{ duration: 360, easing: 'dhaakon' }}>
  <motion.article
    initial={{ y: 24, opacity: 0 }}
    animate={{ y: 0, opacity: 1 }}
  >
    <CourseCard />
  </motion.article>
</MotionConfig>;
```

The React entry is a client module (`'use client'`). A server component can render what it exports by name, such as `Reveal`, `MotionConfig` or `Transport`; `motion.div` and `cssMotion.div` are properties of an export, which React does not let a server file reach into, so those and the hooks go in a client file of your own. It exports:

- `motion.*`: DOM animation without rerendering the React tree every frame, typed for every element React knows. `initial` is rendered into the markup, so a server-rendered page starts in its first state.
- `Reveal` / `whileInView`: animate when an element crosses a configurable viewport threshold
- `useInView`: IntersectionObserver state for custom reveal compositions
- `Motion`: render-prop animation for SVG, canvas, and component props
- `useTween`: animated state plus controls
- `useMotionValue` / `useMotionValueState`: external observable values
- `useTimeline`: lifecycle-safe timeline composition (imperative; prefer `<Sequence>` below for declarative composition)
- `MotionConfig` / `useReducedMotion`: shared transitions and accessible motion policy
- `cssMotion` / `CssMotionConfig`: browser-owned CSS transitions (see [CSS-first interfaces](#css-first-interfaces))

React 18 or later is an optional peer dependency. Importing the core never loads React.

`useTween` and `useTimeline` return values, not refs. The first gives `{ value, motionValue, controls }`, where `controls` is a stable object; the second gives the `Timeline`, or `null` until its effect has run:

<!-- check-samples: declare
declare const row: HTMLElement;
-->
```tsx
import { Timeline, Tween } from '@dhaakon/motion';
import { useTimeline, useTween } from '@dhaakon/motion/react';

function Meter() {
  const { value, controls } = useTween(0, 100, { duration: 900 });
  const intro = useTimeline(
    () => new Timeline().add(new Tween({ from: 0, to: 1, onUpdate: (opacity) => { row.style.opacity = String(opacity); } })).play(),
    [],
  );
  return (
    <button onClick={() => { controls.seek(0); controls.play(); intro?.seek(0); }}>
      {Math.round(value)}%
    </button>
  );
}
```

<!-- check-samples: declare
import { Reveal } from '@dhaakon/motion/react';
declare function CourseModule(): React.JSX.Element;
import type React from 'react';
-->
```tsx
<Reveal as="section" from={{ y: 36, opacity: 0 }} amount={0.2} once>
  <CourseModule />
</Reveal>;
```

Reveal observers disconnect after the first entrance by default. Use `once={false}` when a composition should respond each time it crosses the viewport.

`MotionConfig` sets the reduced-motion policy for everything beneath it: `reducedMotion="user"` (the default) follows the system preference, `"always"` and `"never"` force it. Under reduced motion `motion.*`, `Reveal`, `useTween` and `cssMotion` set their final state at once instead of animating.

### Declarative transport composition

<!-- check-samples: declare
import type { Keyframe, MotionValue } from '@dhaakon/motion';
declare const cameraSignal: MotionValue<number>, titleOpacity: MotionValue<number>;
declare const cameraKeyframes: Keyframe<number>[];
declare const dmx: { send(payload: unknown): void };
declare function tallyOn(): void;
declare function tallyOff(): void;
-->
```tsx
import { Transport, Sequence, Track, Tween, Marker, Cue, Region } from '@dhaakon/motion/react';

<Transport frameRate={24} loop autoplay>
  <Marker name="verse" at="00:00:02:00" />
  <Track target={cameraSignal} keyframes={cameraKeyframes} easing="dhaakon" />
  <Sequence name="intro" at="verse" repeat={1} direction="alternate">
    <Tween target={titleOpacity} from={0} to={1} duration="12f" />
  </Sequence>
  <Cue name="blackout" at="verse+=12f" onFire={(e) => dmx.send(e.payload)} payload={{ channel: 1 }} />
  <Region name="chorus" from="6s" to="8s" onEnter={tallyOn} onExit={tallyOff} />
</Transport>;
```

`<Transport>` owns (or, given a `transport` prop, adopts) a `Transport` and provides it via context. `<Track>`, `<Tween>`, `<Marker>`, `<Cue>` and `<Region>` register into the nearest `<Sequence>`, or into the root. Registrations replay in JSX order, so anything after a `<Marker>` can be placed at it by name, as `intro` and `blackout` are above. A prop change coalesces into one rebuild that leaves the playhead where it was, and a rebuild that fails reaches the nearest error boundary.

`autoplay` starts playback on mount and `paused` controls it; `rate`, `loop` and a `<Sequence>`'s `repeat`, `repeatDelay`, `direction` and `fill` follow their props. `frameRate`, `snap`, `clock` and `scheduler` are read once, when the transport is created.

`respectReducedMotion` (default `true`) applies the `MotionConfig` policy to playback: when motion is reduced, a transport that would have played is parked at its end instead, so the composition shows its final state. Pass `false` for content whose timing is essential.

`useTransport()`, `useTransportState()`, `usePlayhead({ fps })`, `usePlayheadValue()` (a `MotionValue`, with no React render per tick) and `useCue(at, handler)` read and hook into the transport from anywhere beneath the provider.

There is no `<AudioClip>` component, which keeps the React entry free of Web Audio. Add a clip to the transport by hand; items, cues and markers added this way survive every declarative rebuild:

```tsx
import { useEffect } from 'react';
import type { AudioClip } from '@dhaakon/motion/audio';
import { useTransport } from '@dhaakon/motion/react';

function Soundtrack({ clip }: { clip: AudioClip }) {
  const transport = useTransport();
  useEffect(() => {
    transport.add(clip, '1s');
    return () => { transport.root.remove(clip); };
  }, [transport, clip]);
  return null;
}
```

## Custom renderers and Three.js

For one isolated hover, CSS is usually enough. Use a motion engine when several systems must share timing and controls: a scene graph, camera, shader, DOM overlay, audio envelope, or any other render target that must pause, seek, reverse, repeat, and test as one composition.

`MotionValue` is the renderer boundary. Subscribe once and write the current value into any external API; React only owns setup and teardown.

<!-- check-samples: declare
import type * as THREE from 'three';
declare const camera: THREE.PerspectiveCamera, rig: THREE.Object3D;
declare const renderer: THREE.WebGLRenderer, scene: THREE.Scene, keyLight: THREE.PointLight;
declare const shader: { uniforms: { uEnergy: { value: number } } };
type Vec3 = [number, number, number];
declare const finaleState: { camera: Vec3; rotation: Vec3; energy: number; light: string };
-->
```tsx
import { useEffect } from 'react';
import { MotionValue, Timeline, Tween } from '@dhaakon/motion';

useEffect(() => {
  const frame = new MotionValue({
    camera: [0, 1, 9] as Vec3,
    rotation: [0, 0, 0] as Vec3,
    energy: 0.2,
    light: '#ff5a1f',
  });

  const unsubscribe = frame.subscribe(() => {
    const value = frame.get();
    camera.position.fromArray(value.camera);
    rig.rotation.fromArray(value.rotation);
    shader.uniforms.uEnergy.value = value.energy;
    keyLight.color.setStyle(value.light);
  });

  const show = new Timeline({
    onUpdate: () => renderer.render(scene, camera),
  }).add(new Tween({
    from: frame.get(),
    to: finaleState,
    duration: 9200,
    onUpdate: (value) => frame.set(value),
  })).play();

  return () => { show.stop(); unsubscribe(); renderer.dispose(); };
}, []);
```

The live documentation contains the complete Three.js example, including procedural shaders, lighting, particles, camera animation, telemetry, and transport controls.

## Entry points

| Import | Contents |
| --- | --- |
| `@dhaakon/motion` | `Tween`, `Timeline`, `Transport`, `Track`, `MotionValue`, easing, timecode and frame-rate utilities, springs and inertia, cue sheets, scene states, offline rendering, `drawOutput`/`signalOutput`, DOM style helpers |
| `@dhaakon/motion/react` | `motion.*`, `Motion`, `Reveal`, `cssMotion`, hooks, `<Transport>`/`<Sequence>`/`<Track>`/`<Tween>`/`<Marker>`/`<Cue>`/`<Region>` (peer: `react`) |
| `@dhaakon/motion/css` | `createCssAnimator`, `createCssMotionTokens`, `defaultCssMotionTokens`: browser-owned CSS transitions without a framework |
| `@dhaakon/motion/gesture` | `drag`, `scrub`, `transformGesture`, `press`, `hover`, recognizers and the gesture arena, `VelocityEstimator`, `record`/`replay`/`gestureToTrack` |
| `@dhaakon/motion/three` | `threeOutput`, `objectTrack`, `uniformTrack`, `cameraTrack`, `frameCapture` (peer: `three`, for types only) |
| `@dhaakon/motion/audio` | `audioClock`, `AudioClip`, `audioOutput`, `paramTrack`, `renderAudio` (Web Audio, no npm dependency) |
| `@dhaakon/motion/midi` | `midi.*` byte builders, `midiOutput`, `noteCue` (Web MIDI, no npm dependency) |
| `@dhaakon/motion/testing` | `ManualDriver`, `createTestScheduler`, `installFrameDriver`, `expectSample`, `snapshotTimeline`, `sample`, `stepFrames`, `runUntil`, pointer streams, audio and MIDI fakes |
| `@dhaakon/motion/devtools` | `mountInspector`: a plain-DOM transport bar and timeline lanes overlay |
| `@dhaakon/motion/compiled` | Experimental: compile numeric tracks and evaluate them in JavaScript or Rust/Wasm |
| `@dhaakon/motion/wasm` | The Wasm kernel's loader and binary, used by the compiled entry; rarely imported directly |
| `@dhaakon/motion/schemas/*` | `cue-sheet-2.schema.json`, the JSON Schema for cue sheets |

The [API reference](https://motion.dhaakon.com/api) lists every export of every entry point with its signature. It is generated from the source.

## Development

Start with the [architecture map](https://github.com/dhaakon/dhaakon-motion/blob/main/docs/ARCHITECTURE.md).

```sh
npm run check           # the release gate: types, lint, formatting, Wasm provenance, vitest,
                        # build (rewrites dist/), built-output tests, and the tarball check
npm test                # vitest only
npm run lint            # ESLint over src/
npm run format          # Prettier over src/ and the docs sources
npm run check:package   # packs the tarball; checks its contents and that every entry resolves,
                        # with types, from an ES module and a CommonJS TypeScript project
npm run docs:dev        # http://localhost:5175
npm run docs:build
npm run docs:samples    # type-checks the TypeScript samples in this file and the guides against src/
npm run docs:check      # build + first-load and per-route budgets
npm run docs:smoke      # real Chrome: deep links, navigation, console and network errors, cleanup,
                        # and axe's WCAG 2.2 A and AA rules on every page
npm run docs:render-cue # 576 exact SVG frames → 1080p H.264 (Chrome + GStreamer)
npm run docs:verify-cue # decoded-frame image comparisons + live controls
npm run check:all       # check + every docs and browser check + the packed-engine test (Chrome required)
```

`npm run check` is what `prepublishOnly` runs. It includes `verify:wasm`, which proves the committed Wasm binary was built from the committed Rust source, and the unit tests run the real kernel. The Rust unit tests and the cross-runtime conformance suite are `npm run test:rust` and `npm run test:wasm`; they need the Rust toolchain. `.github/workflows/ci.yml` runs all of it.

The documentation site imports the package source directly and uses `@dhaakon/ui`. `docs:dev` listens on loopback only; set `DOCS_DEV_HOST=0.0.0.0` (and `DOCS_DEV_ALLOWED_HOSTS` for the hostnames it should answer to) to reach it from another machine.

Requirements: **Node 24** for development; Chrome for the smoke and verification scripts (`CHROME_PATH` overrides its location); Rust (`npm run rust:setup`) only for the experimental Wasm engine; GStreamer only for `docs:render-cue`.

The docs routes are registered in `docs/src/routes.ts`; legacy section bookmarks redirect.
The site uses path-based routing, so a static host must serve `index.html` for unknown
paths (SPA fallback). `Dockerfile.docs` builds it and serves it with nginx, compressed and
with cache headers that suit fingerprinted assets; `docs/dist/` can be uploaded to any
static host configured the same way. `DOCS_URL=https://… npm run docs:smoke` checks a
deployment, including those headers.

The SVG director’s cut is a 24-second, five-act composition with 23 inspectable
targets, solo/mute controls, and a side-by-side 1080p offline master. The
[render guide](https://github.com/dhaakon/dhaakon-motion/blob/main/docs/CUE-SHEET.md) documents its shared SVG adapter, deterministic
geometry, reproducible export, and decoded-frame verification limits.

## Project structure

```
src/            the engine — core, timeline, transport, outputs, react, css, gesture, testing, devtools
schemas/        the JSON Schema for cue sheets
crates/         Rust workspace for the experimental compiled engine (motion-core, motion-ir, motion-wasm)
wasm/           generated Wasm artifacts used by the /compiled entry
docs/           the documentation site (Vite + React + @dhaakon/ui) and design notes
skills/         the version-controlled $dhaakon-ui-motion coding-agent skill
tests/          vitest suites and packaged-output (dist) compatibility tests
scripts/        Wasm build, benchmarks and profiling
```

## Experimental Rust / WebAssembly engine

`@dhaakon/motion/compiled` adds an opt-in compiled Track evaluator beside the
TypeScript and React APIs. A group of tracks, described as plain data, compiles to an
immutable plan; a player evaluates the plan as one timeline item, in JavaScript or, given a
runtime, in the Rust kernel.

<!-- check-samples: declare
declare function draw(x: number): void;
-->
```ts
import { Timeline } from '@dhaakon/motion';
import { compileTracks, createCompiledPlayer, loadWasmRuntime } from '@dhaakon/motion/compiled';

const plan = compileTracks([
  { id: 'x', frameRate: 24, easing: 'linear', keyframes: [{ at: 0, value: 0 }, { at: '24f', value: 100 }] },
]);
const runtime = await loadWasmRuntime();   // the only call that fetches or instantiates Wasm
const player = createCompiledPlayer(plan, {
  runtime,
  targets: { x: (value) => draw(value as number) },
});
console.log(player.engine);                // 'wasm'; 'js' without a runtime; 'host' if the plan is not portable

new Timeline().add(player, 0).play();
```

Dispose the player and the runtime with their owner. `player.diagnostics` says why a group
is not on a faster engine. Read [the compiled engine guide](https://github.com/dhaakon/dhaakon-motion/blob/main/docs/COMPILED-ENGINE.md)
before using it. Wasm is not downloaded or selected by ordinary imports, and it does not
render: a GPU renderer and a native video exporter are not part of this package.

## License

[MIT](LICENSE). Three.js, React and other optional peers retain their own licenses.
