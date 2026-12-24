/** API of the retailer console. Access is by store membership; the demo stores can be read by everyone, changed by nobody. */
import 'server-only';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db, t } from '../db/client.ts';
import { env } from '../env.ts';
import { ApiError, input, json, notFound, requireUser, type CurrentUser } from '../http.ts';
import { deactivateProduct, productInput, retailerProducts, retailerView, upsertProducts } from '../services/products.ts';
import { analytics, consoleView, createRetailer, memberRetailer, myRetailers, retailerInput, rotateSecret, updateRetailer, visits, type Retailer } from '../services/retailers.ts';
import { router } from './router.ts';

const demoStore = async (id: string): Promise<Retailer | undefined> => { const r = env.demo ? await (await db()).query.retailer.findFirst({ where: eq(t.retailer.id, id) }) : undefined; return r?.demo ? r : undefined; };
export async function readable(u: CurrentUser | null, id: string): Promise<{ r: Retailer; readOnly: boolean }> { const d = await demoStore(id); if (d) return { r: d, readOnly: true }; if (!u) throw notFound('This store'); return { r: await memberRetailer(u.id, id), readOnly: false }; }
async function writable(u: CurrentUser, id: string): Promise<Retailer> { if (await demoStore(id)) throw new ApiError(403, 'demo_store', 'Demo stores cannot be changed. Create your own store to try this.'); return memberRetailer(u.id, id); }
export async function consoleStores(u: CurrentUser | null) {
  const demos = env.demo ? await (await db()).query.retailer.findMany({ where: eq(t.retailer.demo, true) }) : [];
  return [...(u ? await myRetailers(u.id) : []).map((r) => ({ ...consoleView(r), readOnly: false })), ...demos.map((r) => ({ ...consoleView(r), readOnly: true }))];
}
const guard = (u: CurrentUser) => { if (u.guest) throw new ApiError(403, 'guest', 'Create an account to register a store.'); };

export const PERIODS = [7, 30, 90] as const;
export async function storeDetail(u: CurrentUser | null, id: string, days: number = 30): Promise<StoreDetail> {
  const { r, readOnly } = await readable(u, id), n = (PERIODS as readonly number[]).includes(days) ? days : 30, [numbers, products, recent] = await Promise.all([analytics(r.id, n), retailerProducts(r.id), visits(r.id, 20)]);
  return { store: { ...consoleView(r), listed: r.listed, readOnly }, analytics: numbers, products: products.map(retailerView), visits: recent };
}

export const consoleApi = router<CurrentUser>('/api/console', requireUser, {
  'GET /stores': async (_r, _p, u) => json({ stores: await consoleStores(u) }),
  'POST /stores': async (req, _p, u) => { guard(u); const v = await input(req, retailerInput), { retailer, secret } = await createRetailer(u.id, v); return json({ store: consoleView(retailer), secret }, { status: 201 }); },
  'GET /stores/:id': async (req, p, u) => json(await storeDetail(u, p.id, Number(new URL(req.url).searchParams.get('days')))),
  'PATCH /stores/:id': async (req, p, u) => { const r = await writable(u, p.id); return json({ store: consoleView(await updateRetailer(r.id, await input(req, retailerInput))) }); },
  'POST /stores/:id/secret': async (_r, p, u) => { const r = await writable(u, p.id); return json({ secret: await rotateSecret(r.id) }); },
  'POST /stores/:id/products': async (req, p, u) => { const r = await writable(u, p.id), v = await input(req, z.object({ products: z.array(productInput).min(1).max(100) })); return json(await upsertProducts(r.id, v.products)); },
  'DELETE /stores/:id/products/:pid': async (_r, p, u) => { const r = await writable(u, p.id); await deactivateProduct(r.id, p.pid); return json({ ok: true }); },
});
export type StoreDetail = { store: ReturnType<typeof consoleView> & { readOnly: boolean; listed: boolean }; analytics: Awaited<ReturnType<typeof analytics>>; products: ReturnType<typeof retailerView>[]; visits: Awaited<ReturnType<typeof visits>> };
