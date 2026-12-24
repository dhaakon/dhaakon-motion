export type MotionPrimitive = number | string | boolean;
// The object arm allows `| undefined` per key so a plain interface with optional properties
// (e.g. `{ position?: [number, number, number]; scale?: number }`) satisfies this structurally —
// `interpolate`'s object branch already treats a missing/undefined key on either side as "keep
// the other side's value", so this matches actual runtime behavior, not just the type checker.
export type MotionValueShape =
  MotionPrimitive | MotionPrimitive[] | { [key: string]: MotionValueShape | undefined };

const unit = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i;
/**
 * What can change inside a longer string, first match first: a custom property's name (never a
 * quantity, so it stays text), a hex colour, the start of a colour function, a number.
 */
const TEMPLATE_TOKEN =
  /(--[^\s,;:()]+)|(#[\da-f]+(?![\w-]))|((?:rgb|hsl)a?\()|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
/** Strings whose digits are names, not quantities. */
const OPAQUE = /url\(|["']/i;

type Rgba = [number, number, number, number];

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = (((h % 360) + 360) % 360) / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [channel(hue + 1 / 3) * 255, channel(hue) * 255, channel(hue - 1 / 3) * 255];
}

function parseColor(value: string): Rgba | null {
  const text = value.trim();
  const hex = text.match(/^#([\da-f]{3,8})$/i)?.[1];
  if (hex) {
    const expanded = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    if (expanded.length === 6 || expanded.length === 8)
      return [
        parseInt(expanded.slice(0, 2), 16),
        parseInt(expanded.slice(2, 4), 16),
        parseInt(expanded.slice(4, 6), 16),
        expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) / 255 : 1,
      ];
  }
  const rgb = text.match(
    /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i,
  );
  if (rgb)
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] == null ? 1 : Number(rgb[4])];
  const hsl = text.match(
    /^hsla?\(\s*(-?[\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:\s*[,/]\s*([\d.]+)(%)?)?\s*\)$/i,
  );
  if (hsl) {
    const alpha = hsl[4] == null ? 1 : Number(hsl[4]) / (hsl[5] ? 100 : 1);
    return [
      ...hslToRgb(
        Number(hsl[1]),
        Math.min(1, Number(hsl[2]) / 100),
        Math.min(1, Number(hsl[3]) / 100),
      ),
      alpha,
    ];
  }
  return null;
}

export const mix = (from: number, to: number, progress: number) => from + (to - from) * progress;

const formatNumber = (value: number) => Number(value.toFixed(5));

function mixColors(from: Rgba, to: Rgba, progress: number): string {
  const [r, g, b, a] = from.map((v, i) => mix(v, to[i], progress));
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number(a.toFixed(3))})`;
}

/** A string taken apart: `text[0] token[0] text[1] token[1] ... text[n]`. A token is a number or a colour. */
interface Template {
  text: string[];
  tokens: { source: string; value: number | Rgba }[];
}
function parseTemplate(value: string): Template {
  const template: Template = { text: [], tokens: [] };
  let textStart = 0;
  const token = (start: number, end: number, parsed: number | Rgba) => {
    template.text.push(value.slice(textStart, start));
    template.tokens.push({ source: value.slice(start, end), value: parsed });
    textStart = end;
  };
  // Shared and stateful, but every scan runs to the end of its string, which rewinds it.
  const pattern = TEMPLATE_TOKEN;
  for (let match = pattern.exec(value); match; match = pattern.exec(value)) {
    const [source, customName, hex, colorFunction] = match;
    if (customName) continue;
    if (!hex && !colorFunction) {
      token(match.index, pattern.lastIndex, Number(source));
      continue;
    }
    // A colour that cannot be parsed (`rgb(var(--r) 0 0)`) is ordinary text: a hex string stays
    // whole, and the arguments of a function are read on their own.
    const end = hex ? pattern.lastIndex : value.indexOf(')', pattern.lastIndex) + 1;
    const color = end > 0 ? parseColor(value.slice(match.index, end)) : null;
    if (!color) continue;
    token(match.index, end, color);
    pattern.lastIndex = end;
  }
  template.text.push(value.slice(textStart));
  return template;
}

/**
 * Two strings with the same text around the same sequence of numbers and colours, such as
 * `'10px 20px'` and `'30px 40px'`, two `transform` lists or two shadows: mix them one by one.
 */
function interpolateTemplate(from: string, to: string, progress: number): string | null {
  if (OPAQUE.test(from) || OPAQUE.test(to)) return null;
  const a = parseTemplate(from);
  const b = parseTemplate(to);
  if (
    !a.tokens.length ||
    a.tokens.length !== b.tokens.length ||
    a.text.some((part, index) => part !== b.text[index]) ||
    a.tokens.some((token, index) => typeof token.value !== typeof b.tokens[index].value)
  )
    return null;
  // Both ends are the authored strings, not a reformatting of them.
  if (progress === 0) return from;
  if (progress === 1) return to;
  let output = a.text[0];
  a.tokens.forEach((token, index) => {
    const target = b.tokens[index];
    output +=
      token.source === target.source
        ? token.source
        : typeof token.value === 'number'
          ? formatNumber(mix(token.value, target.value as number, progress))
          : mixColors(token.value, target.value as Rgba, progress);
    output += a.text[index + 1];
  });
  return output;
}

/**
 * Mix two values of the same shape. Numbers, single lengths (`'10px'`), colours
 * (hex, `rgb()`, `hsl()`), strings that differ only in their numbers and colours
 * (`'0 4px 12px #0003'`), arrays and objects interpolate; anything else holds `from`
 * until `progress` reaches 1.
 * A bare number against a length takes the length's unit. Inside a longer string the unit is part
 * of the text, so a zero needs one there: `'0px 0px'` and not `'0 0'` to go to `'4px 8px'`.
 */
export function interpolate<T extends MotionValueShape>(from: T, to: T, progress: number): T {
  if (typeof from === 'number' && typeof to === 'number') return mix(from, to, progress) as T;
  if (typeof from === 'string' && typeof to === 'string') {
    const fromColor = parseColor(from);
    const toColor = parseColor(to);
    if (fromColor && toColor) return mixColors(fromColor, toColor, progress) as T;
    const a = from.match(unit);
    const b = to.match(unit);
    if (a && b) {
      // A unitless zero is zero in any unit.
      const shared =
        a[2] === b[2]
          ? a[2]
          : !a[2] && Number(a[1]) === 0
            ? b[2]
            : !b[2] && Number(b[1]) === 0
              ? a[2]
              : null;
      if (shared != null)
        return `${formatNumber(mix(Number(a[1]), Number(b[1]), progress))}${shared}` as T;
    } else if (!fromColor && !toColor) {
      const mixed = interpolateTemplate(from, to, progress);
      if (mixed != null) return mixed as T;
    }
    return (progress < 1 ? from : to) as T;
  }
  if (typeof from === 'string' && typeof to === 'number') {
    const a = from.match(unit);
    if (a) return `${formatNumber(mix(Number(a[1]), to, progress))}${a[2]}` as T;
  }
  if (typeof from === 'number' && typeof to === 'string') {
    const b = to.match(unit);
    if (b) return `${formatNumber(mix(from, Number(b[1]), progress))}${b[2]}` as T;
  }
  if (Array.isArray(from) && Array.isArray(to)) {
    const length = Math.max(from.length, to.length);
    const output = new Array<MotionPrimitive>(length);
    for (let index = 0; index < length; index += 1) {
      const a = from[index];
      const b = to[index];
      output[index] = a === undefined ? b : b === undefined ? a : interpolate(a, b, progress);
    }
    return output as T;
  }
  if (
    from &&
    to &&
    typeof from === 'object' &&
    typeof to === 'object' &&
    !Array.isArray(from) &&
    !Array.isArray(to)
  ) {
    const output: Record<string, MotionValueShape> = {};
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      if (key === '__proto__') continue;
      const a = (from as Record<string, MotionValueShape>)[key];
      const b = (to as Record<string, MotionValueShape>)[key];
      output[key] = a == null ? b : b == null ? a : interpolate(a, b, progress);
    }
    return output as T;
  }
  return (progress < 1 ? from : to) as T;
}
