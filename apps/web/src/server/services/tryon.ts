/** Try-on sessions: which pieces are worn in which size, how they fit, and the rendering jobs behind them. */
import 'server-only';
import { CATEGORY, cutFor, fitReport, type FitReport, type GarmentInput, type ShoeSpec } from '@bodyid/engine';
import { and, desc, eq, gt, inArray, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import { id, sha256 } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import type { ItemSource, LookItem } from '../db/schema.ts';
import { fitProduct } from '../engine.ts';
import { ApiError, limit, notFound } from '../http.ts';
import { productImage } from '../images.ts';
import { providerById, providerFor, type TryOnItem } from '../providers/index.ts';
import { files, userKey } from '../storage.ts';
import type { Handoff } from './handoff.ts';
import { colourOf, productFor, productsFor, shopperView } from './products.ts';
import { consents, photo, requireBody, type BodyProfile } from './profile.ts';
import { track } from './retailers.ts';

type Products = Awaited<ReturnType<typeof productsFor>>;
type Joined = Products extends Map<string, infer V> ? V : never;
export type Session = typeof t.tryOnSession.$inferSelect;
export type Job = typeof t.tryOnJob.$inferSelect;

export const itemInput = z.object({ productId: z.string().max(60), colour: z.string().max(60).nullish(), size: z.string().max(20).nullish(), source: z.enum(['selected', 'suggested', 'owned']).default('suggested'), tucked: z.boolean().optional() });
export const itemsInput = z.array(itemInput).min(1).max(8);

export const reportFor = (p: Joined, body: BodyProfile): FitReport | null => (CATEGORY[p.category].tryOn === 'drape' ? fitReport(fitProduct(p), { measurements: body.measurements }, body.fitPreference) : null);
/** Feet are not part of the body profile. Without a usual size, EU shoes start near the average for this height; the app says that this is only a starting point. */
function shoeSize(p: Joined, body: BodyProfile): string | undefined {
  const usual = p.sizes.find((s) => s.label === body.usualSizes.shoes); if (usual) return usual.label;
  const eu = p.sizes.map((s) => Number(s.label)); if (!eu.length || !eu.every((n) => n >= 33 && n <= 52)) return undefined;
  const guess = (body.input.heightCm * (body.input.block === 'male' ? 0.152 : 0.147) + 1.5) * 1.5; return p.sizes[eu.reduce((best, n, i) => (Math.abs(n - guess) < Math.abs(eu[best] - guess) ? i : best), 0)].label;
}
/** The size we start with: what was asked for, else the best fit, else the first one in the list. */
export const startSize = (p: Joined, body: BodyProfile, wanted?: string | null): string | null => p.sizes.find((s) => s.label === wanted)?.label ?? (p.category === 'shoes' ? shoeSize(p, body) : reportFor(p, body)?.recommended) ?? p.sizes[0]?.label ?? null;

const slotOf = (p: Joined) => CATEGORY[p.category].slot;
/** One piece per place on the body. A dress takes the place of a top and a bottom. Later pieces win, the selected one always stays. */
export function settle(items: LookItem[], products: Products): LookItem[] {
  const out: LookItem[] = [], ordered = [...items].sort((a, b) => Number(b.source === 'selected') - Number(a.source === 'selected'));
  const clash = (a: string, b: string) => a === b || (a === 'dress' && (b === 'top' || b === 'bottom')) || (b === 'dress' && (a === 'top' || a === 'bottom'));
  const first = ordered[0]?.source === 'selected' ? ordered.shift()! : null;
  if (first) out.push(first);
  for (const i of ordered.reverse()) { const s = slotOf(products.get(i.productId)!); if (s === 'accessory' ? out.some((o) => o.productId === i.productId) : out.some((o) => clash(s, slotOf(products.get(o.productId)!)))) continue; out.push(i); }
  return out;
}
async function resolve(userId: string, wanted: z.infer<typeof itemsInput>, body: BodyProfile): Promise<{ items: LookItem[]; products: Products }> {
  const products = await productsFor(userId, wanted.map((i) => i.productId));
  const items = wanted.map((i): LookItem => {
    const p = products.get(i.productId); if (!p) throw notFound('One of these products');
    return { productId: p.id, colour: colourOf(p, i.colour).name, size: startSize(p, body, i.size), source: i.source as ItemSource, ...(i.tucked === undefined ? {} : { tucked: i.tucked }) };
  });
  if (items.filter((i) => i.source === 'selected').length > 1) throw new ApiError(400, 'invalid_input', 'Only one piece can be the main one.');
  return { items: settle(items, products), products };
}

async function touchStore(userId: string, retailerId: string) {
  await (await db()).insert(t.connectedStore).values({ id: id('cst'), userId, retailerId }).onConflictDoUpdate({ target: [t.connectedStore.userId, t.connectedStore.retailerId], set: { lastUsedAt: new Date() } });
}
export async function startSession(userId: string, from: { productId: string; colour?: string | null; size?: string | null } | { handoff: Handoff }): Promise<Session> {
  const body = await requireBody(userId), d = await db(), h = 'handoff' in from ? from.handoff : null, want = 'handoff' in from ? from.handoff : from;
  if (h) {
    const known = await d.query.tryOnSession.findFirst({ where: eq(t.tryOnSession.handoffId, h.id) });
    if (known) { if (known.userId !== userId) throw new ApiError(410, 'link_expired', 'This link belongs to another account. Go back to the shop and press the button again.'); return known; }
  }
  const p = h ? (await productsFor(userId, [h.productId])).get(h.productId) : await productFor(userId, want.productId);
  if (!p) throw notFound('This product');
  const { items } = await resolve(userId, [{ productId: p.id, colour: want.colour, size: want.size, source: 'selected' }], body);
  const [s] = await d.insert(t.tryOnSession).values({ id: id('try'), userId, productId: p.id, retailerId: p.retailerId, handoffId: h?.id ?? null, returnUrl: h?.returnUrl ?? p.url, items }).returning();
  if (p.retailerId) await touchStore(userId, p.retailerId);
  return s;
}
export async function sessionFor(userId: string, sessionId: string): Promise<Session> {
  const s = await (await db()).query.tryOnSession.findFirst({ where: and(eq(t.tryOnSession.id, sessionId), eq(t.tryOnSession.userId, userId)) });
  if (!s) throw notFound('This try-on'); return s;
}
export async function changeItems(userId: string, sessionId: string, wanted: z.infer<typeof itemsInput>): Promise<Session> {
  const s = await sessionFor(userId, sessionId), body = await requireBody(userId), { items } = await resolve(userId, wanted, body);
  if (!items.some((i) => i.source === 'selected' && i.productId === s.productId)) throw new ApiError(400, 'main_item_missing', 'The piece you came for stays in the outfit. Start a new try-on to change it.');
  const [n] = await (await db()).update(t.tryOnSession).set({ items }).where(eq(t.tryOnSession.id, s.id)).returning(); return n;
}

export async function itemViews(userId: string, items: LookItem[], body: BodyProfile | null) {
  const products = await productsFor(userId, items.map((i) => i.productId));
  return items.flatMap((i) => { const p = products.get(i.productId); return p ? [{ ...i, product: shopperView(p), report: body && reportFor(p, body) }] : []; });
}
export type ItemView = Awaited<ReturnType<typeof itemViews>>[number];
export async function sessionView(userId: string, s: Session) {
  const d = await db(), body = await requireBody(userId), items = await itemViews(userId, s.items, body);
  const store = s.retailerId ? await d.query.retailer.findFirst({ where: eq(t.retailer.id, s.retailerId), columns: { id: true, name: true, demo: true, accent: true } }) : null;
  return { id: s.id, productId: s.productId, items, store: store ?? null, viaShop: !!s.handoffId, createdAt: s.createdAt.toISOString() };
}
export type SessionView = Awaited<ReturnType<typeof sessionView>>;

/** What someone tried on, latest first. `before` continues an earlier list. */
export async function recentSessions(userId: string, max = 8, before?: Date) {
  const rows = await (await db()).query.tryOnSession.findMany({ where: and(eq(t.tryOnSession.userId, userId), before && lt(t.tryOnSession.updatedAt, before)), orderBy: [desc(t.tryOnSession.updatedAt)], limit: max, with: { product: true, retailer: { columns: { name: true, demo: true } } } });
  return rows.map((s) => { const main = s.items.find((i) => i.source === 'selected'), c = colourOf(s.product, main?.colour); return { id: s.id, productId: s.productId, name: s.product.name, brand: s.product.brand, category: s.product.category, slot: CATEGORY[s.product.category].slot, image: c.image ?? s.product.images[0] ?? null, hex: c.hex, colour: c.name, size: main?.size ?? null, pieces: s.items.length, store: s.retailer?.name ?? null, updatedAt: s.updatedAt.toISOString() }; });
}
export type TriedView = Awaited<ReturnType<typeof recentSessions>>[number];
export const TRIED_PAGE = 24;
/** One page of everything someone tried on. */
export async function triedOn(userId: string, before?: Date) { const list = await recentSessions(userId, TRIED_PAGE + 1, before); return { items: list.slice(0, TRIED_PAGE), more: list.length > TRIED_PAGE }; }
/** The try-on that is most useful next to this one: the same kind of piece, if possible from another shop, else the latest other one. */
export function partnerFor(s: SessionView, recent: TriedView[]): string | null {
  const p = s.items.find((i) => i.source === 'selected')!.product, points = (r: TriedView) => (r.category === p.category ? 4 : 0) + (r.slot === p.slot ? 2 : 0) + (r.store !== (s.store?.name ?? null) ? 1 : 0);
  return recent.filter((r) => r.productId !== s.productId).sort((a, b) => points(b) - points(a))[0]?.id ?? null;
}
/** Takes one try-on out of the history, together with everything that was rendered for it. Saved looks stay. */
export async function forgetSession(userId: string, sessionId: string): Promise<void> {
  const d = await db(), s = await sessionFor(userId, sessionId), jobs = await d.delete(t.tryOnJob).where(eq(t.tryOnJob.sessionId, s.id)).returning({ key: t.tryOnJob.resultKey });
  await d.delete(t.tryOnSession).where(eq(t.tryOnSession.id, s.id)); await Promise.all(jobs.map((j) => j.key && files.remove(j.key)));
}

// ------------------------------------------------------------------ rendering
/** Everything the 3D engine needs. Pieces it cannot simulate (bags, watches, ...) are left out and shown as pictures. */
export function garmentsFor(items: LookItem[], products: Products): { garments: GarmentInput[]; shoes: ShoeSpec | null } {
  const garments: GarmentInput[] = []; let shoes: ShoeSpec | null = null;
  const hasBottom = items.some((i) => slotOf(products.get(i.productId)!) === 'bottom');
  for (const i of items) {
    const p = products.get(i.productId)!, info = CATEGORY[p.category], row = p.sizes.find((s) => s.label === i.size) ?? p.sizes[0];
    if (info.tryOn === 'shoes') shoes = p.construction.shoe ?? { style: 'sneaker' };
    if (info.tryOn === 'drape') garments.push({ id: p.id, cut: cutFor(fitProduct(p), row).cut, fabric: p.fabric, layer: info.layer, ...(i.tucked && hasBottom && info.slot === 'top' ? { tucked: true } : {}) });
  }
  return { garments: garments.sort((a, b) => a.layer - b.layer), shoes };
}

const RENDER_VERSION = 1; // raise when the engine changes in a way that makes old results wrong
/** `again` asks for a new picture although there is one already. AI pictures differ each time, the 3D result does not. */
export async function startRender(userId: string, s: Session, kind: '3d' | 'photo', again = false): Promise<Job> {
  limit(`render:${userId}`, 40, 60);
  const d = await db(), body = await requireBody(userId), products = await productsFor(userId, s.items.map((i) => i.productId)), provider = providerFor(kind);
  const items: TryOnItem[] = s.items.map((i) => { const p = products.get(i.productId); if (!p) throw notFound('One of these products'); return { product: p, colour: colourOf(p, i.colour), size: i.size, tucked: !!i.tucked }; });
  const { garments, shoes } = garmentsFor(s.items, products), main = items.find((i) => i.product.id === s.productId) ?? items[0];
  if (kind === '3d' && !garments.length && !shoes) throw new ApiError(422, 'not_wearable', `${CATEGORY[main.product.category].label} cannot be shown on the 3D body yet.`);
  let me: Awaited<ReturnType<typeof photo>> = null;
  if (kind === 'photo') {
    if (CATEGORY[main.product.category].tryOn !== 'drape') throw new ApiError(422, 'not_wearable', 'Photo try-on works for tops, bottoms, dresses and jackets.');
    if (provider.external && !(await consents(userId))['external-photo'].granted) throw new ApiError(400, 'consent_required', `We need your permission to send your photo to ${provider.label}.`);
    me = await photo(userId, 'tryon'); if (!me) throw new ApiError(400, 'photo_missing', 'Add a photo of yourself first.');
  }
  const cacheKey = sha256(JSON.stringify(kind === '3d' ? [RENDER_VERSION, provider.id, body.shape, garments, shoes] : [RENDER_VERSION, provider.id, sha256(me!.data), main.product.id, main.colour.name, main.product.updatedAt]));
  const known = await d.query.tryOnJob.findFirst({ where: and(eq(t.tryOnJob.userId, userId), eq(t.tryOnJob.cacheKey, cacheKey), inArray(t.tryOnJob.status, ['queued', 'processing', 'completed']), gt(t.tryOnJob.createdAt, new Date(Date.now() - 80 * 86_400_000))), orderBy: [desc(t.tryOnJob.createdAt)] });
  if (known && !(again && kind === 'photo' && known.status === 'completed') && (known.status === 'completed' || known.updatedAt.getTime() > Date.now() - 120_000)) { if (known.status === 'completed') await markCompleted(s); return known; }
  // Someone flicking through sizes should not have to wait for sizes they already skipped.
  for (const old of await d.query.tryOnJob.findMany({ where: and(eq(t.tryOnJob.sessionId, s.id), eq(t.tryOnJob.kind, kind), eq(t.tryOnJob.status, 'queued')) })) if (old.externalId && providerById(old.provider)?.cancelJob?.(old.externalId)) await d.delete(t.tryOnJob).where(eq(t.tryOnJob.id, old.id));
  const picture = me ? await productImage(userId, main.product, main.colour) : undefined;
  if (kind === 'photo' && !picture && !provider.demo) throw new ApiError(422, 'no_product_picture', 'There is no usable picture of this product, and the photo service needs one. The 3D body works without it.');
  const { jobId } = await provider.generateTryOn({ body: { shape: body.shape, version: body.version }, items: kind === 'photo' ? [main] : items, garments, shoes, ...(me && { photo: me, productImage: picture }) }).catch((e) => { console.error('[try-on]', provider.id, e instanceof Error ? e.message : e); throw new ApiError(502, 'provider_failed', 'The try-on service did not accept this request. Please try again.'); });
  const [j] = await d.insert(t.tryOnJob).values({ id: id('job'), userId, sessionId: s.id, provider: provider.id, kind, demo: provider.demo, cacheKey, items: s.items, externalId: jobId }).returning(); return j;
}
async function markCompleted(s: { handoffId: string | null; retailerId: string | null; productId: string }) {
  if (!s.handoffId || !s.retailerId) return;
  const first = await (await db()).update(t.handoff).set({ completedAt: new Date() }).where(and(eq(t.handoff.id, s.handoffId), isNull(t.handoff.completedAt))).returning({ id: t.handoff.id });
  if (first.length) await track(s.retailerId, 'tryon_completed', { productId: s.productId, handoffId: s.handoffId });
}

const polling = new Map<string, Promise<Job>>();
const MAX_MS = 180_000;
/** Reads a job and, when it is still running, asks its provider. Simultaneous reads share one question. */
export async function jobFor(userId: string, jobId: string): Promise<Job> {
  const d = await db(), j = await d.query.tryOnJob.findFirst({ where: and(eq(t.tryOnJob.id, jobId), eq(t.tryOnJob.userId, userId)) });
  if (!j) throw notFound('This try-on job');
  if (j.status === 'completed' || j.status === 'failed') return j;
  let p = polling.get(j.id); if (!p) { p = poll(j).finally(() => polling.delete(j.id)); polling.set(j.id, p); }
  return p;
}
async function poll(j: Job): Promise<Job> {
  const d = await db(), set = async (v: Partial<typeof t.tryOnJob.$inferInsert>) => (await d.update(t.tryOnJob).set({ ...v, updatedAt: new Date() }).where(eq(t.tryOnJob.id, j.id)).returning())[0] ?? j;
  const provider = providerById(j.provider);
  if (!provider || !j.externalId) return set({ status: 'failed', error: 'This try-on service is no longer available.' });
  const s = await provider.getJobStatus(j.externalId).catch((e) => { console.error('[try-on]', j.provider, e instanceof Error ? e.message : e); return null; });
  if (!s) return Date.now() - j.createdAt.getTime() > MAX_MS ? set({ status: 'failed', error: 'The try-on service did not answer. Please try again.' }) : j;
  if (s.status === 'failed') return set({ status: 'failed', error: s.error ?? 'This try-on could not be created.' });
  if (s.status === 'completed' && s.result) {
    const key = userKey(j.userId, 'result', j.id); await files.put(key, s.result.data);
    const done = await set({ status: 'completed', progress: 1, resultKey: key, resultMime: s.result.mime, ms: s.ms ?? Date.now() - j.createdAt.getTime() });
    if (done.resultKey !== key) { await files.remove(key); throw notFound('This try-on job'); } // the body or photo was deleted while this was being made
    const session = j.sessionId && (await d.query.tryOnSession.findFirst({ where: eq(t.tryOnSession.id, j.sessionId) })); if (session) await markCompleted(session);
    return done;
  }
  if (Date.now() - j.createdAt.getTime() > MAX_MS) return set({ status: 'failed', error: 'This took too long. Please try again.' });
  return set({ status: s.status, progress: s.progress ?? j.progress });
}
export async function jobResult(userId: string, jobId: string): Promise<{ data: Uint8Array; mime: string }> {
  const j = await (await db()).query.tryOnJob.findFirst({ where: and(eq(t.tryOnJob.id, jobId), eq(t.tryOnJob.userId, userId), eq(t.tryOnJob.status, 'completed')) }), data = j?.resultKey ? await files.get(j.resultKey) : null;
  if (!j || !data) throw notFound('This result'); return { data, mime: j.resultMime ?? 'application/octet-stream' };
}
export const jobView = (j: Job) => ({ id: j.id, kind: j.kind, status: j.status, progress: j.progress, demo: j.demo, provider: j.provider, providerLabel: providerById(j.provider)?.label ?? j.provider, error: j.error, ms: j.ms });
export type JobView = ReturnType<typeof jobView>;
