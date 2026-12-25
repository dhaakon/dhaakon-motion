# Changelog

## 1.0.0

A correctness and contract release. An audit of 0.8.0 reproduced more than forty behavioural
defects; this release fixes them, removes the duplicate ways of saying the same thing, and makes
the remaining API say what it does. **There are breaking changes**; the migration notes below
cover every one.

### Migration

| 0.8 | 1.0 |
| --- | --- |
| `yoyo: true` on a tween, timeline, `<Sequence>` or transition | `direction: 'alternate'` |
| `ease`, `onBegin`, `onEnd` tween options | `easing`, `onStart`, `onComplete` |
| `tween.getCurrentFrame(fps)` | `tween.frameAt(fps)` |
| `timeline.addTween(t)`, `addTweens([...])`, `start()`, `render(ms)` | `add(t)`, one `add` per item, `play()`, `sampleAt(ms)` |
| `import motion from '@dhaakon/motion'` (default export) | named imports |
| `renderFrames`/`frames` over `[from, to]`, inclusive | `[from, to)`: pass `includeEnd: true` for the old count |
| `$schema: 'dhaakon-motion/cue-sheet/1'` | `.../cue-sheet/2`; version 1 still loads and is upgraded (`migrateSheet`) |
| `repeat: Infinity` in a sheet that goes through JSON | `repeat: 'infinite'` |
| `useTimeline()` returns a ref | returns the `Timeline`, or `null` before its effect has run |
| `useTween().controls.current?.play()` | `useTween().controls.play()` |
| `useDrag()` returns a ref to controls | returns `{ start, cancel, isDragging }` |
| `useGesture(ref, [recognizers])` rebinding on kind change | `useGesture(ref, () => [recognizers], deps)`, or a memoized array |
| `new MotionValue<number>(0)` to avoid `MotionValue<0>` | `new MotionValue(0)` |
| `await tween.finished` never returning after `stop()` | resolves; read `tween.state` to see why the run ended |
| `<Sequence snap>` | removed: it never did anything on a nested timeline |
| draggables keyboard-operable by default | `keyboard: true` / `dragKeyboard` |
| a gesture recording with `$schema: '.../gesture/1'` | still replays; `record()` writes `.../gesture/2` |
| `react-dom` peer dependency | removed: nothing imported it |

Plain JavaScript callers that still pass a removed option to a tween, a timeline, `<Sequence>` or a
React transition get an error naming the replacement, rather than an option that is silently ignored.

### Timing and looping

- **Loop boundaries are frame-exact.** A looping tween, track or timeline sampled at a frame-aligned
  time `k × N` of an `N`-frame loop returned its end value instead of its start value at roughly one
  boundary in ten at 24, 30, 60 and 29.97 fps, which showed as a one-frame flash of the last frame
  on a snapped transport. Laps are now folded with one rule (`lapIndex` in `cycle`), shared by the
  JavaScript engine, the compiled evaluator and the Rust kernel.
- `new Transport({ loop: true })` created before any content was added stayed at time 0 for ever.
  `loop: true` now follows the duration as it is when each lap ends. `transport.loop` reports the
  active region.
- A cue placed exactly on a lap start (time 0 of a repeating timeline, or the start of a transport
  loop region) fired on the first lap only; it now fires on every lap, as a cue at the end always
  did.
- `seek()` after a transport finished, followed by `play()`, restarted from 0. A finished transport
  that is moved becomes `'paused'` and plays on from where it was put. Playing from the very end
  starts over, also when the playhead was sought or paused there, which used to finish on the spot.
  At a negative rate the end is time 0: a new transport at rate -1 plays from its last instant.
- A transport that was played from before its loop region stood on the region's first frame until it
  would have got there. The run-up is played, and then the region loops.
- Offline ranges are half-open, like loop regions: a one-second timeline at 24 fps is 24 frames.
- Drop-frame timecode past 24 hours printed `24:00:00;00` up to `24:01:26;13` and then jumped back.
  Both drop-frame and non-drop timecode now wrap at 24 hours; `parseTimecode` rejects hours above
  23.
- `frameRate({ num: 23.976 })` silently became 24 fps. A fractional term now resolves like the
  decimal it is, and `23.98`, `47.952` and `119.88` resolve to their exact 1000/1001 ratios.
- Timecode above 100 fps could be written but not read: `00:00:00:110` at 120 fps was an unknown
  time value.

### Timelines

