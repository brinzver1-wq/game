/** Same names as `src/server/storage.ts`, kept in this browser. Private windows may not allow that; then it lasts until the page is closed. */
let shelf: Promise<IDBDatabase> | null = null;
const open = () => (shelf ??= new Promise((ok, no) => { const r = indexedDB.open('body-id-preview', 1); r.onupgradeneeded = () => { r.result.createObjectStore('files'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const memory = new Map<string, unknown>();
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try { const d = await open(); return await new Promise<T>((ok, no) => { const q = f(d.transaction('files', mode).objectStore('files')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }); } catch { return undefined; }
}
export const keep = async (key: string, value: unknown) => { memory.set(key, value); await run('readwrite', (s) => s.put(value, key)); };
export const kept = async <T>(key: string): Promise<T | null> => (memory.get(key) as T | undefined) ?? ((await run('readonly', (s) => s.get(key))) as T | undefined) ?? null;
const drop = async (key: string) => { memory.delete(key); await run('readwrite', (s) => s.delete(key)); };
/** As in the real app, photos, pictures and 3D results are stored encrypted. The browser holds the key and does not hand it out. */
let key: Promise<CryptoKey> | null = null;
const secret = () => (key ??= (async () => { const old = (await run('readonly', (s) => s.get('key'))) as CryptoKey | undefined; if (old) return old; const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); await run('readwrite', (s) => s.put(made, 'key')); return made; })());
interface Sealed { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }
export const files = {
  async put(key: string, data: Uint8Array) {
    const plain = new Uint8Array(data); memory.set(key, plain);
    try { const iv = crypto.getRandomValues(new Uint8Array(12)), sealed: Sealed = { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await secret(), plain) }; await run('readwrite', (s) => s.put(sealed, key)); } catch { /* without encryption it lasts until the page is closed */ }
  },
  async get(key: string): Promise<Uint8Array | null> {
    const here = memory.get(key) as Uint8Array | undefined; if (here) return here; const sealed = (await run('readonly', (s) => s.get(key))) as Sealed | undefined; if (!sealed) return null;
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, await secret(), sealed.data)); memory.set(key, plain); return plain;
  },
  remove: drop,
  async removeUser(userId: string) { const from = `u/${userId}/`; for (const k of [...memory.keys()]) if (k.startsWith(from)) memory.delete(k); await run('readwrite', (s) => s.delete(IDBKeyRange.bound(from, `${from}\uffff`))); },
};
export const userKey = (userId: string, kind: 'scan' | 'result' | 'thumb' | 'product', name: string) => `u/${userId}/${kind}/${name}`;
