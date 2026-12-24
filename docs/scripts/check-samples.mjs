import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Type-checks the TypeScript in the documentation against the package source.
//
//   node docs/scripts/check-samples.mjs [--list] [file.md ...]
//
// Every ```ts, ```tsx and ```typescript block in the given Markdown files (default: the list below) is
// compiled as its own module with the repository's tsconfig, so `@dhaakon/motion/...`
// resolves to `src/`. Any diagnostic fails the run and is reported at its line in the
// Markdown file.
//
// A sample is usually a fragment: it uses a `transport` or a `titleTween` it does not
// define. Say what it leaves out in an HTML comment directly above the fence. Comments
// do not render, so the reader sees only the sample:
//
//   <!-- check-samples: declare
//   import { Timeline, type Tween } from '@dhaakon/motion';
//   declare const titleTween: Tween;
//   -->
//       The comment's body is TypeScript placed in front of the block: imports the
//       sample omits, and `declare` statements for the values it assumes.
//
//   <!-- check-samples: continue -->
//       The block continues the previous one: it is checked in the same module, after
//       it, and sees its imports and variables. A body adds declarations as above.
//
//   <!-- check-samples: skip (the reason) -->
//       The block is not checked. The reason is required and is printed in the summary.
//
// A directive that is not followed by a ts/tsx block, or a skip without a reason, is an
// error: a marker cannot quietly stop applying.

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const defaultFiles = ['README.md'];

const args = process.argv.slice(2);
const list = args.includes('--list');
const files = args.filter((arg) => !arg.startsWith('--'));
const targets = (files.length ? files : defaultFiles).map((file) => resolve(repo, file));

const problems = [];
const fail = (file, line, message) => problems.push(`${relative(repo, file)}:${line}  ${message}`);

/**
 * The modules to compile from one Markdown file. A module's `parts` are its lines in order,
 * each with the Markdown line it came from, so a diagnostic can be reported where the
 * author wrote it.
 */
