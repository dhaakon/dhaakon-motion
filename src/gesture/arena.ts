import { strictestTouchAction } from './element-style';
import type { PointerSample, PointerSession, SessionOptions } from './pointer';
import type { GestureEvent, Recognizer, RecognizerSession } from './recognizers';
import { isAround, openSession, type OwnedSession } from './session';

/** The arenas with a pointer down, on whatever element. */
const engaged = new Set<GestureArena>();

/** Whether a recognizer reads movement, which the browser's own drag and drop would take from it. */
const readsMovement = (recognizer: Recognizer) =>
  recognizer.preventsScroll || recognizer.kind === 'pan' || recognizer.kind === 'swipe';
/** Whether a recognizer is for a pointer that stays where it went down. */
const needsStillness = (recognizer: Recognizer) =>
  recognizer.kind === 'tap' || recognizer.kind === 'longPress';
/** Whether a pointer is part of the recognizer's gesture. The built-in ones know; for any other, all of them are. */
const follows = (recognizer: Recognizer, id: number) =>
  (recognizer as Recognizer & { follows?(id: number): boolean }).follows?.(id) ?? true;

/**
 * The `touch-action` a set of recognizers needs on its element: the most restrictive of what each
 * asks for. Taps, presses and long presses ask only for `manipulation`, so the element still
 * scrolls and pinch-zooms. A pan or swipe along one axis leaves the other axis to the browser.
 * Only a recognizer that needs both axes (pinch, rotate, a pan or swipe in any direction) makes it
 * `none`. When none of them reads touch at all (hover, wheel) the element is left as it is.
 */
function touchActionFor(recognizers: Recognizer[]): SessionOptions['touchAction'] {
  const needed = strictestTouchAction(
    recognizers.map(
      (recognizer) =>
        recognizer.touchAction ?? (recognizer.preventsScroll ? 'none' : 'manipulation'),
    ),
  );
  return needed === 'auto' ? 'inherit' : needed;
}

/**
 * Decides which of several recognizers on one element gets a gesture. The first to claim it wins,
 * and the others in the arena are cancelled.
 *
 * Between elements it is a matter of pointers. What has claimed one keeps it until it is let go of:
 * for the arenas on ancestors it is gone, unless the winner has `propagate` set, while a gesture
 * made there with other pointers goes on. A claim also calls off a tap or long press of the pointer
 * in any other arena on the element or inside it, because a drag is not a tap, and a gesture of two
 * fingers takes them from a drag inside that has not begun. Several arenas on one element run side
 * by side.
 *
 * Until something claims a pointer it is not captured, so buttons and links inside the element work
 * as they always do.
 */
