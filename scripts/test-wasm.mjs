// Cross-runtime conformance: compiled JavaScript, the committed Wasm kernel, and the same
// Rust kernel built natively, against each other and against ordinary Track/Timeline objects.
// Needs the project-local Rust toolchain for the native runner. The subset that needs only
// Node runs in `npm test` (tests/core/rust-wasm.test.ts).
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import {
  compiledInput,
  loadKernel,
  loopBoundaryInputs,
  parityInputs,
  root,
  sourceMotion,
} from './engine-fixtures.mjs';
import { cargo, rustEnv } from './setup-rust.mjs';

const { motion, sourceSha256 } = await sourceMotion();
const kernel = await loadKernel();
const runtime = motion.createWasmRuntime(kernel);

// Linear, polynomial, steps and Bezier easings use only correctly rounded operations written
// in the same order everywhere, so they must agree bit for bit. A spring calls exp/sin/cos,
// which are not correctly rounded, and is compared with a tolerance.
const TOLERANT = new Set(['spring']);
const TOLERANCE = 1e-12;
const counts = { exact: 0, tolerant: 0, text: 0 };
let worst = 0;
function sameBits(actual, expected, path) {
  assert(
    Object.is(actual, expected),
    `${path}: ${actual} != ${expected} (expected identical bits)`,
  );
  counts.exact++;
}
function near(actual, expected, path) {
  const error = Math.abs(actual - expected) / Math.max(1, Math.abs(expected));
  assert(Number.isFinite(actual) && error <= TOLERANCE, `${path}: ${actual} != ${expected}`);
  worst = Math.max(worst, error);
  counts.tolerant++;
}
/** Per output channel: may this channel's track differ in its last bits? */
function channelClasses(ir) {
  return ir.tracks.flatMap((track) => {
    const tolerant = track.easings.some((easing) => TOLERANT.has(easing.kind));
    return Array.from({ length: track.values[0].length }, () => tolerant);
  });
}
function compareChannels(actual, expected, tolerant, path) {
  assert.equal(actual.length, expected.length, `${path} channel count`);
  for (let i = 0; i < expected.length; i++)
    (tolerant[i] ? near : sameBits)(actual[i], expected[i], `${path}[${i}]`);
}
/** Materialized values: numbers by class, strings and everything else exactly. */
function compareValues(actual, expected, tolerant, path) {
  if (typeof expected === 'number') (tolerant ? near : sameBits)(actual, expected, path);
  else if (expected && typeof expected === 'object') {
    assert.deepEqual(Object.keys(actual), Object.keys(expected), `${path} shape`);
    for (const key of Object.keys(expected))
      compareValues(actual[key], expected[key], tolerant, `${path}.${key}`);
  } else if (tolerant && typeof expected === 'string') {
    // A formatted number may round the other way when its source differs in the last bit.
    assert.equal(typeof actual, 'string', path);
    const [a, b] = [actual, expected].map(
      (text) => text.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [],
    );
    assert.equal(a.length, b.length, path);
    a.forEach((number, i) =>
      assert(
        Math.abs(number - b[i]) <= 1e-5 + 1e-9 * Math.abs(b[i]),
        `${path}: ${actual} != ${expected}`,
      ),
    );
    counts.text++;
  } else {
    assert.equal(actual, expected, path);
    counts.text++;
  }
}