function extract(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const modules = [];
  const skipped = [];
  let directive = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const opened = line.match(/^\s*<!--\s*check-samples:\s*(\w+)(.*)$/);
    if (opened) {
      if (directive)
        fail(file, directive.line, 'This directive is not followed by a ts or tsx block.');
      const kind = opened[1];
      const start = index;
      const body = [];
      // The directive runs to the closing `-->`, on this line or a later one.
      for (let rest = opened[2]; ; rest = lines[index]) {
        const close = rest.indexOf('-->');
        const text = close === -1 ? rest : rest.slice(0, close);
        if (text.trim()) body.push({ text, line: index + 1 });
        if (close !== -1) break;
        index++;
        if (index >= lines.length) {
          fail(file, start + 1, 'Unclosed check-samples comment.');
          return { modules, skipped };
        }
      }
      if (!['declare', 'continue', 'skip'].includes(kind))
        fail(file, start + 1, `Unknown directive "${kind}". Use declare, continue or skip.`);
      directive = { kind, body, line: start + 1 };
      continue;
    }
    const fence = line.match(/^(\s*)(`{3,}|~{3,})\s*([\w-]*)/);
    if (!fence) {
      if (directive && line.trim()) {
        fail(file, directive.line, 'This directive is not followed by a ts or tsx block.');
        directive = null;
      }
      continue;
    }
    const [, indent, marker, language] = fence;
    const first = index + 1;
    const code = [];
    for (index++; index < lines.length; index++) {
      if (lines[index].trimStart().startsWith(marker) && !lines[index].trim().slice(marker.length))
        break;
      code.push({
        text: lines[index].startsWith(indent) ? lines[index].slice(indent.length) : lines[index],
        line: index + 1,
      });
    }
    const checked = ['ts', 'tsx', 'typescript'].includes(language);
    const current = directive;
    directive = null;
    if (!checked) {
      if (current)
        fail(file, current.line, `This directive is above a "${language || 'plain'}" block.`);
      continue;
    }
    if (current?.kind === 'skip') {
      const reason = current.body
        .map((entry) => entry.text.trim())
        .join(' ')
        .replace(/^\(|\)$/g, '')
        .trim();
      if (!reason) fail(file, current.line, 'A skipped sample needs a reason.');
      skipped.push({ file, line: first, reason });
      continue;
    }
    if (current?.kind === 'continue') {
      const previous = modules.at(-1);
      if (!previous) {
        fail(file, current.line, 'There is no earlier sample to continue.');
        continue;
      }
      previous.parts.push(...current.body, ...code);
      previous.tsx ||= language === 'tsx';
      previous.blocks.push(first);
      continue;
    }
    modules.push({
      file,
      line: first,
      blocks: [first],
      tsx: language === 'tsx',
      parts: [...(current?.body ?? []), ...code],
    });
  }
  if (directive) fail(file, directive.line, 'This directive is not followed by a ts or tsx block.');
  return { modules, skipped };
}

const modules = [];
const skipped = [];
for (const file of targets) {
  const found = extract(file);
  // A file with nothing to check has probably changed how it fences code, not lost its samples.
  if (!found.modules.length && !found.skipped.length)
    fail(file, 1, 'No ts, tsx or typescript code blocks found: this file is not being checked.');
  modules.push(...found.modules);
  skipped.push(...found.skipped);
}

if (list) {
  for (const module of modules)
    console.log(
      `check  ${relative(repo, module.file)}:${module.blocks.join('+')}  (${module.tsx ? 'tsx' : 'ts'})`,
    );
  for (const entry of skipped)
    console.log(`skip   ${relative(repo, entry.file)}:${entry.line}  ${entry.reason}`);
}

// Virtual modules live beside the real sources, so imports resolve exactly as they would
// for a file in the repository. Nothing is written to disk.
const virtual = new Map();
for (const module of modules) {
  const name = join(
    repo,
    `.check-samples/${relative(repo, module.file).replace(/[\\/]/g, '__')}.L${module.line}.${module.tsx ? 'tsx' : 'ts'}`,
  );
  // `export {}` makes every sample a module of its own, so two samples can both declare `transport`.
  const text = [...module.parts.map((part) => part.text), 'export {};'].join('\n');
  virtual.set(name, { module, text });
}

const configPath = join(repo, 'tsconfig.json');
const config = ts.readConfigFile(configPath, ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, repo);
const options = { ...parsed.options, noEmit: true, incremental: false, composite: false };
const host = ts.createCompilerHost(options, true);
const { fileExists, readFile, getSourceFile } = host;
host.fileExists = (name) => virtual.has(name) || fileExists.call(host, name);
host.readFile = (name) => virtual.get(name)?.text ?? readFile.call(host, name);
host.getSourceFile = (name, languageVersion, ...rest) =>
  virtual.has(name)
    ? ts.createSourceFile(name, virtual.get(name).text, languageVersion, true)
    : getSourceFile.call(host, name, languageVersion, ...rest);

const program = ts.createProgram([...virtual.keys()], options, host);
let errors = 0;
for (const [name, { module }] of virtual) {
  const source = program.getSourceFile(name);
  const diagnostics = [
    ...program.getSyntacticDiagnostics(source),
    ...program.getSemanticDiagnostics(source),
  ];
  for (const diagnostic of diagnostics) {
    errors++;
    const { line, character } = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
    const part = module.parts[line];
    const where = part
      ? `${relative(repo, module.file)}:${part.line}:${character + 1}`
      : `${relative(repo, module.file)}:${module.line}`;
    console.error(
      `${where}  TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n  ')}`,
    );
    if (part) console.error(`    ${part.text.trim()}`);
  }
}
for (const problem of problems) console.error(problem);

const names = [...new Set(targets.map((file) => relative(repo, file)))].join(', ');
if (errors || problems.length) {
  console.error(
    `FAIL: ${errors} type error(s) and ${problems.length} marker problem(s) in the samples of ${names}.`,
  );
  process.exit(1);
}
console.log(
  `PASS: ${modules.length} sample module(s) from ${names} type-check against src/; ${skipped.length} skipped.`,
);
for (const entry of skipped)
  console.log(`  skipped ${relative(repo, entry.file)}:${entry.line}: ${entry.reason}`);
