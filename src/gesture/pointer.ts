import type { TouchAction } from './element-style';
import { openSession } from './session';

export type { TouchAction };
export type PointerType = 'mouse' | 'touch' | 'pen';
export interface PointerSample {
  id: number;
  type: PointerType;
  x: number;
  y: number;
  t: number;
  pressure: number;
  buttons: number;
  isPrimary: boolean;
  predicted?: boolean;
  native?: PointerEvent;
}
export interface SessionOptions {
  element: Element;
  /** Attach the element's own pointerdown listener. Disable for handle-only controls. */
  listen?: boolean;
  /**
   * Take the pointer for the element (`setPointerCapture`), so that its events keep coming over an
   * iframe and nothing else reacts to them. Default `true`. A session made with
   * `createPointerSession` takes it on the press, and with it the click that follows, which then
   * never reaches a button inside the element. An arena or a binding waits until a gesture has been
   * recognized.
   */
  capture?: boolean;
  /**
   * The `touch-action` the element gets while the session exists. Default `'none'`: every touch is
   * the session's. `'inherit'` leaves the element's own value alone. Sessions that share an element
   * give it the most restrictive of their values, and it gets its own value back when the last of
   * them is disposed.
   */
  touchAction?: TouchAction | 'inherit';
  passive?: boolean;
  predict?: boolean;
  coalesce?: boolean;
  secondaryButtons?: boolean;
  onSample(sample: PointerSample, pointers: ReadonlyMap<number, PointerSample[]>): void;
  onEnd(sample: PointerSample, cancelled: boolean): void;
}

export interface PointerSession {
  dispose(): void;
  pointers: ReadonlyMap<number, PointerSample[]>;
  preventScroll(active: boolean): void;
  /** Adopt a pointer that began on another element, such as a drag handle. */
  start(event: PointerEvent): void;
}

/**
 * Follow the pointers that go down on an element, from press to release, wherever they move in
 * between. This is the lowest layer: it decides nothing about what a press means. The recognizers
 * and the bindings are built on the same session, but take the pointer only once a gesture is
 * recognized, so that what is inside the element can still be clicked.
 */
export function createPointerSession(options: SessionOptions): PointerSession {
  const { dispose, pointers, preventScroll, start, capture } = openSession({
    ...options,
    onSample(sample, pointers) {
      options.onSample(sample, pointers);
      // The first sample of a pointer is its press.
      if (!sample.predicted && pointers.get(sample.id)?.length === 1) capture(sample.id);
    },
  });
  return { dispose, pointers, preventScroll, start };
}