const authored = [
  ...parityInputs(),
  ...loopBoundaryInputs(),
  {
    id: 'sub-ms',
    repeat: Infinity,
    direction: 'alternate',
    easing: 'linear',
    keyframes: [
      { at: 0, value: 0 },
      { at: 0.1, value: 100 },
    ],
  },
  {
    id: 'zero',
    repeat: Infinity,
    easing: 'linear',
    keyframes: [
      { at: 0, value: 5 },
      { at: 0, value: 7 },
    ],
  },
  {
    id: 'delayed',
    delay: 250,
    repeat: 2,
    repeatDelay: 40,
    direction: 'alternate-reverse',
    easing: 'easeOutQuart',
    keyframes: [
      { at: 0, value: 0 },
      { at: 1000, value: 100 },
    ],
  },
  {
    id: 'overdamped',
    easing: ['spring', { stiffness: 100, damping: 60, mass: 1 }],
    keyframes: [
      { at: 0, value: 0 },
      { at: 1000, value: 100 },
    ],
  },
  {
    id: 'critical',
    easing: ['spring', { stiffness: 100, damping: 20, mass: 1 }],
    keyframes: [
      { at: 0, value: 0 },
      { at: 1000, value: 100 },
    ],
  },
];
const plan = motion.compileTracks(authored, { requirePortable: true });
const ir = motion.numericPlanOf(plan);
const tolerant = channelClasses(ir);
const tolerantById = new Map(
  ir.tracks.map((track) => [track.id, track.easings.some((easing) => TOLERANT.has(easing.kind))]),
);
const frameTimes = [24, 30, 60, '29.97', '23.976'].flatMap((rate) => {
  const resolved = motion.frameRate(rate);
  // Every frame of the first few laps, then every lap boundary of each loop length far out.
  return [
    ...Array.from({ length: 121 }, (_, frame) => motion.frameToMs(frame, resolved)),
    ...[1, 5, 12, 20].flatMap((frames) =>
      Array.from({ length: 40 }, (_, lap) => motion.frameToMs((lap + 7) * 13 * frames, resolved)),
    ),
  ];
});
const times = [
  -10,
  0,
  0.05,
  0.1,
  0.15,
  500,
  2000,
  2025,
  8100,
  1e9,
  ...Array.from({ length: 250 }, (_, i) => (i * 137) % 8999),
  ...frameTimes,
];

