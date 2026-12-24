import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

// Builds the data behind the docs site's /api page from the package source: every export
// of every entry point, with its signature, its doc comment, and (for classes and
// interfaces) its public members. Nothing here is written by hand, so the page cannot
// list an export that does not exist or miss one that does.
//
//   import { buildApiReference } from './api-reference.mjs'   used by docs/vite.config.ts
//   node docs/scripts/api-reference.mjs [out.json]            print a summary, or write the JSON
//
// The entry points come from package.json `exports`; each is mapped to its source file
// through tsconfig.json `paths`, the same mapping the type checker uses.

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const MAX_SIGNATURE = 480;
const MAX_MEMBER = 240;

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
/**
 * A doc comment is hard-wrapped in the source. Join each paragraph's lines back together,
 * keeping blank lines between paragraphs and one line per list item.
 */
const unwrap = (text) =>
  text
    .trim()
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .split('\n')
        .map((line) => line.trim())
        .reduce((lines, line) => {
          if (!lines.length || /^[-*] /.test(line)) lines.push(line);
          else lines[lines.length - 1] += ' ' + line;
          return lines;
        }, [])
        .join('\n'),
    )
    .join('\n\n');
const clip = (text, max = MAX_SIGNATURE) =>
  text.length > max ? text.slice(0, max - 2).trimEnd() + ' …' : text;

function readEntryPoints(options) {
  const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));
  const entries = [];
  const assets = [];
  for (const [key, target] of Object.entries(pkg.exports)) {
    const name = pkg.name + key.slice(1);
    const mapped = options.paths?.[name]?.[0];
    const source = mapped && resolve(options.baseUrl ?? repo, mapped);
    if (typeof target === 'object' && source && relative(repo, source).startsWith('src'))
      entries.push({ name, source });
    else if (key !== './package.json') {
      const file =
        typeof target === 'string'
          ? target
          : (target.import?.default ?? target.import ?? target.default ?? '');
      assets.push({ name, target: String(file) });
    }
  }
  return { pkg, entries, assets };
}

/**
 * One-line descriptions for exports whose source has no doc comment, keyed by entry point
 * and export name. A doc comment in `src/` always wins; `tests/core/docs-routes.test.ts`
 * fails on an entry here that the source has since documented, or that no longer exists.
 */
export const fallbackDescriptions = JSON.parse(
  readFileSync(new URL('./api-descriptions.json', import.meta.url), 'utf8'),
);

