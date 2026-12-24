# Dhaakon Motion system reference

Read this reference whenever a request includes movement, gestures, choreography,
Canvas/Three work or offline output. It describes `@dhaakon/motion` 1.x. Confirm exports
against the installed version: the generated reference at `motion.dhaakon.com/api` lists
every export with its signature, and `dist/*.d.ts` in the consumer's `node_modules` is
what that consumer actually has.

## Execution paths

| Need | Author with | Owner |
| --- | --- | --- |
| Ordinary UI enter/exit/feedback | `cssMotion`, CSS variants, UI motion tokens | Web Animations or immediate final CSS |
| Reactive DOM values and gestures | React `motion`, hooks, gesture entry | JavaScript scheduler/input lifecycle |
| Coordinated multi-output show | `Tween`/`Track` → `Timeline` → `Transport` | one explicit clock authority |
| Exact-frame export | fresh nonplaying timeline/transport + offline helpers | caller-selected frame index |
| Dense portable numeric groups | `/compiled`, optional explicit Wasm runtime | JS reference or Rust/Wasm evaluator |
| Canvas/Three rendering | transport output adapters | application renderer; never Wasm by implication |

## The 1.0 vocabulary

Write these, not their 0.x spellings. A removed option throws an error naming its
replacement; the full table is in the package's `CHANGELOG.md`.

| Write | Not |
| --- | --- |
| `direction: 'alternate'` | `yoyo: true` |
| `easing`, `onStart`, `onComplete` | `ease`, `onBegin`, `onEnd` |
| `timeline.add(item)`, `play()`, `sampleAt(ms)` | `addTween`, `start()`, `render(ms)` |
| `tween.frameAt(rate)` | `getCurrentFrame()` |
| named imports | a default import |
| `new MotionValue(0)`, `useMotionValue(0)` | `new MotionValue<number>(0)` |
| `useTween(...).controls.play()` | `controls.current?.play()` |
| `const timeline = useTimeline(...)` (a `Timeline`, or `null` before its effect) | a ref |
| `useGesture(ref, () => [recognizers], deps)` | an inline array of new recognizers |
| `repeat: 'infinite'` in sheet JSON | `repeat: Infinity` through `JSON.stringify` |

Facts that change what correct code looks like:

- The default easing is `dhaakon`, not `linear`. Say `easing: 'linear'` when a test
  expects the midpoint at half time.
- Timing values are validated. `NaN`, a negative time, or a fractional `repeat` throws.
- A spring runs as long over 0..1 as over 0..100. Give it a `duration` where it has to fit
  a slot; it then lasts exactly that long.
- Inside a longer string units are text: write `'0px 0px 0px #000'`, not `'0 0 0 #000'`, to
  animate to `'0px 8px 24px #0003'`.
- `finished` settles when a run ends for any reason. Read `.state` afterwards
  (`'finished'`, `'cancelled'`, or `'idle'` after `stop()`) before acting on it.
- A timeline writes an item while the playhead is inside it and once as the playhead
  leaves it, not on every frame. Do not rely on a finished tween re-asserting its value:
  if something else writes the same target later, that write stands. `fill` (`'both'`,
  `'forwards'`, `'backwards'`, `'none'`) controls the out-of-range writes.
- On a timeline an item's `onStart` and `onComplete` are called as the playhead passes its
  start and end going forwards, once per lap. `seek(time, { cues: 'skip' })` leaves them
  out along with the cues.
- Do not use a tween's `onUpdate` as a per-frame draw call. Draw from a transport output
  (`drawOutput`, `threeOutput`) or a root timeline's `onUpdate`.
- The shared scheduler smooths lag: when more than 500 ms separate two frames, as after a
  hidden tab, it continues as if 33 ms had passed. A scheduler you construct, and a
  transport on its own `clock`, do not.

## CSS-native UI path

<!-- check-samples: declare
declare const open: boolean;
-->
```tsx
import { tokens } from '@dhaakon/ui';
import { createCssMotionTokens } from '@dhaakon/motion/css';
import { CssMotionConfig, cssMotion, MotionConfig } from '@dhaakon/motion/react';

const uiMotion = createCssMotionTokens(tokens.motion);
const variants = {
  closed: { opacity: 0, transform: 'translateY(8px)' },
  open: { opacity: 1, transform: 'translateY(0px)' },
};

<MotionConfig reducedMotion="user">
  <CssMotionConfig tokens={uiMotion}>
    <cssMotion.div
      initial={false}
      animate={open ? 'open' : 'closed'}
      variants={variants}
      transition={open ? 'surface.enter' : 'surface.exit'}
    />
  </CssMotionConfig>
</MotionConfig>;
```

`initial={false}` renders the target without entry motion. An explicit initial target or
variant enables entry. Named variants are complete targets. The token adapter maps slow
to `surface.enter`, fast to `surface.exit`, and normal to `feedback`. CSS durations and
delays are plain milliseconds; the frame and timecode literals belong to the engine.

For a ref-forwarding UI component, create its wrapper once at module scope:

```tsx
import { Card } from '@dhaakon/ui';
import { createCssMotionComponent } from '@dhaakon/motion/react';

const MotionCard = createCssMotionComponent(Card);
```

The root ref must resolve to a stable HTMLElement. The CSS animator owns its declared
properties exclusively, samples computed values once when interrupted, publishes final
authored CSS, cancels the native fill effect, and restores original inline declarations
on disposal. Unsupported or rejected Web Animations applies final CSS immediately.

This path does not provide automatic presence, intrinsic-height/layout measurement,
spring-to-WAAPI compilation, transport seeking or SVG wrappers.

## React `motion` and hooks

