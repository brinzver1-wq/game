/** Loads product pictures on the server, for photo try-on and colour detection. */
import 'server-only';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import sharp from 'sharp';
import type { ProductColour } from './db/schema.ts';
import type { ProductRow } from './engine.ts';
import { env } from './env.ts';
import { files, userKey } from './storage.ts';

export const isPrivateAddress = (ip: string): boolean => {
  const v4 = ip.replace(/^::ffff:/i, '');
  if (isIP(v4) === 4) { const [a, b] = v4.split('.').map(Number); return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)); }
  const v6 = ip.toLowerCase(); return v6 === '::' || v6 === '::1' || /^f[cde]/.test(v6) || v6.startsWith('ff') || v6.startsWith('64:ff9b');
};
const MAX = 12 * 1024 * 1024;
/** Fetches a public image. Refuses internal addresses and redirects, so a product feed cannot be used to probe our network. */
export async function fetchImage(url: string): Promise<{ data: Uint8Array; mime: string } | null> {
  try {
    const u = new URL(url), local = !env.production && Object.values(env.demoStores).some((s) => new URL(s).origin === u.origin);
    if (!local) {
      if (u.protocol !== 'https:') return null;
      const found = await lookup(u.hostname, { all: true }); if (!found.length || found.some((a) => isPrivateAddress(a.address))) return null;
    }
    const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(12_000), headers: { accept: 'image/*' } }), mime = r.headers.get('content-type')?.split(';')[0] ?? '';
    if (!r.ok || !/^image\/(jpeg|png|webp|avif)$/.test(mime) || Number(r.headers.get('content-length') ?? 0) > MAX || !r.body) return null;
    const parts: Uint8Array[] = []; let n = 0;
    for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { n += c.length; if (n > MAX) return null; parts.push(c); }
    return { data: Buffer.concat(parts), mime };
  } catch { return null; }
}
/** Pictures a shopper uploaded are stored privately; their address inside the app is `/api/app/products/<id>/image`. */
export const ownImageKey = (p: Pick<ProductRow, 'id' | 'ownerId'>) => userKey(p.ownerId!, 'product', p.id);
export async function productImage(userId: string, p: ProductRow, c: ProductColour): Promise<{ data: Uint8Array; mime: string } | undefined> {
  if (p.ownerId) { if (p.ownerId !== userId) return undefined; const data = await files.get(ownImageKey(p)); return data ? { data, mime: 'image/jpeg' } : undefined; }
  const url = c.image ?? p.images[0]; const f = url ? await fetchImage(url) : null; if (!f) return undefined;
  return { data: await sharp(f.data).resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer(), mime: 'image/jpeg' };
}

/** Main fabric colour of a product picture: ignores the background (sampled at the border) and very small areas. */
export async function mainColour(data: Uint8Array): Promise<string> {
  const S = 72, { data: px } = await sharp(data).rotate().resize(S, S, { fit: 'inside' }).flatten({ background: '#ffffff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }).then(async (r) => (r.info.width === S && r.info.height === S ? r : sharp(r.data, { raw: { width: r.info.width, height: r.info.height, channels: r.info.channels as 3 } }).resize(S, S, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true })));
  const at = (x: number, y: number): [number, number, number] => { const i = (y * S + x) * 3; return [px[i], px[i + 1], px[i + 2]]; }, far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const edge = [...Array(S).keys()].flatMap((i) => [at(i, 0), at(i, S - 1), at(0, i), at(S - 1, i)]), median = [0, 1, 2].map((k) => edge.map((e) => e[k]).sort((a, b) => a - b)[edge.length >> 1]);
  const bins = new Map<number, { n: number; s: [number, number, number] }>();
  for (let y = 4; y < S - 4; y++) for (let x = 4; x < S - 4; x++) {
    const c = at(x, y); if (far(c, median) < 26) continue;
    const w = Math.exp(-(((x - S / 2) / (S * 0.3)) ** 2 + ((y - S / 2) / (S * 0.36)) ** 2)), k = ((c[0] >> 5) << 6) | ((c[1] >> 5) << 3) | (c[2] >> 5), b = bins.get(k) ?? { n: 0, s: [0, 0, 0] };
    b.n += w; for (let e = 0; e < 3; e++) b.s[e] += c[e] * w; bins.set(k, b);
  }
  const best = [...bins.values()].sort((a, b) => b.n - a.n)[0], c = best ? best.s.map((v) => v / best.n) : at(S >> 1, S >> 1);
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}
