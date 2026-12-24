// Option checks shared by the timeline items. Internal: the package does not export them.
import type { Direction } from './cycle';
import type { FillMode } from './items';

const DIRECTIONS: readonly Direction[] = ['normal', 'reverse', 'alternate', 'alternate-reverse'];
const FILL_MODES: readonly FillMode[] = ['none', 'forwards', 'backwards', 'both'];

/** Throws unless `direction` is one of `allowed`. */
export function assertDirection(
  direction: string,
  owner: string,
  allowed: readonly Direction[] = DIRECTIONS,
): void {
  if (!(allowed as readonly string[]).includes(direction))
    throw new Error(
      `${owner} direction must be one of ${allowed.join(', ')}; got ${String(direction)}`,
    );
}

/** Throws unless `fill` is a `FillMode`. */
export function assertFill(fill: string, owner: string): void {
  if (!(FILL_MODES as readonly string[]).includes(fill))
    throw new Error(`${owner} fill must be one of ${FILL_MODES.join(', ')}; got ${String(fill)}`);
}

/**
 * Throws for an option the owner does not have, saying what to use instead. Plain JavaScript
 * callers would otherwise see nothing happen.
 */
export function rejectOptions(
  options: object,
  owner: string,
  replacements: Record<string, string>,
): void {
  for (const [key, message] of Object.entries(replacements))
    if ((options as Record<string, unknown>)[key] !== undefined)
      throw new Error(`${owner} option "${key}" ${message}.`);
}
