// Internal to the gesture layer (not re-exported from ./index): the pointer session behind
// `createPointerSession`, with one more control for the arena and the bindings, which know when a
// press has become a gesture.
import { requestNoSelection, requestTouchAction } from './element-style';
import type { PointerSample, PointerSession, SessionOptions } from './pointer';

export interface OwnedSession extends PointerSession {
  /**
   * Take a pointer that is being followed for the element (`setPointerCapture`), unless another
   * session has it: its events, and the click it ends in, then go to the element whatever is
   * under it. Called when a gesture is recognized and not on the press, because a click on a
   * button, link or label inside the element would otherwise never reach it.
   */
  capture(id: number): void;
  /**
   * Keep pointers for the gesture that has begun to move something with them. Other contenders lose
   * them as if they had been cancelled, as far as the claim reaches, until they are pressed again.
   */
  claim(ids: readonly number[], reach: Reach): void;
}

/** From whom a claim takes its pointers. */
interface Reach {
  /** From what is around the element. */
  around: boolean;
  /** From what is inside it. */
  inside: boolean;
  /** From the other sessions on the element itself. */
  same: boolean;
}
/** A session whose gestures compete for their pointers with those of other elements. */
interface Contender {
  readonly element: Element;
  /** Whether something here is meant to move together with what is around it. */
  readonly joins: boolean;
  lose(ids: readonly number[]): void;
}
interface Claim {
  by: Contender;
  reach: Reach;
}
/** The contenders with a pointer down. */
const contenders = new Set<Contender>();
/** What each pointer is moving. */
const claims = new Map<number, Claim>();

/** Whether one element is around another, looking out of shadow roots and slots as events do. */
export function isAround(outer: Element, inner: Element) {
  let node: Element | null = inner;
  while (node) {
    const root = node.getRootNode();
    node =
      node.assignedSlot ??
      node.parentElement ??
      // A document fragment has no host.
      (root.nodeType === 11 ? ((root as ShadowRoot).host ?? null) : null);
    if (node === outer) return true;
  }
  return false;
}
const takesFrom = ({ by, reach }: Claim, other: Contender) => {
  if (other === by) return false;
  if (other.element === by.element) return reach.same;
  if (isAround(other.element, by.element)) return reach.around;
  return reach.inside && !other.joins && isAround(by.element, other.element);
};

function normalize(event: PointerEvent, predicted = false): PointerSample {
  const type =
    event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse';
  return {
    id: event.pointerId,
    type,
    x: event.clientX,
    y: event.clientY,
    t: event.timeStamp,
    pressure: event.pressure ?? 0,
    buttons: event.buttons,
    isPrimary: event.isPrimary,
    predicted,
    native: event,
  };
}

// The element each pointer has been taken for. Capture belongs to one element at a time and goes
// to the last to ask, so a second session asking would cut off the first. The first one keeps it;
// every session follows its pointers from the document, which their events always reach.
const captors = new Map<number, Element>();

/** What shows a document of its own, which gets the events of a pointer that is over it. */
const isFrame = (node: EventTarget | null | undefined) =>
  /^(?:i?frame|fencedframe|embed|object)$/.test(
    (node as Element | null | undefined)?.localName ?? '',
  );
/** The innermost element at a point, inside open shadow roots too. */
function elementAt(root: DocumentOrShadowRoot, x: number, y: number) {
  let node = root.elementFromPoint?.(x, y);
  for (;;) {
    const inner = node?.shadowRoot?.elementFromPoint(x, y);
    if (!inner || inner === node) return node;
    node = inner;
  }
}

