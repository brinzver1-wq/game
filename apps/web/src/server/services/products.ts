/** The catalogue: products sent by retailers and products a shopper typed in. Both use the same shape. */
import 'server-only';
import { CATEGORIES, CATEGORY, DEPARTMENTS, DETAILS, FABRICS, FITS, GARMENT_KEYS, MEASURES, SEASONS, STYLES, type FabricName, type GarmentKey, type GarmentLook } from '@bodyid/engine';
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { id } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import type { ProductColour } from '../db/schema.ts';
import type { ProductRow } from '../engine.ts';
import { env } from '../env.ts';
import { ApiError, notFound } from '../http.ts';

/** Someone's own computer: a shop developer tries the button there. In development also the network at home, for a phone. */
const isLocal = (u: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || (!env.production && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(u.hostname));
/** Web addresses only. Plain http is accepted for local addresses and nothing else. */
export const webUrl = z.string().max(2000).refine((v) => { try { const u = new URL(v); return !u.username && !u.password && (u.protocol === 'https:' || (u.protocol === 'http:' && isLocal(u))); } catch { return false; } }, 'must be a full https:// address');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must look like #1a2b3c').transform((v) => v.toLowerCase());

/** Plausible flat measurements in cm. Outside these, the number is almost certainly a typo or in the wrong unit. */
const RANGE: Record<GarmentKey, [number, number]> = { chest: [25, 110], length: [18, 175], shoulder: [18, 95], sleeve: [2, 95], waist: [20, 105], hip: [25, 115], hem: [7, 160], rise: [12, 52], inseam: [2, 112], thigh: [14, 65], knee: [9, 60], bicep: [8, 50], cuff: [4, 35] };
const garment = z.strictObject(Object.fromEntries(GARMENT_KEYS.map((k) => [k, z.number().min(RANGE[k][0]).max(RANGE[k][1]).optional()])) as Record<GarmentKey, z.ZodOptional<z.ZodNumber>>);
const range = z.tuple([z.number().min(15).max(220), z.number().min(15).max(220)]).refine(([a, b]) => a <= b, 'the first number must be the smaller one');
const bodyRange = z.strictObject(Object.fromEntries(MEASURES.map((k) => [k, range.optional()])) as Record<(typeof MEASURES)[number], z.ZodOptional<typeof range>>);
export const sizeRow = z.object({ label: z.string().trim().min(1).max(20), garment: garment.optional(), body: bodyRange.optional() });

const FABRIC_NAMES = Object.keys(FABRICS) as [FabricName, ...FabricName[]];
const construction = z.strictObject({
  neck: z.enum(['crew', 'v', 'scoop', 'mock', 'stand', 'collar', 'hood', 'none']).optional(), open: z.boolean().optional(), ribHem: z.number().min(0).max(12).optional(), ribCuff: z.number().min(0).max(12).optional(),
  elastic: z.boolean().optional(), neckWidth: z.number().min(10).max(30).optional(), neckDepth: z.number().min(2).max(30).optional(), waistband: z.number().min(1).max(12).optional(), tuckable: z.boolean().optional(),
  shoe: z.strictObject({ style: z.enum(['sneaker', 'runner', 'boot', 'loafer']), sole: z.number().min(0.5).max(8).optional(), shaft: z.number().min(0).max(45).optional() }).optional(),
});
const look = z.strictObject({
  colour2: hex.optional(), trim: hex.optional(), thread: hex.optional(), pattern: z.enum(['solid', 'stripe', 'pinstripe', 'check', 'melange']).optional(),
  surface: z.enum([...FABRIC_NAMES, 'corduroy', 'ribbed']).optional(), details: z.array(z.enum(DETAILS)).max(8).optional(),
  print: z.strictObject({ text: z.string().max(40), colour: hex, size: z.number().min(1).max(30), place: z.enum(['chest', 'centre', 'back']) }).optional(),
});
const colour = z.object({
  name: z.string().trim().min(1).max(60), hex, image: webUrl.optional(), look: look.optional(),
  shoe: z.strictObject({ upper: hex, sole: hex.optional(), laces: hex.optional(), leather: z.boolean().optional() }).optional(),
});
const unique = <T>(key: (v: T) => string, what: string) => [(list: T[]) => new Set(list.map(key)).size === list.length, `${what} must be unique`] as const;

export const productInput = z.object({
  id: z.string().trim().min(1).max(120).regex(/^[\w.:\-]+$/, 'may contain letters, numbers and . : _ -'),
  name: z.string().trim().min(1).max(160),
  brand: z.string().trim().min(1).max(80),
  category: z.enum(CATEGORIES),
  description: z.string().max(4000).default(''),
  url: webUrl,
  price: z.object({ amount: z.number().min(0).max(1_000_000), currency: z.string().regex(/^[A-Z]{3}$/) }).optional(),
  images: z.array(webUrl).max(12).default([]),
  model3d: webUrl.optional(),
  colours: z.array(colour).min(1).max(40).refine(...unique<{ name: string }>((c) => c.name.toLowerCase(), 'colour names')),
  sizes: z.array(sizeRow).min(1).max(40).refine(...unique<{ label: string }>((s) => s.label.toLowerCase(), 'size labels')),
  fit: z.enum(FITS).default('regular'),
  department: z.enum(DEPARTMENTS).optional(),
  fabric: z.enum(FABRIC_NAMES).optional(),
  stretchPct: z.number().min(0).max(40).optional(),
  construction: construction.default({}),
  look: look.default({}),
  styles: z.array(z.enum(STYLES)).max(9).default([]),
  seasons: z.array(z.enum(SEASONS)).max(4).default([]),
  formality: z.number().min(1).max(5).default(2),
  active: z.boolean().default(true),
});
export type ProductInput = z.infer<typeof productInput>;

/** Fabric used when a shop does not say. Listed in the fit notes as an assumption. */
const FABRIC_FOR: Record<(typeof CATEGORIES)[number], FabricName> = {
  't-shirt': 'jersey', shirt: 'poplin', sweater: 'knit', hoodie: 'fleece', jacket: 'nylon', coat: 'wool', trousers: 'twill', jeans: 'denim', shorts: 'twill', skirt: 'twill', dress: 'jersey',
  shoes: 'leather', bag: 'leather', watch: 'leather', glasses: 'leather', hat: 'twill', accessory: 'twill',
};
const STRETCH: Partial<Record<FabricName, number>> = { jersey: 12, heavyJersey: 8, rib: 25, fleece: 8, knit: 18, denim: 2, nylon: 1, satin: 1, poplin: 1 };

export const toRow = (p: ProductInput) => {
  const fabric = p.fabric ?? FABRIC_FOR[p.category];
  return {
    externalId: p.id, name: p.name, brand: p.brand, category: p.category, description: p.description, url: p.url, priceCents: p.price ? Math.round(p.price.amount * 100) : null, currency: p.price?.currency ?? 'EUR', model3d: p.model3d ?? null,
    images: p.images, colours: p.colours as ProductColour[], sizes: p.sizes, fit: p.fit, department: p.department ?? null, fabric, stretchPct: p.stretchPct ?? STRETCH[fabric] ?? 2, construction: p.construction, look: p.look, styles: p.styles, seasons: p.seasons, formality: p.formality, active: p.active,
  };
};

export async function upsertProducts(retailerId: string, items: ProductInput[]): Promise<{ created: number; updated: number }> {
  const d = await db(), ids = items.map((i) => i.id);
  if (new Set(ids).size !== ids.length) throw new ApiError(400, 'duplicate_ids', 'The same product id appears more than once.');
  const known = new Set((await d.select({ e: t.product.externalId }).from(t.product).where(and(eq(t.product.retailerId, retailerId), inArray(t.product.externalId, ids)))).map((r) => r.e));
  await d.transaction(async (tx) => { for (const i of items) { const row = toRow(i); await tx.insert(t.product).values({ id: id('prd'), retailerId, ...row }).onConflictDoUpdate({ target: [t.product.retailerId, t.product.externalId], set: { ...row, updatedAt: new Date() } }); } });
  return { created: items.length - known.size, updated: known.size };
}
export async function retailerProducts(retailerId: string): Promise<ProductRow[]> {
  return (await db()).select().from(t.product).where(eq(t.product.retailerId, retailerId)).orderBy(desc(t.product.updatedAt)).limit(1000);
}
export async function retailerProduct(retailerId: string, externalId: string): Promise<ProductRow> {
  const [p] = await (await db()).select().from(t.product).where(and(eq(t.product.retailerId, retailerId), eq(t.product.externalId, externalId)));
  if (!p) throw notFound('This product'); return p;
}
export async function deactivateProduct(retailerId: string, externalId: string): Promise<void> {
  const r = await (await db()).update(t.product).set({ active: false }).where(and(eq(t.product.retailerId, retailerId), eq(t.product.externalId, externalId))).returning({ id: t.product.id });
  if (!r.length) throw notFound('This product');
}

/** What a retailer gets back about its own products. */
export const retailerView = (p: ProductRow) => ({
  id: p.externalId, name: p.name, brand: p.brand, category: p.category, description: p.description, url: p.url, price: p.priceCents === null ? null : { amount: p.priceCents / 100, currency: p.currency }, images: p.images, model3d: p.model3d, colours: p.colours, sizes: p.sizes,
  fit: p.fit, department: p.department, fabric: p.fabric, stretchPct: p.stretchPct, construction: p.construction, look: p.look, styles: p.styles, seasons: p.seasons, formality: p.formality, active: p.active, updatedAt: p.updatedAt,
});

type Joined = ProductRow & { retailer: { id: string; name: string; slug: string; demo: boolean; accent: string } | null };
/** Shoppers see active retailer products and their own manual ones, nobody else's. */
const visibleTo = (userId: string): SQL => or(and(isNull(t.product.ownerId), eq(t.product.active, true)), eq(t.product.ownerId, userId))!;
/** Shops whose range someone may browse: checked by the operator, already used through their button, or run by that person. */
export const openShop = (userId: string, shopId: typeof t.product.retailerId | typeof t.retailer.id): SQL =>
  // Plain names on purpose: inside relational queries Drizzle would point its column objects at the outer table.
  sql`${shopId} in (select r.id from retailer r where r.listed union select c.retailer_id from connected_store c where c.user_id = ${userId} union select m.retailer_id from retailer_member m where m.user_id = ${userId})`;
/** Whether someone without an account would find anything to try on. */
export const hasOpenProducts = async (): Promise<boolean> => (await (await db()).select({ id: t.product.id }).from(t.product).innerJoin(t.retailer, eq(t.product.retailerId, t.retailer.id)).where(and(eq(t.retailer.listed, true), eq(t.product.active, true))).limit(1)).length > 0;
const withRetailer = { retailer: { columns: { id: true, name: true, slug: true, demo: true, accent: true } } } as const;

export async function productsFor(userId: string, ids: string[]): Promise<Map<string, Joined>> {
  if (!ids.length) return new Map();
  // Items already in someone's look stay available to them after a shop takes the product offline.
  const rows = await (await db()).query.product.findMany({ where: and(inArray(t.product.id, ids), or(isNull(t.product.ownerId), eq(t.product.ownerId, userId))), with: withRetailer });
  return new Map(rows.map((r) => [r.id, r]));
}
export async function productFor(userId: string, productId: string): Promise<Joined> {
  const p = await (await db()).query.product.findFirst({ where: and(eq(t.product.id, productId), visibleTo(userId)), with: withRetailer });
  if (!p) throw notFound('This product'); return p;
}
export async function browse(userId: string, o: { retailerId?: string; mine?: boolean; q?: string; limit?: number } = {}): Promise<Joined[]> {
  const where = [visibleTo(userId), or(eq(t.product.ownerId, userId), openShop(userId, t.product.retailerId))!];
  if (o.retailerId) where.push(eq(t.product.retailerId, o.retailerId));
  if (o.mine) where.push(eq(t.product.ownerId, userId));
  if (o.q) { const like = `%${o.q.replace(/[%_\\]/g, '\\$&')}%`; where.push(sql`(${t.product.name} ilike ${like} or ${t.product.brand} ilike ${like})`); }
  return (await db()).query.product.findMany({ where: and(...where), with: withRetailer, orderBy: [desc(t.product.createdAt), t.product.name], limit: o.limit ?? 120 });
}

export const colourOf = (p: ProductRow, name: string | null | undefined): ProductColour => p.colours.find((c) => c.name.toLowerCase() === name?.toLowerCase()) ?? p.colours[0];
/** Usual details per category, drawn only when neither the shop nor a product picture tells us better. */
const USUAL_DETAILS: Partial<Record<ProductRow['category'], GarmentLook['details']>> = { jeans: ['jeans'], shirt: ['placket', 'buttons'], trousers: ['slant-pockets', 'back-welts'], shorts: ['slant-pockets'], hoodie: ['kangaroo', 'drawstring'], jacket: ['zip', 'welt-pockets'], coat: ['buttons', 'flap-pockets'] };
export const lookOf = (p: ProductRow, c: ProductColour): GarmentLook => { const l = { ...p.look, ...c.look, colour: c.hex }; return l.details?.length || l.photo ? l : { ...l, details: USUAL_DETAILS[p.category] ?? [] }; };

/** A top that is thin and long enough to be tucked in. */
export const canTuck = (p: ProductRow) => p.construction.tuckable ?? p.category === 'shirt';
/** What the app needs to show and paint a product. Shared by every screen. */
export const shopperView = (p: Joined) => ({
  id: p.id, name: p.name, brand: p.brand, category: p.category, categoryLabel: CATEGORY[p.category].label, slot: CATEGORY[p.category].slot, wearable: CATEGORY[p.category].tryOn !== 'none',
  description: p.description, url: p.url, price: p.priceCents === null ? null : { amount: p.priceCents / 100, currency: p.currency }, image: p.images[0] ?? null,
  colours: p.colours.map((c) => ({ name: c.name, hex: c.hex, image: c.image ?? null, look: lookOf(p, c), shoe: c.shoe ?? null })),
  sizes: p.sizes.map((s) => s.label), fit: p.fit, fabric: p.fabric, tuckable: canTuck(p), styles: p.styles, seasons: p.seasons,
  store: p.retailer ? { id: p.retailer.id, name: p.retailer.name, demo: p.retailer.demo, accent: p.retailer.accent } : null, manual: !p.retailerId,
});
export type ShopperProduct = ReturnType<typeof shopperView>;
