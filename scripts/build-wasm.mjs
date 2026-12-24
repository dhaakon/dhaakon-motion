import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bindgen, bindgenVersion, cargo, root } from './setup-rust.mjs';
import {
  artifactFiles, buildEnv, embeddedHostPaths, hashArtifacts, hashSources, manifestFormat, manifestPath,
  moduleVersions, recipe, rustcVersion, toolchain, wasmTarget,
} from './wasm-manifest.mjs';

/** Build one binary and its ESM glue into `outDir`. Used here and by `verify-wasm.mjs --rebuild`. */
export function buildInto(outDir, { base = root, cargoHome, targetDir } = {}) {
  if (!existsSync(cargo) || !existsSync(bindgen)) {
    throw new Error('Missing project-local Rust tools. Run node scripts/setup-rust.mjs first.');
  }
  const actual = execFileSync(bindgen, ['--version'], { encoding: 'utf8' }).trim();
  if (actual !== `wasm-bindgen ${bindgenVersion}`) throw new Error(`Expected wasm-bindgen ${bindgenVersion}; got ${actual}.`);
  const env = buildEnv(base, cargoHome, targetDir ? { CARGO_TARGET_DIR: targetDir } : {});
  execFileSync(cargo, recipe.cargo, { cwd: base, env, stdio: 'inherit' });
  const input = join(targetDir ?? join(base, 'target'), wasmTarget, 'release/motion_wasm.wasm');
  mkdirSync(outDir, { recursive: true });
  execFileSync(bindgen, recipe.bindgen.map((arg) => arg.replace('<INPUT>', input).replace('<OUT>', outDir)), { cwd: base, env, stdio: 'inherit' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const out = join(root, 'wasm');
  // One binary and one loader set: remove the old per-target folders and any stale generated file.
  for (const stale of ['web', 'node']) rmSync(join(out, stale), { recursive: true, force: true });
  for (const file of artifactFiles) rmSync(join(root, file), { force: true });
  buildInto(out);
  const leaked = embeddedHostPaths(readFileSync(join(out, 'motion_wasm_bg.wasm')));
  if (leaked.length) throw new Error(`Built binary embeds build-machine paths (${leaked.join(', ')}); the path remapping did not apply.`);
  const { abiVersion, irVersion, binaryVersion } = await moduleVersions(out);
  const manifest = {
    format: manifestFormat,
    abiVersion, irVersion, binaryVersion,
    ...toolchain,
    rustc: rustcVersion(),
    recipe,
    ...hashSources(),
    artifacts: hashArtifacts(),
    scope: 'Numeric kernel only; not scene, renderer, TypeScript compiler or pixel provenance.',
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Wrote ${artifactFiles.length} artifacts and wasm/manifest.json (source ${manifest.sourceSha256.slice(0, 12)}…).`);
}
