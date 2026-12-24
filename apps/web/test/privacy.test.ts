/** Accounts, consent, export and deletion. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { db, t } from '../src/server/db/client.ts';
import { seedDemoStores } from '../src/server/demo.ts';
import { sweep } from '../src/server/services/privacy.ts';
import { BODY, Browser, retailer, SECRET, TEE, waitForJob } from './helpers.ts';

const root = path.join(process.env.BODYID_DATA_DIR!, 'files');
const filesOf = (userId: string) => { const d = path.join(root, 'u', userId); return existsSync(d) ? (readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name))) : []; };
const picture = async (w = 900, h = 1500) => { const f = new FormData(); f.set('file', new File([new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: '#b0a090' } }).withExif({ IFD3: { GPSLatitude: '46/1 3/1 0/1' } }).jpeg().toBuffer())], 'me.jpg', { type: 'image/jpeg' })); return f; };
beforeAll(async () => { await seedDemoStores(); await retailer(SECRET.norrvik, 'POST', '/products', { products: [TEE] }); });

describe('accounts', () => {
  it('are for adults, with a decent password', async () => {
    const b = new Browser(); expect((await b.auth('/sign-up/email', { email: 'kid@example.com', name: 'Kid', password: 'correct horse battery' })).body.code).toBe('ADULT_REQUIRED');
    expect((await b.auth('/sign-up/email', { email: 'short@example.com', name: 'S', password: 'short', adultConfirmedAt: new Date().toISOString() })).status).toBe(400);
  });
  it('sign in, sign out, and refuse a wrong password', async () => {
    await new Browser().signUp('lea@example.com', 'Lea'); const b = new Browser();
    expect((await b.auth('/sign-in/email', { email: 'lea@example.com', password: 'wrong password!' })).status).toBe(401); expect((await b.auth('/sign-in/email', { email: 'lea@example.com', password: 'correct horse battery' })).status).toBe(200);
    expect((await b.app('GET', '/me')).body.user.name).toBe('Lea'); await b.auth('/sign-out', {}); expect((await b.app('GET', '/me')).status).toBe(401);
    const [s] = await (await db()).select().from(t.session); expect(s?.ipAddress ?? null).toBeNull();
  });
  it('recover a forgotten password by email', async () => {
    const old = await new Browser().signUp('mia@example.com'), b = new Browser(); expect((await b.auth('/request-password-reset', { email: 'mia@example.com', redirectTo: '/reset' })).status).toBe(200);
    const [mail] = await (await db()).select().from(t.devMail).where(eq(t.devMail.to, 'mia@example.com')), token = mail.text.match(/reset-password\/([\w-]+)/)![1];
    expect((await b.auth('/reset-password', { newPassword: 'a brand new password', token })).status).toBe(200); expect((await b.auth('/reset-password', { newPassword: 'again and again 1', token })).status).toBe(400);
    expect((await b.auth('/sign-in/email', { email: 'mia@example.com', password: 'a brand new password' })).status).toBe(200); expect((await old.app('GET', '/me')).status).toBe(401); // old sessions are closed
    // The other device still sends the cookie of its ended session. Logging in there must work at the first attempt.
    expect(old.cookies.has('bodyid.session_token')).toBe(true); expect((await old.auth('/sign-in/email', { email: 'mia@example.com', password: 'a brand new password' })).status).toBe(200); expect((await old.app('GET', '/me')).status).toBe(200);
    expect((await b.auth('/request-password-reset', { email: 'nobody@example.com', redirectTo: '/reset' })).status).toBe(200); // does not reveal who has an account
  });
});

describe('body data', () => {
  let me: Browser, userId = '';
  beforeAll(async () => { me = await new Browser().signUp('noa@example.com', 'Noa'); await me.app('PUT', '/body', { input: BODY, consent: true }); userId = (await me.app('GET', '/me')).body.user.id; });

  it('photos need their own permission, lose their location data and are stored encrypted', async () => {
    expect((await me.app('PUT', '/photos/tryon', await picture())).body.error.code).toBe('consent_required'); await me.app('POST', '/consent', { kind: 'body-photos', granted: true });
    expect((await me.app('PUT', '/photos/front', await picture())).body.error.code).toBe('no_scan_service'); expect((await me.app('PUT', '/photos/tryon', await picture(1500, 900))).body.error.code).toBe('photo_shape');
    const junk = new FormData(); junk.set('file', new File(['<script>'], 'x.jpg', { type: 'image/jpeg' })); expect((await me.app('PUT', '/photos/tryon', junk)).status).toBe(415);
    expect((await me.app('PUT', '/photos/tryon', await picture())).status).toBe(200);
    const [f] = filesOf(userId), raw = readFileSync(f); expect(raw.subarray(0, 7).toString()).toBe('BIDENC1'); await expect(sharp(raw).metadata()).rejects.toThrow();
    const back = await me.app('GET', '/photos/tryon'); expect((await sharp(back.body).metadata()).exif).toBeUndefined(); expect(back.headers.get('cache-control')).toContain('private');
  });
  it('the demo picture says that it is a demo', async () => {
    const tee = (await me.app('GET', '/products')).body.items[0], s = (await me.app('POST', '/tryons', { productId: tee.id })).body, j = (await me.app('POST', `/tryons/${s.id}/render`, { kind: 'photo' })).body; expect(j).toMatchObject({ demo: true, provider: 'mock-photo' });
    expect((await waitForJob(me, j.id)).status).toBe('completed'); const r = await me.app('GET', `/jobs/${j.id}/result`); expect(r.headers.get('content-type')).toBe('image/jpeg');
    // A picture of someone goes when the photo goes: on deletion, on replacement and when the photo expires.
    const made = async () => (await waitForJob(me, (await me.app('POST', `/tryons/${s.id}/render`, { kind: 'photo' })).body.id)).id, gone = async (job: string) => { expect((await me.app('GET', `/jobs/${job}/result`)).status).toBe(404); expect(filesOf(userId).filter((f) => f.includes('/result/'))).toHaveLength(0); };
    await me.app('DELETE', '/photos/tryon'); await gone(j.id);
    await me.app('PUT', '/photos/tryon', await picture()); const second = await made(); await me.app('PUT', '/photos/tryon', await picture(800, 1400)); await gone(second);
    const third = await made(); await (await db()).update(t.bodyScan).set({ expiresAt: new Date(0) }).where(eq(t.bodyScan.userId, userId)); expect((await sweep()).scans).toBe(1); await gone(third); await me.app('PUT', '/photos/tryon', await picture());
  });
  it('withdrawing permission deletes the photos', async () => { await me.app('POST', '/consent', { kind: 'body-photos', granted: false }); expect((await me.app('GET', '/photos/tryon')).status).toBe(404); expect(filesOf(userId).filter((f) => f.includes('/scan/'))).toHaveLength(0); });
  it('can be exported completely', async () => {
    const e = await me.app('GET', '/export'), text = JSON.stringify(e.body); expect(e.headers.get('content-disposition')).toContain('body-id-export.json'); expect(e.body.account.email).toBe('noa@example.com'); expect(e.body.body.measurements.chest.value).toBeCloseTo(90, 0); expect(e.body.consents).toHaveLength(3); expect(e.body.tryOns).toHaveLength(1); expect(text).not.toMatch(/password|token/i);
    const g = await me.app('GET', '/body/avatar.glb'); expect(new TextDecoder().decode(g.body.slice(0, 4))).toBe('glTF');
  });
  it('deleting the body removes everything that shows it, saved looks stay as lists', async () => {
    const tee = (await me.app('GET', '/products')).body.items[0], s = (await me.app('POST', '/tryons', { productId: tee.id })).body; await waitForJob(me, (await me.app('POST', `/tryons/${s.id}/render`, {})).body.id);
    const thumb = `data:image/png;base64,${(await sharp({ create: { width: 64, height: 96, channels: 3, background: '#445566' } }).png().toBuffer()).toString('base64')}`; const o = (await me.app('POST', '/outfits', { sessionId: s.id, name: 'Keep', thumb })).body; expect(o.hasThumb).toBe(true); expect(filesOf(userId).length).toBeGreaterThan(1);
    expect((await me.app('DELETE', '/body')).status).toBe(200); expect(filesOf(userId)).toHaveLength(0); const state = (await me.app('GET', '/me')).body; expect(state.body).toBeNull(); expect(state.consents['body-data']).toBe(false); expect((await me.app('GET', '/outfits')).body.items[0]).toMatchObject({ name: 'Keep', hasThumb: false });
  });
  it('deleting the account leaves nothing behind', async () => {
    await me.app('PUT', '/body', { input: BODY, consent: true }); expect((await me.auth('/delete-user', { password: 'wrong password!' })).status).toBeGreaterThanOrEqual(400); expect((await me.auth('/delete-user', { password: 'correct horse battery' })).status).toBe(200);
    const d = await db(); for (const table of [t.bodyProfile, t.consent, t.session, t.account, t.savedOutfit, t.tryOnSession, t.tryOnJob]) expect(await d.select().from(table).where(eq(table.userId, userId))).toHaveLength(0); expect(await d.select().from(t.user).where(eq(t.user.id, userId))).toHaveLength(0); expect(filesOf(userId)).toHaveLength(0);
  });
  it('never reaches the server log through a database error', async () => {
    const { clean } = await import('../src/server/log.ts'), e = await (await db()).insert(t.user).values({ id: 'usr_copy', name: 'Private Name', email: 'log@example.com' }).then(async () => (await db()).insert(t.user).values({ id: 'usr_copy2', name: 'Private Name', email: 'log@example.com' })).then(() => null, (x: Error) => x);
    expect(e!.message).toContain('log@example.com'); for (const v of [clean(e), clean(e!.stack)]) { expect(v).toContain('Failed query: insert into "user"'); expect(v).not.toMatch(/log@example|Private Name/); } expect(clean(e)).toMatch(/Reason: 23505 duplicate key/); await (await db()).delete(t.user).where(eq(t.user.id, 'usr_copy'));
  });
  it('is cleaned up automatically', async () => {
    const g = new Browser(); await g.auth('/sign-in/anonymous', {}); await g.app('POST', '/body/demo', { body: 'ida' }); expect((await sweep()).guests).toBe(0); expect((await sweep(Date.now() + 3 * 86_400_000)).guests).toBe(1); expect((await g.app('GET', '/me')).status).toBe(401);
  });
});