/** With `contest`, other gestures can claim the pointers of this session. Without it, it sees everything. */
export function openSession(
  options: SessionOptions & { contest?: Pick<Contender, 'joins'> },
): OwnedSession {
  const element = options.element;
  const pointers = new Map<number, PointerSample[]>();
  const contender: Contender | undefined = options.contest && {
    element,
    joins: options.contest.joins,
    lose(ids) {
      for (const id of ids) if (pointers.has(id)) end(pointers.get(id)!.at(-1)!, true);
    },
  };
  /** For each pointer, what ends the listening that was started when it went down. */
  const followed = new Map<number, () => void>();
  const page = element.ownerDocument;
  const view = page.defaultView ?? globalThis;
  const coalesce = options.coalesce ?? true;
  const predict = options.predict ?? true;
  // `touch-action` and `user-select` are shared with any other session on the element: see ./element-style.
  const styled = (element as HTMLElement).style ? (element as HTMLElement) : undefined;
  const owner = {};
  const touchAction = options.touchAction ?? 'none';
  if (styled && touchAction !== 'inherit') requestTouchAction(styled, owner, touchAction);
  let scrollPrevented = false;
  let disposed = false;
  let finishing: number | undefined;
  const listenerOptions: AddEventListenerOptions = { passive: options.passive ?? true };
  const touchBlocker = (event: Event) => event.preventDefault();
  const preventScroll = (active: boolean) => {
    // Once disposed there is nothing left that would allow it again.
    if (active === scrollPrevented || (active && disposed)) return;
    scrollPrevented = active;
    if (active) page.addEventListener('touchmove', touchBlocker, { passive: false });
    else page.removeEventListener('touchmove', touchBlocker);
    if (styled) requestNoSelection(styled, owner, active);
  };
  const push = (event: PointerEvent, predicted = false) => {
    const sample = normalize(event, predicted);
    if (!predicted) {
      const history = pointers.get(sample.id) ?? [];
      history.push(sample);
      if (history.length > 32) history.splice(0, history.length - 32);
      pointers.set(sample.id, history);
    }
    options.onSample(sample, pointers);
    return sample;
  };
  /** Where to look for frames from: one in a closed shadow root can be seen only from within it. */
  const roots = () => new Set([page, element.getRootNode() as Document | ShadowRoot]);
  /**
   * Listen to one pointer from its press to its end. At the document, because until it is captured
   * its events go to whatever is under it, and in the capture phase, ahead of any handler that stops
   * them there. One set of listeners per pointer: a press reaches the innermost session first, so
   * the later events do too, whichever sessions were already following another pointer.
   */
  const follow = (id: number) => {
    // An element outside the document (a test, a tree being built) has its own root.
    const root = element.isConnected ? page : element.getRootNode();
    const own = (handle: (event: PointerEvent) => void) =>
      ((event: PointerEvent) => {
        if (event.pointerId === id) handle(event);
      }) as EventListener;
    const over = own(onOver);
    const events: Array<[EventTarget, string, EventListener]> = [
      ...[...roots()].map((from): [EventTarget, string, EventListener] => [
        from,
        'pointerover',
        over,
      ]),
      [root, 'pointermove', own(onMove)],
      [root, 'pointerup', own((event) => finish(event, false))],
      [root, 'pointercancel', own((event) => finish(event, true))],
    ];
    const lost = own(onLost);
    const phase = { ...listenerOptions, capture: true };
    for (const [target, name, listener] of events) target.addEventListener(name, listener, phase);
    element.addEventListener('lostpointercapture', lost, listenerOptions);
    if (!followed.size) {
      if (contender) contenders.add(contender);
      view.addEventListener?.('blur', cancelAll);
      page.addEventListener('visibilitychange', onVisibility);
    }
    followed.set(id, () => {
      for (const [target, name, listener] of events)
        target.removeEventListener(name, listener, phase);
      element.removeEventListener('lostpointercapture', lost, listenerOptions);
    });
  };
  const forget = (id: number) => {
    pointers.delete(id);
    if (captors.get(id) === element) captors.delete(id);
    if (contender && claims.get(id)?.by === contender) claims.delete(id);
    followed.get(id)?.();
    if (!followed.delete(id) || followed.size) return;
    if (contender) contenders.delete(contender);
    view.removeEventListener?.('blur', cancelAll);
    page.removeEventListener('visibilitychange', onVisibility);
    preventScroll(false);
  };
  /** Report the end of a pointer, once, though the handler may dispose of the session. */
  const end = (sample: PointerSample, cancelled: boolean) => {
    if (finishing === sample.id) return;
    const outer = finishing;
    finishing = sample.id;
    try {
      options.onEnd(sample, cancelled);
    } finally {
      finishing = outer;
      forget(sample.id);
    }
  };
  const finish = (event: PointerEvent, cancelled: boolean) => {
    const id = event.pointerId;
    const history = pointers.get(id);
    if (!history) return;
    const captured = captors.get(id) === element;
    // A cancel is not a movement, and the position on its event cannot be relied on: the pointer
    // ends where it was last really seen.
    const last = cancelled ? history.at(-1)! : push(event);
    if (pointers.has(id)) end(last, cancelled);
    if (captured && element.hasPointerCapture?.(id)) {
      try {
        element.releasePointerCapture(id);
      } catch {}
    }
  };
  const capture = (id: number) => {
    if (options.capture === false || !pointers.has(id)) return;
    const captor = captors.get(id);
    if (captor && captor !== element && captor.hasPointerCapture?.(id)) return;
    try {
      element.setPointerCapture?.(id);
      captors.set(id, element);
    } catch {}
  };
  const claim = (ids: readonly number[], reach: Reach) => {
    if (!contender) return;
    const own: Claim = { by: contender, reach };
    for (const id of ids) if (pointers.has(id)) claims.set(id, own);
    for (const other of [...contenders]) if (takesFrom(own, other)) other.lose(ids);
  };
  function begin(event: PointerEvent) {
    if (
      disposed ||
      pointers.has(event.pointerId) ||
      (!options.secondaryButtons && event.pointerType === 'mouse' && event.button !== 0)
    )
      return;
    if (contender) {
      // Claimed on its way here by something further in, or the element is in other hands altogether.
      for (const [id, claim] of claims)
        if ((id === event.pointerId || claim.by.element === element) && takesFrom(claim, contender))
          return;
      // What the other fingers have come to move around this element, they go on moving. What
      // begins with this press is without them.
      if (!contender.joins)
        contender.lose(
          [...pointers.keys()].filter((id) => {
            const claim = claims.get(id);
            return claim && isAround(claim.by.element, element);
          }),
        );
      if (disposed) return;
    }
    follow(event.pointerId);
    push(event);
  }
  /**
   * Over a frame, a pointer that nothing has captured belongs to the frame, its release included. So
   * the page takes it while it is there: the page and not the element, because letting go of it
   * outside the element is no click on the element.
   */
  function onOver(event: PointerEvent) {
    if (options.capture === false || !isFrame(event.composedPath()[0])) return;
    try {
      page.documentElement.setPointerCapture?.(event.pointerId);
    } catch {}
  }
  function onMove(event: PointerEvent) {
    // The button is up and nothing said so. (Only the browser can be relied on to fill in `buttons`.)
    if (event.isTrusted && event.pointerType !== 'touch' && event.buttons === 0) {
      finish(event, true);
      return;
    }
    const whole = page.documentElement;
    if (
      event.target === whole &&
      whole.hasPointerCapture?.(event.pointerId) &&
      ![...roots()].some((from) => isFrame(elementAt(from, event.clientX, event.clientY)))
    )
      whole.releasePointerCapture(event.pointerId);
    const actual = coalesce && event.getCoalescedEvents ? event.getCoalescedEvents() : [];
    const predicted = predict && event.getPredictedEvents ? event.getPredictedEvents() : [];
    // Any sample may be the last: a handler can dispose of the session.
    for (const sample of actual.length ? actual : [event])
      if (pointers.has(event.pointerId)) push(sample);
    for (const sample of predicted) if (pointers.has(event.pointerId)) push(sample, true);
  }
  function onLost(event: PointerEvent) {
    // Only what this element was given can be taken from it. The browser captures every touch for
    // the element it lands on, and that ends as soon as a gesture anywhere asks for the pointer. When
    // the touch landed in a shadow root of this element, that looks like a loss of its own.
    const id = event.pointerId;
    if (event.target === element && captors.get(id) === element && !element.hasPointerCapture?.(id))
      finish(event, true);
  }
  function cancelAll() {
    for (const [id, history] of [...pointers]) if (pointers.has(id)) end(history.at(-1)!, true);
  }
  function onVisibility() {
    if (page.visibilityState === 'hidden') cancelAll();
  }
  const onDown = begin as EventListener;
  if (options.listen !== false) element.addEventListener('pointerdown', onDown, listenerOptions);
  return {
    pointers,
    preventScroll,
    capture,
    claim,
    start: begin,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAll();
      preventScroll(false);
      if (options.listen !== false)
        element.removeEventListener('pointerdown', onDown, listenerOptions);
      // `preventScroll` above has already let go of `user-select`.
      if (styled) requestTouchAction(styled, owner, undefined);
    },
  };
}
