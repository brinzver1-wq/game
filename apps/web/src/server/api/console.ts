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
export async function readable(u: CurrentUser, id: string): Promise<{ r: Retailer; readOnly: boolean }> { const d = await demoStore(id); return d ? { r: d, readOnly: true } : { r: await memberRetailer(u.id, id), readOnly: false }; }
async function writable(u: CurrentUser, id: string): Promise<Retailer> { if (await demoStore(id)) throw new ApiError(403, 'demo_store', 'Demo stores cannot be changed. Create your own store to try this.'); return memberRetailer(u.id, id); }
export async function consoleStores(u: CurrentUser) {
  const demos = env.demo ? await (await db()).query.retailer.findMany({ where: eq(t.retailer.demo, true) }) : []; if (!u) throw notFound();
  return [...(await myRetailers(u.id)).map((r) => ({ ...consoleView(r), readOnly: false })), ...demos.map((r) => ({ ...consoleView(r), readOnly: true }))];
}
const guard = async (u: CurrentUser) => { const [r] = await (await db()).select({ g: t.user.isAnonymous }).from(t.user).where(eq(t.user.id, u.id)); if (r?.g) throw new ApiError(403, 'guest', 'Create an account to register a store.'); };

export const consoleApi = router<CurrentUser>('/api/console', requireUser, {
  'GET /stores': async (_r, _p, u) => json({ stores: await consoleStores(u) }),
  'POST /stores': async (req, _p, u) => { await guard(u); const v = await input(req, retailerInput), { retailer, secret } = await createRetailer(u.id, v); return json({ store: consoleView(retailer), secret }, { status: 201 }); },
  'GET /stores/:id': async (_r, p, u) => { const { r, readOnly } = await readable(u, p.id); return json({ store: { ...consoleView(r), readOnly }, analytics: await analytics(r.id), products: (await retailerProducts(r.id)).map(retailerView), visits: await visits(r.id, 20) }); },
  'PATCH /stores/:id': async (req, p, u) => { const r = await writable(u, p.id); return json({ store: consoleView(await updateRetailer(r.id, await input(req, retailerInput))) }); },
  'POST /stores/:id/secret': async (_r, p, u) => { const r = await writable(u, p.id); return json({ secret: await rotateSecret(r.id) }); },
  'POST /stores/:id/products': async (req, p, u) => { const r = await writable(u, p.id), v = await input(req, z.object({ products: z.array(productInput).min(1).max(100) })); return json(await upsertProducts(r.id, v.products)); },
  'DELETE /stores/:id/products/:pid': async (_r, p, u) => { const r = await writable(u, p.id); await deactivateProduct(r.id, p.pid); return json({ ok: true }); },
});
export type StoreDetail = { store: ReturnType<typeof consoleView> & { readOnly: boolean }; analytics: Awaited<ReturnType<typeof analytics>>; products: ReturnType<typeof retailerView>[]; visits: Awaited<ReturnType<typeof visits>> };
