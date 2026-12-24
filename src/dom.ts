import { Track, type Keyframe, type TrackOptions } from './track';

export type MotionStyle = Record<string, number | string>;

/**
 * Every transform key, in the order they are written: move, turn, skew, then scale. The order is
 * fixed, so the result does not depend on which key was animated first, and a scale or a rotation
 * never changes how far `x` and `y` move the element.
 */
const TRANSFORM_ORDER = [
  'x',
  'y',
  'z',
  'rotate',
  'rotateX',
  'rotateY',
  'skewX',
  'skewY',
  'scale',
  'scaleX',
  'scaleY',
] as const;
const transformKeys = new Set<string>(TRANSFORM_ORDER);
const transformFunctions: Record<string, string> = {
  translateX: 'x',
  translateY: 'y',
  translateZ: 'z',
};
/** CSS properties whose numbers are not lengths; everything else gets `px`. */
const unitless = new Set([
  'animationIterationCount',
  'aspectRatio',
  'borderImageOutset',
  'borderImageSlice',
  'borderImageWidth',
  'boxFlex',
  'boxFlexGroup',
  'boxOrdinalGroup',
  'columnCount',
  'columns',
  'fillOpacity',
  'flex',
  'flexGrow',
  'flexNegative',
  'flexOrder',
  'flexPositive',
  'flexShrink',
  'floodOpacity',
  'fontSizeAdjust',
  'fontWeight',
  'gridArea',
  'gridColumn',
  'gridColumnEnd',
  'gridColumnSpan',
  'gridColumnStart',
  'gridRow',
  'gridRowEnd',
  'gridRowSpan',
  'gridRowStart',
  'lineClamp',
  'lineHeight',
  'opacity',
  'order',
  'orphans',
  'scale',
  'scaleX',
  'scaleY',
  'stopOpacity',
  'strokeDasharray',
  'strokeDashoffset',
  'strokeMiterlimit',
  'strokeOpacity',
  'strokeWidth',
  'tabSize',
  'widows',
  'zIndex',
  'zoom',
]);

const cssName = (key: string) =>
  key.startsWith('--') ? key : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

function transformFunction(key: string, value: number | string): string {
  const unit =
    key.startsWith('rotate') || key.startsWith('skew')
      ? 'deg'
      : key.startsWith('scale')
        ? ''
        : 'px';
  const name =
    key === 'x' ? 'translateX' : key === 'y' ? 'translateY' : key === 'z' ? 'translateZ' : key;
  return `${name}(${typeof value === 'number' ? `${value}${unit}` : value})`;
}
const transformList = (values: MotionStyle) =>
  TRANSFORM_ORDER.filter((key) => values[key] !== undefined)
    .map((key) => transformFunction(key, values[key]))
    .join(' ');
const cssValue = (key: string, value: number | string) =>
  typeof value !== 'number' || key.startsWith('--') || unitless.has(key)
    ? String(value)
    : `${value}px`;

/** The transform keys `writeStyle` has put on a node, and how the browser spells them inline. */
const written = new WeakMap<HTMLElement, { values: MotionStyle; inline: string }>();
/** A node's current transform keys. Anything else that has set the inline `transform` since is believed over the record. */
function transformValues(node: HTMLElement): MotionStyle {
  const record = written.get(node);
  return record && record.inline === node.style?.transform
    ? record.values
    : readInlineTransform(node);
}

/**
 * Write a `MotionStyle` value onto a DOM node: transform keys (`x`, `rotate`, `scale`, ...) collapse into one
 * `transform`, everything else is a CSS custom/standard property. A number becomes pixels unless the property
 * is unitless or a custom property (`--name`), which is written as given.
 *
 * Only the keys given change. Transform keys written before stay in the `transform`, so two tracks can animate
 * `x` and `rotate` of one node, and are always listed in the same order: `x`, `y`, `z`, rotation, skew, scale.
 */
export function writeStyle(node: HTMLElement, values: MotionStyle) {
  let transform: MotionStyle | undefined;
  for (const [key, value] of Object.entries(values)) {
    if (transformKeys.has(key)) (transform ??= { ...transformValues(node) })[key] = value;
    else node.style.setProperty(cssName(key), cssValue(key, value));
  }
  if (!transform) return;
  node.style.transform = transformList(transform);
  written.set(node, { values: transform, inline: node.style.transform });
}

/**
 * The same declarations `writeStyle` would make, as a style object keyed the way the
 * authored value was (camelCase or `--custom`): what a renderer needs to put a
 * `MotionStyle` into markup, so a server-rendered element starts in its first state.
 */
export function styleFor(values: MotionStyle): Record<string, string> {
  const style: Record<string, string> = {};
  for (const [key, value] of Object.entries(values))
    if (!transformKeys.has(key)) style[key] = cssValue(key, value);
  const transform = transformList(values);
  if (transform) style.transform = transform;
  return style;
}

/** The transform keys present in a node's inline `transform`, as `writeStyle` wrote them. */
function readInlineTransform(node: HTMLElement): MotionStyle {
  const values: MotionStyle = {};
  const inline = node.style?.transform;
  if (!inline) return values;
  for (const match of inline.matchAll(/([a-zA-Z]+)\(([^)]*)\)/g)) {
    const key = transformFunctions[match[1]] ?? match[1];
    if (!transformKeys.has(key)) continue;
    const text = match[2].trim();
    const numeric = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(px|deg)?$/i.exec(text);
    values[key] = numeric ? Number(numeric[1]) : text;
  }
  return values;
}

/**
 * Read a `MotionStyle`-shaped starting point off a node. Transform keys come from the node's inline
 * `transform` when `writeStyle` put them there, and otherwise read as identity (0, or 1 for scale): a
 * transform that comes from a stylesheet cannot be split back into keys. Other keys come from the
 * computed style, as a number when `target` asks for a number and the computed value is a pixel length.
 */
export function readStyle(node: HTMLElement, target: MotionStyle): MotionStyle {
  const computed = getComputedStyle(node);
  const inline = transformValues(node);
  const values: MotionStyle = {};
  for (const key of Object.keys(target)) {
    if (transformKeys.has(key)) {
      values[key] = inline[key] ?? (key.startsWith('scale') ? 1 : 0);
      continue;
    }
    const value = computed.getPropertyValue(cssName(key));
    const trimmed = value.trim();
    if (trimmed !== '' && !Number.isNaN(Number(trimmed))) values[key] = Number(trimmed);
    else if (typeof target[key] === 'number' && /^-?(?:\d+\.?\d*|\.\d+)px$/i.test(trimmed))
      values[key] = parseFloat(trimmed);
    else values[key] = value;
  }
  return values;
}

/** A `Track` whose `apply` writes `MotionStyle` keyframes onto a DOM node, for plain (non-React) code. */
export function styleTrack(
  node: HTMLElement,
  keyframes: Keyframe<MotionStyle>[],
  options: Omit<TrackOptions<MotionStyle>, 'keyframes' | 'apply' | 'target'> = {},
): Track<MotionStyle> {
  return new Track<MotionStyle>({
    ...options,
    keyframes,
    apply: (value) => writeStyle(node, value),
  });
}
