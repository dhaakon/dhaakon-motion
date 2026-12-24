import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
/**
 * Bundle authoritative source once, preserving a single canonical engine identity.
 * Besides the public entries this exposes `src/backends/internal.ts` (numeric plan,
 * evaluators, encoder, kernel wrapper) for conformance and benchmark tooling.
 */
export async function sourceMotion() {
  const result = await build({
    absWorkingDir: root,
    stdin: {
      contents:
        "export * from './src/index.ts'; export * from './src/compiled.ts'; export * from './src/backends/internal.ts'; export { advancedCueSheet } from './docs/src/advancedCueSheet.ts';",
      resolveDir: root,
      loader: 'ts',
    },
    plugins: [
      {
        name: 'source-engine',
        setup(context) {
          context.onResolve({ filter: /^@dhaakon\/motion$/ }, () => ({
            path: root + 'src/index.ts',
          }));
          // The public loader imports the kernel by package name; tooling loads it by path instead.
          context.onResolve({ filter: /^@dhaakon\/motion\/wasm$/ }, (args) => ({
            path: args.path,
            external: true,
          }));
        },
      },
    ],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    logLevel: 'silent',
  });
  const source = result.outputFiles[0].text;
  return {
    motion: await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64')),
    sourceSha256: createHash('sha256').update(source).digest('hex'),
  };
}
/** The committed kernel, instantiated once per process by the package's own Node loader. */
export async function loadKernel() {
  return (await import('../wasm/node.js')).loadMotionWasm();
}
/** The fields of a cue-sheet track item that `compileTracks` accepts, under a chosen id. */
export function compiledInput(item, id, frameRate) {
  const input = { id, keyframes: item.keyframes };
  for (const key of ['name', 'delay', 'repeat', 'repeatDelay', 'direction', 'easing'])
    if (item[key] !== undefined) input[key] = item[key];
  if (input.repeat === 'infinite') input.repeat = Infinity;
  if (frameRate !== undefined) input.frameRate = frameRate;
  return input;
}
export const compoundValue = (end) => ({
  position: { x: end ? 800 : 0, y: end ? 400 : 10, z: end ? 10 : 1 },
  opacity: end ? 1 : 0,
  color: end ? '#ff5a1f' : '#102030',
  width: end ? '800px' : '100px',
});
export function inputs(count, compound = false, keys = 2) {
  return Array.from({ length: count }, (_, i) => ({
    id: `track-${i}`,
    easing: 'dhaakon',
    keyframes: Array.from({ length: keys }, (_, k) => ({
      at: (k * 2000) / (keys - 1),
      value: compound ? compoundValue(k % 2) : k % 2 ? 1000 : 0,
    })),
  }));
}
export function parityInputs() {
  const curves = [
    'linear',
    'easeInQuad',
    'easeOutQuad',
    'easeInOutQuad',
    'easeInCubic',
    'easeOutCubic',
    'easeInOutCubic',
    'easeInQuart',
    'easeOutQuart',
    'easeInOutQuart',
    'easeOutBack',
    'dhaakon',
    ['cubicBezier', 0.2, -0.1, 0.6, 1.2],
    ['spring', { stiffness: 180, damping: 14, mass: 1 }],
    ['spring', { stiffness: 170, damping: 26, mass: 1 }],
    ['steps', 5],
    ['steps', 5, 'start'],
  ];
  const directions = ['normal', 'reverse', 'alternate', 'alternate-reverse'];
  return curves.flatMap((easing, i) =>
    directions.map((direction, j) => ({
      id: `curve-${i}-${j}`,
      easing,
      direction,
      repeat: j === 3 ? Infinity : 3,
      repeatDelay: 25,
      keyframes: [
        { at: 0, value: compoundValue(false) },
        { at: 500, value: compoundValue(true) },
        { at: 500, value: compoundValue(false) },
        { at: 2000, value: compoundValue(true) },
      ],
    })),
  );
}
/**
 * Loops whose length and sample times are whole frames at rates whose frame is not an
 * exact number of milliseconds. Sample frame k*N must be the start of lap k in every engine.
 */
export function loopBoundaryInputs() {
  const rates = [24, 30, 60, '29.97', '23.976'];
  const lengths = [1, 5, 12, 20];
  return rates.flatMap((frameRate) =>
    lengths.flatMap((frames) =>
      [Infinity, 1000].flatMap((repeat) =>
        ['normal', 'reverse', 'alternate'].map((direction) => ({
          id: `loop-${frameRate}-${frames}-${repeat}-${direction}`,
          frameRate,
          repeat,
          direction,
          easing: 'linear',
          keyframes: [
            { at: '0f', value: 0 },
            { at: `${frames}f`, value: 100 },
          ],
        })),
      ),
    ),
  );
}
