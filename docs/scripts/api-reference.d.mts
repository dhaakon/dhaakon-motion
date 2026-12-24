/** One public property or method of a class, interface or object constant. */
export interface ApiMember {
  name: string;
  signature: string;
  summary: string;
}
export interface ApiExport {
  name: string;
  kind: 'class' | 'function' | 'const' | 'interface' | 'type' | 'other';
  /** True for a runtime export, false for a type-only one. */
  value: boolean;
  signature: string;
  /** The export's doc comment; empty when the source has none. */
  summary: string;
  /** `src/file.ts:line` of the declaration. */
  source: string;
  members?: ApiMember[];
  /** Members left out because another package declares them (React's element attributes, say). */
  inherited?: number;
}
export interface ApiEntry {
  /** The import specifier, e.g. `@dhaakon/motion/react`. */
  name: string;
  source: string;
  summary: string;
  exports: ApiExport[];
}
export interface ApiReference {
  package: string;
  version: string;
  entries: ApiEntry[];
  /** Export paths that are files rather than modules built from `src/`. */
  assets: Array<{ name: string; target: string }>;
}
/**
 * Read every entry point's exports from `src/` with the TypeScript checker.
 * `descriptions: false` leaves out the fallback descriptions: what the source alone says.
 */
export function buildApiReference(options?: { descriptions?: boolean }): ApiReference;
/** Descriptions for exports whose source has no doc comment: entry point, then export name. */
export const fallbackDescriptions: Record<string, Record<string, string>>;
