/** Private file storage. Everything is encrypted before it leaves the process, whichever backend is used. */
import 'server-only';
import { createHash, createHmac } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decrypt, encrypt } from './crypto.ts';
import { env } from './env.ts';

interface Backend { put(key: string, data: Uint8Array): Promise<void>; get(key: string): Promise<Uint8Array | null>; remove(key: string): Promise<void>; removePrefix(prefix: string): Promise<void> }

class Disk implements Backend {
  private readonly dir = path.join(env.dataDir, 'files');
  private at(key: string) { const p = path.join(this.dir, key); if (!p.startsWith(this.dir + path.sep)) throw new Error('Bad storage key'); return p; }
  async put(key: string, data: Uint8Array) { const p = this.at(key); await mkdir(path.dirname(p), { recursive: true }); await writeFile(p, data, { mode: 0o600 }); }
  async get(key: string) { try { return await readFile(this.at(key)); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; } }
  async remove(key: string) { await rm(this.at(key), { force: true }); }
  async removePrefix(prefix: string) { await rm(this.at(prefix), { force: true, recursive: true }); }
}

export interface S3Config { bucket: string; endpoint: string; region: string; key: string; secret: string }
/** AWS Signature Version 4 for S3-compatible services (AWS, Cloudflare R2, Supabase Storage, MinIO). */
export function signS3(c: S3Config, method: string, url: URL, body: Uint8Array | string, now = new Date(), extra: Record<string, string> = {}): Record<string, string> {
  const hash = (d: Uint8Array | string) => createHash('sha256').update(d).digest('hex'), mac = (k: Buffer | string, d: string) => createHmac('sha256', k).update(d).digest();
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = stamp.slice(0, 8), payload = hash(body);
  const h: Record<string, string> = { host: url.host, 'x-amz-content-sha256': payload, 'x-amz-date': stamp, ...extra };
  const names = Object.keys(h).sort(), signed = names.join(';'), query = [...url.searchParams].map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)]).sort(([a], [b]) => (a < b ? -1 : 1)).map((p) => p.join('=')).join('&');
  const canonical = [method, url.pathname, query, ...names.map((n) => `${n}:${h[n].trim()}`), '', signed, payload].join('\n'), scope = `${day}/${c.region}/s3/aws4_request`;
  const k = mac(mac(mac(mac('AWS4' + c.secret, day), c.region), 's3'), 'aws4_request'), sig = mac(k, ['AWS4-HMAC-SHA256', stamp, scope, hash(canonical)].join('\n')).toString('hex');
  const { host: _host, ...headers } = h;
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${c.key}/${scope}, SignedHeaders=${signed}, Signature=${sig}` };
}
class S3 implements Backend {
  private readonly c: S3Config;
  constructor(c: S3Config) { this.c = c; }
  private async call(method: string, key: string, body: Uint8Array | string = '', query: Record<string, string> = {}) {
    const url = new URL(`${this.c.endpoint}/${this.c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`); for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    return fetch(url, { method, headers: signS3(this.c, method, url, body), body: method === 'PUT' ? (body as Uint8Array<ArrayBuffer>) : undefined });
  }
  private async ok(r: Promise<Response>) { const x = await r; if (!x.ok && x.status !== 404) throw new Error(`Object storage answered ${x.status}`); return x; }
  async put(key: string, data: Uint8Array) { const r = await this.call('PUT', key, data); if (!r.ok) throw new Error(`Object storage answered ${r.status}`); }
  async get(key: string) { const r = await this.ok(this.call('GET', key)); return r.status === 404 ? null : new Uint8Array(await r.arrayBuffer()); }
  async remove(key: string) { await this.ok(this.call('DELETE', key)); }
  async removePrefix(prefix: string) {
    for (let page = 0; page < 2000; page++) {
      const xml = await (await this.ok(this.call('GET', '', '', { 'list-type': '2', prefix, 'max-keys': '500' }))).text(), keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]);
      if (!keys.length) return;
      await Promise.all(keys.map((k) => this.remove(k)));
    }
    throw new Error('Object storage keeps listing deleted files');
  }
}
const backend: Backend = env.s3 ? new S3(env.s3) : new Disk();
export const files = {
  put: (key: string, data: Uint8Array) => backend.put(key, encrypt(data, key)),
  async get(key: string) { const d = await backend.get(key); return d && decrypt(d, key); },
  remove: (key: string) => backend.remove(key),
  /** Everything that belongs to one person lives under this prefix, which makes deletion complete by construction. */
  removeUser: (userId: string) => backend.removePrefix(`u/${userId}/`),
};
export const userKey = (userId: string, kind: 'scan' | 'result' | 'thumb' | 'product', name: string) => `u/${userId}/${kind}/${name}`;
