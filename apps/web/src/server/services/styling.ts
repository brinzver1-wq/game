/** Outfit suggestions. Only ever picks products that exist in a connected catalogue or in the shopper's own wardrobe. */
import 'server-only';
import { basicsFor, CATEGORY, currentSeason, misfit, OCCASIONS, SEASONS, STYLES, suggestOutfits, type Slot, type StyleItem } from '@bodyid/engine';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { id } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import type { LookItem, ProductColour } from '../db/schema.ts';
import { fitProduct, type ProductRow } from '../engine.ts';
import { notFound } from '../http.ts';
import { itemViews, startSize } from './pieces.ts';
import { canTuck, colourOf, openShop, productsFor } from './products.ts';
import { requireBody, type BodyProfile } from './profile.ts';
import type { Session } from './tryon.ts';

export const stylingInput = z.object({
  preset: z.enum(STYLES).nullish(), occasion: z.enum(OCCASIONS).nullish(), season: z.enum(SEASONS).nullish(),
  /** `store` keeps suggestions inside the shop the shopper came from (plus their own clothes). `all` uses every connected shop. */
  scope: z.enum(['store', 'all']).default('store'),
  slot: z.enum(['top', 'bottom', 'dress', 'outer', 'shoes', 'accessory']).nullish(),
  more: z.boolean().default(false),
});
const styleItem = (p: ProductRow, c: ProductColour, owned: boolean, off: number): StyleItem => ({ id: `${p.id}|${c.name}`, name: p.name, category: p.category, colour: c.hex, colourName: c.name, styles: p.styles, seasons: p.seasons, formality: p.formality, fit: p.fit, department: p.department, misfit: off, owned });

/** What can be combined with a piece: clothes someone owns, and products of one shop or of all shops. Demo shops only go with demo shops. */
async function rangeFor(userId: string, p: ProductRow, colour: string, shop: string | null, body: BodyProfile) {
  const d = await db(), me = await d.query.user.findFirst({ where: eq(t.user.id, userId), columns: { stylePrefs: true } });
  const mine = await d.select({ w: t.wardrobeItem, p: t.product }).from(t.wardrobeItem).innerJoin(t.product, eq(t.product.id, t.wardrobeItem.productId)).where(eq(t.wardrobeItem.userId, userId));
  const shops = await d.select().from(t.product).where(and(eq(t.product.active, true), isNull(t.product.ownerId), openShop(userId, t.product.retailerId), shop ? eq(t.product.retailerId, shop) : p.retailerId ? sql`${t.product.retailerId} in (select r.id from retailer r where r.demo = (select a.demo from retailer a where a.id = ${p.retailerId}))` : undefined));
  const sizes = new Map(mine.map((m) => [`${m.p.id}|${m.w.colour}`, m.w.size])), rows = new Map([...shops, ...mine.map((m) => m.p)].map((r) => [r.id, r]));
  const sold = shops.flatMap((r) => { const off = misfit(fitProduct(r), { measurements: body.measurements }, body.fitPreference); return r.colours.map((c) => styleItem(r, c, false, off)); }).filter((i) => !sizes.has(i.id));
  const pool = [...mine.map((m) => styleItem(m.p, colourOf(m.p, m.w.colour), true, 0)), ...sold].filter((i) => i.id.split('|')[0] !== p.id);
  const wears = ({ female: 'women', male: 'men', neutral: undefined } as const)[body.input.block];
  /** From a pick back to a piece in a size. */
  const wear = (item: StyleItem): LookItem => { const [productId, ...c] = item.id.split('|'); return { productId, colour: c.join('|'), size: startSize(rows.get(productId)!, body, sizes.get(item.id)), source: item.owned ? 'owned' : 'suggested' }; };
  const rowOf = (i: LookItem) => rows.get(i.productId)!;
  return { rowOf, ask: { anchor: styleItem(p, colourOf(p, colour), false, 0), pool, wears, liked: me?.stylePrefs ?? [] }, wear };
}

/** The rest of the outfit that people see right away with a new piece. Pieces for it come from the same shop and from their own wardrobe.
 *  Only where that shop has nothing in their size, another connected shop fills in.
 *  Tops that may be tucked in are, because the waistband belongs to the trousers or skirt someone came to look at. */
export async function completeLook(userId: string, p: ProductRow, main: LookItem, body: BodyProfile): Promise<LookItem[]> {
  const slots = basicsFor(p.category), look = new Map<Slot, LookItem>(), wearing: StyleItem[] = [];
  for (const shop of new Set([p.retailerId, null])) {
    const left = slots.filter((s) => !look.has(s)); if (!left.length) break;
    const { ask, wear, rowOf } = await rangeFor(userId, p, main.colour, shop, body), [found] = suggestOutfits({ ...ask, season: currentSeason(), slots: left, wearing, count: 1 });
    for (const q of found?.picks ?? []) { const i = wear(q.item); wearing.push(q.item); look.set(q.slot, CATEGORY[p.category].slot === 'bottom' && q.slot === 'top' && canTuck(rowOf(i)) ? { ...i, tucked: true } : i); }
  }
  return slots.flatMap((s) => look.get(s) ?? []);
}

export async function recommend(userId: string, s: Session, o: z.infer<typeof stylingInput>) {
  const d = await db(), body = await requireBody(userId), main = s.items.find((i) => i.source === 'selected') ?? s.items[0], p = (await productsFor(userId, [main.productId])).get(main.productId); if (!p) throw notFound('This product');
  const { ask, wear } = await rangeFor(userId, p, main.colour, o.scope === 'store' ? s.retailerId : null, body);
  const before = await d.query.outfitRecommendation.findMany({ where: eq(t.outfitRecommendation.sessionId, s.id), orderBy: [asc(t.outfitRecommendation.createdAt)], limit: 60 });
  const seen = o.more ? before.map((r) => r.picks.map((q) => `${q.productId}|${q.colour}`).sort()) : [];
  const outfits = suggestOutfits({ ...ask, preset: o.preset ?? undefined, season: o.season ?? currentSeason(), occasion: o.occasion ?? undefined, count: o.slot ? 6 : 3, seen, ...(o.slot && { slots: [o.slot] }) }).filter((x) => x.picks.length);
  const rows = outfits.map((x) => ({ id: id('rec'), userId, sessionId: s.id, preset: o.preset ?? null, occasion: o.occasion ?? null, summary: x.summary, engine: 'rules-v2', picks: x.picks.map((q) => { const { productId, colour } = wear(q.item); return { slot: q.slot, productId, colour, reason: q.reason }; }) }));
  if (rows.length) await d.insert(t.outfitRecommendation).values(rows);
  return Promise.all(outfits.map(async (x, n) => ({ id: rows[n].id, summary: x.summary, items: (await itemViews(userId, x.picks.map((q) => wear(q.item)), body)).map((v) => ({ ...v, slot: CATEGORY[v.product.category].slot, reason: x.picks.find((q) => q.item.id === `${v.productId}|${v.colour}`)?.reason ?? '' })) })));
}
export type SuggestedOutfit = Awaited<ReturnType<typeof recommend>>[number];
