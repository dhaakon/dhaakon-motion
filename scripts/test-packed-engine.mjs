import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { launchBrowser } from '../docs/scripts/browser.mjs';

// This gate consumes existing release artifacts. It never builds source/Wasm,
// installs registry packages, publishes, or changes a deployed service.
const root = fileURLToPath(new URL('../', import.meta.url));
const results = join(root, 'test-results');
const reportPath = join(results, 'packed-engine-report.json');
const localRequire = createRequire(import.meta.url);
const children = new Set();
const report = { format: 'dhaakon-motion/packed-engine/1', passed: false, checks: {}, limits: [
  'Uses the existing installed React version, not a React 18/19 compatibility matrix.',
  'SSR renderToString only; no streaming, hydration, React StrictMode, GPU, pixels, or audio certification.',
  'Browser consumer is built with installed esbuild, which does not emit the binary: it is copied beside the bundle. Not every bundler/CSP/CDN policy.',
  'ESM and CJS identities are checked independently, not across mixed module formats.',
] };
let work, browser, server, cleanupPromise;

async function run(command, args, cwd) {
  return new Promise((resolveRun, reject) => {
    const child = execFile(command, args, {
      cwd, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false', npm_config_update_notifier: 'false' },
    }, (error, stdout, stderr) => {
      children.delete(child);
      if (error) reject(new Error(`${basename(command)} ${args[0]} failed:\n${stdout}\n${stderr}`, { cause: error }));
      else resolveRun({ stdout, stderr });
    });
    children.add(child);
  });
}

async function cleanup() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    for (const child of children) child.kill('SIGTERM');
    const errors = [];
    try { await browser?.close(); } catch (error) { errors.push(error); }
    if (server) {
      server.closeAllConnections();
      await new Promise((resolveClose) => server.close(resolveClose));
    }
    if (work) {
      // Only delete the exact unique directory created by this invocation.
      assert.equal(dirname(work), results);
      assert(basename(work).startsWith('packed-engine-'));
      try { await rm(work, { recursive: true, force: true, maxRetries: 3 }); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Packed consumer cleanup failed');
  })();
  return cleanupPromise;
}

for (const [signal, exitCode] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  process.once(signal, () => { cleanup().finally(() => process.exit(exitCode)); });
}

