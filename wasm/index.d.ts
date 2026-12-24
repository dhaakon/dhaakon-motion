/** Anything the kernel can be instantiated from. Omit it to use the binary shipped beside the loader. */
export type MotionWasmSource =
  | string
  | URL
  | Request
  | Response
  | ArrayBuffer
  | ArrayBufferView
  | WebAssembly.Module
  | Promise<Response | ArrayBuffer | ArrayBufferView | WebAssembly.Module>;

/**
 * One initialized kernel instance: its memory and the generated ABI functions.
 * This is the private contract between this loader and `@dhaakon/motion/compiled`;
 * use `loadWasmRuntime()` from that entry rather than calling these yourself.
 */
export interface MotionWasmKernel {
  readonly memory: WebAssembly.Memory;
  abi_version(): number;
  ir_version(): number;
  binary_version(): number;
  easing_kinds(): string;
  create(bytes: Uint8Array): number;
  sample(handle: number, milliseconds: number): void;
  values_ptr(handle: number): number;
  values_len(handle: number): number;
  free(handle: number): void;
}

/** Instantiate the kernel (once per page or realm; later calls return the same instance). */
export function loadMotionWasm(source?: MotionWasmSource): Promise<MotionWasmKernel>;
