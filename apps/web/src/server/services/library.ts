/** Things people keep: saved outfits, clothes they own, products they added by hand, connected shops. */
import 'server-only';
import { CATEGORIES, CATEGORY, DETAILS, FITS, type SizeRow } from '@bodyid/engine';
import { and, count, desc, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import { id } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import { ApiError, notFound } from '../http.ts';
import { mainColour, ownImageKey } from '../images.ts';
import { files, userKey } from '../storage.ts';
import { itemViews } from './pieces.ts';
import { colourOf, openShop, productFor, productsFor, shopperView, sizeRow, toRow, webUrl } from './products.ts';
import { bodyOf, cleanPhoto, requireBody } from './profile.ts';
import { track } from './retailers.ts';
import { sessionFor, type Session } from './tryon.ts';

// ------------------------------------------------------------------ saved outfits
/** `only` saves the chosen piece without the rest, for people who switched the outfit off. */
export const saveOutfitInput = z.object({ sessionId: z.string().max(60), only: z.boolean().optional(), name: z.string().trim().min(1).max(60), thumb: z.string().max(1_400_000).regex(/^data:image\/(png|jpeg|webp);base64,/).nullish() });
export async function saveOutfit(userId: string, v: z.infer<typeof saveOutfitInput>) {
  const d = await db(), s = await sessionFor(userId, v.sessionId), body = await requireBody(userId), outfitId = id('fit');
  const [{ n }] = await d.select({ n: count() }).from(t.savedOutfit).where(eq(t.savedOutfit.userId, userId)); if (n >= 300) throw new ApiError(409, 'too_many', 'You have 300 saved looks. Delete a few to make room.');
  let thumbKey: string | null = null;
  if (v.thumb) {
    const img = await sharp(Buffer.from(v.thumb.split(',')[1], 'base64'), { limitInputPixels: 20_000_000 }).resize(640, 960, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer().catch(() => null);
    if (img) { thumbKey = userKey(userId, 'thumb', outfitId); await files.put(thumbKey, img); }
  }
  const job = await d.query.tryOnJob.findFirst({ where: and(eq(t.tryOnJob.sessionId, s.id), eq(t.tryOnJob.status, 'completed'), eq(t.tryOnJob.kind, '3d')), orderBy: [desc(t.tryOnJob.createdAt)], columns: { id: true } });
  const [o] = await d.insert(t.savedOutfit).values({ id: outfitId, userId, sessionId: s.id, name: v.name, items: v.only ? s.items.filter((i) => i.source === 'selected') : s.items, bodyVersion: body.version, jobId: job?.id ?? null, thumbKey, returnUrl: s.returnUrl }).returning();
  if (s.retailerId) await track(s.retailerId, 'outfit_saved', { productId: s.productId, handoffId: s.handoffId });
  return outfitView(userId, o);
}
type Outfit = typeof t.savedOutfit.$inferSelect;
async function outfitView(userId: string, o: Outfit) {
  const items = await itemViews(userId, o.items, null);
  return { id: o.id, name: o.name, hasThumb: !!o.thumbKey, createdAt: o.createdAt.toISOString(), bodyVersion: o.bodyVersion, items: items.map(({ report: _r, ...i }) => i) };
}
export type SavedOutfitView = Awaited<ReturnType<typeof outfitView>>;
export async function outfits(userId: string, max = 300) {
  const rows = await (await db()).select().from(t.savedOutfit).where(eq(t.savedOutfit.userId, userId)).orderBy(desc(t.savedOutfit.createdAt)).limit(max);
  return Promise.all(rows.map((o) => outfitView(userId, o)));
}
async function outfitFor(userId: string, outfitId: string): Promise<Outfit> {
  const o = await (await db()).query.savedOutfit.findFirst({ where: and(eq(t.savedOutfit.id, outfitId), eq(t.savedOutfit.userId, userId)) }); if (!o) throw notFound('This look'); return o;
}
export async function outfitThumb(userId: string, outfitId: string) { const o = await outfitFor(userId, outfitId), data = o.thumbKey ? await files.get(o.thumbKey) : null; if (!data) throw notFound('This picture'); return data; }
export async function deleteOutfit(userId: string, outfitId: string) { const o = await outfitFor(userId, outfitId); await (await db()).delete(t.savedOutfit).where(eq(t.savedOutfit.id, o.id)); if (o.thumbKey) await files.remove(o.thumbKey); }
export async function renameOutfit(userId: string, outfitId: string, name: string) { const o = await outfitFor(userId, outfitId); await (await db()).update(t.savedOutfit).set({ name }).where(eq(t.savedOutfit.id, o.id)); }
/** Opens a saved look in the studio again, on the current body. */
export async function reopenOutfit(userId: string, outfitId: string): Promise<Session> {
  const o = await outfitFor(userId, outfitId), products = await productsFor(userId, o.items.map((i) => i.productId)), items = o.items.filter((i) => products.has(i.productId)), main = items.find((i) => i.source === 'selected') ?? items[0];
  if (!main) throw new ApiError(410, 'gone', 'The products in this look are no longer available.');
  const p = products.get(main.productId)!, [s] = await (await db()).insert(t.tryOnSession).values({ id: id('try'), userId, productId: p.id, retailerId: p.retailerId, returnUrl: o.returnUrl ?? p.url, items: items.map((i) => (i === main ? { ...i, source: 'selected' as const } : i)) }).returning();
  return s;
}

// ------------------------------------------------------------------ products typed in by the shopper
export const manualInput = z.object({
  name: z.string().trim().min(1).max(160), brand: z.string().trim().max(80).default(''), category: z.enum(CATEGORIES), url: z.union([webUrl, z.literal('')]).default(''), fit: z.enum(FITS).default('regular'),
  colourName: z.string().trim().max(60).default(''), colour: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(), sizes: z.array(sizeRow).min(1).max(20), details: z.array(z.enum(DETAILS)).max(6).default([]),
  neck: z.enum(['crew', 'v', 'scoop', 'mock', 'stand', 'collar', 'hood', 'none']).nullish(),
  /** Torso area of the picture (left, top, right, bottom as fractions), used to put the real picture on the garment. */
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]).refine(([a, b, c, d]) => a >= 0 && b >= 0 && c <= 1 && d <= 1 && c - a > 0.05 && d - b > 0.05).nullish(),
  mayUseImage: z.boolean().default(false), owned: z.boolean().default(false), ownedSize: z.string().max(20).nullish(),
});
export async function addManualProduct(userId: string, v: z.infer<typeof manualInput>, image: Uint8Array | null) {
  const d = await db(), productId = id('prd'), [{ n }] = await d.select({ n: count() }).from(t.product).where(eq(t.product.ownerId, userId)); if (n >= 200) throw new ApiError(409, 'too_many', 'You have added 200 products. Delete a few to make room.');
  if (image && !v.mayUseImage) throw new ApiError(400, 'permission_required', 'Please confirm that you may use this picture.');
  const pic = image && (await cleanPhoto(image, 1400)), hex = v.colour ?? (pic ? await mainColour(pic.data) : '#8a8d91');
  if (pic) await files.put(userKey(userId, 'product', productId), pic.data);
  const { externalId: _e, ...row } = toRow({ id: productId, name: v.name, brand: v.brand || 'My own', category: v.category, description: '', url: v.url || 'https://example.com/', images: [], colours: [{ name: v.colourName || 'As pictured', hex }], sizes: v.sizes as SizeRow[], fit: v.fit, construction: v.neck ? { neck: v.neck } : {}, look: { details: v.details }, styles: [], seasons: [], formality: 2, active: true });
  const src = `/api/app/products/${productId}/image`;
  const [p] = await d.insert(t.product).values({ id: productId, ownerId: userId, externalId: productId, ...row, url: v.url, images: pic ? [src] : [], look: { ...row.look, ...(pic && v.box ? { photo: { url: src, box: v.box } } : {}) } }).returning();
  if (v.owned) await d.insert(t.wardrobeItem).values({ id: id('own'), userId, productId, colour: p.colours[0].name, size: v.ownedSize ?? null });
  return shopperView({ ...p, retailer: null });
}
export async function ownProductImage(userId: string, productId: string): Promise<Uint8Array> {
  const p = await productFor(userId, productId), data = p.ownerId === userId ? await files.get(ownImageKey(p)) : null; if (!data) throw notFound('This picture'); return data;
}
export async function deleteManualProduct(userId: string, productId: string): Promise<void> {
  const [p] = await (await db()).delete(t.product).where(and(eq(t.product.id, productId), eq(t.product.ownerId, userId))).returning(); if (!p) throw notFound('This product'); await files.remove(ownImageKey(p));
}