// Written into isolated ESM and CJS consumers. Imports resolve from that
// consumer, never through repository source aliases or an in-memory source build.
async function nodeConsumer(mode, load, resolveExport) {
  const assert = (await import('node:assert/strict')).default;
  const { readFile } = await import('node:fs/promises');
  const originalFetch = globalThis.fetch;
  const originalWasm = globalThis.WebAssembly;
  let fetches = 0, implicitWasmCalls = 0;
  globalThis.fetch = () => { fetches++; throw new Error('Unexpected fetch in packed Node consumer'); };
  globalThis.WebAssembly = new Proxy(originalWasm, {
    get(target, key) {
      if (['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming', 'Module', 'Instance'].includes(key)) {
        return () => { implicitWasmCalls++; throw new Error('Wasm initialized during ordinary package import/SSR'); };
      }
      return Reflect.get(target, key);
    },
  });
  const owned = [];
  try {
    const core = await load('@dhaakon/motion');
    const compiled = await load('@dhaakon/motion/compiled');
    const adapter = await load('@dhaakon/motion/react');
    const css = await load('@dhaakon/motion/css');
    assert.equal(typeof css.createCssAnimator, 'function');
    assert.equal(css.createCssMotionTokens({ duration: '200ms', durationFast: '120ms', durationSlow: '360ms', ease: 'linear' }).feedback.duration, 200);
    const reactModule = await load('react');
    const React = reactModule.default ?? reactModule;
    const ReactDOMServer = await load('react-dom/server');
    function Probe() {
      const value = adapter.useMotionValue(7);
      assert(value instanceof core.MotionValue, 'React adapter must use the packed root MotionValue');
      return React.createElement('span', null, adapter.useMotionValueState(value));
    }
    const html = ReactDOMServer.renderToString(React.createElement(adapter.MotionConfig, { reducedMotion: 'always' }, React.createElement(Probe)));
    assert.equal(html, '<span>7</span>');
    const cssHtml = ReactDOMServer.renderToString(React.createElement(adapter.MotionConfig, { reducedMotion: 'always' },
      React.createElement(adapter.cssMotion.div, { initial: { opacity: 0 }, animate: { opacity: 1 }, 'data-css': 'ssr' }, 'CSS surface')));
    assert(cssHtml.includes('opacity:1'));
    assert(cssHtml.includes('CSS surface'));
    assert.equal(fetches, 0);
    assert.equal(implicitWasmCalls, 0);
    assert.equal(core.scheduler.size, 0);
    globalThis.WebAssembly = originalWasm;

    // Factory metadata and registry identity catch an accidentally bundled second core.
    const source = { id: 'x', easing: core.steps(4, 'start'), keyframes: [{ at: 0, value: 0 }, { at: 1000, value: 100 }] };
    const plan = compiled.compileTracks([source], { requirePortable: true });
    let customCalls = 0;
    core.registerEasing(`packed-${mode}`, (t) => { customCalls++; return t * t; });
    const host = compiled.createCompiledPlayer(compiled.compileTracks([{ ...source, easing: `packed-${mode}` }]));
    owned.push(host);
    assert.equal(host.engine, 'host');
    host.sampleAt(500);
    assert.equal(host.get('x'), 25);
    assert.equal(customCalls, 1);

    const js = compiled.createCompiledPlayer(plan);
    owned.push(js);
    assert.equal(js.engine, 'js');
    const transport = new core.Transport({ root: new core.Timeline({ frameRate: 24 }).add(js), frameRate: 24 });
    owned.push(transport);
    transport.seek(100);
    assert.equal(js.get('x'), 25);

    // The public surface is the compiler, the player, one loader and the error type.
    assert.deepEqual(Object.keys(compiled).filter((key) => key !== 'default' && key !== 'module.exports').sort(), ['MotionWasmError', 'compileTracks', 'createCompiledPlayer', 'loadWasmRuntime']);
    const assets = [
      '@dhaakon/motion', '@dhaakon/motion/compiled', '@dhaakon/motion/react', '@dhaakon/motion/css',
      '@dhaakon/motion/wasm', '@dhaakon/motion/wasm/motion_wasm_bg.wasm', '@dhaakon/motion/wasm/manifest.json',
    ];
    const paths = Object.fromEntries(assets.map((id) => [id, resolveExport(id)]));
    for (const path of Object.values(paths)) assert((await readFile(path)).length > 0);
    // The generated glue and the old per-target folders are not addressable from outside.
    for (const id of ['@dhaakon/motion/wasm/motion_wasm.js', '@dhaakon/motion/wasm/node/motion_wasm.js', '@dhaakon/motion/wasm/web/motion_wasm.js']) {
      assert.throws(() => resolveExport(id), /not exported|Cannot find|not defined/i, `${id} must not be exported`);
    }
    const bytes = await readFile(paths['@dhaakon/motion/wasm/motion_wasm_bg.wasm']);
    assert.equal(bytes.subarray(0, 4).toString('hex'), '0061736d');
    const manifest = JSON.parse(await readFile(paths['@dhaakon/motion/wasm/manifest.json'], 'utf8'));
    const { createHash } = await import('node:crypto');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.artifacts['wasm/motion_wasm_bg.wasm'].sha256, 'Shipped binary matches its manifest');
    for (const needle of ['/home/', '/Users/']) assert(!bytes.toString('latin1').includes(needle), 'Shipped binary embeds no build-machine path');

    // A failed load rejects with a typed error and can be retried.
    await assert.rejects(compiled.loadWasmRuntime(new Uint8Array([1, 2, 3])), (error) => error instanceof compiled.MotionWasmError && error instanceof Error && error.code === 'LOAD_FAILED');
    // The one public loader: no path, no glue, no memory argument. Node reads the shipped binary from disk.
    const runtime = await compiled.loadWasmRuntime();
    owned.push(runtime);
    const kernelPlayer = compiled.createCompiledPlayer(plan, { runtime });
    owned.push(kernelPlayer);
    assert.equal(kernelPlayer.engine, 'wasm');
    assert.deepEqual([...kernelPlayer.diagnostics], []);
    let comparisons = 0;
    for (const time of [-1, 0, 1, 100, 250, 500, 999, 1000, 1250]) {
      js.sampleAt(time); kernelPlayer.sampleAt(time);
      assert.equal(kernelPlayer.get('x'), js.get('x'));
      comparisons++;
    }
    // More players than the kernel holds: 'auto' keeps working on compiled JavaScript and says why.
    const many = Array.from({ length: 257 }, () => compiled.createCompiledPlayer(plan, { runtime }));
    owned.push(...many);
    assert.equal(many.filter((player) => player.engine === 'wasm').length, 255);
    const overflow = many.filter((player) => player.engine === 'js');
    assert.equal(overflow.length, 2);
    assert.match(overflow[0].diagnostics[0].reason, /RESOURCE_LIMIT/);
    assert.throws(() => compiled.createCompiledPlayer(plan, { engine: 'wasm', runtime }), (error) => error instanceof compiled.MotionWasmError && error.code === 'RESOURCE_LIMIT');
    assert.equal(fetches, 0, 'Node loads the shipped binary from disk without fetching');
    return { mode, ssr: html, reactVersion: React.version, fetches, implicitWasmCalls, numericComparisons: comparisons, paths };
  } finally {
    for (const item of owned.reverse()) item.dispose();
    globalThis.fetch = originalFetch;
    globalThis.WebAssembly = originalWasm;
  }
}

