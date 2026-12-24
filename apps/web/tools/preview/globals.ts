/** Global names the bundled code finds instead of the browser's or Node's own (see `inject` and `define` in build.ts). */
import { APP, SHOPS } from './hosts.ts';
import { files } from './node.ts';
import { place } from './place.ts';

const real = globalThis.location, at = () => new URL(place.path, APP);
export const previewLocation = {
  get href() { return real.href; }, get origin() { return real.origin; }, get protocol() { return real.protocol; }, get host() { return real.host; }, get hostname() { return real.hostname; },
  get pathname() { return at().pathname; }, get search() { return at().search; }, get hash() { return ''; },
  assign: (url: string) => place.go(url), replace: (url: string) => place.go(url, true), reload: () => real.reload(),
};
export const previewHistory = { replaceState: (_state: unknown, _title: string, url: string) => { place.path = url; } };

/** Node's worker thread, as far as the 3D provider uses it. The first message is the body model. */
class Thread {
  private readonly w = new Worker('drape.js');
  constructor() { this.w.postMessage(files.get(BODY)); }
  unref() {}
  on(type: string, fn: (x: unknown) => void) { this.w.addEventListener(type, (e) => fn(type === 'message' ? (e as MessageEvent).data : new Error((e as ErrorEvent).message))); }
  postMessage(m: unknown) { this.w.postMessage(m); }
}
export const BODY = '/packages/engine/assets/body.bin';
export const process = {
  env: {
    APP_URL: APP, BODYID_ROOT: '/', BODYID_DB: 'memory', BODYID_RATE_LIMIT: '0', BODYID_ALLOW_DEV_SECRETS: '1',
    DEMO_NORRVIK_URL: SHOPS.norrvik, DEMO_KIOSK_URL: SHOPS.kiosk, DEMO_NORRVIK_SECRET: 'sk_only_inside_this_page_norrvik', DEMO_KIOSK_SECRET: 'sk_only_inside_this_page_kiosk66',
  } as Record<string, string | undefined>,
  cwd: () => '/', getBuiltinModule: () => ({ Worker: Thread }),
};
export const Buffer = {
  from: (v: string | ArrayLike<number>, as?: string): Uint8Array => (typeof v !== 'string' ? Uint8Array.from(v) : as === 'base64' ? Uint8Array.from(atob(v), (c) => c.charCodeAt(0)) : new TextEncoder().encode(v)),
  concat: (list: Uint8Array[]) => { const all = new Uint8Array(list.reduce((n, b) => n + b.length, 0)); let i = 0; for (const b of list) { all.set(b, i); i += b.length; } return all; },
};