- **Items are no longer sampled on every frame regardless of where the playhead is.** An item is
  sampled while the playhead is inside it, and once as the playhead leaves it (its start state when
  leaving backwards, its end state when leaving forwards). Two tweens in sequence on one target now
  hand over instead of the later one overwriting the earlier on every frame, and a timeline of a
  hundred tweens writes one of them per frame, not a hundred. A new `fill` option (`'both'` by
  default, or `'forwards'`, `'backwards'`, `'none'`) on tweens, tracks, springs, inertia items,
  timelines and sheet items chooses which of the two out-of-range writes happen.
- A nested timeline's `onComplete` fired on every frame after its end; it fires once per arrival at
  the end, on every lap and whatever its `fill`. `onUpdate` fires while the timeline is active and
  once as it is entered or left.
- `onStart` and `onComplete` of a tween, spring or glide were ignored on a timeline, and so were
  those of `<Tween>` inside `<Transport>`. Going forwards they are called as the playhead reaches
  the item's start and its end, once per lap. `seek(time, { cues: 'skip' })` leaves them out along
  with the cues, and a timeline's own `onComplete` too, which it used to call.
- A cue at a nested timeline's own time 0 fired when the *parent* started; it fires when the
  playhead reaches the nested timeline.
- A cue now fires whenever the playhead crosses it, and only then, in three more cases. A seek
  beyond the first lap skipped the cues, `onStart` and `onComplete` of the laps before it when it
  was the first thing the timeline did or came after `stop()`, and so did a jump into a later lap of
  a nested timeline. Going backwards over an `'alternate'` lap, by playing or by seeking, fired cues
  of a nested timeline that were not crossed and lost its `onComplete`. Editing a repeating timeline
  while it runs (a longer item, another `repeatDelay` or `direction`, `clear()` and new contents, or
  a `refresh()` that moves a nested timeline) fired cues the playhead never crossed, mostly
  backwards. An edit is not a movement: whatever it puts behind the playhead counts as crossed.
- Reading `timeline.state` or `timeline.finished` created a transport and made the timeline
  impossible to nest. `state` has no side effects, an unused private transport does not claim its
  timeline, and `transport.dispose()` releases the root so it can be nested or adopted again.
- `remove()` re-resolves the items placed relative to the one removed (previously they moved only
  at the next frame-rate change). `refresh()` does the same on demand, for a child whose duration
  changed after it was added.
- A numeric string position (`'500'`) is milliseconds, as it is for durations, instead of an
  unknown label.
- `timeline.revision` increases whenever a timeline, or one nested in it, changes.
- `timeline.replaceOwned(owner, build)` rebuilds one owner's placements and keeps everyone else's.
- `timeline.configure()` changes playback options after construction, with validation.

### Tweens, tracks and values

- A tween constructed with a `to` option lost its `to()` method, because every option key was
  copied onto the instance. Options are now a whitelist.
- Durations, delays, repeats, rates and loop regions are validated: `NaN`, negative times, and
  negative or fractional repeats throw a `RangeError` instead of producing `NaN` values or negative
  durations. A position on a timeline has to be finite, and one before the start is the start.
  Unknown `direction` and `fill` values are errors. `cubicBezier` rejects x values outside 0..1, as
  CSS does, and `steps` a count that is not a positive whole number.
- `finished` settles when a run is stopped or cancelled as well as when it completes, on tweens,
  transports, springs and inertia items. Cancelling, pausing or nesting an item before its
  `autoplay` microtask keeps it from starting.
- A tween can be controlled from its own callbacks. `pause()` in `onStart` was ignored, and so was
  `play()` in `onComplete`, which now starts another run; a timeline's `onComplete` can do the same.
- A tween of zero duration with a `delay` showed its end value during the delay.
- **A spring over a small range stopped before it could spring.** It came to rest within 0.01 of its
  target, however short the way, so `{ stiffness: 300, damping: 10 }` took 1,058 ms from 0 to 100
  but 111 ms, without any overshoot, from 0 to 1. The distance and speed at which a spring rests are
  now in proportion to the way it goes, unless `restDelta` or `restSpeed` is given, so opacity and
  scale springs run longer than in 0.8 and overshoot like any other. A spring with a `duration`
  lasts exactly that long.
- A glide without bounds jumped the last few pixels (3 at 1 px/ms). It comes to rest where it was
  heading, which takes longer: 2,074 ms instead of 1,424.
- `MotionValue.velocity` kept its last reading for ever, and `useVelocity` with it. It is 0 once the
  value has gone 50 ms without a write.
