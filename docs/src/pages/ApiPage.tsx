import { useEffect, useMemo, useState } from 'react';
import { Code } from '../components/Demo';
import type { ApiEntry, ApiExport, ApiReference } from '../../scripts/api-reference.mjs';

// The reference below is not written by hand. docs/scripts/api-reference.mjs reads every
// entry point's exports from src/ with the TypeScript checker when the site is built (and
// on demand in the dev server), and this page renders the result.
const REFERENCE_URL = '/api-reference.json';
const SOURCE_URL = 'https://github.com/dhaakon/dhaakon-motion/blob/main/';

const anchor = (entry: string) => 'entry-' + (entry.split('/')[2] ?? 'core');
const matches = (item: ApiExport, query: string) =>
  item.name.toLowerCase().includes(query) ||
  (item.members ?? []).some((member) => member.name.toLowerCase().includes(query));

/** Doc comments use backticks for code; render those spans as code. */
function Doc({ text }: { text: string }) {
  return (
    <>
      {text.split('`').map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part))}
    </>
  );
}

function Export({ item, open }: { item: ApiExport; open: boolean }) {
  const [file, line] = item.source.split(':');
  const [lead, ...rest] = item.summary.split('\n');
  return (
    <details className="api-export" data-kind={item.kind} open={open || undefined}>
      <summary>
        <small>{item.kind}</small>
        <code>{item.name}</code>
        {lead && (
          <span>
            <Doc text={lead} />
          </span>
        )}
      </summary>
      <pre>
        <code>{item.signature}</code>
      </pre>
      {rest.length > 0 && (
        <p>
          <Doc text={rest.join('\n').trim()} />
        </p>
      )}
      {item.members && item.members.length > 0 && (
        <ul>
          {item.members.map((member, index) => (
            <li key={`${member.name}-${index}`}>
              <code>{member.signature}</code>
              {member.summary && (
                <span>
                  <Doc text={member.summary} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {Boolean(item.inherited) && (
        <p className="api-inherited">
          Plus {item.inherited} members inherited from types outside this package.
        </p>
      )}
      <a href={`${SOURCE_URL}${file}#L${line}`} target="_blank" rel="noreferrer">
        {item.source} ↗
      </a>
    </details>
  );
}

function Entry({ entry, query }: { entry: ApiEntry; query: string }) {
  const visible = query ? entry.exports.filter((item) => matches(item, query)) : entry.exports;
  if (!visible.length) return null;
  const groups = [
    ['Runtime exports', visible.filter((item) => item.value)],
    ['Types', visible.filter((item) => !item.value)],
  ] as const;
  return (
    <section className="api-entry" id={anchor(entry.name)} data-entry={entry.name}>
      <h2>
        <code>{entry.name}</code>
      </h2>
      <small>{entry.source}</small>
      {groups.map(
        ([title, items]) =>
          items.length > 0 && (
            <div key={title}>
              <h3>
                {title} <span>{items.length}</span>
              </h3>
              {items.map((item) => (
                <Export key={item.name} item={item} open={Boolean(query) && visible.length <= 12} />
              ))}
            </div>
          ),
      )}
    </section>
  );
}

export default function ApiPage() {
  const [reference, setReference] = useState<ApiReference | null>(null);
  const [failure, setFailure] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch(REFERENCE_URL, { signal: controller.signal })
      .then((response) =>
        response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`)),
      )
      .then((data: ApiReference) => setReference(data))
      .catch((error: Error) => {
        if (error.name !== 'AbortError') setFailure(error.message);
      });
    return () => controller.abort();
  }, []);
  const query = search.trim().toLowerCase();
  const totals = useMemo(() => {
    const all = reference?.entries.flatMap((entry) => entry.exports) ?? [];
    return { values: all.filter((item) => item.value).length, types: all.length };
  }, [reference]);

  return (
    <>
      <p className="route-note">
        Every export of every entry point, with its signature, read from the package source when
        this site was built.{' '}
        {reference && (
          <span data-testid="api-totals">
            {reference.package} {reference.version}: {totals.values} runtime exports and{' '}
            {totals.types - totals.values} types across {reference.entries.length} entry points.
          </span>
        )}
      </p>
      {failure && (
        <p className="route-note" role="alert">
          The reference data could not be loaded ({failure}). The source of truth is{' '}
          <a href={SOURCE_URL + 'src'}>src/</a>.
        </p>
      )}
      {!reference && !failure && (
        <p className="route-note" role="status">
          Loading the reference…
        </p>
      )}
      {reference && (
        <>
          <div className="api-tools">
            <label>
              <span>Find an export or member</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="seek, useTween, fill…"
                spellCheck={false}
              />
            </label>
            <nav aria-label="Entry points">
              {reference.entries.map((entry) => (
                <a key={entry.name} href={'#' + anchor(entry.name)}>
                  {entry.name.replace(reference.package, '') || '.'}
                  <span>{entry.exports.filter((item) => item.value).length}</span>
                </a>
              ))}
            </nav>
          </div>
          {reference.entries.map((entry) => (
            <Entry key={entry.name} entry={entry} query={query} />
          ))}
          {query &&
            !reference.entries.some((entry) =>
              entry.exports.some((item) => matches(item, query)),
            ) && <p className="route-note">Nothing is exported under that name.</p>}
          <section className="api-entry">
            <h2>Other package paths</h2>
            <small>files, not modules</small>
            <ul className="api-assets">
              {reference.assets.map((asset) => (
                <li key={asset.name}>
                  <code>{asset.name}</code>
                  <span>{asset.target}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <h2>Development contract</h2>
      <p>
        Author frame-based positions with an explicit frame rate on the timeline. Outputs render
        after value writes. Dispose transports, gesture bindings, and render resources when their
        owner unmounts.
      </p>
      <Code>
        {
          'npm run check        # types + source tests + built entry points\nnpm run docs:check   # route build + first-load and per-route budgets\nnpm run docs:smoke   # real Chrome route / cleanup checks'
        }
      </Code>
      <p className="route-note">
        Repository contributors: start with <code>docs/ARCHITECTURE.md</code>. No fixed size claims
        or competitor rankings are used here; measure the current build. For consumer interface
        work, use the <a href="/agent-skill">Dhaakon UI + Motion agent skill</a>.
      </p>
    </>
  );
}
