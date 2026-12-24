export type Direction = 'normal' | 'reverse' | 'alternate' | 'alternate-reverse';

export interface CycleSpec {
  duration: number;
  delay: number;
  repeat: number;
  repeatDelay: number;
  direction: Direction;
  reversed: boolean;
}

export interface CycleSample {
  iteration: number;
  cycleTime: number;
  progress: number;
  active: number;
}

/** Total time a cycle spends actively running, excluding its leading delay. `Infinity` when `repeat` is `Infinity`. */
export function activeDuration(
  spec: Pick<CycleSpec, 'duration' | 'repeat' | 'repeatDelay'>,
): number {
  if (spec.repeat === Infinity) return Infinity;
  return spec.duration * (spec.repeat + 1) + spec.repeatDelay * spec.repeat;
}

/** Total time a cycle occupies, including its leading delay. */
export function totalDuration(
  spec: Pick<CycleSpec, 'duration' | 'delay' | 'repeat' | 'repeatDelay'>,
): number {
  return spec.delay + activeDuration(spec);
}

/** Relative tolerance for deciding that a time sits exactly on a lap boundary. */
const LAP_EPSILON = 1e-9;

/**
 * Which lap `active` falls in. Laps are half-open: a time within float error of
 * a boundary belongs to the lap that starts there, so a frame-aligned time such
 * as frame 35 of a 5-frame loop is the first frame of lap 7, never the last
 * instant of lap 6. The compiled JavaScript and Rust kernels use the same rule.
 */
export function lapIndex(active: number, cycleDuration: number): number {
  const quotient = active / cycleDuration;
  const nearest = Math.round(quotient);
  return Math.abs(quotient - nearest) <= LAP_EPSILON * Math.max(1, nearest)
    ? nearest
    : Math.floor(quotient);
}

/** Throws unless `repeat` is a non-negative integer or `Infinity`. */
export function assertRepeat(repeat: number, owner: string): void {
  if (repeat !== Infinity && (!Number.isInteger(repeat) || repeat < 0))
    throw new RangeError(
      `${owner} repeat must be a non-negative integer or Infinity; got ${repeat}`,
    );
}

/** Throws unless `value` is a non-negative number. `Infinity` is accepted only when `allowInfinity` is set. */
export function assertTime(value: number, owner: string, allowInfinity = false): void {
  if (Number.isNaN(value) || value < 0 || (!allowInfinity && value === Infinity))
    throw new RangeError(
      `${owner} must be a ${allowInfinity ? '' : 'finite '}non-negative time; got ${value}`,
    );
}

/**
 * Pure repeat/direction sampler shared by `Tween`, `Track`, `Timeline` and offline rendering.
 * Shared reference for positive-duration folding and zero-duration endpoint policy: a
 * zero-duration cycle is at its start until `delay` has passed and at its end from then on.
 */
export function sampleCycle(spec: CycleSpec, milliseconds: number): CycleSample {
  const active = Math.max(0, milliseconds - spec.delay);
  // An infinite content span never reaches a repeat boundary. Handle it
  // before the finite-cycle arithmetic, where `0 * Infinity` would otherwise
  // turn an ordinary finite sample time into NaN.
  if (spec.duration === Infinity) return { iteration: 0, cycleTime: active, progress: 0, active };
  const cycleDuration = spec.duration + spec.repeatDelay;
  const waiting = milliseconds < spec.delay;
  const iteration =
    spec.duration === 0
      ? waiting || spec.repeat === Infinity
        ? 0
        : spec.repeat
      : Math.min(spec.repeat, lapIndex(active, cycleDuration));
  // Instantaneous infinite repeats have no last lap: use the first lap's endpoint.
  const cycleTime =
    spec.duration === 0
      ? 0
      : Math.min(spec.duration, Math.max(0, active - iteration * cycleDuration));
  let raw = spec.duration === 0 ? (waiting ? 0 : 1) : cycleTime / spec.duration;
  const alternating = spec.direction === 'alternate' || spec.direction === 'alternate-reverse';
  const startsReverse = spec.direction === 'reverse' || spec.direction === 'alternate-reverse';
  if ((startsReverse !== (alternating && iteration % 2 === 1)) !== spec.reversed) raw = 1 - raw;
  const progress = Math.max(0, Math.min(1, raw));
  return { iteration, cycleTime, progress, active };
}