const js = motion.createJsEvaluator(ir);
const wasm = motion.createWasmEvaluator(runtime, ir);
try {
  for (const time of times)
    compareChannels(wasm.sample(time), js.sample(time), tolerant, `wasm@${time}`);

  // Force growth between frames and create/free a second plan; the view must refresh.
  kernel.memory.grow(1);
  motion.createWasmEvaluator(runtime, ir).dispose();
  compareChannels(wasm.sample(137), js.sample(137), tolerant, 'memory-growth');

  // The raw ABI: coded string errors, stale handles, malformed and foreign descriptors.
  const bytes = motion.encodeNumericPlan(ir);
  const code = (operation) => {
    try {
      operation();
    } catch (error) {
      assert.equal(typeof error, 'string');
      return motion.toWasmError(error).code;
    }
    return 'accepted';
  };
  const handle = kernel.create(bytes);
  kernel.free(handle);
  assert.equal(
    code(() => kernel.sample(handle, 0)),
    'STALE_HANDLE',
  );
  assert.equal(
    code(() => kernel.free(handle)),
    'STALE_HANDLE',
  );
  for (const length of [0, 1, 11, bytes.length - 1])
    assert.equal(
      code(() => kernel.create(bytes.slice(0, length))),
      'INVALID_BINARY',
    );
  assert.equal(
    code(() => kernel.create(new Uint8Array([...bytes, 0]))),
    'INVALID_BINARY',
  );
  const otherVersion = bytes.slice();
  otherVersion[4] = 99;
  assert.equal(
    code(() => kernel.create(otherVersion)),
    'VERSION_MISMATCH',
  );
  const oldMagic = bytes.slice();
  oldMagic[3] = 0x31;
  assert.equal(
    code(() => kernel.create(oldMagic)),
    'VERSION_MISMATCH',
  );

  // The same kernel source, built natively, driven through its JSON diagnostic path.
  const native = JSON.parse(
    execFileSync(
      cargo,
      ['run', '--locked', '--quiet', '--release', '-p', 'motion-core', '--example', 'sample'],
      {
        cwd: root,
        env: rustEnv,
        input: JSON.stringify({ plan: ir, times }),
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
      },
    ),
  );
  assert.equal(native.version, motion.NUMERIC_IR_VERSION);
  assert.equal(native.frames.length, times.length);
  times.forEach((time, i) =>
    compareChannels(native.frames[i], js.sample(time), tolerant, `native@${time}`),
  );

  // Track is the reference for what a renderer receives: strings, objects and all.
  const seen = {};
  const tracks = authored.map(
    (input) =>
      new motion.Track({
        ...input,
        apply(value) {
          seen[input.id] = value;
        },
      }),
  );
  const players = [
    motion.createCompiledPlayer(plan, { engine: 'js' }),
    motion.createCompiledPlayer(plan, { engine: 'wasm', runtime }),
  ];
  try {
    for (const time of times) {
      for (const track of tracks) track.sampleAt(time);
      players.forEach((player) => player.sampleAt(time));
      for (const { id } of authored) {
        // Compiled JavaScript shares Track's own easing factories: identical in every case.
        compareValues(players[0].get(id), seen[id], false, `track-vs-js@${time}.${id}`);
        compareValues(
          players[1].get(id),
          seen[id],
          tolerantById.get(id),
          `track-vs-wasm@${time}.${id}`,
        );
      }
    }
  } finally {
    players.forEach((player) => player.dispose());
  }

  // Full 576-frame flagship CONTROL STATE, not pixels/geometry/cues. All groups currently start at zero.
  const score = motion.advancedCueSheet;
  const flagship = score.items.flatMap((group) => {
    assert.equal(group.at, '0f');
    assert.equal(group.frameRate, 24);
    return group.items.map((item) => {
      assert.equal(item.at, '0f');
      return compiledInput(item, item.target, 24);
    });
  });
  const flagshipPlan = motion.compileTracks(flagship, { requirePortable: true });
  const flagshipTolerant = new Map(
    motion
      .numericPlanOf(flagshipPlan)
      .tracks.map((track) => [track.id, track.easings.some((easing) => TOLERANT.has(easing.kind))]),
  );
  const current = {};
  const reference = motion.loadSheet(score, {
    targets: Object.fromEntries(
      flagship.map((track) => [
        track.id,
        (value) => {
          current[track.id] = value;
        },
      ]),
    ),
  });
  const flagshipPlayers = [
    motion.createCompiledPlayer(flagshipPlan, { engine: 'js' }),
    motion.createCompiledPlayer(flagshipPlan, { engine: 'wasm', runtime }),
  ];
  const sequential = Array.from({ length: 576 }, (_, i) => i),
    reverse = [...sequential].reverse(),
    shuffled = [...sequential].sort((a, b) => ((a * 137) % 577) - ((b * 137) % 577));
  try {
    for (const frames of [sequential, reverse, shuffled]) {
      for (const frame of frames) {
        const time = (frame * 1000) / 24;
        reference.sampleAt(time, { direction: 1, fireCues: false });
        flagshipPlayers.forEach((player, engine) => {
          player.sampleAt(time);
          for (const track of flagship)
            compareValues(
              player.get(track.id),
              current[track.id],
              engine === 1 && flagshipTolerant.get(track.id),
              `flagship.${frame}.${track.id}`,
            );
        });
      }
    }
  } finally {
    flagshipPlayers.forEach((player) => player.dispose());
  }

  await mkdir(root + 'test-results', { recursive: true });
  await writeFile(
    root + 'test-results/wasm-conformance.json',
    JSON.stringify(
      {
        passed: true,
        sourceSha256,
        versions: {
          abi: kernel.abi_version(),
          ir: kernel.ir_version(),
          binary: kernel.binary_version(),
        },
        comparisons: { ...counts, total: counts.exact + counts.tolerant + counts.text },
        tolerance: { relative: TOLERANCE, appliesTo: [...TOLERANT], worstObserved: worst },
        tracks: authored.length,
        numericSamples: times.length,
        runtimes: ['track', 'compiled-js', 'wasm', 'native-rust'],
        flagship: {
          frames: 576,
          orders: ['sequential', 'reverse', 'permuted'],
          targets: flagship.length,
          stateOnly: true,
        },
        limits: 'No browser pixels/GPU/audio parity claim. Browser loading checked separately.',
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `PASS: ${counts.exact} bit-identical, ${counts.tolerant} within ${TOLERANCE} (worst ${worst.toExponential(2)}), ${counts.text} text comparisons; Track/JS/Wasm/native kernels, lap boundaries, memory growth, stale handles, all 576 flagship control frames in three orders.`,
  );
} finally {
  js.dispose();
  wasm.dispose();
  runtime.dispose();
}
