export type EasingFunction = (progress: number) => number;

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** How an easing function was built, so `serializeEasing` can recover a JSON-safe description of it. */
export type EasingTuple =
  | ['cubicBezier', number, number, number, number]
  | ['spring', { stiffness?: number; damping?: number; mass?: number }]
  | ['steps', number, ('start' | 'end')?];
/** Anything that can describe an easing curve: a built-in or registered name, a tuple that builds one, or a function directly. */
export type EasingInput = EasingFunction | EasingTuple | string;

const easingSource = new WeakMap<EasingFunction, EasingTuple>();

function finiteParameter(value: number, name: string) {
  if (!Number.isFinite(value)) throw new Error(`${name} must be a finite number`);
}

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  for (const [name, value] of Object.entries({ x1, y1, x2, y2 }))
    finiteParameter(value, `cubicBezier ${name}`);
  // As in CSS: outside 0..1 the curve is not a function of time and cannot be solved for it.
  if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1)
    throw new Error('cubicBezier x1 and x2 must be between 0 and 1');
  // Multiplication chains, in this order, so the Rust kernel computes the same bits.
  const sample = (a: number, b: number, t: number) => {
    const u = 1 - t;
    return 3 * a * (u * u) * t + 3 * b * u * (t * t) + t * t * t;
  };
  const fn: EasingFunction = (progress) => {
    const x = clamp(progress);
    let low = 0;
    let high = 1;
    let t = x;
    for (let i = 0; i < 12; i += 1) {
      const estimate = sample(x1, x2, t);
      if (Math.abs(estimate - x) < 0.0001) break;
      if (estimate < x) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return sample(y1, y2, t);
  };
  easingSource.set(fn, ['cubicBezier', x1, y1, x2, y2]);
  return fn;
}

export interface SpringOptions {
  stiffness?: number;
  damping?: number;
  mass?: number;
}
export function spring(options: SpringOptions = {}): EasingFunction {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('spring options must be an object');
  const { stiffness = 170, damping = 26, mass = 1 } = options;
  for (const [name, value] of Object.entries({ stiffness, damping, mass }))
    finiteParameter(value, `spring ${name}`);
  if (stiffness <= 0 || mass <= 0 || damping < 0)
    throw new Error('spring needs positive stiffness/mass and nonnegative damping');
  const omega = Math.sqrt(stiffness / mass);
  const ratio = damping / (2 * Math.sqrt(stiffness * mass));
  const duration = 1;
  // Within this band the three closed forms agree to float precision; the critical one is the stable choice.
  const CRITICAL_BAND = 1e-7;
  const response = (t: number) => {
    if (ratio < 1 - CRITICAL_BAND) {
      const damped = omega * Math.sqrt(1 - ratio * ratio);
      return (
        1 -
        Math.exp(-ratio * omega * t) *
          (Math.cos(damped * t) + ((ratio * omega) / damped) * Math.sin(damped * t))
      );
    }
    if (ratio > 1 + CRITICAL_BAND) {
      // Overdamped: two real decay rates, the slower of which dominates the approach.
      // The slow rate is written as a quotient: the difference it equals cancels to zero
      // once the ratio is very large, and the easing would then never leave its start.
      const root = Math.sqrt(ratio * ratio - 1);
      const slow = -omega / (ratio + root);
      const fast = -omega * (ratio + root);
      return 1 - (fast * Math.exp(slow * t) - slow * Math.exp(fast * t)) / (fast - slow);
    }
    return 1 - Math.exp(-omega * t) * (1 + omega * t);
  };
  const end = response(duration) || 1;
  const fn: EasingFunction = (t) => response(clamp(t) * duration) / end;
  easingSource.set(fn, ['spring', { ...options }]);
  return fn;
}

/** A stepped ("hold") easing: `count` discrete plateaus across the curve. As in CSS, `count` is a positive integer. */
export function steps(count: number, position: 'start' | 'end' = 'end'): EasingFunction {
  finiteParameter(count, 'steps count');
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`steps count must be a positive integer; got ${count}`);
  if (position !== 'start' && position !== 'end')
    throw new Error('steps position must be "start" or "end"');
  const fn: EasingFunction = (t) => {
    const x = clamp(t);
    const step = position === 'start' ? Math.ceil(x * count) : Math.floor(x * count);
    return Math.min(1, Math.max(0, step / count));
  };
  easingSource.set(fn, position === 'start' ? ['steps', count, 'start'] : ['steps', count]);
  return fn;
}

