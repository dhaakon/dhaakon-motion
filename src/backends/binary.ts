import { MotionWasmError } from './errors';
import { easingCode, ensureValidPlan, type NumericPlan } from './numeric';

const directions = ['normal', 'reverse', 'alternate', 'alternate-reverse'];
export const NUMERIC_BINARY_VERSION = 2;
const MAX_BYTES = 64 * 1024 * 1024;

/**
 * Creation-time DHM2 little-endian wire data for the Wasm kernel. The layout is
 * documented in `crates/motion-wasm/README.md`; the Rust decoder is its other half.
 * The plan passes its trust boundary once here: plans from `compileTracks` are
 * already trusted, anything else is validated in full.
 */
export function encodeNumericPlan(plan: NumericPlan): Uint8Array {
  ensureValidPlan(plan);
  const encoder = new TextEncoder();
  const ids = plan.tracks.map((track) => encoder.encode(track.id));
  let size = 12;
  for (let i = 0; i < plan.tracks.length; i++) {
    const track = plan.tracks[i];
    size += 4 + ids[i].length + 4 + 4 + 4 + 8 + 8 + 1;
    size += track.times.length * 8 + track.times.length * track.values[0].length * 8;
    for (const curve of track.easings) size += 2 + curve.args.length * 8;
    if (size > MAX_BYTES)
      throw new MotionWasmError(
        'RESOURCE_LIMIT',
        'plan exceeds the 64 MiB binary descriptor limit',
      );
  }
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  const u8 = (value: number) => {
    view.setUint8(offset, value);
    offset++;
  };
  const u32 = (value: number) => {
    view.setUint32(offset, value, true);
    offset += 4;
  };
  const i32 = (value: number) => {
    view.setInt32(offset, value, true);
    offset += 4;
  };
  const f64 = (value: number) => {
    view.setFloat64(offset, value, true);
    offset += 8;
  };
  bytes.set([68, 72, 77, 50]); // "DHM2"
  offset = 4;
  u32(NUMERIC_BINARY_VERSION);
  u32(plan.tracks.length);
  for (let i = 0; i < plan.tracks.length; i++) {
    const track = plan.tracks[i];
    u32(ids[i].length);
    bytes.set(ids[i], offset);
    offset += ids[i].length;
    u32(track.values[0].length);
    u32(track.times.length);
    i32(track.repeat);
    f64(track.delay);
    f64(track.repeatDelay);
    u8(directions.indexOf(track.direction));
    for (const time of track.times) f64(time);
    for (const value of track.values) for (const channel of value) f64(channel);
    for (const curve of track.easings) {
      u8(easingCode(curve.kind));
      u8(curve.args.length);
      for (const arg of curve.args) f64(arg);
    }
  }
  return bytes;
}
