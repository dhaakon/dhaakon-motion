import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { accessibilityProblems } from './accessibility.mjs';
import { launchBrowser } from './browser.mjs';
import { serveBuilt } from './serve-built.mjs';

// Every route as a deep link and as a client-side navigation, in a real Chrome. By default
// this serves the local build; DOCS_URL=https://… checks a deployment instead, including
// what only its own server can answer for (compression, cache headers, byte ranges).
// The route list always comes from this checkout's docs/src/routes.ts.
const deployment = process.env.DOCS_URL?.replace(/\/$/, '');
const server = deployment ? null : await serveBuilt();
const base = deployment ?? server.url;
const registry = await readFile(new URL('../src/routes.ts', import.meta.url), 'utf8');
const paths = [...registry.matchAll(/path: '([^']+)'/g)].map((match) => match[1]);
assert(paths.length > 1, 'No routes found in docs/src/routes.ts');
const report = new URL('../../test-results/', import.meta.url);
await mkdir(report, { recursive: true });
let browser;
try {
  browser = await launchBrowser();
  await browser.send('Runtime.enable');
  await browser.send('Page.enable');
  await browser.send('Network.enable');
  await browser.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1050,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
    (() => {
      const pending = new Set(), request = requestAnimationFrame, cancel = cancelAnimationFrame;
      window.__motionSmoke = { pending };
      window.requestAnimationFrame = callback => { const id = request(time => { pending.delete(id); callback(time); }); pending.add(id); return id; };
      window.cancelAnimationFrame = id => { pending.delete(id); cancel(id); };
    })();`,
  });
  const waitFor = async (expression, description) => {
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await browser.evaluate(`Boolean(${expression})`)) return;
      await delay(100);
    }
    console.error(
      await browser.evaluate(
        '({ title: document.title, text: document.body.innerText.slice(0, 1800), status: [...document.querySelectorAll("[role=status], [role=alert]")].map(node => node.outerHTML.slice(0, 500)) })',
      ),
    );
    console.error(browser.events.filter((event) => event.method === 'Runtime.exceptionThrown'));
    throw new Error('Timed out: ' + description);
  };
  // Everything that means a page is broken, not only uncaught exceptions: console.error
  // (where React reports a failed render), failed requests, and error responses.
  const problemsSince = (mark) =>
    browser.events.slice(mark).flatMap((event) => {
      const { method, params } = event;
      if (method === 'Runtime.exceptionThrown')
        return [
          `exception: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`,
        ];
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error')
        return [
          `console.error: ${params.args.map((arg) => arg.value ?? arg.description ?? arg.type).join(' ')}`,
        ];
      if (method === 'Network.loadingFailed' && !params.canceled)
        return [`request failed: ${params.errorText} (${params.type})`];
      if (
        method === 'Network.responseReceived' &&
        params.response.status >= 400 &&
        params.response.url.startsWith(base)
      )
        return [`HTTP ${params.response.status}: ${params.response.url}`];
      return [];
    });
  const ready = () =>
    waitFor(
      `document.querySelector('.page-heading h1') && !document.querySelector('.route-message[role="status"]') && !document.querySelector('.route-message[role="alert"]')`,
      'route ready',
    );
  const screenshot = async (name) => {
    const { data } = await browser.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(new URL(name + '.png', report), Buffer.from(data, 'base64'));
  };
  await browser.send('Page.navigate', { url: base + '/' });
  await ready();
  assert.equal(
    await browser.evaluate('document.querySelectorAll("canvas,video").length'),
    0,
    'Overview mounts no renderers',
  );
  assert.equal(await browser.evaluate('window.__motionSmoke.pending.size'), 0, 'Overview is idle');
  await screenshot('overview-desktop');
  const results = [];
  for (const path of paths.filter((path) => path !== '/')) {
    const mark = browser.events.length;
    // Real deep load, then client-side navigation back: exercise both lifecycles.
    await browser.send('Page.navigate', { url: base + path });
    await waitFor(`location.pathname === ${JSON.stringify(path)}`, 'deep route');
    await ready();
    await delay(200);
    assert.equal(await browser.evaluate('document.querySelectorAll(".page-heading h1").length'), 1);
    if (path === '/agent-skill') await screenshot('agent-skill-motion');
    if (path === '/svg-cue-sheet') {
      await waitFor('document.querySelector("video")?.readyState >= 2', 'offline MP4 decode');
      const video = await browser.evaluate(
        '({ duration: document.querySelector("video").duration, width: document.querySelector("video").videoWidth, height: document.querySelector("video").videoHeight })',
      );
      assert.deepEqual(video, { duration: 24, width: 1920, height: 1080 });
      await browser.evaluate('void (window.__comparisonVideo = document.querySelector("video"))');
      await screenshot('svg-comparison');
    }
    if (path === '/api') {
      // The reference is generated from src/ at build time and fetched by the page.
      await waitFor('document.querySelector(\'[data-testid="api-totals"]\')', 'API reference data');
      const listed = await browser.evaluate(
        '({ entries: document.querySelectorAll(".api-entry[data-entry]").length, exports: document.querySelectorAll(".api-export").length })',
      );
      assert(listed.entries >= 10, `API page lists ${listed.entries} entry points`);
      assert(listed.exports >= 250, `API page lists ${listed.exports} exports`);
    }
    if (path === '/gesture-labs') {
      // Arm a recording, so leaving the route has a live recorder to tear down.
      const arm = `document.querySelector('[data-testid="automation-arm"]')`;
      assert.equal(await browser.evaluate(`Boolean(${arm})`), true, 'Automation lab arm button');
      await browser.evaluate(`${arm}.click()`);
      await waitFor(`${arm}.dataset.armed === 'true'`, 'automation take armed');
    }
    assert.deepEqual(problemsSince(mark), [], `Problems while ${path} was mounted`);
    const leaving = browser.events.length;
    await browser.evaluate('document.querySelector(".wordmark").click()');
    await waitFor(
      'location.pathname === "/" && document.querySelector(".overview-intro")',
      'client-side overview',
    );
    await waitFor('window.__motionSmoke.pending.size === 0', 'animation cleanup after ' + path);
    assert.equal(
      await browser.evaluate('document.querySelectorAll("canvas,video").length'),
      0,
      path + ' renderer cleanup',
    );
    if (path === '/svg-cue-sheet')
      assert.equal(
        await browser.evaluate('window.__comparisonVideo.paused'),
        true,
        'MP4 stopped on unmount',
      );
    // Teardown runs after the click above: anything it throws or logs lands here.
    await delay(100);
    assert.deepEqual(problemsSince(leaving), [], `Problems while ${path} was unmounting`);
    results.push({ path, deepLink: 'pass', cleanup: 'pass' });
    console.log(`PASS ${path} — deep link, runtime, cleanup`);
  }
  // Contrast, keyboard reach of everything that scrolls, target sizes, names and roles: every route
  // on a wide and on a narrow page. With reduced motion and at rest, so that nothing is caught
  // halfway through a fade. The whole page is in view, because demos are mounted only near the
  // viewport.
  const view = (width, height, mobile = false) =>
    browser.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
  const motion = (value) =>
    browser.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value }],
    });
  await motion('reduce');
  const rest = async () => {
    // Some demos play on, so not for ever.
    for (let attempt = 0; attempt < 20; attempt++) {
      await delay(100);
      if (!(await browser.evaluate('window.__motionSmoke.pending.size'))) return;
    }
  };
  const inaccessible = [];
  const scan = async (path, width) => {
    await view(width, 900);
    await view(width, await browser.evaluate('document.documentElement.scrollHeight'));
    await rest();
    for (const problem of await accessibilityProblems(browser))
      inaccessible.push(`${path} at ${width}px: ${problem}`);
  };
  const suspended = `document.querySelectorAll('.demo-placeholder').length`;
  let started = 0;
  for (const path of paths) {
    await view(1280, 900);
    await browser.send('Page.navigate', { url: base + path });
    await waitFor(`location.pathname === ${JSON.stringify(path)}`, 'deep route');
    await ready();
    const demos = await browser.evaluate(suspended);
    if (demos) {
      // As they are found with reduced motion, and then playing.
      await scan(path, 1280);
      await browser.evaluate(
        `for (const demo of document.querySelectorAll('.demo-runtime button')) demo.click()`,
      );
      await waitFor(`${suspended} === 0`, `the demos of ${path}`);
      started += demos;
    }
    await scan(path, 1280);
    await scan(path, 390);
  }
  assert(started >= 10, `${started} suspended demos started`);
  assert.deepEqual(inaccessible, [], 'WCAG 2.2 A and AA');
  await motion('no-preference');
  await view(1440, 1050);
  console.log(`PASS ${paths.length} routes at 1280 and 390px — WCAG 2.2 A and AA (axe)`);
  await browser.send('Page.navigate', { url: base + '/#json-svg-cue-sheet' });
  await waitFor(
    'location.pathname === "/svg-cue-sheet" && document.querySelector("video")',
    'legacy SVG bookmark',
  );
  await browser.evaluate('document.querySelector(".wordmark").click()');
  await waitFor('location.pathname === "/"', 'overview');
  await browser.evaluate('history.back()');
  await waitFor(
    'location.pathname === "/svg-cue-sheet" && document.querySelector("video")',
    'back navigation',
  );
  await browser.evaluate('history.forward()');
  await waitFor(
    'location.pathname === "/" && document.querySelector(".overview-intro")',
    'forward navigation',
  );
  await view(390, 844, true);
  await browser.evaluate('document.querySelector(".nav-toggle").click()');
  assert.equal(
    await browser.evaluate('document.querySelector(".nav-toggle").getAttribute("aria-expanded")'),
    'true',
  );
  assert.deepEqual(await accessibilityProblems(browser), [], 'The mobile navigation');
  await browser.evaluate(`document.querySelector('.docs-nav a[href="/transport"]').click()`);
  await waitFor(
    'location.pathname === "/transport" && document.querySelector(".lab-timecode")',
    'mobile route',
  );
  assert.equal(
    await browser.evaluate('document.querySelector(".nav-toggle").getAttribute("aria-expanded")'),
    'false',
  );
  assert.equal(
    await browser.evaluate('document.documentElement.scrollWidth <= innerWidth'),
    true,
    'Mobile overflow',
  );
  await screenshot('transport-mobile');
  await browser.send('Page.navigate', { url: base + '/not-a-feature' });
  await waitFor('document.title.startsWith("Page not found")', '404 route');
  assert.deepEqual(problemsSince(0), [], 'Problems anywhere in the run');
  // Compression, cache policy and byte ranges belong to the server in front of the files.
  // The loopback server this script starts is not that server, so these run only against
  // a deployment (for the Docker image: DOCS_URL=http://127.0.0.1:<port> npm run docs:smoke).
  let serverChecks = 'skipped: set DOCS_URL to check a deployment';
  if (deployment) {
    const media = await fetch(base + '/media/dhaakon-ink-signal-v2-1920x1080-24fps.mp4', {
      headers: { Range: 'bytes=0-31' },
    });
    assert.equal(media.status, 206, 'MP4 byte-range support');
    assert.equal((await media.arrayBuffer()).byteLength, 32);
    const shell = await fetch(base + '/', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.match(
      shell.headers.get('cache-control') ?? '',
      /no-cache|no-store|max-age=0/,
      'The shell must be revalidated: it names fingerprinted chunks',
    );
    const entry = (await shell.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    assert(entry, 'Entry script not found in the shell');
    const script = await fetch(base + entry, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-encoding') ?? '', /gzip|br|zstd/, 'JS is compressed');
    assert.match(
      script.headers.get('cache-control') ?? '',
      /immutable|max-age=(?:[1-9]\d{5,})/,
      'Fingerprinted assets are cached long-term',
    );
    const missing = await fetch(base + '/assets/not-a-chunk.js');
    assert.equal(missing.status, 404, 'A missing chunk is a 404, not the app shell');
    serverChecks = 'pass';
  }
  await writeFile(
    new URL('docs-smoke.json', report),
    JSON.stringify(
      {
        base,
        testedAt: new Date().toISOString(),
        routes: results,
        accessibility: 'pass',
        navigation: 'pass',
        mobile: 'pass',
        server: serverChecks,
      },
      null,
      2,
    ),
  );
  console.log(`PASS legacy links, history, mobile navigation, 404; server checks ${serverChecks}`);
} finally {
  await browser?.close();
  await server?.close();
}
