type MotionPrimitive = number | string | boolean;
type MotionValueShape = MotionPrimitive | MotionPrimitive[] | {
    [key: string]: MotionValueShape | undefined;
};
declare const mix: (from: number, to: number, progress: number) => number;
/**
 * Mix two values of the same shape. Numbers, single lengths (`'10px'`), colours
 * (hex, `rgb()`, `hsl()`), strings that differ only in their numbers and colours
 * (`'0 4px 12px #0003'`), arrays and objects interpolate; anything else holds `from`
 * until `progress` reaches 1.
 * A bare number against a length takes the length's unit. Inside a longer string the unit is part
 * of the text, so a zero needs one there: `'0px 0px'` and not `'0 0'` to go to `'4px 8px'`.
 */
declare function interpolate<T extends MotionValueShape>(from: T, to: T, progress: number): T;

export { type MotionValueShape as M, type MotionPrimitive as a, interpolate as i, mix as m };
