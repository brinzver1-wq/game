/** The same embedded Postgres as in development, with its files taken from this page. */
import { PGlite as Real } from 'real-pglite';
export * from 'real-pglite';

export interface Parts { pgliteWasmModule: WebAssembly.Module; initdbWasmModule: WebAssembly.Module; fsBundle: Blob }
let parts: Parts;
export const useParts = (p: Parts) => { parts = p; };
export class PGlite extends Real { constructor() { super({ ...parts }); } }