export class GestureArena {
  readonly session: PointerSession;
  /** The same session with the controls that are not public. */
  private readonly owned: OwnedSession;
  private winner?: Recognizer;
  /** Set when everything has been called off, for a loop over the recognizers whose handlers may do that. */
  private calledOff = false;
  private allowNativeDrag?: () => void;
  private disposed = false;
  private extras: Array<() => void> = [];
  /** `options.touchAction` overrides the value the recognizers would otherwise be given: see `touchActionFor`. */
  constructor(
    readonly element: Element,
    readonly recognizers: Recognizer[],
    options: Omit<Partial<SessionOptions>, 'element' | 'onSample' | 'onEnd'> = {},
  ) {
    for (const recognizer of recognizers) {
      if (recognizer.attach) this.extras.push(recognizer.attach(element));
      // Long press is the one built-in whose claim happens asynchronously,
      // without an onMove verdict for the arena to observe.
      if (recognizer.kind === 'longPress')
        this.extras.push(
          recognizer.subscribe((event) => {
            if (event.phase === 'began' && recognizer.state === 'began' && !this.winner)
              this.claim(recognizer);
          }),
        );
    }
    this.session = this.owned = openSession({
      element,
      ...options,
      touchAction: options.touchAction ?? touchActionFor(recognizers),
      contest: {
        joins: recognizers.some((recognizer) => recognizer.propagate && readsMovement(recognizer)),
      },
      onSample: (sample, pointers) => this.handleSample(sample, { pointers }),
      onEnd: (sample, cancelled) => this.handleEnd(sample, cancelled),
    });
  }
  /** Let a recognizer win now, without waiting for its claim. Does nothing while no pointer is down. */
  settle(recognizer: Recognizer) {
    if (!this.recognizers.includes(recognizer))
      throw new Error('GestureArena.settle: recognizer is not in this arena');
    if (this.session.pointers.size) this.claim(recognizer);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.session.dispose();
    this.disengage();
    this.extras.forEach((dispose) => dispose());
    this.cancel();
  }
  cancel(except?: Recognizer) {
    for (const recognizer of this.recognizers)
      if (recognizer !== except && recognizer.state !== 'cancelled' && recognizer.state !== 'ended')
        recognizer.cancel();
    if (except) return;
    this.winner = undefined;
    this.calledOff = true;
  }
  private handleSample(sample: PointerSample, session: RecognizerSession) {
    if (sample.predicted) return;
    const history = session.pointers.get(sample.id) ?? [];
    if (history.length === 1) {
      this.engage();
      if (this.winner) return;
      this.calledOff = false;
      for (const recognizer of this.recognizers) {
        // What begins with the press has handlers, and they can settle the matter or call it off.
        if (this.winner && this.winner !== recognizer) continue;
        recognizer.onDown(sample, session);
        if (this.calledOff) return;
      }
      return;
    }
    if (this.winner) {
      this.winner.onMove(sample, session);
      return;
    }
    const claims: Recognizer[] = [];
    for (const recognizer of this.recognizers)
      if (
        recognizer.state === 'possible' ||
        recognizer.state === 'began' ||
        recognizer.state === 'changed'
      ) {
        const verdict = recognizer.onMove(sample, session);
        if (verdict === 'claim') claims.push(recognizer);
        else if (verdict === 'yield') recognizer.cancel();
      }
    // A handler of its first event can have called a gesture off.
    const [first] = claims
      .filter((recognizer) => recognizer.state !== 'cancelled')
      .sort((a, b) => b.priority - a.priority);
    if (first) this.claim(first);
  }
  private handleEnd(sample: PointerSample, cancelled: boolean) {
    const context = { pointers: this.session.pointers };
    const winner = this.winner;
    if (cancelled) {
      for (const recognizer of this.recognizers)
        if (follows(recognizer, sample.id) && !isOver(recognizer)) recognizer.cancel();
    } else if (winner) {
      winner.onUp(sample, context);
      if (isOver(winner) && readsMovement(winner)) this.ignoreClick();
    } else {
      const possible = this.recognizers
        .filter(
          (recognizer) =>
            recognizer.state === 'possible' ||
            recognizer.state === 'began' ||
            recognizer.state === 'changed',
        )
        .sort((a, b) => b.priority - a.priority);
      for (const recognizer of possible) if (!isOver(recognizer)) recognizer.onUp(sample, context);
      const ended = possible.find((recognizer) => recognizer.state === 'ended');
      if (ended) {
        this.cancel(ended);
        if (readsMovement(ended)) this.ignoreClick();
      }
    }
    // A gesture ends with the pointer it followed. Another one may still be down; the next to land
    // starts afresh.
    const last = this.session.pointers.size <= 1;
    if (this.winner && (last || isOver(this.winner))) this.winner = undefined;
    if (last) this.disengage();
  }
  private claim(recognizer: Recognizer) {
    this.winner = recognizer;
    const all = [...this.session.pointers.keys()];
    const its = all.filter((id) => follows(recognizer, id));
    // A recognizer that was settled on by hand may not have heard of the press yet.
    const ids = its.length ? its : all;
    if (recognizer.preventsScroll) this.session.preventScroll(true);
    this.owned.claim(ids, {
      around: !recognizer.propagate,
      inside: ids.length > 1,
      same: false,
    });
    ids.forEach((id) => this.owned.capture(id));
    this.cancel(recognizer);
    // What becomes of ancestors is up to `propagate`.
    for (const other of [...engaged])
      if (other !== this && !isAround(other.element, this.element)) other.callOff(ids);
    this.element.dispatchEvent(
      new CustomEvent('dhaakon-motion:arena', {
        bubbles: true,
        detail: { state: 'claimed', kind: recognizer.kind, priority: recognizer.priority },
      }),
    );
  }
  /** These pointers turned out to be moving something else: they are no tap or long press here either. */
  private callOff(ids: number[]) {
    const mine = ids.filter((id) => this.session.pointers.has(id));
    for (const recognizer of this.recognizers)
      if (
        needsStillness(recognizer) &&
        recognizer !== this.winner &&
        !isOver(recognizer) &&
        mine.some((id) => follows(recognizer, id))
      )
        recognizer.cancel();
  }
  private engage() {
    if (engaged.has(this)) return;
    engaged.add(this);
    if (this.recognizers.some(readsMovement)) this.allowNativeDrag = refuseNativeDrag(this.element);
  }
  private disengage() {
    if (!engaged.delete(this)) return;
    this.allowNativeDrag?.();
    this.allowNativeDrag = undefined;
  }
  /**
   * A pointer that has dragged something is let go of with a click all the same, on the element that
   * has captured it. Handlers get it, but by itself it does nothing: a link is not followed and a
   * form is not submitted.
   */
  private ignoreClick() {
    const page = this.element.ownerDocument;
    // From outside a closed shadow root one cannot tell what in it was clicked.
    const root = this.element.getRootNode();
    const ignore = (event: Event) => {
      // `detail` is 0 for a click that no pointer made.
      if ((event as MouseEvent).detail && event.composedPath().includes(this.element))
        event.preventDefault();
    };
    const stop = () => {
      root.removeEventListener('click', ignore, true);
      page.removeEventListener('pointerdown', stop, true);
    };
    root.addEventListener('click', ignore, true);
    // The click comes at once from a mouse and may take a moment from a finger. After the next press
    // it belongs to that one.
    page.addEventListener('pointerdown', stop, true);
    setTimeout(stop, 300);
  }
}

