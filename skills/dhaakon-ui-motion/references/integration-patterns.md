# UI and motion integration patterns

Read only the section that matches the requested interaction.

## Accessible exit presence

Keep semantic state distinct from visual presence:

1. On open, mount first, expose the region/dialog, then target the open variant.
2. On close, immediately set `aria-hidden`/`inert` as appropriate and return focus if it
   is inside content becoming unavailable.
3. Keep the element mounted while its exit transition runs.
4. Hide or unmount only when the current exit playback completes: `cssMotion`'s
   `onMotionComplete` is called for the current playback only, never for one that a
   later change superseded.
5. A rapid reopen must invalidate a stale close completion so it cannot hide open UI.
6. Reduced motion completes immediately and follows the same semantic state machine.

Prefer the kit's Modal/Dialog/Drawer for modal behavior. A motion wrapper adds visual
presentation; it does not replace focus containment, Escape handling or accessible names.

## Gesture-controlled interface

Use a kit component for the semantic control and attach the motion gesture to a stable
ref or MotionValue. When the kit already has the control (`Slider`, `Switch`, `Tabs`),
use it: it is keyboard-operable and named already.

For a custom draggable:

- Ask for keyboard control (`keyboard: true` and `ariaLabel`, or `dragKeyboard` and
  `aria-label` on a `motion` element). Without it the element is pointer-only.
- Leave `touch-action` to the binding. It takes the least it needs, so a horizontal drag
  still lets the page scroll vertically.
- Give bounds as numbers, an element, or a function that measures. They are read when a
  drag starts. An item larger than the element, such as a track in a viewport, can be
  dragged from end to end.
- Let the `MotionConfig` policy decide reduced motion; do not branch on the media query
  yourself.
- In `useGesture`, create recognizers inside the function you pass and subscribe there.
  State updates and callback changes must not leak stale bindings.
- On unmount, dispose bindings and any inertia or spring follow-through. The React props
  and hooks do this; a vanilla `drag()` returns `{ dispose }`.

## Coordinated production timeline

Author one timeline with labels/cues and one transport. Set its frame rate before adding
frame-based positions. Attach DOM/SVG/Canvas/Three/audio outputs so they draw after all
values for the tick have been written. Cue callbacks represent control events; renderer
state should remain sampleable at an arbitrary time without relying on history.

- A timeline writes an item while the playhead is inside it and once as it leaves. Give
  each target one writer per stretch of time, and let sequential tweens hand over rather
  than overlapping them and counting on order.
- In React, compose with `<Transport>` and `<Sequence>`; children register in JSX order,
  so place a `<Marker>` before whatever refers to it. Add an `AudioClip` or a `noteCue`
  by hand through `useTransport()`; it survives declarative rebuilds.
- `loop`, `rate` and a `<Sequence>`'s `repeat`, `direction` and `fill` follow their
  props. `frameRate`, `snap`, `clock` and `scheduler` are read once.
- Reduced motion parks an autoplaying `<Transport>` at its end. Pass
  `respectReducedMotion={false}` only when the timing itself is the content.

## Canvas or Three.js with compiled evaluation

Use typed/numeric groups when profiling shows meaningful evaluator load. Compile only
portable data, explicitly create and own the Wasm runtime, sample it from the chosen
transport/offline clock, then apply output arrays in a single renderer update. Retain a
JS reference path and compare large boundary/time sample sets. Dispose compiled handles,
geometry, materials, renderer and context in the owning lifecycle.

## Offline output

Create a fresh show instance, select a rational frame rate, sample exact frame indices,
apply all outputs, then capture. The range is half-open: `renderFrames(show, draw,
{ frameRate: 24, to: '10s' })` is frames 0 to 239, and a file of that length has 240
frames. Keep random seeds and external resources deterministic.
For video, verify dimensions, duration, decoded frame count and representative decoded
pixels against fresh live renders at the same frame. Hashes establish artifact identity,
not visual parity.

## Handoff evidence

State which path was chosen and why, the actual package versions, keyboard/reduced-motion
results, lifecycle cleanup, exact frame coverage if relevant, and known browser/device
limits. Distinguish local source builds, registry publication and docs deployment.
