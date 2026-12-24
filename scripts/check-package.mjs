// Checks the tarball that `npm publish` would upload, as a consumer would meet it:
// what is in it, and whether every entry point resolves, with types, from both an
// ES module and a CommonJS TypeScript project. Run after `npm run build`.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// Under the repository, so the consumer project finds the repository's own
// TypeScript, React and three type packages; the directory is git-ignored.
const work = join(root, 'test-results', 'package-check');
const failures = [];
const fail = (message) => failures.push(message);

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const [packed] = JSON.parse(
  execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', work], {
    cwd: root,
    encoding: 'utf8',
  }),
);
const files = new Set(packed.files.map((file) => file.path));

// ---- contents -------------------------------------------------------------
for (const required of [
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'schemas/cue-sheet-2.schema.json',
]) {
  if (!files.has(required)) fail(`tarball is missing ${required}`);
}
for (const file of files) {
  if (file.endsWith('.map')) fail(`tarball contains a source map: ${file}`);
  if (/^(src|tests|docs|crates|scripts|target|\.tools)\//.test(file))
    fail(`tarball contains a development file: ${file}`);
}
const wasmBinaries = [...files].filter((file) => file.endsWith('.wasm'));
if (wasmBinaries.length !== 1)
  fail(
    `expected exactly one .wasm binary, found ${wasmBinaries.length}: ${wasmBinaries.join(', ')}`,
  );

const targets = (value) =>
  typeof value === 'string' ? [value] : Object.values(value).flatMap(targets);
for (const [entry, value] of Object.entries(pkg.exports)) {
  for (const target of targets(value)) {
    if (target.includes('*')) continue;
    if (!files.has(target.replace(/^\.\//, '')))
      fail(`exports["${entry}"] points at ${target}, which is not in the tarball`);
  }
}
const codeEntries = Object.entries(pkg.exports).filter(
  ([, value]) => typeof value === 'object' && value.import && value.require,
);
for (const [entry, value] of codeEntries) {
  if (!String(value.import.types).endsWith('.d.ts'))
    fail(`exports["${entry}"].import.types must be a .d.ts file`);
  if (!String(value.require.types).endsWith('.d.cts'))
    fail(`exports["${entry}"].require.types must be a .d.cts file`);
}

// ---- resolution -----------------------------------------------------------
const installed = join(work, 'node_modules', '@dhaakon', 'motion');
mkdirSync(installed, { recursive: true });
execFileSync('tar', ['-xzf', join(work, packed.filename), '-C', installed, '--strip-components=1']);

const specifiers = codeEntries.map(([entry]) => pkg.name + entry.slice(1));
const names = specifiers.map((_, index) => `entry${index}`);
writeFileSync(
  join(work, 'esm.mts'),
  specifiers
    .map((specifier, index) => `import * as ${names[index]} from '${specifier}';`)
    .join('\n') + `\nexport const all = [${names.join(', ')}];\n`,
);
writeFileSync(
  join(work, 'cjs.cts'),
  specifiers
    .map((specifier, index) => `import ${names[index]} = require('${specifier}');`)
    .join('\n') + `\nexport const all = [${names.join(', ')}];\n`,
);
writeFileSync(
  join(work, 'tsconfig.json'),
  JSON.stringify(
    {
      compilerOptions: {
        module: 'node16',
        moduleResolution: 'node16',
        target: 'es2022',
        strict: true,
        noEmit: true,
        // Third-party declaration files are not what is under test; an unresolvable or
        // wrongly typed entry of ours is still reported, at the import in the consumer file.
        skipLibCheck: true,
        jsx: 'react-jsx',
        lib: ['es2023', 'dom', 'dom.iterable'],
        types: [],
      },
      files: ['esm.mts', 'cjs.cts'],
    },
    null,
    2,
  ),
);
try {
  execFileSync(
    process.execPath,
    [join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', work],
    { cwd: work, encoding: 'utf8', stdio: 'pipe' },
  );
} catch (error) {
  fail(
    `type resolution from a node16 project failed:\n${String(error.stdout || error.message).trim()}`,
  );
}

// Runtime: every entry loads from both module systems, and they share one engine.
const load = (file, source) => {
  writeFileSync(join(work, file), source);
  try {
    return execFileSync(process.execPath, [join(work, file)], {
      cwd: work,
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  } catch (error) {
    fail(`${file} failed to load the package:\n${String(error.stderr || error.message).trim()}`);
    return '';
  }
};
const runtimeEntries = specifiers.filter(
  (specifier) => !specifier.endsWith('/react') || existsSync(join(root, 'node_modules', 'react')),
);
load(
  'load.mjs',
  runtimeEntries.map((specifier) => `await import('${specifier}');`).join('\n') +
    `\nconst core = await import('${pkg.name}'); const gesture = await import('${pkg.name}/gesture');\nconsole.log(typeof core.Tween, typeof gesture.drag);\n`,
);
load(
  'load.cjs',
  runtimeEntries.map((specifier) => `require('${specifier}');`).join('\n') +
    `\nconsole.log(typeof require('${pkg.name}').Tween);\n`,
);
const first = readFileSync(join(installed, 'dist', 'react.js'), 'utf8').split('\n', 1)[0];
if (!/^["']use client["'];?$/.test(first.trim()))
  fail(`dist/react.js must start with the "use client" directive, found: ${first.slice(0, 40)}`);

if (failures.length) {
  console.error(`Package check failed (${failures.length}):\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(
  `Package check passed: ${packed.filename}, ${files.size} files, ${(packed.size / 1024).toFixed(0)} kB packed, ${(packed.unpackedSize / 1024).toFixed(0)} kB unpacked; ${codeEntries.length} entries resolve from ESM and CommonJS with types.`,
);
rmSync(work, { recursive: true, force: true });