- `Track` gains `delay`, `fill` and a `value` property. `Tween.toTrack()` was wrong for a tween with
  both a delay and repeats (the delay was replayed on every lap).
- `spring()` easing treated every overdamped spring as critically damped; damping above critical
  now slows the approach as it should.
- `interpolate` tweens a bare number against a length (`'100px'` to `200`), a unitless zero against
  any unit, strings that differ only in their numbers and colours (`'10px 20px'`, transform lists,
  shadows), and `hsl()` colours. A string ends as it was written, and arrays of different lengths
  end on the longer one.
- `writeStyle` appended `px` to custom properties and to unitless properties (`--progress: 0.5px`,
  `order: 2px`, `flex: 1px`, `fill-opacity: 0.5px`). It now knows the unitless properties and never
  suffixes a custom property. `readStyle` recovers transform keys from the element's inline
  transform. `styleFor()` returns the same declarations as a style object.
- `writeStyle` applied transform keys in the order an object happened to list them, and a second
  write dropped the first one's: `{ x }` and then `{ scale }` left only the scale. The order is
  always translate, rotate, skew, scale, and writes to one element add up, on top of a transform the
  page itself has set inline.
- `new MotionValue(0)` is a `MotionValue<number>`; `animate(0, 100)` and `useTween(0, 100)`
  likewise.
- `MotionValue.decay()` and `InertiaItem` are scalar: a vector value used to be accepted and then
  silently never moved; it is now a type error and a runtime `TypeError`.

### Scheduling

- **Lag smoothing.** After a hidden tab or a long task, one tick used to advance by the whole gap:
  a 100 ms loop fired 6,000 cue callbacks in a single tick after ten minutes away. The shared
  scheduler now continues as if 33 ms had passed whenever more than 500 ms separate two frames
  (`scheduler.lagSmoothing(threshold, frame)`; `0` turns it off). A scheduler you construct has it
  off, and a transport on its own `clock` follows that clock.
- A throwing `transport.subscribe()` listener stopped the transport from ever finishing, and an item
  that threw in `onUpdate` stopped everything after it. Both are isolated like outputs: the error
  goes to `transport.onError` and the tick carries on. An offline render stops at the error.
- `Transport.chase()` no longer announces a rate change for each convergence nudge. When the clock
  it follows runs past the end, the transport rests there; it used to start over on every call and
  fire all of its cues again.
- A cue handler that seeks back over its own cue is no longer called again for it, backwards.

### Cue sheets

- Schema version 2 (`$schema: 'dhaakon-motion/cue-sheet/2'`), with a JSON Schema published at
  `@dhaakon/motion/schemas/cue-sheet-2.schema.json`.
- `repeat: 'infinite'` survives JSON; `repeat: Infinity` became `null` and failed to load.
- `fill` on every item, and `direction` on tweens, tracks and timelines. A tween's `direction` used
  to validate and then be ignored, and a runtime save dropped every direction except `alternate`.
- Unknown keys are errors with a path, inside a `frameRate` object and the options of a spring
  easing too. Nothing but an item's named fields reaches its constructor: a spring item carrying
  `"autoplay": true` used to start playing by itself, outside the transport.
- An inertia item's `bounce` is `false` or a spring description, matching the engine.
- The root `duration` key, which validated and did nothing, is gone.
- `sceneSheet` played the tracks of a scene one after another, and slid through every `hold` instead
  of holding. The tracks run together, and every state is held, the last one too.

### React

- `"use client"` on the entry, so a server component can render what it exports by name (`Reveal`,
  `MotionConfig`, `Transport`). `motion.div` and `cssMotion.div` are properties of an export, which
  React does not let a server file reach into: use them, and the hooks, in a client file.
- `initial` is rendered into the element's markup: a server-rendered page starts in its first state
  instead of flashing its final one.
- **`whileHover`, `whileTap`, `whileFocus` and `whileDrag` undid what was underneath.** Each of them
  wrote every property any of them knew, as it had been when the element mounted: hovering a
  revealed card hid it again, and hovering a card that `animate` had moved to `x: 200` sent it back
  to 0. A state now touches only its own properties. Where two set the same one, drag wins over tap,
  tap over focus and focus over hover, and a property that no state holds goes back to where the
  rest of the component has it. `whileFocus` also sees an element that has the focus already when it
  mounts.
- A draggable that `animate`, or a transform of the page, had put somewhere jumped to its layout
  position as soon as it was dragged. It starts from where it is.
- `dragMomentum={{ ... }}` written inline ended the drag in progress on every render. The drag
  options are read as they are at the time, without binding again.