async function browserConsumer(core, compiled, wasmUrl) {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  check(location.pathname === '/motion-test/', 'Consumer must run at a non-root base');
  check(window.__packedFetches.length === 0, 'Package imports must not fetch Wasm');
  const sources = [
    { id: 'x', easing: core.steps(4, 'start'), keyframes: [{ at: 0, value: 0 }, { at: 1000, value: 100 }] },
    { id: 'position', easing: 'linear', keyframes: [{ at: 0, value: { x: 0, y: 100 } }, { at: 1000, value: { x: 100, y: 0 } }] },
  ];
  const plan = compiled.compileTracks(sources, { requirePortable: true });
  const js = compiled.createCompiledPlayer(plan);
  check(js.engine === 'js', 'Compiled JavaScript must be immediately available');
  js.sampleAt(100);
  check(js.get('x') === 25, 'Packed root/compiled easing factory identity');
  const owned = [js];
  try {
    // The public loader with no argument: the binary is fetched beside the loader's module.
    const runtime = await compiled.loadWasmRuntime();
    owned.push(runtime);
    const player = compiled.createCompiledPlayer(plan, { engine: 'wasm', runtime });
    owned.push(player);
    check(player.engine === 'wasm', 'Actual initialized Wasm kernel must be selected');
    const root = new core.Timeline({ frameRate: 24 }).add(player);
    const transport = new core.Transport({ root, frameRate: 24 });
    owned.push(transport);
    let comparisons = 0;
    for (const time of [-1, 0, 1, 100, 250, 500, 999, 1000, 1250]) {
      js.sampleAt(time); player.sampleAt(time);
      for (const input of sources) {
        check(JSON.stringify(player.get(input.id)) === JSON.stringify(js.get(input.id)), `Wasm value mismatch: ${input.id}@${time}`);
        comparisons++;
      }
    }
    transport.seek(100);
    check(player.get('x') === 25, 'Existing synchronous Transport drives Wasm player');
    // Enough plans to make the kernel grow its memory between samples of the first one.
    const crowd = Array.from({ length: 200 }, () => compiled.createCompiledPlayer(plan, { engine: 'wasm', runtime }));
    owned.push(...crowd);
    transport.seek(500);
    check(player.get('x') === 50, 'Wasm player still samples after other plans were created');
    transport.play();
    await new Promise((resolveFrame) => requestAnimationFrame(resolveFrame));
    transport.pause();
    check(window.__packedFetches.length === 1, 'One explicit Wasm fetch expected');
    check(window.__packedFetches[0] === wasmUrl.href, 'Wasm URL must preserve /motion-test/assets/');
    const result = { passed: true, pathname: location.pathname, engine: player.engine, numericComparisons: comparisons, wasmUrl: wasmUrl.href, wasmFetches: [...window.__packedFetches] };
    for (const item of owned.reverse()) item.dispose();
    owned.length = 0;
    check(core.scheduler.size === 0, 'Packed scheduler tasks must be cleaned up');
    check(window.__packedFrames.size === 0, 'No animation frame survives cleanup');
    document.querySelector('output').textContent = 'Packed JS + Wasm passed';
    return { ...result, pendingFrames: window.__packedFrames.size, schedulerTasks: core.scheduler.size };
  } finally { for (const item of owned.reverse()) item.dispose(); }
}

