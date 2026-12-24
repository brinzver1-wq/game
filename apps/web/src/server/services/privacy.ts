/** Export, deletion and automatic clean-up. */
import 'server-only';
import { bodyGlb } from '@bodyid/engine';
import { and, asc, eq, inArray, lt, ne, or } from 'drizzle-orm';
import { db, t } from '../db/client.ts';
import type { ConsentKind } from '../db/schema.ts';
import { solver } from '../engine.ts';
import { files } from '../storage.ts';
import { bodyOf, bodyView, consents, deletePhotoResults, deletePhotos, photoList, recordConsent, requireBody } from './profile.ts';
import { outfits, wardrobe } from './library.ts';

/** Everything we hold about one person, in one readable file. */
export async function exportAll(userId: string) {
  const d = await db(), [u] = await d.select().from(t.user).where(eq(t.user.id, userId)), body = await bodyOf(userId);
  const [sessions, history, jobs, connected, products, recommendations, logins] = await Promise.all([
    d.query.tryOnSession.findMany({ where: eq(t.tryOnSession.userId, userId), with: { product: { columns: { name: true, brand: true, url: true } }, retailer: { columns: { name: true } } } }),
    d.select({ kind: t.consent.kind, granted: t.consent.granted, textVersion: t.consent.textVersion, at: t.consent.createdAt }).from(t.consent).where(eq(t.consent.userId, userId)).orderBy(asc(t.consent.createdAt)),
    d.select({ id: t.tryOnJob.id, provider: t.tryOnJob.provider, kind: t.tryOnJob.kind, demo: t.tryOnJob.demo, status: t.tryOnJob.status, at: t.tryOnJob.createdAt }).from(t.tryOnJob).where(eq(t.tryOnJob.userId, userId)),
    d.select({ store: t.retailer.name, since: t.connectedStore.createdAt, lastUsed: t.connectedStore.lastUsedAt }).from(t.connectedStore).innerJoin(t.retailer, eq(t.retailer.id, t.connectedStore.retailerId)).where(eq(t.connectedStore.userId, userId)),
    d.select().from(t.product).where(eq(t.product.ownerId, userId)),
    d.select({ preset: t.outfitRecommendation.preset, occasion: t.outfitRecommendation.occasion, summary: t.outfitRecommendation.summary, picks: t.outfitRecommendation.picks, at: t.outfitRecommendation.createdAt }).from(t.outfitRecommendation).where(eq(t.outfitRecommendation.userId, userId)),
    d.select({ since: t.session.createdAt, expires: t.session.expiresAt, device: t.session.userAgent }).from(t.session).where(eq(t.session.userId, userId)),
  ]);
  return {
    format: 'body-id-export', version: 1, exportedAt: new Date().toISOString(),
    account: { name: u.name, email: u.email, createdAt: u.createdAt, adultConfirmedAt: u.adultConfirmedAt, language: u.language, stylePreferences: u.stylePrefs, notifications: u.notifications },
    consents: history, body: body && bodyView(body), photos: await photoList(userId), signIns: logins,
    tryOns: sessions.map((s) => ({ at: s.createdAt, product: s.product, store: s.retailer?.name ?? null, items: s.items })), renders: jobs, suggestions: recommendations,
    savedLooks: await outfits(userId), wardrobe: await wardrobe(userId), productsYouAdded: products, connectedStores: connected,
  };
}
/** The avatar as a standard 3D file that opens in Blender and most viewers. */
export async function avatarFile(userId: string): Promise<Uint8Array> { const b = await requireBody(userId), s = solver(); return bodyGlb(s.asset, s.mesh(b.shape), b.avatar.skin); }

/** Removes the body and every picture or 3D result that shows it. Saved looks stay as plain product lists. */
export async function deleteBody(userId: string): Promise<void> {
  const d = await db();
  await deletePhotos(userId);
  const jobs = await d.delete(t.tryOnJob).where(eq(t.tryOnJob.userId, userId)).returning({ key: t.tryOnJob.resultKey }), looks = await d.select({ key: t.savedOutfit.thumbKey }).from(t.savedOutfit).where(eq(t.savedOutfit.userId, userId));
  await Promise.all([...jobs, ...looks].flatMap((x) => (x.key ? [files.remove(x.key)] : [])));
  await d.update(t.savedOutfit).set({ thumbKey: null, jobId: null }).where(eq(t.savedOutfit.userId, userId));
  await d.delete(t.bodyProfile).where(eq(t.bodyProfile.userId, userId));
  await recordConsent(userId, 'body-data', false);
}
/** Withdrawing a permission also removes the data that depended on it. */
export async function setConsent(userId: string, kind: ConsentKind, granted: boolean): Promise<void> {
  if (!granted && kind === 'body-data') return deleteBody(userId);
  await recordConsent(userId, kind, granted);
  if (!granted && kind === 'body-photos') await deletePhotos(userId);
  if (!granted && kind === 'external-photo') await deletePhotoResults([userId]);
}
export async function consentView(userId: string) { return Object.fromEntries(Object.entries(await consents(userId)).map(([k, v]) => [k, v.granted])) as Record<ConsentKind, boolean>; }

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const RETENTION = { guests: 2 * DAY, handoffs: 30 * DAY, events: 400 * DAY, failedJobs: 7 * DAY, results: 90 * DAY, devMail: 7 * DAY };
/** Runs every ten minutes. Deletes what has passed its retention period. */
export async function sweep(now = Date.now()): Promise<Record<string, number>> {
  const d = await db(), before = (ms: number) => new Date(now - ms);
  const scans = await d.delete(t.bodyScan).where(lt(t.bodyScan.expiresAt, new Date(now))).returning({ key: t.bodyScan.storageKey, view: t.bodyScan.view, userId: t.bodyScan.userId }); await Promise.all(scans.map((s) => files.remove(s.key)));
  await deletePhotoResults(scans.filter((s) => s.view === 'tryon').map((s) => s.userId));
  const jobs = await d.delete(t.tryOnJob).where(or(and(ne(t.tryOnJob.status, 'completed'), lt(t.tryOnJob.createdAt, before(RETENTION.failedJobs))), lt(t.tryOnJob.createdAt, before(RETENTION.results)))).returning({ key: t.tryOnJob.resultKey }); await Promise.all(jobs.flatMap((j) => (j.key ? [files.remove(j.key)] : [])));
  const guests = await d.select({ id: t.user.id }).from(t.user).where(and(eq(t.user.isAnonymous, true), lt(t.user.createdAt, before(RETENTION.guests)))).limit(200);
  for (const g of guests) await files.removeUser(g.id);
  if (guests.length) await d.delete(t.user).where(inArray(t.user.id, guests.map((g) => g.id)));
  await d.delete(t.user).where(lt(t.user.confirmBy, new Date(now)));
  const handoffs = await d.delete(t.handoff).where(lt(t.handoff.createdAt, before(RETENTION.handoffs))).returning({ id: t.handoff.id });
  await d.delete(t.event).where(lt(t.event.createdAt, before(RETENTION.events))); await d.delete(t.devMail).where(lt(t.devMail.createdAt, before(RETENTION.devMail)));
  await d.delete(t.session).where(lt(t.session.expiresAt, new Date(now))); await d.delete(t.verification).where(lt(t.verification.expiresAt, new Date(now)));
  return { scans: scans.length, jobs: jobs.length, guests: guests.length, handoffs: handoffs.length };
}