- Retargeting a transform (`animate={{ x: 100 }}` then `{{ x: 200 }}`) restarted from 0. An element
  now continues from where it is, and a property that `animate` has and `initial` does not is
  animated too instead of jumping.
- An easing function written inline no longer restarts the animation on every render (`useTween`
  never advanced at all with one), and callbacks are always the latest render's.
- `<Tween at="marker">` beside `<Marker name="marker">` threw inside a microtask, outside any error
  boundary, and left the whole composition empty. Registrations replay in JSX order, a failed
  rebuild reaches the nearest error boundary, and a prop change no longer moves an item to the end
  of the order.
- Items, cues and markers added by hand (`useTransport().add(clip)`, `noteCue(...)`) survive a
  declarative rebuild.
- `<Transport rate>`, `loop` and `<Sequence repeat | repeatDelay | direction | fill | name>` follow
  their props. `onFinish` fires for every run. `outputs` are matched by identity, not by name.
- Reduced motion parks an autoplay transport at its end, as documented. It used to stay at the start
  when it was mounted by a click, and always when it looped.
- `useTransportState().duration` updates when children register.
- `<Track target>` and `<Tween target>` write to the current target.
- `useInView`, and so `Reveal`, could leave an element taller than about six viewports invisible
  for ever; such an element now counts once it fills the same share of the viewport.
- `motion.*` is typed for every element React knows, and the gesture props `onDrag`, `onDragStart`
  and `onDragEnd` replace the HTML drag events of the same names in the types.
- Under reduced motion `useTween` sets its target at once instead of running a zero-length tween
  for ever when `repeat` was infinite.

### Gestures

- **`touch-action` is no longer `none` by default.** An element with only a tap or long-press
  handler could not be scrolled or pinch-zoomed from on a touch screen. The arena now sets what its
  recognizers need: `manipulation` for tap, long-press and press, `pan-y`/`pan-x` for a single-axis
  pan, `none` for pinch, rotate and a free pan, and nothing at all for hover or wheel. Several
  bindings on one element share the style, and the element's own value returns when the last one
  is disposed, in any order.
- **Buttons and links inside an element with a gesture can be clicked.** Every binding captured the
  pointer on the press, so the click went to the element instead; a `whileHover` on a card was
  enough to disable the buttons in it. The pointer is now captured when a gesture has been
  recognized, and only for that gesture. `createPointerSession` used on its own still captures on
  the press, unless it is given `capture: false`.
- **Keyboard control of a draggable is opt-in** (`keyboard: true`, `dragKeyboard`). It used to be
  on by default, replaced the element's `role` with `slider`, set the deprecated `aria-grabbed`, and
  swallowed Space and Enter, so a draggable `<button>` could not be activated from the keyboard.
  When enabled it handles arrows, Home, End and Escape only, never replaces an existing role, and
  reads the bounds at each key press.
- Gestures on nested elements did not work in a real browser: every session captured the pointer, so
  an ancestor received the events meant for the pressed element. A pointer now moves one thing at a
  time. What claims it keeps it until it is let go of: for whatever is around that element, also
  across a shadow root, the pointer is gone unless `propagate` is set, while a gesture made there
  with another finger goes on.
- `transformGesture` takes part in this: pinching a picture does not move the strip around it, or a
  card on it. A `drag` of the same `x` and `y` on the same element lets go as soon as a second
  finger lands, so one finger can pan a map and two zoom it. Both used to write the values, and what
  was between the fingers ran away from them.
- The click that ends a drag still reaches `onClick`, but does not follow a link or submit a form.
- Dragging something by an image, a link or selected text started the browser's own drag and drop,
  which ended the gesture after a few pixels and threw the element towards the corner of the page.
  It no longer starts under a pan, a swipe or a pinch, except from something marked
  `draggable="true"`.
- A second finger on a dragged element made it jump to that finger, and lifting it ended the drag. A
  pan, press, tap or long press now follows one finger only.
- A drag of less than 10 px was a tap as well. Once something has claimed the pointer, a tap or long
  press on the same element or inside it is called off.
- `onTap` and `tapRecognizer` hear Enter and Space on a button, assistive technology and
  `element.click()`, with `pointers: 0`. They used to know the pointer only.
- `pinch` and `rotate`: `delta` was measured from one finger to the centre between both, so a pinch
  that stayed in place reported a jump on every move, and `velocity` mixed the two fingers. Both are
  now the centre's. `rotation` no longer jumps by a full turn, a pinch that starts again while one
  finger has stayed down begins with `began`, and `ended` and `cancelled` events carry `center`
  and the last `scale` or `rotation`.
