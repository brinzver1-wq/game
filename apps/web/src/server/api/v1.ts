/** Public API for retailers. Browser calls use the publishable key, server calls the secret key. */
import 'server-only';
import { z } from 'zod';
import { env } from '../env.ts';
import { ApiError, input, json, limit, route } from '../http.ts';
import { claimReturn, createHandoff, widgetSession } from '../services/handoff.ts';
import { deactivateProduct, productInput, retailerProduct, retailerProducts, retailerView, upsertProducts } from '../services/products.ts';
import { analytics, retailerFromSecret, retailerFromWidget, track, visits, type Retailer } from '../services/retailers.ts';
import { router } from './router.ts';

const cors = (origin: string | null) => ({ 'access-control-allow-origin': origin ?? '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '7200', vary: 'Origin' });
/** Preflight says nothing about permission; the POST itself checks key and origin. No cookies are ever involved. */
export const widgetOptions = async (req: Request) => new Response(null, { status: 204, headers: cors(req.headers.get('origin')) });
const withCors = (fn: (req: Request) => Promise<Response>) => { const run = route((r) => fn(r)); return async (req: Request) => { const r = await run(req, undefined); for (const [k, v] of Object.entries(cors(req.headers.get('origin')))) r.headers.set(k, v); r.headers.set('cache-control', 'no-store'); return r; }; };
const key = z.object({ key: z.string().max(100) });

export const widgetSessions = withCors(async (req) => {
  const { key: k, ...v } = await input(req, widgetSession), { retailer } = await retailerFromWidget(req, k); limit(`widget:${retailer.id}`, 600, 60);
  const h = await createHandoff(retailer, v); return json({ url: h.url, expiresAt: h.expiresAt }, { status: 201 });
});
export const widgetEvents = withCors(async (req) => {
  const v = await input(req, key.extend({ type: z.enum(['button_view', 'button_click']), productId: z.string().max(120) })), { retailer } = await retailerFromWidget(req, v.key); limit(`event:${retailer.id}`, 3000, 60);
  const p = await retailerProduct(retailer.id, v.productId).catch(() => null); if (p) await track(retailer.id, v.type, { productId: p.id }); return json({ ok: true }, { status: 202 });
});
export const widgetReturns = withCors(async (req) => { const v = await input(req, key.extend({ token: z.string().min(16).max(80) })), { retailer } = await retailerFromWidget(req, v.key); return json(await claimReturn(retailer, v.token)); });

const authed = async (req: Request): Promise<Retailer> => { const r = await retailerFromSecret(req); limit(`api:${r.id}`, 300, 60); return r; };
export const retailerApi = router<Retailer>('/api/v1', authed, {
  'GET /store': async (_q, _p, r) => json({ id: r.id, name: r.name, website: r.website, allowedOrigins: r.origins, publishableKey: r.publishableKey, demo: r.demo, app: env.appUrl }),
  'GET /products': async (_q, _p, r) => json({ products: (await retailerProducts(r.id)).map(retailerView) }),
  'POST /products': async (req, _p, r) => { const v = await input(req, z.object({ products: z.array(productInput).min(1).max(100) })); return json(await upsertProducts(r.id, v.products)); },
  'GET /products/:id': async (_q, p, r) => json(retailerView(await retailerProduct(r.id, p.id))),
  'PUT /products/:id': async (req, p, r) => { const v = await input(req, productInput); if (v.id !== p.id) throw new ApiError(400, 'id_mismatch', 'The id in the address and in the body must be the same.'); const c = await upsertProducts(r.id, [v]); return json(retailerView(await retailerProduct(r.id, p.id)), { status: c.created ? 201 : 200 }); },
  'DELETE /products/:id': async (_q, p, r) => { await deactivateProduct(r.id, p.id); return json({ ok: true }); },
  'GET /tryons': async (_q, _p, r) => json({ tryons: await visits(r.id, 200) }),
  'GET /analytics': async (req, _p, r) => json(await analytics(r.id, z.coerce.number().int().min(1).max(365).default(30).parse(new URL(req.url).searchParams.get('days') ?? undefined))),
});
