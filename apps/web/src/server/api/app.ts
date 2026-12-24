/** API of the shopper app. Every route needs a signed-in person and only ever touches that person's data. */
import 'server-only';
import { STYLES } from '@bodyid/engine';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { auth } from '../auth.ts';
import { db, t } from '../db/client.ts';
import { CONSENTS } from '../db/schema.ts';
import { env } from '../env.ts';
import { ApiError, input, json, limit, requireUser, type CurrentUser } from '../http.ts';
import { bodyScanProvider } from '../providers/body/index.ts';
import { providerFor } from '../providers/index.ts';
import { PENDING_COOKIE, PENDING_HOURS, pendingHandoff, redeem, returnLink } from '../services/handoff.ts';
import * as lib from '../services/library.ts';
import { avatarFile, consentView, deleteBody, exportAll, setConsent } from '../services/privacy.ts';
import { browse, productFor, shopperView } from '../services/products.ts';
import * as body from '../services/profile.ts';
import { changeAddress, confirmCode, sendCode } from '../services/confirm.ts';
import { recommend, stylingInput } from '../services/styling.ts';
import { reportFor } from '../services/pieces.ts';
import * as tryon from '../services/tryon.ts';
import { fileResponse, router } from './router.ts';

const cookie = (req: Request, name: string) => req.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
export const pendingCookie = (value: string, seconds: number) => `${PENDING_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${env.appUrl.startsWith('https://') ? '; Secure' : ''}`;

export async function appState(user: CurrentUser) {
  const d = await db(), [u] = await d.select().from(t.user).where(eq(t.user.id, user.id)), b = await body.bodyOf(user.id), photo = providerFor('photo'), scan = bodyScanProvider();
  return {
    user: { id: u.id, name: u.name, email: u.isAnonymous ? null : u.email, guest: u.isAnonymous, language: u.language, stylePrefs: u.stylePrefs, notifications: u.notifications, createdAt: u.createdAt.toISOString() },
    body: b && body.bodyView(b), consents: await consentView(user.id), photos: await body.photoList(user.id),
    /** What is real in this installation. The interface labels everything else as a demo. */
    services: { bodyScan: scan ? { id: scan.id, label: scan.label } : null, photoTryOn: { id: photo.id, label: photo.label, demo: photo.demo, external: photo.external } },
  };
}
export type AppState = Awaited<ReturnType<typeof appState>>;

/** Products with the size that fits this person best. Plain arithmetic, so it is cheap enough for whole lists. */
export const productCards = (list: Awaited<ReturnType<typeof browse>>, b: body.BodyProfile | null) => list.map((p) => ({ ...shopperView(p), best: b ? reportFor(p, b)?.recommended ?? null : null }));
export type ProductCard = ReturnType<typeof productCards>[number];

const notGuest = async (u: CurrentUser) => { const [r] = await (await db()).select({ g: t.user.isAnonymous }).from(t.user).where(eq(t.user.id, u.id)); if (r?.g) throw new ApiError(403, 'guest', 'Create an account to do this. The demo does not store personal data.'); };
const upload = async (req: Request): Promise<{ file: Uint8Array | null; form: FormData }> => {
  if (Number(req.headers.get('content-length') ?? 0) > 16 * 1024 * 1024) throw new ApiError(413, 'too_large', 'The picture is larger than 15 MB.');
  const form = await req.formData().catch(() => { throw new ApiError(400, 'invalid_form', 'The upload could not be read.'); }), f = form.get('file'); return { form, file: f instanceof File && f.size ? new Uint8Array(await f.arrayBuffer()) : null };
};
const session = async (userId: string, s: tryon.Session) => json(await tryon.sessionView(userId, s));