- `motion.div`, `motion.button`, `motion.path` and so on exist for every element React
  knows. `initial` is rendered into the markup, so server-rendered pages start in their
  first state. The entry is a client module (`'use client'`): a server component can
  render what it exports by name (`Reveal`, `MotionConfig`, `Transport`), but `motion.*`,
  `cssMotion.*` and the hooks need a client file.
- `whileHover`, `whileFocus`, `whileTap` and `whileDrag` change only the properties they
  name, and let them go back when they end. Where two name the same one, drag wins over
  tap, tap over focus and focus over hover.
- `onDrag`, `onDragStart` and `onDragEnd` on a `motion` element are the gesture
  callbacks; they receive a `GestureEvent`, not an HTML drag event.
- `useTween(from, to, options)` returns `{ value, motionValue, controls }`. `controls` is
  stable and safe to call at any time. Callbacks and an easing function may be written
  inline: their identity does not restart the tween.
- `useDrag(ref, target, options)` returns `{ start, cancel, isDragging }`.
- `useTimeline(factory, deps)` returns the timeline, or `null` until its effect has run.

## Time and ownership

All engine time is milliseconds. Authoring may use seconds, frames or SMPTE timecode,
but frame-authored positions need an explicit or inherited `frameRate`: set it on the
timeline or transport before adding frame-based positions.

Ranges are half-open everywhere: a loop region is `[in, out)`, and an offline render is
`[from, to)`. One second at 24 fps is 24 frames, 0 to 23. Pass `includeEnd: true` only
when a still of the end state is wanted.

One transport owns playback state, rate, looping and ordered output delivery. Values are
written before outputs draw. Do not let nested timelines create independent clocks:
playing a nested timeline throws. Offline work should use a fresh, nonplaying source so
a wall clock cannot race capture.

In React, `<Transport>` owns the transport and `<Sequence>`, `<Track>`, `<Tween>`,
`<Marker>`, `<Cue>` and `<Region>` register in JSX order: a `<Marker>` can be referred to
by name by anything after it. Items added by hand with `useTransport().add(...)` survive
declarative rebuilds; remove them in the effect's cleanup.

## Cue sheets

Sheets are `$schema: 'dhaakon-motion/cue-sheet/2'`. Validate before loading untrusted
JSON and narrow on `ok`: `validateSheet` returns `{ ok: true, sheet }` or
`{ ok: false, errors }`. Unknown keys are errors. Version 1 sheets still load and are
upgraded. `saveSheet(timeline)` returns what was authored; `{ source: 'runtime' }`
serializes the live graph with times in milliseconds. A JSON Schema ships at
`@dhaakon/motion/schemas/cue-sheet-2.schema.json`.

## Gestures

- The arena sets `touch-action` from what its recognizers need (`manipulation` for taps,
  `pan-y`/`pan-x` for a single-axis pan, `none` for pinch, rotate and free pans) and
  restores the element's own value on dispose. Do not set it by hand unless the default
  is wrong for the layout; an explicit `touchAction` option wins.
- Leave clicks alone. Buttons and links inside a draggable work, the click that ends a
  drag does not follow a link or submit a form, and `onTap` hears Enter, Space and
  assistive technology too (`pointers: 0`).
- Apply the values of `transformGesture` as `translate(x, y) rotate(r) scale(s)`, to the
  element itself or to content that starts at its top left corner and has
  `transform-origin: 0 0`. It leaves one finger alone: for a map, add a `drag` of the same
  `x` and `y` on the same element, which lets go when the second finger lands.
- A pointer moves one thing at a time. Of nested draggables the innermost gets it; set
  `propagate` on that one to let what is around it move along. Do not stop events by hand.
- Keyboard control is opt-in: `keyboard: true` with `ariaLabel` (React: `dragKeyboard`
  and `aria-label`). It adds arrow keys, Home, End and Escape, and gives the element the
  `slider` role only when it has no role already. It never takes Space or Enter.
- Reduced motion drops momentum, settling springs and rubberbanding. The React props pass
  the `MotionConfig` setting; vanilla bindings read the media query unless given
  `reducedMotion`.
- A pan beats a swipe in the same arena. Give a swipe its own arena to have both.
- `decay()` and `InertiaItem` are scalar. Give each axis its own `MotionValue`.
- Recordings are `dhaakon-motion/gesture/2` and state their `coordinates`.

## Audio and MIDI

Add `AudioClip`s to the timeline and attach `audioOutput(context)`; it schedules each
clip ahead of time and follows clips added later. Audio never plays in reverse. A clip
inside a repeating *timeline* sounds on the first lap only: loop with the transport.
`midiOutput(port)` releases every sounding note on pause, stop, seek, loop wrap and
detach; do not add your own all-notes-off.

## Compiled Rust/Wasm boundary

`compileTracks(inputs)` turns track descriptions (plain data, each with an `id`) into an
immutable plan, and `createCompiledPlayer(plan, { runtime, targets })` plays it as one
timeline item. Without a `runtime` it evaluates in compiled JavaScript; with one from
`loadWasmRuntime()`, in the Rust kernel. `player.engine` says which actually ran
(`'wasm'`, `'js'`, or `'host'` for a plan that is not portable) and `player.diagnostics`
says why. Dispose the player and the runtime with their owner.

Keep callbacks, mutable live graphs and unsupported values on the existing path. Wasm
does not render DOM, SVG, Canvas or Three.js; output adapters still own that work.
`loadWasmRuntime()` is the only call that fetches or instantiates Wasm: do not call it
on a path the user did not ask for, silently switch engines, or claim superiority without
measured workload evidence and conformance tests.

## Verifying in the motion repository

Run the focused tests and `npm run check:all`. After compiled or package work, also run
`npm run test:wasm` and `npm run test:packed-engine`. `node docs/scripts/check-samples.mjs`
type-checks the README's samples against the source; run it after changing a public
signature or a sample.
