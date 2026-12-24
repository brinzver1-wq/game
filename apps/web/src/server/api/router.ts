import 'server-only';
import { json, route } from '../http.ts';

type Params = Record<string, string>;
export type Endpoint<C> = (req: Request, params: Params, ctx: C) => Promise<Response>;
/** `'GET /products/:id'` -> handler. Small on purpose: the whole API of one audience is readable in one file. */
export function router<C>(base: string, context: (req: Request) => Promise<C>, table: Record<string, Endpoint<C>>) {
  const routes = Object.entries(table).map(([k, fn]) => { const [method, path] = k.split(' '); return { method, parts: path.split('/').filter(Boolean), fn }; });
  return route(async (req: Request) => {
    const path = new URL(req.url).pathname.slice(base.length).split('/').filter(Boolean).map(decodeURIComponent), method = req.method === 'HEAD' ? 'GET' : req.method; let known = false;
    for (const r of routes) {
      if (r.parts.length !== path.length || !r.parts.every((p, i) => p.startsWith(':') || p === path[i])) continue;
      known = true; if (r.method !== method) continue;
      return r.fn(req, Object.fromEntries(r.parts.flatMap((p, i) => (p.startsWith(':') ? [[p.slice(1), path[i]]] : []))), await context(req));
    }
    return json({ error: known ? { code: 'method_not_allowed', message: 'This address does not support that method.' } : { code: 'not_found', message: 'There is nothing at this address.' } }, { status: known ? 405 : 404 });
  });
}
/** Private files: never cached by anyone but this browser, never interpreted as a page. */
export const fileResponse = (data: Uint8Array, mime: string, o: { name?: string; maxAge?: number } = {}) => new Response(data as Uint8Array<ArrayBuffer>, { headers: { 'content-type': mime, 'content-length': String(data.length), 'cache-control': `private, max-age=${o.maxAge ?? 0}`, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", ...(o.name && { 'content-disposition': `attachment; filename="${o.name}"` }) } });
