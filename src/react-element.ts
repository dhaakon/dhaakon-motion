// Internal to the React entry: what one `motion` element shows, and who is animating each part of it.
import {
  MotionValue,
  Tween,
  readStyle,
  styleFor,
  writeStyle,
  type MotionStyle,
  type TweenOptions,
} from '@dhaakon/motion';

export type ElementState = 'hover' | 'focus' | 'tap' | 'drag';
/** Where two states that are on set the same key, the later one here has it. */
const STATES: readonly ElementState[] = ['hover', 'focus', 'tap', 'drag'];
const AXES = ['x', 'y'] as const;

export interface ElementProps {
  initial?: MotionStyle | false;
  /** What the element goes to when no state says otherwise: `animate`, or what `whileInView` makes of it. */
  target?: MotionStyle;
  /** What each state asks for while it is on. */
  states: Partial<Record<ElementState, MotionStyle>>;
  reduced: boolean;
  transition(): Omit<TweenOptions<MotionStyle>, 'from' | 'to'>;
  onStart(): void;
  onComplete(): void;
}

const pick = (source: MotionStyle, keys: string[]): MotionStyle =>
  Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]]));
const isTransform = (key: string) => 'transform' in styleFor({ [key]: 1 });
const cssName = (key: string) =>
  key.startsWith('--') ? key : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** Inline declarations by name. The browser keeps a shorthand as the properties it stands for. */
type Declarations = Map<string, [value: string, priority: string]>;
const inlineOf = ({ style }: HTMLElement): Declarations =>
  new Map(
    Array.from(style, (name) => [
      name,
      [style.getPropertyValue(name), style.getPropertyPriority(name)],
    ]),
  );

/**
 * Three things move a `motion` element: `animate`, the states (`whileHover` and the others) and a
 * drag. Each key has one of them in charge at a time, so they never write the same key by turns.
 *
 * - `animate` takes its keys when it starts, except those that a state or a drag has hold of.
 * - A state has only the keys it sets itself. When it ends they go back to what `animate` says by
 *   then, or else to what they were. A key that nothing but the state has set is the page's: it is
 *   taken off the element again, so the stylesheet applies as before.
 * - A drag has the axes it moves along until `animate` next starts. No state can set those.
 */
export class ElementMotion {
  node: HTMLElement | null = null;
  /** The latest render's. Read when something happens, so nothing goes to a target that has changed since. */
  props!: ElementProps;
  /** Every value written to the element and not taken off again. */
  private shown: MotionStyle = {};
  private writers = new Map<string, object>();
  private on = new Set<ElementState>();
  /** What the states that are on ask for together. */
  private held: MotionStyle = {};
  /** What the keys a state has were before it, until the way back is finished. */
  private before: MotionStyle = {};
  /**
   * Those of them that are the page's: nothing else here had set them. With each, what was inline on
   * the element without it, and what this last wrote there.
   */
  private borrowed = new Map<string, { page: Declarations; wrote?: string }>();
  private running = new Set<Tween<MotionStyle>>();
  private values: { x?: MotionValue<number>; y?: MotionValue<number> } = {};
  /** The values of the axes that can be dragged now. */
  private drags: { x?: MotionValue<number>; y?: MotionValue<number> } = {};

  /** Put the element in its first state. */
  place() {
    const { initial } = this.props;
    if (initial) this.show(pick(initial, this.free(initial)));
  }

  /** Animate to the target from wherever the element is. Returns what calls it off. */
  animate(): (() => void) | undefined {
    const { node, props } = this;
    const { target } = props;
    if (!node || !target) return;
    const keys = Object.keys(target);
    // What was written here wins over what can be measured: a transform cannot be read back.
    const from = { ...readStyle(node, target), ...pick(this.shown, keys) };
    const writer = {};
    for (const key of this.free(target)) {
      this.writers.set(key, writer);
      this.borrowed.delete(key);
      delete this.before[key];
      if (key === 'x' || key === 'y') this.drags[key]?.stop();
    }
    if (props.reduced) {
      this.write(writer, target);
      props.onComplete();
      return;
    }
    const tween = new Tween<MotionStyle>({
      ...props.transition(),
      from,
      to: target,
      onStart: () => this.props.onStart(),
      onUpdate: (value) => this.write(writer, value),
      onComplete: () => this.props.onComplete(),
    }).play();
    return () => {
      tween.cancel();
    };
  }

  set(state: ElementState, on: boolean) {
    if (this.on.has(state) === on) return;
    if (on) this.on.add(state);
    else this.on.delete(state);
    if (state === 'drag' && on)
      for (const axis of AXES) if (this.drags[axis]) this.writers.set(axis, this.drags);
    this.update();
  }