// ------------------------------------------------------------------ wardrobe
export const wardrobeInput = z.object({ productId: z.string().max(60), colour: z.string().max(60).nullish(), size: z.string().max(20).nullish() });
export async function addToWardrobe(userId: string, v: z.infer<typeof wardrobeInput>) {
  const p = await productFor(userId, v.productId), colour = colourOf(p, v.colour).name, size = p.sizes.find((s) => s.label === v.size)?.label ?? null;
  const [w] = await (await db()).insert(t.wardrobeItem).values({ id: id('own'), userId, productId: p.id, colour, size }).onConflictDoUpdate({ target: [t.wardrobeItem.userId, t.wardrobeItem.productId, t.wardrobeItem.colour], set: { size } }).returning(); return { id: w.id };
}
export async function wardrobe(userId: string) {
  const rows = await (await db()).select().from(t.wardrobeItem).where(eq(t.wardrobeItem.userId, userId)).orderBy(desc(t.wardrobeItem.createdAt)), products = await productsFor(userId, rows.map((r) => r.productId));
  return rows.flatMap((r) => { const p = products.get(r.productId); return p ? [{ id: r.id, colour: r.colour, size: r.size, slot: CATEGORY[p.category].slot, product: shopperView(p) }] : []; });
}
export type WardrobeView = Awaited<ReturnType<typeof wardrobe>>[number];
export async function removeFromWardrobe(userId: string, itemId: string) { const r = await (await db()).delete(t.wardrobeItem).where(and(eq(t.wardrobeItem.id, itemId), eq(t.wardrobeItem.userId, userId))).returning({ id: t.wardrobeItem.id }); if (!r.length) throw notFound('This item'); }

