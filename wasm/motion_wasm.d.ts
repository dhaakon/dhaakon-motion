/* tslint:disable */
/* eslint-disable */

export function abi_version(): number;

export function binary_version(): number;

/**
 * Validate, copy and compile a DHM2 descriptor; sample time zero; return a handle.
 */
export function create(bytes: Uint8Array): number;

/**
 * `name:argCount` pairs in binary-code order. The host compares this with its own
 * table before creating any plan, so the two definitions cannot drift unnoticed.
 */
export function easing_kinds(): string;

export function free(handle: number): void;

export function ir_version(): number;

export function sample(handle: number, milliseconds: number): void;

/**
 * Number of f64 values, not bytes. Reading after free is outside the contract.
 */
export function values_len(handle: number): number;

/**
 * Byte offset into this instance's exported memory; refresh after memory growth.
 */
export function values_ptr(handle: number): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly abi_version: () => number;
    readonly create: (a: number, b: number) => [number, number, number];
    readonly easing_kinds: () => [number, number];
    readonly free: (a: number) => [number, number];
    readonly sample: (a: number, b: number) => [number, number];
    readonly values_len: (a: number) => [number, number, number];
    readonly values_ptr: (a: number) => [number, number, number];
    readonly binary_version: () => number;
    readonly ir_version: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
