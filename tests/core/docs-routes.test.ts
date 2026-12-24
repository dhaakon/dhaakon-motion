import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { routes } from '../../docs/src/routes';
import { legacyRoutes, resolveLocation } from '../../docs/src/router';
import { sourceAliases } from '../../docs/source-aliases';
import pkg from '../../package.json';
import { buildApiReference, fallbackDescriptions } from '../../docs/scripts/api-reference.mjs';

test('every feature has a unique route and real implementation/test pointers', () => {
  expect(new Set(routes.map((route) => route.path)).size).toBe(routes.length);
  for (const route of routes) {
    expect(existsSync(route.source), route.source).toBe(true);
    expect(existsSync(route.test), route.test).toBe(true);
  }
});

test('legacy links resolve to real routes and malformed hashes remain safe', () => {
  for (const [hash, path] of Object.entries(legacyRoutes)) {
    expect(routes.some((route) => route.path === path)).toBe(true);
    expect(resolveLocation('/', '#' + hash)).toBe(path);
  }
  expect(resolveLocation('/three/')).toBe('/three');
  expect(resolveLocation('/', '#%')).toBe('/');
  // A bookmark is looked up among the legacy names only, never on Object.prototype.
  for (const inherited of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'])
    expect(resolveLocation('/', '#' + inherited)).toBe('/');
  expect(resolveLocation('/missing')).toBe('/missing');
});

test('every package entry resolves to source in docs and unit tests', () => {
  for (const entry of Object.keys(pkg.exports)) {
    // Generated Wasm assets are not TS runtime entries; packed-consumer tests check them.
    if (entry.startsWith('./wasm') || entry.startsWith('./schemas') || entry === './package.json') continue;
    const name = '@dhaakon/motion' + entry.slice(1);
    const matches = sourceAliases.filter((alias) => alias.find.test(name));
    expect(matches, name).toHaveLength(1);
    expect(existsSync(matches[0].replacement)).toBe(true);
  }
});

test('every runtime export has a description, from its doc comment or the fallback list', () => {
  const source = buildApiReference({ descriptions: false });
  const undescribed: string[] = [];
  const outdated: string[] = [];
  for (const entry of source.entries) {
    const fallback = fallbackDescriptions[entry.name] ?? {};
    for (const item of entry.exports)
      if (item.value && !item.summary && !fallback[item.name])
        undescribed.push(`${entry.name} ${item.name}`);
    for (const name of Object.keys(fallback)) {
      const item = entry.exports.find((candidate) => candidate.name === name);
      if (!item) outdated.push(`${entry.name} ${name}: no such export`);
      else if (item.summary) outdated.push(`${entry.name} ${name}: the source documents it now`);
    }
  }
  for (const name of Object.keys(fallbackDescriptions))
    if (!source.entries.some((entry) => entry.name === name))
      outdated.push(`${name}: no such entry point`);
  // Give a new export a doc comment in src/ (preferred), or a line in docs/scripts/api-descriptions.json.
  expect(undescribed, 'runtime exports with no description').toEqual([]);
  // Remove these from docs/scripts/api-descriptions.json.
  expect(outdated, 'fallback descriptions that are no longer needed').toEqual([]);
}, 60_000);

test('the generated API reference covers every runtime export of every entry point', async () => {
  const reference = buildApiReference();
  const sourceEntries = Object.keys(pkg.exports)
    .map((entry) => '@dhaakon/motion' + entry.slice(1))
    .filter((name) => sourceAliases.some((alias) => alias.find.test(name)));
  expect(reference.entries.map((entry) => entry.name).sort()).toEqual(sourceEntries.sort());
  for (const entry of reference.entries) {
    const module: Record<string, unknown> = await import(/* @vite-ignore */ entry.name);
    const runtime = Object.keys(module)
      .filter((name) => name !== 'default')
      .sort();
    const documented = entry.exports
      .filter((item) => item.value)
      .map((item) => item.name)
      .sort();
    // Neither a missing export nor one that does not exist: the page is exactly the module.
    expect(documented, entry.name).toEqual(runtime);
    for (const item of entry.exports) {
      expect(item.signature, `${entry.name} ${item.name}`).not.toBe('');
      expect(existsSync(item.source.split(':')[0]), item.source).toBe(true);
    }
  }
  // Every other export path is listed as a file, so nothing in package.json is undocumented.
  const listed = [...reference.entries, ...reference.assets].map((item) => item.name);
  for (const entry of Object.keys(pkg.exports))
    if (entry !== './package.json') expect(listed).toContain('@dhaakon/motion' + entry.slice(1));
}, 60_000);

const checkSamples = (...files: string[]) =>
  spawnSync(process.execPath, ['docs/scripts/check-samples.mjs', ...files], { encoding: 'utf8' });

// Two runs of the checker, each a full type-check: one that must pass, one that must not.
test('the README samples, and a fragment with its declarations, type-check against the source', () => {
  const directory = mkdtempSync(join(tmpdir(), 'motion-samples-'));
  const fence = '`'.repeat(3);
  const fragment = join(directory, 'fragment.md');
  writeFileSync(
    fragment,
    [
      '<!-- check-samples: declare',
      "import { Timeline, type Tween } from '@dhaakon/motion';",
      'declare const title: Tween;',
      '-->',
      fence + 'ts',
      'const show = new Timeline().add(title, 0);',
      fence,
      '<!-- check-samples: continue -->',
      fence + 'ts',
      'show.play();',
      fence,
    ].join('\n'),
  );
  try {
    const run = checkSamples('README.md', fragment);
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toMatch(/PASS: \d+ sample module\(s\) from README\.md/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);

test('the sample checker fails on a wrong sample, a bare skip, and a file it cannot check', () => {
  const directory = mkdtempSync(join(tmpdir(), 'motion-samples-'));
  const fence = '`'.repeat(3);
  const write = (name: string, lines: string[]) => {
    const file = join(directory, name);
    writeFileSync(file, lines.join('\n'));
    return file;
  };
  try {
    const run = checkSamples(
      write('wrong.md', [
        '# A removed option',
        fence + 'ts',
        "import { Tween } from '@dhaakon/motion';",
        'new Tween({ from: 0, to: 1, yoyo: true });',
        fence,
      ]),
      write('skip.md', ['<!-- check-samples: skip -->', fence + 'ts', 'anything at all', fence]),
      write('empty.md', ['# No code here', fence + 'js', 'run();', fence]),
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/wrong\.md:4:\d+ {2}TS2353/); // reported at its Markdown line
    expect(run.stderr).toMatch(/skip\.md:1 {2}A skipped sample needs a reason\./);
    expect(run.stderr).toMatch(/empty\.md:1 {2}No ts, tsx or typescript code blocks found/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);