- `transformGesture` did not always keep the point under the fingers or the cursor in place.
  Pinching the element it moves ran away from the fingers, the wheel drifted over content that moves
  inside a container, and a double click drifted on its way. The point now stays put in every case,
  for the element itself or for content with `transform-origin: 0 0` inside it, also when the app
  renders the values a moment later, as React state does. Content pinched past `scaleBounds` springs
  back; it used to stay there.
- Bounds given as an element were wrong after the first drag (a second drag of +50 from 300 landed
  on 100). They are measured relative to the current value. An item larger than the element, such as
  a long track in a short viewport, always sprang back to where it had been; it can be dragged from
  end to end.
- A drag with `snap` or `bounds` that was let go right behind a frame could shoot far past where it
  was to settle: at 1 px/ms towards a snap point at 300, it went on past 1,000 before it came back.
  The settling spring took its speed from the last two writes to the value, however little time lay
  between them. It now starts with the speed the gesture has measured, reduced past a bound by the
  rubber band, unless `snapTransition` gives a `velocity`. `MotionValue.velocity` itself is measured
  over at least 8 ms, so a burst of writes no longer reads as an enormous speed.
- A cancelled gesture reported `time: 0` and, once the page had been open for about 28 seconds, a
  `NaN` velocity. It carries the last real sample's time and a finite velocity.
- `controls.cancel()` calls off a drag in progress. After one had ended, it used to send the element
  back to where that drag began.
- `cancel()` in a drag's `onStart`, or in the `began` handler of a recognizer, had no effect: the
  gesture went on. Disposing of one there left the page unable to scroll by touch and the element's
  text impossible to select.
- `record()` lost the mouse when it left the element with the button down. It follows a press to its
  end, wherever that is.
- `scrub()` kept seeking the transport, and could resume it, after `dispose()`. Its fling is
  retained and cancelled.
- A swipe is decided at release and never claims the gesture, so a pan in the same arena wins on
  every pointer type (it used to depend on mouse versus touch). `SwipeOptions` honours `axis`.
- The wheel recognizer is passive unless `wheelRecognizer({ passive: false })`.
- Recordings are `$schema: 'dhaakon-motion/gesture/2'` with an explicit
  `coordinates: 'normalized' | 'client'`. Version 1 guessed per sample and mis-replayed samples
  outside the element; version 1 files are still read.
- `DragOptions.reducedMotion` and `ScrubOptions.reducedMotion` override the system setting; the
  React layer passes the `MotionConfig` one. A bounds function may return an element.
- Removed: `TransformGestureOptions.momentum` and `KeyboardOptions.reducedMotion`, which were
  never read.

### Audio and MIDI

- `renderAudio` exported from the middle of a clip started that clip from its beginning, and never
  ended a source at the clip's `duration` or at `to`. Each source now covers exactly the overlap of
  its clip with `[from, to)`.
- `audioOutput` read the clip list once, when attached, so a clip added later never played. It
  follows `timeline.revision`. One clip placed twice is two voices.
- `lookahead` was documented and not implemented, so every clip lost up to a frame of its attack.
  A clip due within `lookahead` ms is scheduled at the exact `AudioContext` time it is due, and
  playback is also scheduled at `play()`, not only on the first tick after it.
- `Transport.chase()` restarted every voice on every call. Convergence nudges now adjust the
  playback rate of running voices instead.
- `AudioClip` `offset`/`duration` and `renderAudio` `from`/`to` accept time literals (`'12f'`,
  `'1.5s'`, timecode).
- **MIDI notes no longer hang.** `midiOutput` tracks the notes that are on and releases them on
  pause, stop, finish, seek, detach and a transport loop wrap. Crossing a note-on backwards ends
  the note rather than starting it, and note-ons are sent only while the transport is playing.
- `./midi` imports the engine through the package like every other adapter, instead of bundling
  its own copy of the time and timecode code.
- Testing fakes record `startDuration` and `stopTime` on buffer sources and `notesOn` on the MIDI
  port.