  /** Bring the element in line with the states that are on and what they ask for now. */
  update() {
    const { node, props } = this;
    if (!node) return;
    const held: MotionStyle = {};
    for (const state of STATES) if (this.on.has(state)) Object.assign(held, props.states[state]);
    for (const axis of AXES) if (this.drags[axis]) delete held[axis];

    const to: MotionStyle = {};
    for (const [key, value] of Object.entries(held)) {
      if (this.held[key] === value) continue;
      this.hold(node, key, value);
      to[key] = value;
    }
    const released = Object.keys(this.held).filter((key) => !(key in held));
    for (const key of released) to[key] = this.restOf(node, key);
    this.held = held;
    const keys = Object.keys(to);
    if (!keys.length) return;

    const writer = {};
    for (const key of keys) this.writers.set(key, writer);
    const finish = () => {
      for (const key of released) if (this.writers.get(key) === writer) this.giveBack(key);
    };
    if (props.reduced) {
      this.write(writer, to);
      finish();
      return;
    }
    const tween: Tween<MotionStyle> = new Tween<MotionStyle>({
      ...props.transition(),
      // A change of state happens once, and forwards.
      repeat: 0,
      direction: 'normal',
      from: pick(this.shown, keys),
      to,
      onUpdate: (value) => this.write(writer, value),
      onComplete: () => {
        this.running.delete(tween);
        finish();
      },
    });
    this.running.add(tween);
    tween.play();
  }

  /**
   * Connect the values a drag along `axes` moves the element with, and return them. They follow
   * whatever else moves it, so a drag starts from where the element is.
   */
  connect(axes: ReadonlyArray<'x' | 'y'>) {
    const disposers = axes.map((axis) => {
      const value = (this.values[axis] ??= new MotionValue<number>(0));
      const shown = this.shown[axis] ?? (this.node && readStyle(this.node, { [axis]: 0 })[axis]);
      const at = Number(shown) || 0;
      // They are equal when only the binding has been made anew, and then a glide goes on.
      if (value.get() !== at) {
        value.stop();
        value.set(at);
      }
      this.drags[axis] = value;
      return value.subscribe(() => {
        if (value.get() !== this.shown[axis]) this.show({ [axis]: value.get() });
      });
    });
    const { x, y } = this.drags;
    return {
      x,
      y,
      disconnect: () => {
        disposers.forEach((dispose) => dispose());
        this.drags = {};
      },
    };
  }

  dispose() {
    for (const tween of this.running) tween.cancel();
    this.running.clear();
    this.values.x?.stop();
    this.values.y?.stop();
  }

  /** The keys of `values` that no state and no drag in progress has hold of. */
  private free(values: MotionStyle) {
    const dragging = this.on.has('drag');
    return Object.keys(values).filter(
      (key) => !(key in this.held) && !(dragging && key in this.drags),
    );
  }
  private write(writer: object, values: MotionStyle) {
    this.show(
      pick(
        values,
        Object.keys(values).filter((key) => this.writers.get(key) === writer),
      ),
    );
  }
  private show(values: MotionStyle) {
    Object.assign(this.shown, values);
    const { node } = this;
    if (node) {
      const loans = Object.keys(values).filter((key) => this.borrowed.has(key));
      for (const key of loans) this.notice(node, key);
      writeStyle(node, values);
      for (const key of loans)
        this.borrowed.get(key)!.wrote = node.style.getPropertyValue(cssName(key));
    }
    for (const axis of AXES) {
      const value = values[axis];
      const drag = this.drags[axis];
      if (drag && typeof value === 'number' && drag.get() !== value) drag.set(value);
    }
  }

  /** Remember what a key was when a state first takes it. */
  private hold(node: HTMLElement, key: string, value: number | string) {
    if (!(key in this.shown)) {
      Object.assign(this.shown, readStyle(node, { [key]: value }));
      if (!isTransform(key)) this.borrowed.set(key, { page: inlineOf(node) });
    }
    if (!(key in this.before)) this.before[key] = this.shown[key];
  }
  /** Where a key goes when no state has it any more. */
  private restOf(node: HTMLElement, key: string): number | string {
    const { target } = this.props;
    if (target && key in target) return target[key];
    if (!this.borrowed.has(key)) return this.before[key];
    // Look at what the page makes of it now, without the value written here.
    this.uncover(node, key);
    const rest = readStyle(node, { [key]: this.held[key] })[key];
    writeStyle(node, { [key]: this.shown[key] });
    return rest;
  }
  /** The way back is finished: a borrowed key is the page's again. */
  private giveBack(key: string) {
    const { target } = this.props;
    this.writers.delete(key);
    delete this.before[key];
    if (!this.borrowed.has(key)) return;
    if (!(target && key in target)) {
      delete this.shown[key];
      if (this.node) this.uncover(this.node, key);
    }
    this.borrowed.delete(key);
  }
  /** Anything but what was written here last: the page has set it since, and that is what it goes back to. */
  private notice(node: HTMLElement, key: string) {
    const loan = this.borrowed.get(key)!;
    if (loan.wrote !== undefined && loan.wrote !== node.style.getPropertyValue(cssName(key)))
      loan.page = inlineOf(node);
  }
  /** Take a borrowed key off the element, and put back what the page had there. */
  private uncover(node: HTMLElement, key: string) {
    this.notice(node, key);
    const { style } = node;
    const names = Array.from(style);
    style.removeProperty(cssName(key));
    for (const name of names) {
      const declared = this.borrowed.get(key)!.page.get(name);
      if (declared && !style.getPropertyValue(name)) style.setProperty(name, ...declared);
    }
  }
}
