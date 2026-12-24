/** The one body each person has. Created once, reused in every shop. */
import 'server-only';
import type { BodyInput, MeasureKey } from '@bodyid/engine';
import { DEFAULT_LOOK, HAIR_STYLES } from '@bodyid/viewer/look-types';
import { and, desc, eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import { z } from 'zod';
import { DEMO_BODIES, type DemoBody } from '@/lib/demo-bodies';
import { MEASURE } from '@/lib/measures';
import { id } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import { CONSENTS, type BodyMethod, type ConsentKind } from '../db/schema.ts';
import { solver } from '../engine.ts';
import { env } from '../env.ts';
import { ApiError, notFound } from '../http.ts';
import { bodyScanProvider } from '../providers/body/index.ts';
import { providerFor } from '../providers/index.ts';
import { files, userKey } from '../storage.ts';

/** Changing the wording of a consent text means changing this date, so we always know what someone agreed to. */
export const CONSENT_VERSION = '2026-12-24';

const measurements = z.strictObject(Object.fromEntries((Object.keys(MEASURE) as MeasureKey[]).map((k) => [k, z.number().min(MEASURE[k].range[0]).max(MEASURE[k].range[1]).optional()])) as Record<MeasureKey, z.ZodOptional<z.ZodNumber>>);
export const bodyInput = z.object({
  block: z.enum(['female', 'male', 'neutral']), heightCm: z.number().min(135).max(215), weightKg: z.number().min(35).max(230).optional(), build: z.number().min(-1).max(1).optional(), measurements: measurements.optional(),
});
/** What a scan service needs on top. Used for that one request and not stored. */
export const scanInput = bodyInput.extend({ weightKg: z.number().min(35).max(230), age: z.number().int().min(18).max(110), scanAs: z.enum(['female', 'male']) });
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const avatarLook = z.object({ skin: hex, hair: hex, hairStyle: z.enum(HAIR_STYLES), eyes: hex });
const extras = { avatar: avatarLook.optional(), fitPreference: z.enum(['as-designed', 'slim', 'regular', 'relaxed', 'oversized']).optional(), usualSizes: z.object({ top: z.string().max(12).optional(), bottom: z.string().max(12).optional(), shoes: z.string().max(12).optional() }).optional() };
export const saveBodyInput = z.object({ input: bodyInput, method: z.enum(['measurements', 'photo-scan']).default('measurements'), consent: z.boolean().optional(), ...extras });
export const patchBodyInput = z.object(extras);

export type BodyProfile = typeof t.bodyProfile.$inferSelect;
export const bodyOf = async (userId: string): Promise<BodyProfile | null> => (await (await db()).query.bodyProfile.findFirst({ where: eq(t.bodyProfile.userId, userId) })) ?? null;
export async function requireBody(userId: string): Promise<BodyProfile> {
  const b = await bodyOf(userId);
  if (!b) throw new ApiError(409, 'no_body', 'Create your body first.');
  return b;
}

/** Permission to send something out is given to one company. If the operator connects another one, people are asked again. */
const company = (k: ConsentKind): string | null => (k === 'external-photo' ? providerFor('photo').id : k === 'external-scan' ? bodyScanProvider()?.id ?? 'none' : null);
export async function consents(userId: string): Promise<Record<ConsentKind, { granted: boolean; at: Date | null; textVersion: string | null }>> {
  const rows = await (await db()).select().from(t.consent).where(eq(t.consent.userId, userId)).orderBy(desc(t.consent.createdAt), desc(t.consent.id));
  return Object.fromEntries(CONSENTS.map((k) => { const r = rows.find((x) => x.kind === k), c = company(k); return [k, { granted: !!r?.granted && (!c || r.textVersion.endsWith(` ${c}`)), at: r?.createdAt ?? null, textVersion: r?.textVersion ?? null }]; })) as Awaited<ReturnType<typeof consents>>;
}
export async function recordConsent(userId: string, kind: ConsentKind, granted: boolean): Promise<void> {
  if ((await consents(userId))[kind].granted === granted) return;
  await (await db()).insert(t.consent).values({ id: id('con'), userId, kind, granted, textVersion: [CONSENT_VERSION, company(kind)].filter(Boolean).join(' ') });
}

export async function saveBody(userId: string, v: z.infer<typeof saveBodyInput>, o: { method?: BodyMethod; provider?: string } = {}): Promise<BodyProfile> {
  if (v.consent) await recordConsent(userId, 'body-data', true);
  if (!(await consents(userId))['body-data'].granted) throw new ApiError(400, 'consent_required', 'We need your permission to store your measurements.');
  const input = v.input as BodyInput, s = solver().solve(input), d = await db(), old = await bodyOf(userId);
  const row = { method: o.method ?? v.method, provider: o.provider ?? 'body-id-solver', input, shape: s.shape, measurements: s.measurements, weightKg: s.weightKg.value, approvedAt: new Date() };
  if (old) {
    const [b] = await d.update(t.bodyProfile).set({ ...row, version: old.version + 1, avatar: v.avatar ?? old.avatar, fitPreference: v.fitPreference ?? old.fitPreference, usualSizes: v.usualSizes ?? old.usualSizes }).where(eq(t.bodyProfile.userId, userId)).returning();
    return b;
  }
  const [b] = await d.insert(t.bodyProfile).values({ id: id('bod'), userId, ...row, avatar: v.avatar ?? DEFAULT_LOOK, fitPreference: v.fitPreference ?? 'as-designed', usualSizes: v.usualSizes ?? {} }).returning();
  return b;
}
/** Looks and preferences do not change the shape, so finished try-ons stay valid. */
export async function patchBody(userId: string, v: z.infer<typeof patchBodyInput>): Promise<BodyProfile> {
  const [b] = await (await db()).update(t.bodyProfile).set({ ...(v.avatar && { avatar: v.avatar }), ...(v.fitPreference && { fitPreference: v.fitPreference }), ...(v.usualSizes && { usualSizes: v.usualSizes }), updatedAt: new Date() }).where(eq(t.bodyProfile.userId, userId)).returning();
  if (!b) throw notFound('Your body profile'); return b;
}
export const bodyView = (b: BodyProfile) => ({ version: b.version, method: b.method, provider: b.provider, input: b.input, shape: b.shape, measurements: b.measurements, weightKg: b.weightKg, avatar: b.avatar, fitPreference: b.fitPreference, usualSizes: b.usualSizes, approvedAt: b.approvedAt.toISOString() });
export type BodyView = ReturnType<typeof bodyView>;

export { DEMO_BODIES, type DemoBody };
export async function useDemoBody(userId: string, which: DemoBody): Promise<BodyProfile> {
  const { input, avatar } = DEMO_BODIES[which];
  return saveBody(userId, { input, avatar, method: 'measurements', consent: true }, { method: 'demo', provider: `demo:${which}` });
}

// ------------------------------------------------------------------ photos
export const VIEWS = ['front', 'right', 'tryon'] as const;
export type PhotoView = (typeof VIEWS)[number];
const MAX_UPLOAD = 15 * 1024 * 1024, TRYON_DAYS = 30;

/** Decodes and re-encodes a picture. This drops location data and anything hidden in the file, and rejects non-images. */
export async function cleanPhoto(data: Uint8Array, max = 1600): Promise<{ data: Buffer; width: number; height: number }> {
  if (data.length > MAX_UPLOAD) throw new ApiError(413, 'too_large', 'The picture is larger than 15 MB.');
  try {
    const { data: out, info } = await sharp(data, { limitInputPixels: 60_000_000, failOn: 'error' }).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
    return { data: out, width: info.width, height: info.height };
  } catch { throw new ApiError(415, 'not_an_image', 'This file could not be read as a picture. Use a JPG, PNG or WebP file.'); }
}
export async function savePhoto(userId: string, view: PhotoView, raw: Uint8Array): Promise<void> {
  if (view !== 'tryon' && !bodyScanProvider()) throw new ApiError(409, 'no_scan_service', 'No body scan service is connected, so scan photos are not uploaded.');
  if (!(await consents(userId))['body-photos'].granted) throw new ApiError(400, 'consent_required', 'We need your permission to store this photo.');
  const p = await cleanPhoto(raw);
  if (p.height < 600 || p.height < p.width) throw new ApiError(400, 'photo_shape', 'Use an upright photo that shows you from head to toe.');
  const key = userKey(userId, 'scan', id('img')), d = await db(), expiresAt = new Date(Date.now() + (view === 'tryon' ? TRYON_DAYS * 24 : env.scanRetentionHours) * 3_600_000);
  await files.put(key, p.data);
  const [old] = await d.select().from(t.bodyScan).where(and(eq(t.bodyScan.userId, userId), eq(t.bodyScan.view, view)));
  await d.insert(t.bodyScan).values({ id: id('scn'), userId, view, storageKey: key, mime: 'image/jpeg', expiresAt }).onConflictDoUpdate({ target: [t.bodyScan.userId, t.bodyScan.view], set: { storageKey: key, expiresAt, createdAt: new Date() } });
  if (old) { await files.remove(old.storageKey); if (view === 'tryon') await deletePhotoResults([userId]); }
}
export async function photo(userId: string, view: PhotoView): Promise<{ data: Uint8Array; mime: string } | null> {
  const s = await (await db()).query.bodyScan.findFirst({ where: and(eq(t.bodyScan.userId, userId), eq(t.bodyScan.view, view)) });
  if (!s || s.expiresAt < new Date()) return null;
  const data = await files.get(s.storageKey); return data && { data, mime: s.mime };
}
export async function photoList(userId: string) {
  return (await (await db()).select().from(t.bodyScan).where(eq(t.bodyScan.userId, userId))).filter((s) => s.expiresAt > new Date()).map((s) => ({ view: s.view, expiresAt: s.expiresAt.toISOString() }));
}
export async function deletePhotos(userId: string, views: readonly PhotoView[] = VIEWS): Promise<void> {
  const gone = await (await db()).delete(t.bodyScan).where(and(eq(t.bodyScan.userId, userId), inArray(t.bodyScan.view, [...views]))).returning();
  await Promise.all(gone.map((s) => files.remove(s.storageKey)));
  if (views.includes('tryon')) await deletePhotoResults([userId]);
}
/** A picture made from a photo shows the same person, so it never outlives the photo. */
export async function deletePhotoResults(userIds: string[]): Promise<number> {
  if (!userIds.length) return 0;
  const gone = await (await db()).delete(t.tryOnJob).where(and(inArray(t.tryOnJob.userId, userIds), eq(t.tryOnJob.kind, 'photo'))).returning({ key: t.tryOnJob.resultKey });
  await Promise.all(gone.flatMap((j) => (j.key ? [files.remove(j.key)] : []))); return gone.length;
}
/** Sends the two scan photos to the configured service, then deletes them whatever the outcome. */
export async function measureFromPhotos(userId: string, { age, scanAs, ...basics }: z.infer<typeof scanInput>) {
  const provider = bodyScanProvider();
  if (!provider) throw new ApiError(409, 'no_scan_service', 'No body scan service is connected.');
  if (!(await consents(userId))['external-scan'].granted) throw new ApiError(400, 'consent_required', `We need your permission to send your photos to ${provider.label}.`);
  const [front, right] = await Promise.all([photo(userId, 'front'), photo(userId, 'right')]);
  if (!front || !right) throw new ApiError(400, 'photos_missing', 'Take a front and a side photo first.');
  try { return await provider.measure({ basics: basics as BodyInput & { weightKg: number }, age, scanAs, front, right }); } catch (e) { console.error('[scan]', e instanceof Error ? e.message : e); throw new ApiError(502, 'scan_failed', 'The scan service could not measure these photos. Try again in even light, with tight clothing and your whole body in view.'); } finally { await deletePhotos(userId, ['front', 'right']); }
}
