import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { TimeInput, EasingInput, FrameRateInput, Direction } from '@dhaakon/motion';

export interface MotionTransition {
  duration?: TimeInput;
  delay?: TimeInput;
  repeat?: number;
  repeatDelay?: TimeInput;
  direction?: Direction;
  /** A name, a `['cubicBezier', ...]`-style tuple, or a function. A function may be written inline: its identity is not a dependency. */
  easing?: EasingInput;
  frameRate?: FrameRateInput;
}
export interface MotionConfigValue {
  transition?: MotionTransition;
  reducedMotion?: 'user' | 'always' | 'never';
  frameRate?: FrameRateInput;
}
export const MotionContext = createContext<MotionConfigValue>({ reducedMotion: 'user' });
export function MotionConfig({ children, ...value }: MotionConfigValue & { children: ReactNode }) {
  const parent = useContext(MotionContext);
  const { transition, reducedMotion, frameRate } = value;
  const merged = useMemo(() => {
    // Only what was actually passed overrides the surrounding config.
    const own: MotionConfigValue = {};
    if (transition !== undefined) own.transition = transition;
    if (reducedMotion !== undefined) own.reducedMotion = reducedMotion;
    if (frameRate !== undefined) own.frameRate = frameRate;
    return { ...parent, ...own, transition: { ...parent.transition, ...transition } };
  }, [parent, transition, reducedMotion, frameRate]);
  return <MotionContext.Provider value={merged}>{children}</MotionContext.Provider>;
}
export function useReducedMotion() {
  const setting = useContext(MotionContext).reducedMotion;
  const query = useMemo(
    () =>
      typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null,
    [],
  );
  const system = useSyncExternalStore(
    (listener) => {
      query?.addEventListener('change', listener);
      return () => query?.removeEventListener('change', listener);
    },
    () => query?.matches ?? false,
    () => false,
  );
  return setting === 'always' || (setting !== 'never' && system);
}
