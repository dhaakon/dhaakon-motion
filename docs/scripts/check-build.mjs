import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

// Checks the built docs site: what the first load contains, what each route adds to it,
// and that the offline master is present. Every rule here is written against the source
// modules inside a chunk (`.vite/chunk-modules.json`, written by docs/vite.config.ts),
// not against chunk file names, and each rule first proves it can still match something.

const dist = new URL('../dist/', import.meta.url);
const read = async (path) => JSON.parse(await readFile(new URL(path, dist), 'utf8'));
const manifest = await read('.vite/manifest.json');
const chunkModules = await read('.vite/chunk-modules.json');
const registry = await readFile(new URL('../src/routes.ts', import.meta.url), 'utf8');

const pageNames = [...registry.matchAll(/import\('\.\/pages\/([^']+)'\)/g)].map(
  (match) => match[1],
);
const routeCount = [...registry.matchAll(/^\s*path: '/gm)].length;
assert(routeCount > 0, 'No routes found in docs/src/routes.ts');
assert.equal(
  pageNames.length,
  routeCount,
  `routes.ts has ${routeCount} routes but ${pageNames.length} lazy import('./pages/…') calls`,
);

/** A manifest entry and everything it imports statically: what the browser must fetch to run it. */
function staticClosure(key, seen = new Set()) {
  if (seen.has(key)) return seen;
  const chunk = manifest[key];
  assert(chunk, `Missing chunk: ${key}`);
  seen.add(key);
  for (const imported of chunk.imports ?? []) staticClosure(imported, seen);
  return seen;
}
const modulesOf = (key) => {
  const modules = chunkModules[manifest[key].file];
  assert(modules, `No module list for ${manifest[key].file}`);
  return modules;
};
const bytes = async (file) => (await stat(new URL(file, dist))).size;

const initial = staticClosure('index.html');
const everyModule = Object.values(chunkModules).flat();

// What must stay out of the first load. Each pattern is tested against repo-relative module paths.
const lazyOnly = [
  ['Three.js', /^node_modules\/three\//],
  ['the Wasm loader', /^wasm\//],
  ['the compiled entry', /^src\/(?:compiled\.ts$|backends\/)/],
  ['a feature page', /^docs\/src\/pages\//],
  ['a lab', /^docs\/src\/labs\//],
];
for (const [label, pattern] of lazyOnly) {
  assert(
    everyModule.some((module) => pattern.test(module)),
    `No built module matches ${pattern}; the check for ${label} tests nothing. Update the pattern.`,
  );
  for (const key of initial) {
    const eager = modulesOf(key).filter((module) => pattern.test(module));
    assert.deepEqual(eager, [], `${label} is part of the first load (${manifest[key].file})`);
  }
}

let raw = 0,
  gzip = 0;
for (const key of initial) {
  const content = await readFile(new URL(manifest[key].file, dist));
  raw += content.byteLength;
  gzip += gzipSync(content).byteLength;
}
// Recalibrated for @dhaakon/ui 0.5, whose provider and button are built on React Aria: the
// same site measured 322 kB / 103 kB gzip on 0.2 and 381 kB / 122 kB on 0.5.1.
assert(raw < 400_000, `Initial JS exceeds 400 kB budget: ${raw}`);
assert(gzip < 130_000, `Initial gzip JS exceeds 130 kB budget: ${gzip}`);
console.log(`Initial JS: ${(raw / 1000).toFixed(1)} kB / ${(gzip / 1000).toFixed(1)} kB gzip`);

let css = 0;
for (const key of initial) for (const file of manifest[key].css ?? []) css += await bytes(file);
assert(css > 0, 'The first load has no stylesheet; the CSS budget tests nothing');
// The kit ships one stylesheet for all of its layers; 0.5.1's is about 25 kB larger than 0.2's.
assert(css < 200_000, `Initial CSS exceeds 200 kB budget: ${css}`);
console.log(`Initial CSS: ${(css / 1000).toFixed(1)} kB`);

// What a route costs on top of the first load: its own chunk and every shared chunk it
// pulls in. The two WebGL routes carry Three.js and have their own, larger allowance.
const ROUTE_BUDGET = 110_000;
const routeBudgets = { ThreePage: 600_000, ProductionPage: 600_000 };
for (const name of Object.keys(routeBudgets))
  assert(pageNames.includes(name), `Budget exception for a page that no longer exists: ${name}`);
for (const name of pageNames) {
  const key = `src/pages/${name}.tsx`;
  assert(manifest[key]?.isDynamicEntry, `${name} must be a lazy page entry`);
  let size = 0;
  for (const dependency of staticClosure(key))
    if (!initial.has(dependency)) size += await bytes(manifest[dependency].file);
  const budget = routeBudgets[name] ?? ROUTE_BUDGET;
  assert(
    size < budget,
    `${name} adds ${size} bytes of JS to the first load; its budget is ${budget}`,
  );
  console.log(`${name}: ${(size / 1000).toFixed(1)} kB including shared chunks`);
}
for (const [name, budget] of Object.entries(routeBudgets)) {
  let size = 0;
  for (const dependency of staticClosure(`src/pages/${name}.tsx`))
    if (!initial.has(dependency)) size += await bytes(manifest[dependency].file);
  assert(
    size > ROUTE_BUDGET,
    `${name} fits the ordinary ${ROUTE_BUDGET}-byte budget; remove its ${budget}-byte exception`,
  );
}

// The /api page fetches this file; the build generates it from src/.
const reference = await read('api-reference.json');
assert(reference.entries.length > 0, 'api-reference.json lists no entry points');
for (const entry of reference.entries)
  assert(entry.exports.length > 0, `api-reference.json lists no exports for ${entry.name}`);
const referenceBytes = await bytes('api-reference.json');
assert(referenceBytes < 320_000, `api-reference.json exceeds 320 kB budget: ${referenceBytes}`);
console.log(
  `API reference: ${reference.entries.length} entry points, ${(referenceBytes / 1000).toFixed(1)} kB`,
);

assert(
  (await bytes('media/dhaakon-ink-signal-v2-1920x1080-24fps.mp4')) > 1_000_000,
  'Offline comparison video missing',
);
console.log(`PASS: ${pageNames.length} lazy pages; media present; ${fileURLToPath(dist)}`);