/** `descriptions: false` leaves out `api-descriptions.json`: what the source alone says. */
export function buildApiReference({ descriptions = true } = {}) {
  const configPath = join(repo, 'tsconfig.json');
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, repo);
  const { pkg, entries, assets } = readEntryPoints(options);
  const program = ts.createProgram(
    entries.map((entry) => entry.source),
    { ...options, noEmit: true },
  );
  const checker = program.getTypeChecker();
  const typeFlags =
    ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope;

  const summaryOf = (symbol) => {
    const text = unwrap(ts.displayPartsToString(symbol.getDocumentationComment(checker)));
    const deprecated = symbol.getJsDocTags(checker).find((tag) => tag.name === 'deprecated');
    const note = deprecated ? `Deprecated. ${ts.displayPartsToString(deprecated.text)}`.trim() : '';
    return [note, text].filter(Boolean).join(' ');
  };
  const locate = (node) => {
    const file = node.getSourceFile();
    const { line } = file.getLineAndCharacterOfPosition(node.getStart());
    return `${relative(repo, file.fileName).split('\\').join('/')}:${line + 1}`;
  };
  const typeText = (type, node) => clip(oneLine(checker.typeToString(type, node, typeFlags)));
  const signatureText = (signature, node) =>
    oneLine(checker.signatureToString(signature, node, typeFlags));
  const isHidden = (symbol) => {
    if (symbol.name.startsWith('_') || symbol.name.startsWith('#')) return true;
    return (symbol.declarations ?? []).some((declaration) => {
      const flags = ts.getCombinedModifierFlags(declaration);
      return Boolean(flags & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected));
    });
  };

  const sourceRoot = join(repo, 'src') + '/';
  const declaredHere = (symbol) =>
    (symbol.declarations ?? []).some((declaration) =>
      declaration.getSourceFile().fileName.startsWith(sourceRoot),
    );

  /**
   * The public properties and methods of an object type, one line each. Only members this
   * package declares are listed: a props type that extends React's element attributes
   * would otherwise list three hundred of them. `inherited` counts what was left out.
   */
  function membersOf(type, node, prefix = '') {
    const members = [];
    let inherited = 0;
    for (const property of checker.getPropertiesOfType(type)) {
      if (isHidden(property) || property.name === 'prototype') continue;
      if (!declaredHere(property)) {
        inherited++;
        continue;
      }
      const declaration = property.valueDeclaration ?? property.declarations?.[0];
      const optional = property.flags & ts.SymbolFlags.Optional ? '?' : '';
      let propertyType = checker.getTypeOfSymbolAtLocation(property, declaration ?? node);
      // `name?: T` already says "or undefined".
      if (optional) propertyType = checker.getNonNullableType(propertyType);
      const isMethod =
        declaration && (ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration));
      const isGetterOnly =
        declaration &&
        ts.isGetAccessorDeclaration(declaration) &&
        !(property.declarations ?? []).some(ts.isSetAccessorDeclaration);
      const readonly =
        isGetterOnly ||
        (declaration && ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Readonly)
          ? 'readonly '
          : '';
      const signature = isMethod
        ? propertyType
            .getCallSignatures()
            .map((call) => `${prefix}${property.name}${optional}${signatureText(call, node)}`)
            .join('\n')
        : `${prefix}${readonly}${property.name}${optional}: ${typeText(propertyType, node)}`;
      members.push({
        name: property.name,
        signature: clip(signature, MAX_MEMBER),
        summary: summaryOf(property),
      });
    }
    return { members, inherited };
  }

  function describe(exported) {
    const symbol =
      exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const declarations = symbol.declarations ?? [];
    const declaration = declarations[0];
    if (!declaration) return null;
    const name = exported.name;
    const base = { name, summary: summaryOf(symbol), source: locate(declaration) };
    const header = (node) => oneLine(node.getText().split('{')[0]).replace(/^export /, '');
    const flags = symbol.flags;

    if (flags & ts.SymbolFlags.Class) {
      const classNode = declarations.find(ts.isClassDeclaration);
      const instance = checker.getDeclaredTypeOfSymbol(symbol);
      const statics = checker.getTypeOfSymbolAtLocation(symbol, classNode);
      const constructors = statics.getConstructSignatures().map((signature) => ({
        name: 'constructor',
        signature: clip(
          `new ${name}${signatureText(signature, classNode).replace(/\): [^)]*$/, ')')}`,
        ),
        summary: '',
      }));
      return {
        ...base,
        kind: 'class',
        value: true,
        signature: header(classNode).replace(/^declare /, ''),
        members: [
          ...constructors,
          ...membersOf(statics, classNode, 'static ').members,
          ...membersOf(instance, classNode).members,
        ],
      };
    }
    if (flags & ts.SymbolFlags.Function) {
      const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
      return {
        ...base,
        kind: 'function',
        value: true,
        signature: clip(
          type
            .getCallSignatures()
            .map((signature) => `function ${name}${signatureText(signature, declaration)}`)
            .join('\n'),
          MAX_SIGNATURE * 2,
        ),
      };
    }
    if (flags & ts.SymbolFlags.Variable) {
      const variable = declarations.find(ts.isVariableDeclaration) ?? declaration;
      const type = checker.getTypeOfSymbolAtLocation(symbol, variable);
      const constructs = type.getConstructSignatures();
      // A constant with construct signatures is a class in everything but syntax (`MotionValue`).
      if (constructs.length) {
        const instance = constructs.at(-1).getReturnType();
        return {
          ...base,
          kind: 'class',
          value: true,
          signature: `class ${name}`,
          members: [
            ...constructs.map((signature) => ({
              name: 'constructor',
              signature: clip(`new ${name}${signatureText(signature, variable)}`),
              summary: '',
            })),
            ...membersOf(instance, variable).members,
          ],
        };
      }
      const calls = type.getCallSignatures();
      if (calls.length)
        return {
          ...base,
          kind: 'function',
          value: true,
          signature: clip(
            calls.map((call) => `function ${name}${signatureText(call, variable)}`).join('\n'),
            MAX_SIGNATURE * 2,
          ),
        };
      // A plain object constant (`Easing`, `midi`, `motion`) is described by its members.
      const properties = checker.getPropertiesOfType(type);
      const named =
        type.aliasSymbol?.name ?? (type.symbol?.name?.startsWith('__') ? '' : type.symbol?.name);
      const isRecord = type.flags & ts.TypeFlags.Object && properties.length > 0 && !named;
      return {
        ...base,
        kind: 'const',
        value: true,
        signature: isRecord
          ? `const ${name}: { ${properties.length} members }`
          : `const ${name}: ${typeText(type, variable)}`,
        ...(isRecord && properties.length <= 40
          ? { members: membersOf(type, variable).members }
          : {}),
      };
    }
    if (flags & ts.SymbolFlags.Interface) {
      const node = declarations.find(ts.isInterfaceDeclaration);
      return {
        ...base,
        kind: 'interface',
        value: false,
        signature: header(node),
        ...membersOf(checker.getDeclaredTypeOfSymbol(symbol), node),
      };
    }
    if (flags & ts.SymbolFlags.TypeAlias) {
      const node = declarations.find(ts.isTypeAliasDeclaration);
      // An alias for an object type (`MotionElementProps`) is documented like an interface.
      const type = checker.getDeclaredTypeOfSymbol(symbol);
      const listed =
        type.flags & ts.TypeFlags.Union ? { members: [], inherited: 0 } : membersOf(type, node);
      return {
        ...base,
        kind: 'type',
        value: false,
        signature: clip(
          oneLine(node.getText())
            .replace(/^export /, '')
            .replace(/;$/, ''),
        ),
        ...(listed.members.length ? listed : {}),
      };
    }
    return {
      ...base,
      kind: 'other',
      value: Boolean(flags & ts.SymbolFlags.Value),
      signature: name,
    };
  }

  const order = { class: 0, function: 1, const: 2, interface: 3, type: 4, other: 5 };
  return {
    package: pkg.name,
    version: pkg.version,
    entries: entries.map(({ name, source }) => {
      const file = program.getSourceFile(source);
      const module = file && checker.getSymbolAtLocation(file);
      if (!module) throw new Error(`api-reference: ${relative(repo, source)} is not a module`);
      const exports = checker
        .getExportsOfModule(module)
        .filter((symbol) => symbol.name !== 'default')
        .map(describe)
        .filter(Boolean)
        .map((item) =>
          item.summary || !descriptions
            ? item
            : { ...item, summary: fallbackDescriptions[name]?.[item.name] ?? '' },
        )
        .sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
      return {
        name,
        source: relative(repo, source).split('\\').join('/'),
        summary: summaryOf(module),
        exports,
      };
    }),
    assets,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reference = buildApiReference();
  const out = process.argv[2];
  if (out) writeFileSync(resolve(out), JSON.stringify(reference));
  for (const entry of reference.entries) {
    const values = entry.exports.filter((item) => item.value).length;
    console.log(
      `${entry.name.padEnd(28)} ${String(values).padStart(3)} values, ${String(entry.exports.length - values).padStart(3)} types  (${entry.source})`,
    );
  }
  for (const asset of reference.assets) console.log(`${asset.name.padEnd(28)} ${asset.target}`);
  console.log(
    `${reference.package} ${reference.version}: ${JSON.stringify(reference).length} bytes of reference data${out ? `, written to ${out}` : ''}`,
  );
}