try {
  await mkdir(results, { recursive: true });
  for (const file of ['dist/index.js', 'dist/index.cjs', 'dist/compiled.js', 'dist/compiled.cjs', 'dist/compiled.d.ts', 'wasm/index.js', 'wasm/node.js', 'wasm/motion_wasm.js', 'wasm/motion_wasm_bg.wasm', 'wasm/manifest.json']) {
    await stat(join(root, file)).catch(() => { throw new Error(`Missing ${file}; build package and Wasm artifacts before running this gate.`); });
  }
  work = await mkdtemp(join(results, 'packed-engine-'));
  const packDir = join(work, 'pack'), consumer = join(work, 'consumer');
  await mkdir(packDir); await mkdir(consumer);
  report.stage = 'pack';
  const packResult = JSON.parse((await run('npm', ['pack', '--json', '--offline', '--ignore-scripts', '--pack-destination', packDir], root)).stdout);
  assert.equal(packResult.length, 1);
  const pack = packResult[0];
  assert.equal(basename(pack.filename), pack.filename);
  const tarball = join(packDir, pack.filename);
  report.artifact = { name: pack.name, version: pack.version, bytes: pack.size, files: pack.files.length, sha256: createHash('sha256').update(await readFile(tarball)).digest('hex') };
  await writeFile(join(consumer, 'package.json'), JSON.stringify({ name: 'dhaakon-packed-engine-consumer', private: true, type: 'module' }) + '\n');
  report.stage = 'offline-install';
  await run('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--package-lock=false', '--omit=optional', tarball], consumer);
  const packageRoot = join(consumer, 'node_modules/@dhaakon/motion');
  assert.equal(await realpath(packageRoot), packageRoot, 'Motion must be installed from tarball, not symlinked to the repository');
  for (const id of ['react', 'react-dom']) {
    const target = dirname(localRequire.resolve(`${id}/package.json`));
    await symlink(target, join(consumer, 'node_modules', id), 'dir');
  }
  const consumerRequire = createRequire(join(consumer, 'package.json'));
  for (const mode of ['esm', 'cjs']) {
    report.stage = `node-${mode}`;
    const prefix = mode === 'esm'
      ? "import { fileURLToPath } from 'node:url'; const load = (id) => import(id); const resolveExport = (id) => fileURLToPath(import.meta.resolve(id));"
      : 'const load = async (id) => require(id); const resolveExport = (id) => require.resolve(id);';
    const entry = join(consumer, `check.${mode === 'esm' ? 'mjs' : 'cjs'}`);
    await writeFile(entry, `${prefix}\n(${nodeConsumer.toString()})(${JSON.stringify(mode)}, load, resolveExport).then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error); process.exitCode = 1; });\n`);
    const result = JSON.parse((await run(process.execPath, [entry], consumer)).stdout);
    for (const path of Object.values(result.paths)) assert(path.startsWith(packageRoot + sep), `Export resolved outside packed package: ${path}`);
    report.checks[mode] = result;
  }

  report.stage = 'packed-declarations';
  const typeProbe = (load) => `
    ${load}
    const source: CompiledTrackInput = { id: 'x', easing: steps(4, 'start'), delay: '2f', frameRate: 24, keyframes: [{ at: 0, value: 0 }, { at: 100, value: 100 }] };
    const plan: CompiledPlan = compileTracks([source], { requirePortable: true });
    const player: CompiledPlayer = createCompiledPlayer(plan, { engine: 'auto', targets: { x(value) { void value; } }, fill: 'forwards' });
    const item: TimelineItem = player;
    const engine: CompiledEngine = player.engine;
    const transport = new Transport({ root: new Timeline().add(item) });
    transport.seek(50); player.sampleAt(50); player.get('x');
    async function kernel(): Promise<WasmRuntime> {
      try { return await loadWasmRuntime(); }
      catch (error) { if (error instanceof MotionWasmError) { const code: MotionWasmErrorCode = error.code; void code; } throw error; }
    }
    // @ts-expect-error The numeric plan is internal: a compiled plan does not expose it.
    void plan.ir;
    // @ts-expect-error Option names are checked: 'backend' was renamed 'engine'.
    createCompiledPlayer(plan, { backend: 'js' });
    void engine; void kernel;
  `;
  await writeFile(join(consumer, 'types.mts'), typeProbe(`
    import { Timeline, Transport, steps, type TimelineItem } from '@dhaakon/motion';
    import { compileTracks, createCompiledPlayer, loadWasmRuntime, MotionWasmError, type CompiledEngine, type CompiledPlan, type CompiledPlayer, type CompiledTrackInput, type MotionWasmErrorCode, type WasmRuntime } from '@dhaakon/motion/compiled';
  `));
  await writeFile(join(consumer, 'types.cts'), typeProbe(`
    import core = require('@dhaakon/motion');
    import compiled = require('@dhaakon/motion/compiled');
    const { Timeline, Transport, steps } = core;
    const { compileTracks, createCompiledPlayer, loadWasmRuntime, MotionWasmError } = compiled;
    type TimelineItem = core.TimelineItem; type CompiledEngine = compiled.CompiledEngine; type CompiledPlan = compiled.CompiledPlan;
    type CompiledPlayer = compiled.CompiledPlayer; type CompiledTrackInput = compiled.CompiledTrackInput;
    type MotionWasmErrorCode = compiled.MotionWasmErrorCode; type WasmRuntime = compiled.WasmRuntime;
  `));
  await writeFile(join(consumer, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, noEmit: true, target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM'], types: [], skipLibCheck: false },
    files: ['types.mts', 'types.cts'],
  }) + '\n');
  const typed = await run(process.execPath, [localRequire.resolve('typescript/bin/tsc'), '--project', join(consumer, 'tsconfig.json'), '--listFiles'], consumer);
  const motionDeclarations = typed.stdout.split('\n').filter((path) => path.includes('@dhaakon/motion/') && /\.d\.(?:ts|cts)$/.test(path));
  assert(motionDeclarations.some((path) => path.endsWith('/dist/compiled.d.ts')));
  assert(motionDeclarations.some((path) => path.endsWith('/dist/compiled.d.cts')), 'CommonJS consumers get CommonJS declarations');
  assert(motionDeclarations.every((path) => path.startsWith(packageRoot + sep)), 'Types must come from packed declarations');
  // Every public declaration of the compiled entry says it is experimental.
  const declarations = await readFile(join(packageRoot, 'dist/compiled.d.ts'), 'utf8');
  for (const name of ['compileTracks', 'createCompiledPlayer', 'loadWasmRuntime', 'MotionWasmError', 'CompiledPlan', 'CompiledPlayer', 'CompiledPlayerOptions', 'CompiledTrackInput', 'CompileDiagnostic', 'CompiledEngine', 'WasmRuntime', 'WasmSource', 'MotionWasmErrorCode']) {
    const declaration = declarations.search(new RegExp(`(?:declare function|declare class|interface|type) ${name}\\b`));
    assert(declaration > 0, `${name} is declared in dist/compiled.d.ts`);
    // The JSDoc block that ends immediately before the declaration, with nothing in between.
    const end = declarations.lastIndexOf('*/', declaration);
    const start = declarations.lastIndexOf('/**', end);
    assert(start >= 0 && /^\s*$/.test(declarations.slice(end + 2, declaration)) && declarations.slice(start, end).includes('@experimental'), `${name} carries @experimental in the emitted declarations`);
  }
  for (const internal of ['NumericPlan', 'encodeNumericPlan', 'createWasmRuntime', 'WasmKernel', 'validateNumericPlan']) {
    assert(!new RegExp(`export \\{[^}]*\\b${internal}\\b`).test(declarations), `${internal} is not exported from the compiled entry`);
  }
  report.checks.declarations = { modes: ['ESM NodeNext strict', 'CJS NodeNext strict'], declarationFiles: motionDeclarations.length, experimentalTags: 13, emits: false };

  report.stage = 'browser-consumer-build';
  const publicRoot = join(work, 'public'), assets = join(publicRoot, 'motion-test/assets');
  await mkdir(assets, { recursive: true });
  const bundle = await build({
    absWorkingDir: consumer, stdin: { resolveDir: consumer, sourcefile: 'packed-browser-consumer.mjs', loader: 'js', contents: `
      import * as core from '@dhaakon/motion';
      import * as compiled from '@dhaakon/motion/compiled';
      (${browserConsumer.toString()})(core, compiled, new URL('./motion_wasm_bg.wasm', import.meta.url))
        .then(result => { window.__packedReport = result; })
        .catch(error => { window.__packedReport = { passed: false, error: error.stack || String(error) }; });
    ` },
    // The temp consumer is under ignored test-results: do not inherit the repo's source aliases.
    tsconfigRaw: { compilerOptions: {} },
    outfile: join(assets, 'app.js'), bundle: true, platform: 'browser', format: 'esm', target: 'es2022', write: false, metafile: true, logLevel: 'silent',
  });
  for (const input of Object.keys(bundle.metafile.inputs)) {
    if (input === 'packed-browser-consumer.mjs') continue;
    assert(resolve(consumer, input).startsWith(packageRoot + sep), `Browser bundle used a non-packed module: ${input}`);
  }
  await writeFile(join(assets, 'app.js'), bundle.outputFiles[0].contents);
  // esbuild leaves `new URL('motion_wasm_bg.wasm', import.meta.url)` alone, so the binary goes beside the bundle.
  await copyFile(consumerRequire.resolve('@dhaakon/motion/wasm/motion_wasm_bg.wasm'), join(assets, 'motion_wasm_bg.wasm'));
  await writeFile(join(publicRoot, 'motion-test/index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>Packed Motion consumer</title><link rel="icon" href="data:,"></head><body><main><h1>Packed Motion consumer</h1><output>Loading</output></main><script type="module" src="./assets/app.js"></script></body></html>');
  report.checks.browserBundle = { bytes: bundle.outputFiles[0].contents.length, packedInputs: Object.keys(bundle.metafile.inputs) };

  report.stage = 'chrome';
  const requests = [];
  server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (!pathname.startsWith('/motion-test/')) { response.writeHead(404).end('Not found'); return; }
      const path = resolve(publicRoot, '.' + (pathname === '/motion-test/' ? '/motion-test/index.html' : pathname));
      if (!path.startsWith(join(publicRoot, 'motion-test') + sep)) { response.writeHead(403).end(); return; }
      const data = await readFile(path);
      const mime = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' }[extname(path)] || 'application/octet-stream';
      requests.push({ path: pathname, mime, bytes: data.length });
      response.writeHead(200, { 'Content-Type': mime, 'Content-Length': data.length, 'Cache-Control': 'no-store' }).end(data);
    } catch { response.writeHead(404).end('Not found'); }
  });
  await new Promise((resolveListen, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolveListen); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await launchBrowser();
  await browser.send('Runtime.enable'); await browser.send('Page.enable'); await browser.send('Network.enable');
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__packedFetches = []; window.__packedFrames = new Set();
    const originalFetch = fetch, originalRequest = requestAnimationFrame, originalCancel = cancelAnimationFrame;
    window.fetch = (...args) => { window.__packedFetches.push(String(args[0])); return originalFetch(...args); };
    window.requestAnimationFrame = callback => { const id = originalRequest(time => { window.__packedFrames.delete(id); callback(time); }); window.__packedFrames.add(id); return id; };
    window.cancelAnimationFrame = id => { window.__packedFrames.delete(id); originalCancel(id); };
  ` });
  await browser.send('Page.navigate', { url: origin + '/motion-test/' });
  let browserResult;
  for (let attempt = 0; attempt < 150; attempt++) {
    browserResult = await browser.evaluate('window.__packedReport');
    if (browserResult) break;
    await delay(100);
  }
  assert(browserResult, 'Packed browser consumer timed out');
  assert(browserResult.passed, browserResult.error);
  const exceptions = browser.events.filter((event) => event.method === 'Runtime.exceptionThrown');
  assert.deepEqual(exceptions, [], 'Browser must not report unhandled exceptions');
  const failed = browser.events.filter((event) => event.method === 'Network.loadingFailed');
  assert.deepEqual(failed, [], 'Browser package/asset requests must not fail');
  assert(requests.some((request) => request.path === '/motion-test/assets/motion_wasm_bg.wasm' && request.mime === 'application/wasm'));
  report.checks.browser = { ...browserResult, product: (await browser.send('Browser.getVersion')).product, requests };
  report.passed = true;
  report.stage = 'complete';
  console.log('PASS: packed ESM/CJS identity + Node React SSR without fetch/init, public Wasm loader in Node ESM/CJS, ESM+CJS declarations, Chrome /motion-test/ loader and cleanup.');
} catch (error) {
  report.error = error.stack || String(error);
  process.exitCode = 1;
  console.error(report.error);
} finally {
  try { await cleanup(); } catch (error) { report.passed = false; report.cleanupError = String(error); process.exitCode = 1; console.error(error); }
  await mkdir(results, { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
}
