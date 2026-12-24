// Internal to the gesture layer (not re-exported from ./index): the inline styles that pointer
// sessions put on their element, and the bookkeeping that lets several sessions share one element.

/** A CSS `touch-action` keyword: what the browser may still do itself with a touch on an element. */
export type TouchAction = 'auto' | 'none' | 'pan-x' | 'pan-y' | 'manipulation';

// What each keyword leaves to the browser, as a set of bits.
const PAN_X = 1;
const PAN_Y = 2;
const PINCH_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 8;
const ALLOWED: Record<TouchAction, number> = {
  auto: PAN_X | PAN_Y | PINCH_ZOOM | DOUBLE_TAP_ZOOM,
  manipulation: PAN_X | PAN_Y | PINCH_ZOOM,
  'pan-x': PAN_X,
  'pan-y': PAN_Y,
  none: 0,
};

/**
 * The one keyword that allows only what every given keyword allows: `pan-x` with `pan-y` is
 * `none`, `manipulation` with `pan-y` is `pan-y`, and nothing at all is `auto`.
 */
export function strictestTouchAction(values: Iterable<TouchAction>): TouchAction {
  let bits = ALLOWED.auto;
  for (const value of values) bits &= ALLOWED[value];
  // Intersecting any of the five sets above gives another of the five, so this always finds one.
  return (
    (Object.keys(ALLOWED) as TouchAction[]).find((keyword) => ALLOWED[keyword] === bits) ?? 'none'
  );
}

type SharedProperty = 'touchAction' | 'webkitUserSelect';

interface StyleHold {
  /** The element's own inline value, from before any session wrote to the property. */
  original: string;
  /** What was last written here, to notice when the page has changed the property since. */
  applied: string;
  /** What each session that currently wants the property asked for. */
  requests: Map<object, string>;
}

const holds = new WeakMap<HTMLElement, Partial<Record<SharedProperty, StyleHold>>>();

/**
 * Record what `owner` wants for one inline style property of `node` (`undefined`: nothing any
 * more) and write the value all current owners agree on. The element's own value is remembered
 * when the first owner arrives and written back when the last one leaves, so the order in which
 * sessions are disposed does not matter.
 */
function share(
  node: HTMLElement,
  property: SharedProperty,
  owner: object,
  value: string | undefined,
  combine: (values: string[]) => string,
) {
  let properties = holds.get(node);
  let hold = properties?.[property];
  if (!hold && value === undefined) return;
  if (!properties) holds.set(node, (properties = {}));
  const current = node.style[property] ?? '';
  if (!hold) {
    hold = properties[property] = { original: current, applied: current, requests: new Map() };
  } else if (current !== hold.applied) {
    // The page set the property itself while it was held: that is now the value to go back to.
    hold.original = current;
  }
  if (value === undefined) hold.requests.delete(owner);
  else hold.requests.set(owner, value);
  if (hold.requests.size) hold.applied = combine([...hold.requests.values()]);
  else {
    hold.applied = hold.original;
    delete properties[property];
  }
  node.style[property] = hold.applied;
}

/** Ask for a `touch-action` on `node` on behalf of `owner`, or withdraw the request with `undefined`. */
export function requestTouchAction(
  node: HTMLElement,
  owner: object,
  value: TouchAction | undefined,
) {
  share(node, 'touchAction', owner, value, (values) =>
    strictestTouchAction(values as TouchAction[]),
  );
}

/** Turn text selection on `node` off for as long as any owner has `suppressed` set. */
export function requestNoSelection(node: HTMLElement, owner: object, suppressed: boolean) {
  share(node, 'webkitUserSelect', owner, suppressed ? 'none' : undefined, () => 'none');
}
