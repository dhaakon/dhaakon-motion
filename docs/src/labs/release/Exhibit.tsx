import type { ReactNode } from 'react';

/** One improvement: a live demonstration, with what 0.8 did and what 1.0 does underneath. */
export function Exhibit({
  kicker,
  title,
  was,
  now,
  wide = false,
  children,
}: {
  kicker: string;
  title: string;
  was: ReactNode;
  now: ReactNode;
  /** Span the whole row, for an exhibit whose demonstration is wide. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <article className={wide ? 'rx rx--wide' : 'rx'}>
      <header>
        <span>{kicker}</span>
        <h3>{title}</h3>
      </header>
      <div className="rx-live">{children}</div>
      <dl className="rx-delta">
        <div className="rx-was">
          <dt>0.8</dt>
          <dd>{was}</dd>
        </div>
        <div className="rx-now">
          <dt>1.0</dt>
          <dd>{now}</dd>
        </div>
      </dl>
    </article>
  );
}

export function Figure({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: 'bad' | 'good';
}) {
  return (
    <div className={`rx-figure${tone ? ` rx-figure--${tone}` : ''}`}>
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

export function Choice<T extends string | number>({
  label,
  options,
  value,
  onChange,
  format = String,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  format?: (option: T) => string;
}) {
  return (
    <div className="rx-choice" role="group" aria-label={label}>
      <small>{label}</small>
      {options.map((option) => (
        <button
          key={String(option)}
          type="button"
          aria-pressed={option === value}
          onClick={() => onChange(option)}
        >
          {format(option)}
        </button>
      ))}
    </div>
  );
}
