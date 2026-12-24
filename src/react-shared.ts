import { useRef } from 'react';

/** A JSON key for effect dependencies. Functions drop out, so pass those through `useLatest` instead. */
export function stableKey(value: unknown): string {
  try {
    return JSON.stringify(value) ?? 'undefined';
  } catch {
    return String(value);
  }
}

/** A ref that always holds the latest render's value, for callbacks that must not be effect dependencies. */
export function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

const identities = new WeakMap<object, number>();
let nextIdentity = 1;
/** A stable number for an object, so a list of objects can be an effect dependency by identity. */
export function identityOf(value: object): number {
  let id = identities.get(value);
  if (!id) {
    id = nextIdentity++;
    identities.set(value, id);
  }
  return id;
}

/** An easing that may be passed straight through, or a wrapper that always calls the latest function. */
export function easingKey(easing: unknown): unknown {
  return typeof easing === 'function' ? 'function' : easing;
}
