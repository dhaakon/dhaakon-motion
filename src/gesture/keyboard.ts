import type { MotionValue } from '@dhaakon/motion';

export interface KeyboardOptions {
  axis?: 'x' | 'y';
  /** Fixed limits for the value. */
  min?: number;
  max?: number;
  /**
   * Limits that can change, such as ones measured from layout. Called on every key press and
   * when the element receives focus, and used in place of `min` and `max`.
   */
  range?: () => readonly [min: number, max: number];
  /** Distance of one arrow press (Shift makes it ten). Default: 1% of a finite range, otherwise 10. */
  step?: number;
  label?: string;
  /** Called for Escape. Without it Escape is left alone. */
  onCancel?(): void;
  onChange?(value: number): void;
}

const NATIVE_CONTROLS = 'a[href],button,input,select,textarea,summary';
const EDITABLE = 'input,select,textarea,[contenteditable]:not([contenteditable="false"])';
/** Roles that take `aria-valuemin`, `aria-valuemax`, `aria-valuenow` and `aria-orientation`. */
const RANGE_ROLES = new Set(['slider', 'scrollbar']);

function focusable(element: Element) {
  return element.matches('a[href],button,input,select,textarea,[tabindex]');
}

/**
 * Keyboard control and ARIA description for a one-dimensional draggable value. `drag()` installs
 * this only when asked to with `keyboard: true`.
 *
 * Arrow keys step the value (Shift: ten steps), Home and End go to a finite limit, Escape calls
 * `onCancel`. Nothing else is touched: Space and Enter keep doing what they do on the element, as
 * do keys pressed with Alt, Ctrl or Meta, keys another handler has already used, and typing in a
 * field inside the element.
 *
 * The element is made focusable if it is not. It becomes a `slider` only when it is nothing
 * already: an element with a `role` attribute, or a native control such as a `<button>`, keeps its
 * role and is given the key handling alone. Every attribute written is put back on dispose.
 */
export function installDragKeyboard(
  element: Element,
  value: MotionValue<number>,
  options: KeyboardOptions = {},
) {
  const range = (): readonly [number, number] =>
    options.range?.() ?? [options.min ?? -Infinity, options.max ?? Infinity];

  // Attributes as the author left them, recorded the first time each one is written.
  const authored = new Map<string, string | null>();
  const set = (name: string, next: string) => {
    if (!authored.has(name)) authored.set(name, element.getAttribute(name));
    if (element.getAttribute(name) !== next) element.setAttribute(name, next);
  };
  const restore = (name: string) => {
    if (!authored.has(name)) return;
    const previous = authored.get(name);
    if (previous == null) element.removeAttribute(name);
    else element.setAttribute(name, previous);
    authored.delete(name);
  };

  // Whether the role is ours to set: only when the element has no semantics of its own.
  const adoptsRole = !element.hasAttribute('role') && !element.matches(NATIVE_CONTROLS);
  // Bring role and limits in line with the current range, which can gain or lose its limits over time.
  const describe = () => {
    const [min, max] = range();
    const finite = Number.isFinite(min) && Number.isFinite(max);
    if (adoptsRole) {
      if (finite) {
        restore('aria-roledescription');
        set('role', 'slider');
      } else {
        restore('role');
        set('aria-roledescription', 'draggable');
      }
    }
    if (finite && RANGE_ROLES.has(element.getAttribute('role') ?? '')) {
      set('aria-valuemin', String(min));
      set('aria-valuemax', String(max));
      set('aria-orientation', options.axis === 'y' ? 'vertical' : 'horizontal');
    } else {
      restore('aria-valuemin');
      restore('aria-valuemax');
      restore('aria-orientation');
    }
    return [min, max] as const;
  };
  // The current value is announced where the role has one, and (as before) on an element given no role.
  const updateValue = () => {
    if (adoptsRole || RANGE_ROLES.has(element.getAttribute('role') ?? ''))
      set('aria-valuenow', String(Math.round(value.get() * 1000) / 1000));
  };

  if (!focusable(element)) set('tabindex', '0');
  if (options.label) set('aria-label', options.label);
  describe();
  updateValue();
  const unsubscribe = value.subscribe(updateValue);

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target !== element && target instanceof Element && target.matches(EDITABLE)) return;
    if (event.key === 'Escape') {
      if (!options.onCancel) return;
      options.onCancel();
      event.preventDefault();
      return;
    }
    const direction =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? -1
          : 0;
    if (!direction && event.key !== 'Home' && event.key !== 'End') return;
    // Limits are read now, not when the binding was made: layout may have changed since.
    const [min, max] = describe();
    const step =
      options.step ?? (Number.isFinite(min) && Number.isFinite(max) ? (max - min) * 0.01 : 10);
    let next: number | undefined;
    if (direction) next = value.get() + direction * step * (event.shiftKey ? 10 : 1);
    else if (event.key === 'Home' && Number.isFinite(min)) next = min;
    else if (event.key === 'End' && Number.isFinite(max)) next = max;
    if (next == null) return;
    const clamped = Math.max(min, Math.min(max, next));
    value.set(clamped);
    options.onChange?.(clamped);
    event.preventDefault();
  };
  element.addEventListener('keydown', onKey as EventListener);
  element.addEventListener('focus', describe);
  return () => {
    unsubscribe();
    element.removeEventListener('keydown', onKey as EventListener);
    element.removeEventListener('focus', describe);
    for (const name of [...authored.keys()]) restore(name);
  };
}