const isOver = (recognizer: Recognizer) =>
  recognizer.state === 'ended' || recognizer.state === 'cancelled';

/**
 * Pressing on an image, a link or selected text and moving starts the browser's own drag and drop,
 * which cancels the pointer a few pixels into the gesture. Something marked `draggable="true"` was
 * meant to be dragged that way, and still is. Returns a function that stops refusing.
 */
function refuseNativeDrag(element: Element) {
  const page = element.ownerDocument;
  const root = element.getRootNode();
  const wanted = (node: EventTarget) =>
    (node as Partial<Element>).getAttribute?.('draggable') === 'true';
  const refuse = (event: Event) => {
    // What is in a closed shadow root shows only from within it, so there the root's listener decides.
    if (event.currentTarget !== root && event.target === (root as Partial<ShadowRoot>).host) return;
    if (!event.composedPath().some(wanted)) event.preventDefault();
  };
  for (const target of [page, root]) target.addEventListener('dragstart', refuse, true);
  return () => {
    for (const target of [page, root]) target.removeEventListener('dragstart', refuse, true);
  };
}

export function createGestureArena(
  element: Element,
  recognizers: Recognizer[],
  options?: Omit<Partial<SessionOptions>, 'element' | 'onSample' | 'onEnd'>,
) {
  return new GestureArena(element, recognizers, options);
}

/**
 * Let a pan share an element with native scrolling: it claims only a drag that starts with
 * `scroller` at the given edge and pulls away from it (down from the top, up from the bottom), and
 * yields everything else to the scroll. Call this before the recognizer is given to an arena: a
 * cooperating pan asks for a `touch-action` that keeps the element scrollable, and the arena reads
 * that when it is created.
 */
export function cooperateWithScroll(
  recognizer: Recognizer<'pan'>,
  scroller: Element,
  options: { edge: 'top' | 'bottom' | 'both' },
) {
  const pan = recognizer as Recognizer<'pan'> & {
    scrollGuard?: (event: GestureEvent<'pan'>) => boolean;
  };
  pan.scrollGuard = (event) => {
    const node = scroller as HTMLElement;
    const atTop = node.scrollTop <= 0;
    const atBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 1;
    const down = event.offset.y > 0;
    const up = event.offset.y < 0;
    return (
      ((options.edge === 'top' || options.edge === 'both') && atTop && down) ||
      ((options.edge === 'bottom' || options.edge === 'both') && atBottom && up)
    );
  };
  return recognizer;
}