- Still true: a clip inside a timeline that repeats (nested, or the root's own `repeat`) sounds on
  its first lap only. A `Transport` loop replays it.

### Compiled engine and Wasm (experimental)

The opt-in `@dhaakon/motion/compiled` entry stays experimental and is not used unless you import
it. See `docs/COMPILED-ENGINE.md` for the full table of changes.

- The compiled evaluator and the Rust kernel use the engine's lap rule. Infinite repeats were
  folded with a remainder and returned the end value at a third or more of frame-aligned lap starts.
- Polynomial and Bezier easings are bit-identical across JavaScript, compiled JavaScript and Wasm
  (they differed in the last bits, enough to change a materialized CSS string). Springs agree to
  1e-12.
- The public surface is `compileTracks`, `createCompiledPlayer`, `loadWasmRuntime` and
  `MotionWasmError`, all tagged `@experimental`. The numeric IR, encoder, evaluator and limits are
  internal. Options are `engine` (default `'auto'`) and `targets`, replacing `backend` and
  `bindings`.
- Wasm failures are `MotionWasmError`s with a `code` instead of bare strings, and `engine: 'auto'`
  falls back to compiled JavaScript with a diagnostic instead of throwing.
- `delay` is supported, unknown track options throw, and compile errors name the track.
- Sampled objects are fresh copies; endpoint samples used to hand back the frozen authored object.
- Creation validates once per trust boundary: compiling 10,000 tracks takes about a seventh of the
  time it did.
- **Packaging.** `./wasm/*` is replaced by `@dhaakon/motion/wasm` (a loader with a Node condition),
  `./wasm/motion_wasm_bg.wasm` and `./wasm/manifest.json`. One 69 kB binary ships instead of two
  copies of a 183 kB one. The binary no longer embeds the build machine's paths or the commit its
  tools were compiled at, and `npm run verify:wasm` (part of `npm run check`) proves the committed
  binary was built from the committed Rust source.
- Numeric IR, binary format (`DHM2`) and Wasm ABI are version 2; version 1 descriptors are rejected.

### Devtools

- The inspector rebuilt its whole lane DOM on every tick, which also erased the cue highlight it
  had just applied. It rebuilds when the timeline changes.
- Its keyboard shortcuts no longer swallow keys pressed on the page's own buttons, links and fields.

### Package and tooling

- Type declarations resolve for CommonJS TypeScript consumers: `require` conditions point at the
  `.d.cts` files, which were built but never referenced.
- Source maps are no longer published (they were half of the unpacked size). `CHANGELOG.md` and
  the cue-sheet JSON Schema are.
- `engines.node` is `>=20`.
- `npm run check` is one gate: types, lint, formatting, Wasm provenance, unit tests, build,
  built-output tests, and `check:package`, which inspects the tarball and resolves every entry
  from an ES module and a CommonJS TypeScript project. A GitHub Actions workflow runs it, the
  Rust tests, and the docs build and smoke test.
- The docs smoke test runs axe's WCAG 2.2 A and AA rules on every page, in a wide and a narrow
  window.
- The source is linted (ESLint) and formatted (Prettier); it was neither.
- The repository no longer needs a private registry: `@dhaakon/ui` comes from npm, so a fresh
  clone can `npm ci`, and `npm publish` goes where `publishConfig` says.

## 0.8.0

Published to npm on 2026-11-13 from a later commit than the `v0.8.0` tag. The two differ only in
package metadata, the README and the licence file.


- Add browser-owned CSS animation through `/css` and React `cssMotion`, with
  named variants and shared Dhaakon UI timing tokens.
- Preserve current visual values during interruption, respect reduced motion,
  clean up native effects, and report immediate-CSS fallback explicitly.
- Add the featured `/css-ui` docs lab with keyboard/focus handling, exit semantics,
  input retention, backend telemetry and desktop/mobile verification.
- Keep existing JavaScript timelines and opt-in experimental Rust/Wasm evaluation
  separate. No automatic backend promotion or universal GPU-acceleration claim.

## 0.7.0-experimental.0

Published under the `experimental` dist-tag only. Not recorded at the time.

- New `@dhaakon/motion/compiled` entry: `compileTracks`, `createCompiledPlayer`, a compiled
  JavaScript evaluator, and an optional Rust/Wasm kernel under `@dhaakon/motion/wasm/*`.
- Core changes that shipped between 0.6.0 and 0.8.0: `saveSheet(timeline, { source })` returning
  the authored snapshot by default; `validateSheet` options and `DEFAULT_SHEET_LIMITS`;
  `loadSheet` size limits; `Transport.beginOffline()`; `Timeline.resetBefore()`;
  `FrameScheduler.onError`; the `['steps', n, 'start' | 'end']` easing tuple; React `dragKeyboard`
  and `dragListener`.

## 0.6.0

### Added

- A dependency-free `@dhaakon/motion/gesture` entry with Pointer Events, capture, coalesced/predicted samples, weighted velocity estimation, and nested gesture-arena arbitration.
- Tap, long-press, press, pan, swipe, pinch, rotate, wheel, and hover recognizers, plus scroll cooperation and explicit arena settlement.
- Closed-form `SpringItem` and `InertiaItem` physics, rubberband bounds, projected fling targets, snapping, and spring/inertia cue-sheet item types.
- `MotionValue.velocity`, timestamps, `setWithVelocity()`, `.spring()`, and `.decay()` for continuous animation/gesture/physics handoffs.
- Vanilla `drag()`, `transformGesture()`, `scrub()`, press, and hover bindings with frame-coalesced writes, keyboard controls, ARIA, reduced-motion behavior, and threshold cues.
- React drag and interaction props plus `useGesture`, `useDrag`, `usePinch`, `useScrub`, `useDragControls`, `useVelocity`, `useIsPressed`, and `useIsHovered`.
- Serializable gesture recording/replay and `gestureToTrack()`, with deterministic pointer, stroke, fling, replay, and latency test utilities.
- A gesture inspector overlay, a reproducible velocity-estimator benchmark (a Node script), nine interaction demos, and seven integrated production labs.

### Changed

- Tween duration, delay, and repeat-delay continue to use `TimeInput`; spring timing now uses the same inherited frame-rate vocabulary when nested on a transport.

## 0.5.2

### Fixed

- Transport loop regions are now consistently half-open (`[from, to)`). The upper-bound frame is sampled silently for end cues but is never emitted to outputs or subscribers before the wrapped frame.
- Exact seeks and frame steps onto a loop's upper bound wrap directly to its first frame, carrying end cues forward without generating backward cue crossings.
- A loop tick now emits exactly one public frame even when it crosses the boundary; internal endpoint and rebase samples no longer leak into UI playheads.

## 0.5.1

### Fixed

- `usePlayhead()` now schedules a trailing publication when rapid seeks or frame steps are throttled. A final update while paused is no longer dropped just because it occurs inside the hook's FPS interval.
- The flagship Impossible Take cue-sheet channels now explicitly overlap at `0f` instead of falling into sequential placement. Its visible six-second timeline matches its loop range, marker controls, and offline render range.
- The flagship timeline is now directly draggable, while marker diamonds remain independently clickable.

## 0.5.0

Frame-native tween authoring and a complete production-control documentation suite.

### Added

- `Tween` timing fields `duration`, `delay`, and `repeatDelay` now accept the complete `TimeInput` vocabulary: milliseconds, seconds, frames, and SMPTE timecode.
- `TweenOptions.frameRate` provides an explicit local timebase. Otherwise a tween inherits its containing `Timeline`/`Transport` rate and re-resolves authored timing when attached; an explicit tween or nested-timeline rate always wins.
- `Track.repeatDelay`, `Timeline.repeatDelay`, React `MotionTransition`, declarative `<Tween>`, and `<Sequence repeatDelay>` use the same time vocabulary. `MotionConfig` can provide a frame rate for standalone React motion.
- Documentation now contains a flagship all-system virtual-production take plus seven focused live labs covering SMPTE/frame control, deterministic offline passes, nested cue orchestration, unified DOM/Three.js/Canvas/audio/hardware output, React lifecycle, serializable cue sheets/scene state, and timeline testing/inspection.

### Changed

- Cue-sheet construction preserves authored time literals through item creation instead of eagerly converting them to milliseconds.
- Scene-state stagger is represented as timeline placement, allowing the transition's own delay to retain an inherited frame/timecode timebase.

## 0.4.0

Transport, SMPTE timecode, nested cue timelines, deterministic offline rendering, outputs for DOM/Three.js/audio/MIDI, serializable cue sheets and scene states, a declarative React composition layer, and stronger test tooling and inspection.

### Added

- **Time.** `FrameRate`/`frameRate()`/`FrameRates` (presets `23.976`–`60`, incl. `29.97df`/`59.94df`), `frameToMs`/`msToFrame`/`snapToFrame`, `parseTime`/`formatTime` for the `TimeInput` vocabulary (plain ms, `'12f'`, `'1.5s'`, `'500ms'`, SMPTE timecode). `parseTimecode`/`formatTimecode`/`timecodeToFrames`/`framesToTimecode`/`msToTimecode`/`timecodeToMs`/`addFrames`, implementing standard SMPTE drop-frame correction.
- **Transport.** `Transport` — time/rate/state, a pluggable `Clock`, `snap`, `loop` (whole duration or a `[from, to]` region, wrapping with the overshoot carried forward), `seek`/`seekFrame`/`seekTimecode`/`step`, `setRate`/`reverse`, `chase()` for following an external clock, `attach()` for `TransportOutput`s, `subscribe()`, `finished`, `trace()`. `Transport.tick(now)` drives it manually.
- **Nested timelines.** `Timeline.add()` accepts another `Timeline` (nesting inherits `frameRate` unless set); `.remove()`/`.clear()`, `.items`/`.parent`/`.rootTransport`, `.frames`/`.timecode()`. A root (unparented) timeline lazily owns a private `Transport`.
- **Markers, cues, regions.** `Timeline.marker()`/`.cue()`/`.region()` alongside the existing `.label()`. Cues carry direction and fire correctly across scrubs, seeks, and repeat/yoyo lap turnovers; `once`; a cue-only timeline (no tweens) still has a real, sampleable duration.
- **Offline rendering.** `renderFrames()`/`frames()` (accumulation-free, frame-indexed), `OfflineTransport`.
- **Inspection.** `Timeline.inspect()`/`.toAscii()`/`.explain()`, `transport.trace()`/`Trace`.
- **Track.** `Track<T>` — N-keyframe generalization of a two-key `Tween`, with per-segment easing; `track()`; `Tween.toTrack()`.
- **Easing.** `registerEasing`/`resolveEasing`/`serializeEasing`, a `['cubicBezier', ...]`/`['spring', ...]`/`['steps', n]` tuple form, `steps()`.
- **Outputs.** `drawOutput`/`signalOutput` (core). `./three`: `threeOutput`, `objectTrack`/`uniformTrack`/`cameraTrack`, `frameCapture`. `./audio`: `audioClock`, `AudioClip`, `audioOutput`, `paramTrack`, `renderAudio`. `./midi`: `midi.*` byte builders, `midiOutput`, `noteCue`.
- **Cue sheets and scene states.** `loadSheet`/`saveSheet`/`validateSheet` (JSON `CueSheet` format, `$schema: "dhaakon-motion/cue-sheet/1"`); `captureScene`/`applyScene`/`sceneTransition`/`sceneSheet`.
- **React.** `<Transport>`/`<Sequence>`/`<Track>`/`<Tween>`/`<Marker>`/`<Cue>`/`<Region>`; `useTransport`/`useTransportState`/`usePlayhead`/`usePlayheadValue`/`useCue`/`useSceneState`.
- **Testing.** `./testing` gains `expectSample`, `stepFrames`, `runUntil`, `sample`, `snapshotTimeline`, and Web Audio/MIDI fakes (`fakeAudioContext`, `fakeOfflineAudioContext`, `fakeAudioBuffer`, `fakeMidiPort`).
- **Devtools.** New `./devtools` entry: `mountInspector()`, a dependency-free plain-DOM transport bar and timeline-lanes overlay.
- `Tween.frameAt()`/`.timecodeAt()`; `Tween`/`Timeline`/`Track` gain a `name` field/option.

### Fixed

- Timeline position `'<+=100'`/`'>-=50'` previously threw ("Unknown timeline label: <") — `<`/`>` now accept `+=`/`-=` offsets in any `TimeInput` form.
- `Tween.getCurrentFrame()` used `Math.ceil`; it (and the new `frameAt()`) now floor, matching the frame actually on screen at a given instant.

### Changed (documented, narrow)

- Playing a **nested** timeline directly now throws (`"is nested; control its root transport instead"`). Nesting itself (`Timeline.add(timeline)`) is new in 0.4, so this can only affect code already written against 0.4's nesting API.
- `Transport.seek()` — a new method, not `Timeline.seek(progress)` — fires cues it crosses by default; pass `{ cues: 'skip' }` to suppress them. `Timeline.seek(progress)` is unchanged: still a 0–1 fraction.

### Scope notes

- `mtcOutput` (MIDI Timecode quarter-frame output) is not implemented.
- Audio clip positions inside a *repeating* nested timeline are not lap-aware (`audioOutput`/`renderAudio` place them as if that timeline never repeats); put clips on the root or a non-repeating container.
- No `<AudioClip>` React component — `useTransport()` to add one imperatively, keeping the `react` entry free of a Web Audio dependency.
- `Track`-level "current value" isn't exposed for `./testing`'s `sample()`/`expectSample()` (Tween-only, documented as a stopgap).

## 0.3.2 and earlier

See git history.
