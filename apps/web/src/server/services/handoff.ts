/**
 * Moves a product from a shop into the app without putting anything personal in the address.
 *
 * shop page --(publishable key, product id)--> link with a random token --> app redeems it once --> try-on session
 * app --(shopper presses "back to shop")--> product page with a second random token --> shop learns chosen size + colour
 */
import 'server-only';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { id, sha256, token } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import { env } from '../env.ts';
import { ApiError } from '../http.ts';
import { colourOf, retailerProduct, webUrl } from './products.ts';
import { originOf, track, type Retailer } from './retailers.ts';

const LINK_MINUTES = 15, RETURN_MINUTES = 10;
/** How long someone can take to sign up and build a body before the product is forgotten. */
export const PENDING_HOURS = 24;
export const PENDING_COOKIE = 'bodyid_pending';

export const widgetSession = z.object({ key: z.string().max(100), productId: z.string().min(1).max(120), colour: z.string().max(60).nullish(), size: z.string().max(20).nullish(), returnUrl: webUrl });

export async function createHandoff(retailer: Retailer, input: Omit<z.infer<typeof widgetSession>, 'key'>) {
  if (!retailer.origins.includes(originOf(input.returnUrl))) throw new ApiError(400, 'return_url_not_allowed', 'returnUrl must be on one of your registered websites.');
  const product = await retailerProduct(retailer.id, input.productId);
  if (!product.active) throw new ApiError(404, 'not_found', 'This product is not available for try-on.');
  const secret = token(24), row = {
    id: id('hof'), tokenHash: sha256(secret), retailerId: retailer.id, productId: product.id, colour: input.colour ? colourOf(product, input.colour).name : null,
    size: product.sizes.find((s) => s.label === input.size)?.label ?? null, returnUrl: input.returnUrl, expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
  };
  await (await db()).insert(t.handoff).values(row);
  return { id: row.id, url: `${env.appUrl}/t/${secret}`, expiresAt: row.expiresAt.toISOString() };
}

export type Handoff = typeof t.handoff.$inferSelect;
/** Looks at a link without using it up, so link previews cannot burn it. */
export async function peek(secret: string) {
  const h = await (await db()).query.handoff.findFirst({ where: eq(t.handoff.tokenHash, sha256(secret)) });
  return !h || h.redeemedAt || h.expiresAt < new Date() ? null : handoffView(h);
}
export async function handoffView(h: Handoff) {
  const d = await db(), [product] = await d.select({ name: t.product.name, images: t.product.images, colours: t.product.colours }).from(t.product).where(eq(t.product.id, h.productId)), [store] = await d.select({ name: t.retailer.name, demo: t.retailer.demo }).from(t.retailer).where(eq(t.retailer.id, h.retailerId));
  return { product: { name: product.name, image: product.colours.find((c) => c.name === h.colour)?.image ?? product.images[0] ?? null }, store };
}
/** Uses the link. A second attempt fails, even when both arrive at the same moment. */
export async function redeem(secret: string): Promise<Handoff> {
  const now = new Date();
  const [h] = await (await db()).update(t.handoff).set({ redeemedAt: now }).where(and(eq(t.handoff.tokenHash, sha256(secret)), isNull(t.handoff.redeemedAt), gt(t.handoff.expiresAt, now))).returning();
  if (!h) throw new ApiError(410, 'link_expired', 'This link was already used or has expired. Go back to the shop and press the button again.');
  await track(h.retailerId, 'tryon_opened', { productId: h.productId, handoffId: h.id });
  return h;
}
export async function pendingHandoff(handoffId: string | undefined): Promise<Handoff | null> {
  if (!handoffId) return null;
  const h = await (await db()).query.handoff.findFirst({ where: eq(t.handoff.id, handoffId) });
  return h?.redeemedAt && h.redeemedAt.getTime() > Date.now() - PENDING_HOURS * 3_600_000 ? h : null;
}

/** Builds the link back to the product page. Only the chosen size and colour travel, and only via a one-time token. */
export async function returnLink(handoffId: string, choice: { size: string | null; colour: string | null }): Promise<string> {
  const d = await db(), secret = token(18), now = new Date();
  const [h] = await d.update(t.handoff).set({ returnHash: sha256(secret), returnSize: choice.size, returnColour: choice.colour, returnExpiresAt: new Date(now.getTime() + RETURN_MINUTES * 60_000), returnedAt: now }).where(eq(t.handoff.id, handoffId)).returning();
  await track(h.retailerId, 'returned_to_store', { productId: h.productId, handoffId: h.id });
  const u = new URL(h.returnUrl); u.searchParams.set('bodyid', secret); return u.toString();
}
export async function claimReturn(retailer: Retailer, secret: string) {
  const d = await db(), [h] = await d.select({ h: t.handoff, externalId: t.product.externalId }).from(t.handoff).innerJoin(t.product, eq(t.product.id, t.handoff.productId)).where(and(eq(t.handoff.returnHash, sha256(secret)), eq(t.handoff.retailerId, retailer.id), gt(t.handoff.returnExpiresAt, new Date())));
  if (!h) throw new ApiError(410, 'link_expired', 'This return link was already used or has expired.');
  await d.update(t.handoff).set({ returnHash: null, returnExpiresAt: null }).where(eq(t.handoff.id, h.h.id));
  return { productId: h.externalId, size: h.h.returnSize, colour: h.h.returnColour };
}
