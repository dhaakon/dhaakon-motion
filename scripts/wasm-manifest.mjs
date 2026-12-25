// What the Wasm artifact is built from and how, shared by the build and its verifier.
// Only inputs that change the output are hashed: editing a script, a doc or a test
// outside `crates/*/src` must not make the committed manifest look stale.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bindgenVersion, root, rustEnv, rustVersion } from './setup-rust.mjs';

export const manifestPath = join(root, 'wasm/manifest.json');
export const manifestFormat = 'dhaakon-motion/numeric-wasm-artifacts/2';
export const wasmTarget = 'wasm32-unknown-unknown';
/** Generated files. The hand-written loaders beside them (`index.js`, `node.js` and their `.d.ts` files) are ordinary source. */
export const artifactFiles = [
  'wasm/motion_wasm.d.ts',
  'wasm/motion_wasm.js',
  'wasm/motion_wasm_bg.wasm',
  'wasm/motion_wasm_bg.wasm.d.ts',
];

const posix = (path) => path.split(sep).join('/');
function filesIn(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesIn(path) : [path];
  });
}

/** Workspace manifests, the lockfile, the toolchain pin, Cargo config and every crate's `src`. */
export function sourceFiles(base = root) {
  const crates = readdirSync(join(base, 'crates'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => [
      join(base, 'crates', entry.name, 'Cargo.toml'),
      ...filesIn(join(base, 'crates', entry.name, 'src')).filter((path) => path.endsWith('.rs')),
    ]);
  return ['Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', '.cargo/config.toml']
    .concat(crates.map((path) => posix(relative(base, path))))
    .sort();
}

export function hashSources(base = root) {
  const sources = sourceFiles(base);
  const hash = createHash('sha256');
  for (const path of sources)
    hash
      .update(path)
      .update('\0')
      .update(readFileSync(join(base, path)))
      .update('\0');
  return { sources, sourceSha256: hash.digest('hex') };
}

export function hashArtifacts(base = root) {
  return Object.fromEntries(
    artifactFiles.map((path) => {
      const data = readFileSync(join(base, path));
      return [
        path,
        { bytes: data.byteLength, sha256: createHash('sha256').update(data).digest('hex') },
      ];
    }),
  );
}

/**
 * The exact build commands, with machine paths as placeholders. No absolute path from the
 * build machine may reach the binary: registry sources are remapped to `/cargo` and the
 * workspace to `/motion`, so the bytes do not depend on where the repository is checked out.
 * The `producers` section is left out for the same reason: wasm-bindgen is compiled inside this
 * repository and writes the commit that was checked out at the time into it.
 */
export const recipe = Object.freeze({
  cargo: ['build', '--locked', '--release', '--target', wasmTarget, '-p', 'motion-wasm'],
  rustflags: ['--remap-path-prefix=<ROOT>=/motion', '--remap-path-prefix=<CARGO_HOME>=/cargo'],
  bindgen: [
    '<INPUT>',
    '--target',
    'web',
    '--remove-producers-section',
    '--out-dir',
    '<OUT>',
    '--out-name',
    'motion_wasm',
  ],
});

/** Environment for the Wasm build. The later remap wins where both prefixes match. */
export function buildEnv(base = root, cargoHome = rustEnv.CARGO_HOME, extra = {}) {
  const flags = recipe.rustflags.map((flag) =>
    flag.replace('<ROOT>', base).replace('<CARGO_HOME>', cargoHome),
  );
  return {
    ...rustEnv,
    CARGO_HOME: cargoHome,
    CARGO_ENCODED_RUSTFLAGS: flags.join('\x1f'),
    ...extra,
  };
}

export function rustcVersion() {
  return execFileSync(join(rustEnv.CARGO_HOME, 'bin/rustc'), ['--version', '--verbose'], {
    env: rustEnv,
    encoding: 'utf8',
  }).trim();
}

/** Instantiate a built module with its own glue and read the versions it reports. */
export async function moduleVersions(directory = join(root, 'wasm')) {
  const glue = await import(pathToFileURL(join(directory, 'motion_wasm.js')).href);
  glue.initSync({ module: readFileSync(join(directory, 'motion_wasm_bg.wasm')) });
  return {
    abiVersion: glue.abi_version(),
    irVersion: glue.ir_version(),
    binaryVersion: glue.binary_version(),
    easingKinds: glue.easing_kinds(),
  };
}

/** Strings that would mean a build-machine path leaked into the binary. */
export function embeddedHostPaths(bytes, base = root) {
  const text = Buffer.from(bytes).toString('latin1');
  const needles = ['/home/', '/Users/', '/root/', ':\\Users\\', base, rustEnv.CARGO_HOME];
  return [...new Set(needles.filter((needle) => text.includes(needle)))];
}

export function readManifest() {
  if (!existsSync(manifestPath))
    throw new Error('Missing wasm/manifest.json. Run npm run build:wasm.');
  return JSON.parse(readFileSync(manifestPath, 'utf8'));
}

export const toolchain = Object.freeze({
  rustToolchain: rustVersion,
  wasmBindgen: bindgenVersion,
  target: wasmTarget,
});
