/** Loads product pictures on the server, for photo try-on and colour detection. */
import 'server-only';
import { lookup } from 'node:dns';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import sharp from 'sharp';
import type { ProductColour } from './db/schema.ts';
import type { ProductRow } from './engine.ts';
import { env } from './env.ts';
import { files, userKey } from './storage.ts';

/** Everything that is not the public internet: local, private and reserved networks, and IPv6 forms that can carry such an address. */
const CLOSED = new BlockList();
for (const net of ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4']) { const [ip, bits] = net.split('/'); CLOSED.addSubnet(ip, Number(bits), 'ipv4'); }
for (const net of ['::/127', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001::/23', '2001:db8::/32', '2002::/16', 'fc00::/7', 'fe80::/10', 'ff00::/8']) { const [ip, bits] = net.split('/'); CLOSED.addSubnet(ip, Number(bits), 'ipv6'); }
export const isPrivateAddress = (ip: string): boolean => { const v = isIP(ip); return !v || CLOSED.check(ip, v === 4 ? 'ipv4' : 'ipv6'); };
/** Runs while the connection is being made, so an address cannot change between the check and the download. */
const publicOnly: LookupFunction = (host, options, done) => lookup(host, { ...options, all: true }, (e, found) => {
  if (e || !found.length || found.some((a) => isPrivateAddress(a.address))) done(e ?? new Error('Not a public address'), []);
  else if (options.all) done(null, found); else done(null, found[0].address, found[0].family);
});
const MAX = 12 * 1024 * 1024;
/** Fetches a public image. Refuses internal addresses and does not follow redirects, so a product feed cannot be used to reach our own network.
 *  Only the demo shops may be internal, because they run next to the app. Their addresses come from the server settings, never from a feed. */
export function fetchImage(url: string): Promise<{ data: Uint8Array; mime: string } | null> {
  return new Promise((done) => {
    const u = URL.parse(url), local = !!u && env.demo && Object.values(env.demoStores).some((s) => new URL(s).origin === u.origin), host = u?.hostname.replace(/^\[|\]$/g, '') ?? '';
    if (!u || (!local && (u.protocol !== 'https:' || (isIP(host) && isPrivateAddress(host))))) return done(null);
    const q = (u.protocol === 'https:' ? https : http)(u, { signal: AbortSignal.timeout(12_000), headers: { accept: 'image/*', 'user-agent': 'product-image-loader/1.0' }, ...(!local && { lookup: publicOnly }) }, (r) => {
      const mime = r.headers['content-type']?.split(';')[0] ?? '', parts: Uint8Array[] = [], stop = () => { r.destroy(); done(null); }; let n = 0;
      if (r.statusCode !== 200 || !/^image\/(jpeg|png|webp|avif)$/.test(mime) || Number(r.headers['content-length'] ?? 0) > MAX) return stop();
      r.on('data', (c: Uint8Array) => { n += c.length; if (n > MAX) stop(); else parts.push(c); }); r.on('end', () => done({ data: Buffer.concat(parts), mime })); r.on('error', () => done(null));
    });
    q.on('error', () => done(null)); q.end();
  });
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
