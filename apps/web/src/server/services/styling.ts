/** Outfit suggestions. Only ever picks products that exist in a connected catalogue or in the shopper's own wardrobe. */
import 'server-only';
import { CATEGORY, currentSeason, OCCASIONS, SEASONS, STYLES, suggestOutfits, type StyleItem } from '@bodyid/engine';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { id } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import type { LookItem, ProductColour } from '../db/schema.ts';
import type { ProductRow } from '../engine.ts';
import { colourOf, openShop, productsFor } from './products.ts';
import { requireBody } from './profile.ts';
import { itemViews, startSize, type Session } from './tryon.ts';

export const stylingInput = z.object({
  preset: z.enum(STYLES).nullish(), occasion: z.enum(OCCASIONS).nullish(), season: z.enum(SEASONS).nullish(),
  /** `store` keeps suggestions inside the shop the shopper came from (plus their own clothes). `all` uses every connected shop. */
  scope: z.enum(['store', 'all']).default('store'),
  slot: z.enum(['top', 'bottom', 'dress', 'outer', 'shoes', 'accessory']).nullish(),
  more: z.boolean().default(false),
});
const styleItem = (p: ProductRow, c: ProductColour, owned: boolean): StyleItem => ({ id: `${p.id}|${c.name}`, name: p.name, category: p.category, colour: c.hex, colourName: c.name, styles: p.styles, seasons: p.seasons, formality: p.formality, fit: p.fit, owned });

export async function recommend(userId: string, s: Session, o: z.infer<typeof stylingInput>) {
  const d = await db(), body = await requireBody(userId), me = await d.query.user.findFirst({ where: eq(t.user.id, userId), columns: { stylePrefs: true } });
  const mine = await d.select({ w: t.wardrobeItem, p: t.product }).from(t.wardrobeItem).innerJoin(t.product, eq(t.product.id, t.wardrobeItem.productId)).where(eq(t.wardrobeItem.userId, userId));
  const shops = await d.select().from(t.product).where(and(eq(t.product.active, true), isNull(t.product.ownerId), openShop(userId, t.product.retailerId), ...(o.scope === 'store' && s.retailerId ? [eq(t.product.retailerId, s.retailerId)] : [])));
  const anchorItem = s.items.find((i) => i.source === 'selected') ?? s.items[0], anchorProduct = (await productsFor(userId, [anchorItem.productId])).get(anchorItem.productId)!;
  const anchor = styleItem(anchorProduct, colourOf(anchorProduct, anchorItem.colour), false), owned = new Set(mine.map((m) => `${m.p.id}|${m.w.colour}`)), sizes = new Map(mine.map((m) => [`${m.p.id}|${m.w.colour}`, m.w.size]));
  const pool = [...mine.map((m) => styleItem(m.p, colourOf(m.p, m.w.colour), true)), ...shops.flatMap((p) => p.colours.map((c) => styleItem(p, c, false))).filter((i) => !owned.has(i.id))].filter((i) => i.id.split('|')[0] !== anchorProduct.id);
  const before = await d.query.outfitRecommendation.findMany({ where: eq(t.outfitRecommendation.sessionId, s.id), orderBy: [asc(t.outfitRecommendation.createdAt)], limit: 60 });
  const seen = o.more ? before.map((r) => r.picks.map((p) => `${p.productId}|${p.colour}`).sort()) : [];
  const outfits = suggestOutfits({ anchor, pool, preset: o.preset ?? undefined, liked: me?.stylePrefs ?? [], season: o.season ?? currentSeason(), occasion: o.occasion ?? undefined, count: o.slot ? 6 : 3, seen, ...(o.slot && { slots: [o.slot] }) });
  const rows = outfits.filter((x) => x.picks.length).map((x) => ({ id: id('rec'), userId, sessionId: s.id, preset: o.preset ?? null, occasion: o.occasion ?? null, summary: x.summary, engine: 'rules-v1', picks: x.picks.map((p) => { const [productId, ...c] = p.item.id.split('|'); return { slot: p.slot, productId, colour: c.join('|'), reason: p.reason }; }) }));
  if (rows.length) await d.insert(t.outfitRecommendation).values(rows);
  const products = await productsFor(userId, rows.flatMap((r) => r.picks.map((p) => p.productId)));
  return Promise.all(rows.map(async (r) => {
    const items: LookItem[] = r.picks.map((p) => { const key = `${p.productId}|${p.colour}`; return { productId: p.productId, colour: p.colour, size: startSize(products.get(p.productId)!, body, sizes.get(key)), source: owned.has(key) ? 'owned' : 'suggested' }; });
    const views = await itemViews(userId, items, body); return { id: r.id, summary: r.summary, items: views.map((v) => ({ ...v, slot: CATEGORY[v.product.category].slot, reason: r.picks.find((p) => p.productId === v.productId)?.reason ?? '' })) };
  }));
}
export type SuggestedOutfit = Awaited<ReturnType<typeof recommend>>[number];
