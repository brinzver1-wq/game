/** The few functions the server code takes from Node's own modules, for a browser. One file stands in for all of them. */
import { sha256 } from './crypto.ts';

/** Files the server code reads, by their path in the project. Filled at the start. */
export const files = new Map<string, Uint8Array | string>();
export const existsSync = (p: string) => files.has(p);
export const readFileSync = (p: string) => { const f = files.get(p); if (f === undefined) throw new Error(`There is no file ${p}`); return f; };
export const readFile = async (p: string) => readFileSync(p);
export const mkdirSync = () => {};
export const join = (...p: string[]) => p.join('/').replace(/\/+/g, '/');
export const resolve = join;
export const availableParallelism = () => navigator.hardwareConcurrency || 2;
export const createHash = () => { let text = ''; const h = { update: (s: string) => { text += s; return h; }, digest: () => sha256(text) }; return h; };
export const randomInt = (from: number, to: number) => from + (crypto.getRandomValues(new Uint32Array(1))[0] % (to - from));
export class BlockList { addSubnet() {} check() { return false; } }
export const isIP = () => 0;
export const lookup = () => {};
/** Only used to load product pictures. `fetch` knows which file belongs to a shop's address. */
export function request(url: URL, _options: unknown, answer: (r: unknown) => void) {
  const on: Record<string, () => void> = {};
  return { on: (type: string, fn: () => void) => { on[type] = fn; }, end: () => { fetch(url).then(async (r) => { const data = new Uint8Array(await r.arrayBuffer()); answer({ statusCode: r.status, headers: Object.fromEntries(r.headers), destroy() {}, on: (type: string, fn: (d?: Uint8Array) => void) => { if (type === 'data') fn(data); if (type === 'end') queueMicrotask(fn); } }); }).catch(() => on.error?.()); } };
}
export default { existsSync, readFileSync, join, resolve, createHash };
