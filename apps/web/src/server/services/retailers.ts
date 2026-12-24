/** Retailer accounts: keys, allowed websites, members and analytics. */
import 'server-only';
import { and, asc, count, desc, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { id, sha256, token } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import type { EventType } from '../db/schema.ts';
import { ApiError, notFound } from '../http.ts';
import { webUrl } from './products.ts';

export type Retailer = typeof t.retailer.$inferSelect;
/** `https://shop.example/some/page` -> `https://shop.example` */
export const originOf = (url: string) => new URL(url).origin;

export const retailerInput = z.object({
  name: z.string().trim().min(2).max(60), tagline: z.string().trim().max(120).default(''), website: webUrl,
  origins: z.array(webUrl).max(10).default([]), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#16181a'),
});
const newKeys = () => { const secret = `sk_${token(30)}`; return { secret, publishableKey: `pk_${token(18)}`, secretHash: sha256(secret), secretHint: `sk_…${secret.slice(-4)}` }; };

export async function createRetailer(userId: string, input: z.infer<typeof retailerInput>): Promise<{ retailer: Retailer; secret: string }> {
  const d = await db(), { secret, ...keys } = newKeys(), base = input.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'store';
  const [{ n }] = await d.select({ n: count() }).from(t.retailerMember).where(eq(t.retailerMember.userId, userId));
  if (n >= 10) throw new ApiError(409, 'too_many_stores', 'You can manage up to 10 stores.');
  const retailer = await d.transaction(async (tx) => {
    const [r] = await tx.insert(t.retailer).values({ id: id('ret'), slug: `${base}-${token(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`, name: input.name, tagline: input.tagline, website: input.website, accent: input.accent, origins: [...new Set([originOf(input.website), ...input.origins.map(originOf)])], ...keys }).returning();
    await tx.insert(t.retailerMember).values({ id: id('mem'), retailerId: r.id, userId });
    return r;
  });
  return { retailer, secret };
}
export async function myRetailers(userId: string): Promise<Retailer[]> {
  return (await (await db()).select({ r: t.retailer }).from(t.retailerMember).innerJoin(t.retailer, eq(t.retailer.id, t.retailerMember.retailerId)).where(eq(t.retailerMember.userId, userId)).orderBy(asc(t.retailer.createdAt))).map((x) => x.r);
}
/** Throws the same "not found" for stores that do not exist and stores the person may not see. */
export async function memberRetailer(userId: string, retailerId: string): Promise<Retailer> {
  const [r] = await (await db()).select({ r: t.retailer }).from(t.retailerMember).innerJoin(t.retailer, eq(t.retailer.id, t.retailerMember.retailerId)).where(and(eq(t.retailerMember.userId, userId), eq(t.retailer.id, retailerId)));
  if (!r) throw notFound('This store'); return r.r;
}
export async function updateRetailer(retailerId: string, input: z.infer<typeof retailerInput>): Promise<Retailer> {
  const [r] = await (await db()).update(t.retailer).set({ name: input.name, tagline: input.tagline, website: input.website, accent: input.accent, origins: [...new Set([originOf(input.website), ...input.origins.map(originOf)])] }).where(eq(t.retailer.id, retailerId)).returning();
  return r;
}
export async function rotateSecret(retailerId: string): Promise<string> {
  const { secret, secretHash, secretHint } = newKeys();
  await (await db()).update(t.retailer).set({ secretHash, secretHint }).where(eq(t.retailer.id, retailerId));
  return secret;
}
/** What the console shows. The secret itself is never stored, so it cannot be shown again. */
export const consoleView = (r: Retailer) => ({ id: r.id, name: r.name, tagline: r.tagline, website: r.website, origins: r.origins, publishableKey: r.publishableKey, secretHint: r.secretHint, demo: r.demo, accent: r.accent, createdAt: r.createdAt });

/** Server-to-server calls: `Authorization: Bearer sk_…` */
export async function retailerFromSecret(req: Request): Promise<Retailer> {
  const key = req.headers.get('authorization')?.match(/^Bearer (sk_[\w-]{20,})$/)?.[1];
  const [r] = key ? await (await db()).select().from(t.retailer).where(eq(t.retailer.secretHash, sha256(key))) : [];
  if (!r) throw new ApiError(401, 'invalid_key', 'Send your secret key as "Authorization: Bearer sk_…".');
  return r;
}
/** Browser calls from the shop's pages: publishable key plus an Origin the shop has registered. */
export async function retailerFromWidget(req: Request, publishableKey: string): Promise<{ retailer: Retailer; origin: string }> {
  const origin = req.headers.get('origin') ?? '';
  const [r] = await (await db()).select().from(t.retailer).where(eq(t.retailer.publishableKey, publishableKey));
  if (!r) throw new ApiError(401, 'invalid_key', 'Unknown publishable key.');
  if (!r.origins.includes(origin)) throw new ApiError(403, 'origin_not_allowed', `${origin || 'This page'} is not on the list of allowed websites for this key.`);
  return { retailer: r, origin };
}

export async function track(retailerId: string, type: EventType, o: { productId?: string | null; handoffId?: string | null } = {}): Promise<void> {
  await (await db()).insert(t.event).values({ id: id('evt'), retailerId, type, productId: o.productId ?? null, handoffId: o.handoffId ?? null });
}
export interface Analytics {
  days: number;
  totals: Record<EventType, number>;
  daily: { day: string; clicks: number; completed: number; returned: number }[];
  products: { id: string; name: string; image: string | null; opened: number; completed: number; returned: number }[];
}
export async function analytics(retailerId: string, days = 30): Promise<Analytics> {
  const d = await db(), since = new Date(); since.setUTCHours(0, 0, 0, 0); since.setUTCDate(since.getUTCDate() - days + 1);
  const mine = and(eq(t.event.retailerId, retailerId), gte(t.event.createdAt, since)), day = sql<string>`to_char(${t.event.createdAt} at time zone 'utc', 'YYYY-MM-DD')`;
  const of = (type: EventType) => sql<number>`count(*) filter (where ${t.event.type} = ${type})`.mapWith(Number);
  const [types, byDay, byProduct] = await Promise.all([
    d.select({ type: t.event.type, n: count() }).from(t.event).where(mine).groupBy(t.event.type),
    d.select({ day, clicks: of('button_click'), completed: of('tryon_completed'), returned: of('returned_to_store') }).from(t.event).where(mine).groupBy(day),
    d.select({ id: t.product.externalId, name: t.product.name, images: t.product.images, opened: of('tryon_opened'), completed: of('tryon_completed'), returned: of('returned_to_store') }).from(t.event).innerJoin(t.product, eq(t.product.id, t.event.productId)).where(mine).groupBy(t.product.id).orderBy(desc(of('tryon_opened'))).limit(10),
  ]);
  const totals = { button_view: 0, button_click: 0, tryon_opened: 0, tryon_completed: 0, outfit_saved: 0, returned_to_store: 0 } satisfies Record<EventType, number>;
  for (const r of types) totals[r.type] = r.n;
  const map = new Map(byDay.map((r) => [r.day, r]));
  const daily = Array.from({ length: days }, (_, i) => { const q = new Date(since); q.setUTCDate(q.getUTCDate() + i); const key = q.toISOString().slice(0, 10), r = map.get(key); return { day: key, clicks: r?.clicks ?? 0, completed: r?.completed ?? 0, returned: r?.returned ?? 0 }; });
  return { days, totals, daily, products: byProduct.map(({ images, ...p }) => ({ ...p, image: images[0] ?? null })) };
}

/** Try-on visits as a retailer may see them: product and progress. Never who, never which body. */
export async function visits(retailerId: string, limit = 50) {
  const rows = await (await db()).select({ h: t.handoff, product: { id: t.product.externalId, name: t.product.name } }).from(t.handoff).innerJoin(t.product, eq(t.product.id, t.handoff.productId)).where(eq(t.handoff.retailerId, retailerId)).orderBy(desc(t.handoff.createdAt)).limit(limit);
  return rows.map(({ h, product }) => ({ id: h.id, product, colour: h.colour, requestedSize: h.size, status: h.returnedAt ? 'returned' : h.completedAt ? 'completed' : h.redeemedAt ? 'opened' : h.expiresAt < new Date() ? 'expired' : 'created', createdAt: h.createdAt }));
}
