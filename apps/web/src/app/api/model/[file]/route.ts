/** The body model for the 3D view. Public and the same for everyone: a person's shape is only a short list of numbers on top. */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { shuffleBody } from '@bodyid/engine/body/transport';
import { env } from '@/server/env';

const FILES: Record<string, { type: string; read: () => Promise<Uint8Array> }> = {
  // Next removes the content-encoding header from route handlers, so the browser unzips this one itself.
  'body.gz': { type: 'application/gzip', read: async () => promisify(gzip)(shuffleBody(await readFile(path.join(env.engineDir, 'assets', 'body.bin'))), { level: 9 }) },
  'skin-masks.webp': { type: 'image/webp', read: () => readFile(path.join(env.engineDir, 'assets', 'skin-masks.webp')) },
  'layer-mask.webp': { type: 'image/webp', read: () => readFile(path.join(env.engineDir, 'assets', 'layer-mask.webp')) },
};
interface Ready { data: Uint8Array<ArrayBuffer>; etag: string }
const cache = ((globalThis as { __bodyidModel?: Map<string, Promise<Ready>> }).__bodyidModel ??= new Map());
const load = async (name: string): Promise<Ready> => { const data = new Uint8Array(await FILES[name].read()); return { data, etag: `"${createHash('sha256').update(data).digest('base64url').slice(0, 20)}"` }; };

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params; if (!Object.hasOwn(FILES, file)) return new Response('Not found', { status: 404 });
  if (!cache.has(file)) cache.set(file, load(file).catch((e) => { cache.delete(file); throw e; }));
  const { data, etag } = await cache.get(file)!, headers = { 'content-type': FILES[file].type, 'cache-control': 'public, max-age=86400, stale-while-revalidate=604800', etag, 'x-content-type-options': 'nosniff' };
  return req.headers.get('if-none-match') === etag ? new Response(null, { status: 304, headers }) : new Response(data, { headers });
}
