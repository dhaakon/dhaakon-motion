import { GestureProductionLabs } from '../GestureLabs';
export default function GestureLabsPage() {
  return (
    <>
      <GestureProductionLabs />
      <p className="route-note">
        No benchmark figures are published here: they are environment-specific. Run the synthetic
        velocity-estimator benchmark yourself with <code>npm run bench:gestures</code> (it builds
        the package first); it measures numerical accuracy, not browser rendering.
      </p>
    </>
  );
}
