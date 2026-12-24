import { performance } from 'node:perf_hooks';
import { cpus, loadavg, platform, arch } from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { sourceMotion, inputs, loadKernel, root } from './engine-fixtures.mjs';

const { motion, sourceSha256 } = await sourceMotion();
let runtime;
if (existsSync(root + 'wasm/motion_wasm_bg.wasm'))
  runtime = motion.createWasmRuntime(await loadKernel());
else
  console.warn(
    'Wasm artifact unavailable: measuring JS only. Run npm run build:wasm for comparison.',
  );
const quick = process.argv.includes('--quick');
const rounds = quick ? 1 : 3,
  warmup = quick ? 10 : 60,
  measured = quick ? 30 : 180;
let sink = 0;
const publish = (value) => {
  sink += typeof value === 'number' ? value : value.position.x + value.color.length;
};
const workloads = [
  ...(quick ? [100, 1000] : [100, 1000, 10_000]).flatMap((count) => [
    { count, compound: false, keys: 2 },
    { count, compound: true, keys: 2 },
  ]),
  ...[8, 256, 1024].map((keys) => ({ count: 1000, compound: false, keys })),
];
const results = [];
const backends = ['interpreter', 'compiled-js', ...(runtime ? ['compiled-wasm'] : [])];
/** Build one engine for a workload; returns how to step and release it, and what building cost. */
function construct(backend, workload) {
  const authored = inputs(workload.count, workload.compound, workload.keys);
  const started = performance.now();
  if (backend === 'interpreter') {
    const tracks = authored.map((input) => new motion.Track({ ...input, apply: publish }));
    return {
      step: (ms) => {
        for (const track of tracks) track.sampleAt(ms);
      },
      dispose() {},
      ms: performance.now() - started,
    };
  }
  const player = motion.createCompiledPlayer(motion.compileTracks(authored), {
    // 'wasm' rather than 'auto': a kernel that cannot take the plan is a result, not a silent JS run.
    engine: backend === 'compiled-wasm' ? 'wasm' : 'js',
    runtime,
    targets: Object.fromEntries(authored.map((input) => [input.id, publish])),
  });
  return {
    step: (ms) => player.sampleAt(ms),
    dispose: () => player.dispose(),
    ms: performance.now() - started,
  };
}
try {
  for (const workload of workloads) {
    const samples = Object.fromEntries(backends.map((backend) => [backend, []]));
    const construction = Object.fromEntries(backends.map((backend) => [backend, []]));
    const failed = new Map();
    // Rounds rotate through the engines (A B C, A B C, ...) rather than finishing one engine
    // before starting the next, so slow drifts in background load land on every engine alike.
    // Only one engine is alive at a time: each is measured with the heap and caches to itself.
    for (let round = 0; round < rounds; round++) {
      for (const backend of backends) {
        if (failed.has(backend)) continue;
        globalThis.gc?.();
        let engine;
        try {
          engine = construct(backend, workload);
        } catch (error) {
          failed.set(backend, {
            reason: String(error),
            resourceLimit: error?.code === 'RESOURCE_LIMIT',
          });
          continue;
        }
        construction[backend].push(engine.ms);
        try {
          for (let i = 0; i < warmup; i++) engine.step((i * 37) % 1999);
          for (let i = 0; i < measured; i++) {
            const start = performance.now();
            engine.step((i * 37) % 1999);
            samples[backend].push(performance.now() - start);
          }
        } finally {
          engine.dispose();
        }
      }
    }
    for (const backend of backends) {
      if (failed.has(backend)) {
        const { reason, resourceLimit } = failed.get(backend);
        const result = {
          ...workload,
          backend,
          status: resourceLimit ? 'resource-limit' : 'error',
          reason,
        };
        results.push(result);
        console.log(JSON.stringify(result));
        if (!resourceLimit) process.exitCode = 1;
        continue;
      }
      const sorted = samples[backend].sort((a, b) => a - b);
      const built = construction[backend].sort((a, b) => a - b);
      const result = {
        ...workload,
        backend,
        samples: sorted.length,
        p50Ms: sorted[Math.floor(sorted.length * 0.5)],
        p95Ms: sorted[Math.floor(sorted.length * 0.95)],
        p99Ms: sorted[Math.floor(sorted.length * 0.99)],
        constructionMs: built[Math.floor(built.length / 2)],
      };
      results.push(result);
      console.log(JSON.stringify(result));
    }
  }
} finally {
  runtime?.dispose();
}
await mkdir(root + 'test-results', { recursive: true });
const report = {
  environment: {
    node: process.version,
    platform: platform(),
    arch: arch(),
    cpu: cpus()[0]?.model,
    logicalCpus: cpus().length,
    // Above about 1 per core the absolute times are inflated; compare engines within a row.
    loadAverage: loadavg(),
  },
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  sourceSha256,
  method: {
    rounds,
    warmup,
    measured,
    time: '(sample * 37) % 1999',
    order: 'rounds rotate through the engines; one engine alive at a time',
    includes:
      'evaluation, actual Wasm boundary when selected, shape materialization, callback publication',
    excludes:
      'DOM/GPU/React, browser paint, encoding; construction reported separately; module startup not measured',
    decision: 'exploratory shared-host timings; not a CI threshold or automatic promotion',
  },
  results,
  sink,
};
await writeFile(
  root + 'test-results/engine-benchmark.json',
  JSON.stringify(report, null, 2) + '\n',
);
console.log('Report: test-results/engine-benchmark.json');