// ------------------------------------------------------------------ shops
export async function stores(userId: string) {
  const d = await db(), [all, mine] = await Promise.all([d.select().from(t.retailer).where(openShop(userId, t.retailer.id)).orderBy(t.retailer.createdAt), d.select().from(t.connectedStore).where(eq(t.connectedStore.userId, userId))]), counts = new Map((await d.select({ r: t.product.retailerId, n: count() }).from(t.product).where(eq(t.product.active, true)).groupBy(t.product.retailerId)).map((x) => [x.r, x.n]));
  return all.filter((r) => (counts.get(r.id) ?? 0) > 0).map((r) => ({ id: r.id, name: r.name, tagline: r.tagline, website: r.website, demo: r.demo, accent: r.accent, products: counts.get(r.id) ?? 0, connectedAt: mine.find((m) => m.retailerId === r.id)?.createdAt.toISOString() ?? null }));
}
export type StoreView = Awaited<ReturnType<typeof stores>>[number];
/** Forgets the link with a shop: the connection and every visit that started there. Saved looks stay. */
export async function disconnectStore(userId: string, retailerId: string) {
  const d = await db(), r = await d.delete(t.connectedStore).where(and(eq(t.connectedStore.userId, userId), eq(t.connectedStore.retailerId, retailerId))).returning({ id: t.connectedStore.id }); if (!r.length) throw notFound('This connection');
  await d.update(t.tryOnSession).set({ handoffId: null }).where(and(eq(t.tryOnSession.userId, userId), eq(t.tryOnSession.retailerId, retailerId)));
}
export async function bodyVersion(userId: string) { return (await bodyOf(userId))?.version ?? null; }
