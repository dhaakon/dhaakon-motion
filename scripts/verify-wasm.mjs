// Fails when the committed Wasm artifact cannot be shown to come from the committed Rust
// source. Needs only Node; `--rebuild` additionally rebuilds with the pinned toolchain and
// compares bytes. Part of `npm run check`, so it gates publishing.
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './setup-rust.mjs';
import {
  artifactFiles,
  embeddedHostPaths,
  hashArtifacts,
  hashSources,
  manifestFormat,
  moduleVersions,
  readManifest,
  recipe,
  toolchain,
} from './wasm-manifest.mjs';

const problems = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let manifest;
try {
  manifest = readManifest();
} catch (error) {
  problems.push(error.message);
}

if (manifest) {
  if (manifest.format !== manifestFormat)
    problems.push(`manifest format is ${manifest.format}; expected ${manifestFormat}`);
  const { sources, sourceSha256 } = hashSources();
  if (!same(sources, manifest.sources))
    problems.push('the set of Rust build inputs changed since the artifact was built');
  else if (sourceSha256 !== manifest.sourceSha256)
    problems.push(
      `Rust sources changed since the artifact was built (manifest ${String(manifest.sourceSha256).slice(0, 12)}…, now ${sourceSha256.slice(0, 12)}…)`,
    );
  if (!same(recipe, manifest.recipe))
    problems.push('the build recipe changed since the artifact was built');
  for (const [key, expected] of Object.entries(toolchain)) {
    if (manifest[key] !== expected)
      problems.push(`manifest ${key} is ${manifest[key]}; the scripts pin ${expected}`);
  }
  const pinnedChannel = readFileSync(join(root, 'rust-toolchain.toml'), 'utf8').match(
    /^channel\s*=\s*"([^"]+)"/m,
  )?.[1];
  if (pinnedChannel !== toolchain.rustToolchain)
    problems.push(
      `rust-toolchain.toml pins ${pinnedChannel}; the scripts pin ${toolchain.rustToolchain}`,
    );
  const pinnedBindgen = readFileSync(join(root, 'Cargo.toml'), 'utf8').match(
    /^wasm-bindgen\s*=\s*"=([^"]+)"/m,
  )?.[1];
  if (pinnedBindgen !== toolchain.wasmBindgen)
    problems.push(
      `Cargo.toml pins wasm-bindgen ${pinnedBindgen}; the scripts pin ${toolchain.wasmBindgen}`,
    );

  const missing = artifactFiles.filter((path) => !existsSync(join(root, path)));
  if (missing.length) problems.push(`missing artifacts: ${missing.join(', ')}`);
  else {
    const artifacts = hashArtifacts();
    for (const path of artifactFiles) {
      if (!same(artifacts[path], manifest.artifacts?.[path]))
        problems.push(`${path} does not match the manifest`);
    }
    if (!same(Object.keys(manifest.artifacts ?? {}).sort(), [...artifactFiles].sort()))
      problems.push('the manifest lists a different set of artifacts');
    // Everything in wasm/ is either a listed artifact, the manifest, or a hand-written loader.
    const allowed = new Set([
      ...artifactFiles.map((path) => path.slice('wasm/'.length)),
      'manifest.json',
      'index.js',
      'node.js',
      'index.d.ts',
      'node.d.ts',
    ]);
    const stray = readdirSync(join(root, 'wasm')).filter((name) => !allowed.has(name));
    if (stray.length) problems.push(`unexpected files in wasm/: ${stray.join(', ')}`);
    const leaked = embeddedHostPaths(readFileSync(join(root, 'wasm/motion_wasm_bg.wasm')));
    if (leaked.length) problems.push(`the binary embeds build-machine paths: ${leaked.join(', ')}`);
    try {
      const versions = await moduleVersions();
      for (const key of ['abiVersion', 'irVersion', 'binaryVersion']) {
        if (versions[key] !== manifest[key])
          problems.push(
            `the binary reports ${key} ${versions[key]}; the manifest says ${manifest[key]}`,
          );
      }
    } catch (error) {
      problems.push(`the binary does not instantiate: ${error.message}`);
    }
  }
}

if (!problems.length && process.argv.includes('--rebuild')) {
  const { buildInto } = await import('./build-wasm.mjs');
  const work = mkdtempSync(join(tmpdir(), 'dhaakon-motion-wasm-'));
  try {
    writeFileSync(join(work, 'package.json'), '{"type":"module","private":true}\n');
    buildInto(join(work, 'out'), { targetDir: join(work, 'target') });
    for (const path of artifactFiles) {
      const rebuilt = createHash('sha256')
        .update(readFileSync(join(work, 'out', path.slice('wasm/'.length))))
        .digest('hex');
      if (rebuilt !== manifest.artifacts[path].sha256)
        problems.push(`${path}: a fresh build produces different bytes`);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (problems.length) {
  console.error(
    `Wasm artifact verification failed:\n${problems.map((problem) => `  - ${problem}`).join('\n')}\nRebuild with: npm run build:wasm`,
  );
  process.exit(1);
}
console.log(
  `Wasm artifact verified: ${manifest.sources.length} Rust inputs (${manifest.sourceSha256.slice(0, 12)}…), ${artifactFiles.length} artifacts, ABI ${manifest.abiVersion}, IR ${manifest.irVersion}, binary ${manifest.binaryVersion}, no build-machine paths${process.argv.includes('--rebuild') ? ', byte-identical rebuild' : ''}.`,
);
