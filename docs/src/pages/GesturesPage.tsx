import { GestureGallery } from '../GestureLabs';
export default function GesturesPage() {
  return (
    <>
      <p className="route-note">
        Drag the reorder handles, not the card body. The controls that take focus also respond to
        the arrow keys: keyboard control is opt-in per binding (<code>keyboard: true</code>, or{' '}
        <code>dragKeyboard</code> in React).
      </p>
      <GestureGallery />
      <p className="route-next">
        <a href="/gesture-labs">Next: recording, scrubbing, mixing, and timeline editing ↗</a>
      </p>
    </>
  );
}
