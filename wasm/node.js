// Hand-written loader for Node (selected by the `node` export condition, which Deno and Bun
// also honour). Node's `fetch` cannot read `file:` URLs, so local binaries are read from disk.
import { readFile } from 'node:fs/promises';
import { loadMotionWasm as instantiate } from './index.js';

let instance;

/** As `./index.js`, but the default source and any `file:` URL are read with `node:fs`. */
export function loadMotionWasm(source) {
  instance ??= (async () => {
    if (source === undefined) source = new URL('./motion_wasm_bg.wasm', import.meta.url);
    if (typeof source === 'string' && source.startsWith('file:')) source = new URL(source);
    if (source instanceof URL && source.protocol === 'file:') source = await readFile(source);
    return instantiate(source);
  })().catch((error) => {
    instance = undefined;
    throw error;
  });
  return instance;
}