export const appApi = router<CurrentUser>('/api/app', requireUser, {
  'GET /me': async (_r, _p, u) => json(await appState(u)),
  'PATCH /me': async (req, _p, u) => {
    const v = await input(req, z.object({ name: z.string().trim().min(1).max(80).optional(), language: z.enum(['en']).optional(), stylePrefs: z.array(z.enum(STYLES)).max(9).optional(), notifications: z.object({ results: z.boolean(), stores: z.boolean() }).optional() }));
    await (await db()).update(t.user).set({ ...v, updatedAt: new Date() }).where(eq(t.user.id, u.id)); return json(await appState(u));
  },
  'POST /confirm': async (req, _p, u) => { limit(`confirm:${u.id}`, 20, 900); await confirmCode(u.id, (await input(req, z.object({ code: z.string().transform((c) => c.replace(/\s/g, '')).pipe(z.string().regex(/^\d{6}$/, 'must have 6 digits')) }))).code); return json({ ok: true }); },
  'POST /confirm/send': async (req, _p, u) => {
    const v = await input(req, z.object({ email: z.string().trim().toLowerCase().pipe(z.email('is not an email address')).default(u.email) })); if (!u.unconfirmed) throw new ApiError(409, 'already_confirmed', 'This email address is already confirmed.');
    limit(`confirm-send:${u.id}`, 5, 3600); limit(`confirm-send:${v.email}`, 5, 3600); if (v.email !== u.email) await changeAddress(u.id, v.email); await sendCode(u.id, v.email); return json({ ok: true });
  },
  'GET /export': async (_r, _p, u) => fileResponse(new TextEncoder().encode(JSON.stringify(await exportAll(u.id), null, 2)), 'application/json', { name: 'body-id-export.json' }),
  'POST /consent': async (req, _p, u) => { const v = await input(req, z.object({ kind: z.enum(CONSENTS), granted: z.boolean() })); await setConsent(u.id, v.kind, v.granted); return json(await appState(u)); },

  // body
  'PUT /body': async (req, _p, u) => { await notGuest(u); const v = await input(req, body.saveBodyInput); return json(body.bodyView(await body.saveBody(u.id, v))); },
  'PATCH /body': async (req, _p, u) => json(body.bodyView(await body.patchBody(u.id, await input(req, body.patchBodyInput)))),
  'DELETE /body': async (_r, _p, u) => { await deleteBody(u.id); return json({ ok: true }); },
  'POST /body/demo': async (req, _p, u) => {
    const v = await input(req, z.object({ body: z.enum(Object.keys(body.DEMO_BODIES) as [body.DemoBody, ...body.DemoBody[]]) })), old = await body.bodyOf(u.id);
    if (old && old.method !== 'demo') throw new ApiError(409, 'has_body', 'You already have your own body. A demo body would replace it.');
    return json(body.bodyView(await body.useDemoBody(u.id, v.body)));
  },
  'GET /body/avatar.glb': async (_r, _p, u) => fileResponse(await avatarFile(u.id), 'model/gltf-binary', { name: 'body-id-avatar.glb' }),
  'PUT /photos/:view': async (req, p, u) => { await notGuest(u); limit(`photo:${u.id}`, 20, 300); const { file } = await upload(req); if (!file) throw new ApiError(400, 'invalid_input', 'No picture was sent.'); await body.savePhoto(u.id, z.enum(body.VIEWS).parse(p.view), file); return json({ photos: await body.photoList(u.id) }); },
  'GET /photos/:view': async (_r, p, u) => { const f = await body.photo(u.id, z.enum(body.VIEWS).parse(p.view)); if (!f) throw new ApiError(404, 'not_found', 'There is no such photo.'); return fileResponse(f.data, f.mime); },
  'DELETE /photos/:view': async (_r, p, u) => { await body.deletePhotos(u.id, [z.enum(body.VIEWS).parse(p.view)]); return json({ photos: await body.photoList(u.id) }); },
  'POST /body/measure': async (req, _p, u) => { await notGuest(u); limit(`scan:${u.id}`, 5, 3600); return json(await body.measureFromPhotos(u.id, await input(req, body.scanInput))); },

  // arriving from a shop and going back
  'POST /handoff': async (req, _p, u) => {
    const h = await pendingHandoff(cookie(req, PENDING_COOKIE)); if (!h) throw new ApiError(410, 'nothing_pending', 'There is no product waiting for you.');
    const s = await tryon.startSession(u.id, { handoff: h }); return new Response(JSON.stringify({ sessionId: s.id }), { headers: { 'content-type': 'application/json', 'set-cookie': pendingCookie('', 0) } });
  },
  'POST /tryons/:id/return': async (_r, p, u) => {
    const s = await tryon.sessionFor(u.id, p.id), main = s.items.find((i) => i.source === 'selected');
    return json({ url: s.handoffId ? await returnLink(s.handoffId, { size: main?.size ?? null, colour: main?.colour ?? null }) : s.returnUrl || null });
  },

  // trying on
  'GET /tryons': async (req, _p, u) => { const at = new URL(req.url).searchParams.get('before'), before = at ? new Date(at) : undefined; if (before && Number.isNaN(before.getTime())) throw new ApiError(400, 'invalid_input', 'This is not a date.'); return json(await tryon.triedOn(u.id, before)); },
  'POST /tryons': async (req, _p, u) => { const v = await input(req, z.object({ productId: z.string().max(60), colour: z.string().max(60).nullish(), size: z.string().max(20).nullish(), like: z.string().max(60).nullish() })); return session(u.id, await tryon.startSession(u.id, v)); },
  'GET /tryons/:id': async (_r, p, u) => session(u.id, await tryon.sessionFor(u.id, p.id)),
  'PATCH /tryons/:id': async (req, p, u) => { const v = await input(req, z.object({ items: tryon.itemsInput })); return session(u.id, await tryon.changeItems(u.id, p.id, v.items)); },
  'DELETE /tryons/:id': async (_r, p, u) => { await tryon.forgetSession(u.id, p.id); return json({ ok: true }); },
  'POST /tryons/:id/render': async (req, p, u) => { const v = await input(req, z.object({ kind: z.enum(['3d', 'photo']).default('3d'), only: z.boolean().optional(), again: z.boolean().optional() })); return json(tryon.jobView(await tryon.startRender(u.id, await tryon.sessionFor(u.id, p.id), v.kind, v))); },
  'POST /tryons/:id/outfits': async (req, p, u) => { limit(`style:${u.id}`, 60, 60); return json({ outfits: await recommend(u.id, await tryon.sessionFor(u.id, p.id), await input(req, stylingInput)) }); },
  'GET /jobs/:id': async (_r, p, u) => json(tryon.jobView(await tryon.jobFor(u.id, p.id))),
  'GET /jobs/:id/result': async (_r, p, u) => { const f = await tryon.jobResult(u.id, p.id); return fileResponse(f.data, f.mime, { maxAge: 3600 }); },

  // products
  'GET /products': async (req, _p, u) => { const q = new URL(req.url).searchParams; return json({ items: productCards(await browse(u.id, { retailerId: q.get('store') ?? undefined, mine: q.get('mine') === '1', q: q.get('q')?.slice(0, 80) || undefined }), await body.bodyOf(u.id)) }); },
  'POST /products': async (req, _p, u) => {
    await notGuest(u); limit(`product:${u.id}`, 30, 600); const { form, file } = await upload(req); let raw: unknown; try { raw = JSON.parse(String(form.get('data'))); } catch { throw new ApiError(400, 'invalid_json', 'The product details could not be read.'); }
    return json(await lib.addManualProduct(u.id, lib.manualInput.parse(raw), file), { status: 201 });
  },
  'GET /products/:id': async (_r, p, u) => json(shopperView(await productFor(u.id, p.id))),
  'DELETE /products/:id': async (_r, p, u) => { await lib.deleteManualProduct(u.id, p.id); return json({ ok: true }); },
  'GET /products/:id/image': async (_r, p, u) => fileResponse(await lib.ownProductImage(u.id, p.id), 'image/jpeg', { maxAge: 3600 }),

  // library
  'GET /outfits': async (_r, _p, u) => json({ items: await lib.outfits(u.id) }),
  'POST /outfits': async (req, _p, u) => json(await lib.saveOutfit(u.id, await input(req, lib.saveOutfitInput)), { status: 201 }),
  'PATCH /outfits/:id': async (req, p, u) => { const v = await input(req, z.object({ name: z.string().trim().min(1).max(60) })); await lib.renameOutfit(u.id, p.id, v.name); return json({ ok: true }); },
  'DELETE /outfits/:id': async (_r, p, u) => { await lib.deleteOutfit(u.id, p.id); return json({ ok: true }); },
  'GET /outfits/:id/picture': async (_r, p, u) => fileResponse(await lib.outfitThumb(u.id, p.id), 'image/webp', { maxAge: 3600 }),
  'POST /outfits/:id/open': async (_r, p, u) => json({ sessionId: (await lib.reopenOutfit(u.id, p.id)).id }),
  'GET /wardrobe': async (_r, _p, u) => json({ items: await lib.wardrobe(u.id) }),
  'POST /wardrobe': async (req, _p, u) => json(await lib.addToWardrobe(u.id, await input(req, lib.wardrobeInput)), { status: 201 }),
  'DELETE /wardrobe/:id': async (_r, p, u) => { await lib.removeFromWardrobe(u.id, p.id); return json({ ok: true }); },
  'GET /stores': async (_r, _p, u) => json({ items: await lib.stores(u.id) }),
  'DELETE /stores/:id': async (_r, p, u) => { await lib.disconnectStore(u.id, p.id); return json({ ok: true }); },
});

/** Works without an account: uses up the link from the shop and remembers the product until the person has signed up. */
export async function redeemLink(req: Request): Promise<Response> {
  const v = await input(req, z.object({ token: z.string().min(20).max(80) })); const origin = req.headers.get('origin');
  if (origin && origin !== new URL(env.appUrl).origin && origin !== new URL(req.url).origin) throw new ApiError(403, 'bad_origin', 'This request did not come from BODY ID.');
  limit('redeem', 600, 60);
  const h = await redeem(v.token), s = await (await auth()).api.getSession({ headers: req.headers }), hasBody = !!s && !!(await body.bodyOf(s.user.id));
  if (s && hasBody) { const x = await tryon.startSession(s.user.id, { handoff: h }); return json({ next: `/try/${x.id}` }); }
  return new Response(JSON.stringify({ next: s ? '/body/new' : '/start' }), { headers: { 'content-type': 'application/json', 'set-cookie': pendingCookie(h.id, PENDING_HOURS * 3600) } });
}