export const Easing = {
  // Powers are written as multiplication chains, in this exact order, so every
  // runtime (JavaScript, compiled JavaScript, Rust/Wasm) produces the same bits.
  linear: (t: number) => t,
  easeInQuad: (t: number) => t * t,
  easeOutQuad: (t: number) => t * (2 - t),
  easeInOutQuad: (t: number) => {
    if (t < 0.5) return 2 * t * t;
    const u = -2 * t + 2;
    return 1 - (u * u) / 2;
  },
  easeInCubic: (t: number) => t * t * t,
  easeOutCubic: (t: number) => {
    const u = 1 - t;
    return 1 - u * u * u;
  },
  easeInOutCubic: (t: number) => {
    if (t < 0.5) return 4 * t * t * t;
    const u = -2 * t + 2;
    return 1 - (u * u * u) / 2;
  },
  easeInQuart: (t: number) => t * t * t * t,
  easeOutQuart: (t: number) => {
    const u = 1 - t;
    return 1 - u * u * u * u;
  },
  easeInOutQuart: (t: number) => {
    if (t < 0.5) return 8 * t * t * t * t;
    const u = -2 * t + 2;
    return 1 - (u * u * u * u) / 2;
  },
  easeOutBack: (t: number) => {
    const u = t - 1;
    return 1 + 2.70158 * u * u * u + 1.70158 * u * u;
  },
  dhaakon: cubicBezier(0.16, 1, 0.3, 1),
} satisfies Record<string, EasingFunction>;

export type EasingName = keyof typeof Easing;

const builtinNames = new Map<EasingFunction, EasingName>(
  (Object.entries(Easing) as [EasingName, EasingFunction][]).map(([name, fn]) => [fn, name]),
);
const registry = new Map<string, EasingFunction>();

/** Register a custom easing under a name, so it can be used as a string (e.g. in a cue sheet) and round-trip through `serializeEasing`. */
export function registerEasing(name: string, fn: EasingFunction): EasingFunction {
  if (typeof fn !== 'function') throw new Error('Registered easing must be a function');
  registry.set(name, fn);
  return fn;
}

/** Resolve any `EasingInput` — a built-in or registered name, a `['cubicBezier', ...]`/`['spring', ...]`/`['steps', n]` tuple, or a function — into a function. */
export function resolveEasing(easing?: EasingFunction | EasingName | EasingInput): EasingFunction {
  if (easing == null || easing === '') return Easing.dhaakon;
  if (typeof easing === 'function') return easing;
  if (typeof easing === 'string') {
    if (Object.prototype.hasOwnProperty.call(Easing, easing)) return Easing[easing as EasingName];
    const registered = registry.get(easing);
    if (registered) return registered;
    throw new Error(`Unknown easing: "${easing}"`);
  }
  if (!Array.isArray(easing)) throw new Error('Easing must be a name, function, or tuple');
  const [kind, ...args] = easing;
  if (kind === 'cubicBezier' && args.length === 4)
    return cubicBezier(...(args as [number, number, number, number]));
  if (kind === 'spring' && args.length <= 1) return spring(args[0] as SpringOptions | undefined);
  if (kind === 'steps' && (args.length === 1 || args.length === 2))
    return steps(args[0] as number, args[1] as 'start' | 'end' | undefined);
  throw new Error(`Unknown easing tuple: ${JSON.stringify(easing)}`);
}

/**
 * The inverse of `resolveEasing`: recover a JSON-safe description of an
 * easing function — its registered/built-in name if it has one, else the
 * tuple it was built from (`cubicBezier`/`spring`/`steps` all tag their
 * result), else `undefined` for an anonymous function.
 */
export function serializeEasing(input: EasingInput | undefined): EasingInput | undefined {
  if (input == null) return undefined;
  if (typeof input !== 'function') return input;
  const builtin = builtinNames.get(input);
  if (builtin) return builtin;
  // A registered alias shadowed by a builtin cannot recover this function by name.
  for (const [name, fn] of registry)
    if (fn === input && !Object.prototype.hasOwnProperty.call(Easing, name)) return name;
  const source = easingSource.get(input);
  return source?.[0] === 'spring'
    ? ['spring', { ...source[1] }]
    : source
      ? ([...source] as EasingTuple)
      : undefined;
}
