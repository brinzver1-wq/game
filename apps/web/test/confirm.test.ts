/** Confirming an email address, with a stand-in for the mail provider. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

let server: Server, down = false; const mails: { to: string; subject: string; text: string }[] = [];
beforeAll(async () => {
  server = createServer((req, res) => { let s = ''; req.on('data', (c) => { s += c; }); req.on('end', () => { if (!down) mails.push(JSON.parse(s)); res.writeHead(down ? 500 : 200, { 'content-type': 'application/json' }); res.end('{}'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); Object.assign(process.env, { RESEND_API_KEY: 're_test', RESEND_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }); vi.resetModules();
});
afterAll(() => new Promise((r) => server.close(r)));
const load = async () => ({ ...(await import('./helpers.ts')), ...(await import('../src/server/db/client.ts')), ...(await import('drizzle-orm')) });
const code = () => mails.at(-1)!.subject.slice(0, 6), wrong = () => (code() === '111111' ? '222222' : '111111');

it('nothing about a body can be stored before the address is confirmed', async () => {
  const { BODY, Browser, NORRVIK } = await load(), me = await new Browser().signUp('first@example.com'); expect(mails).toHaveLength(1); expect(mails[0]).toMatchObject({ to: 'first@example.com', subject: expect.stringMatching(/^\d{6} is your BODY ID code$/) });
  for (const [m, p, b] of [['GET', '/me', undefined], ['PUT', '/body', { input: BODY, consent: true }], ['POST', '/body/demo', { body: 'ida' }], ['POST', '/consent', { kind: 'body-photos', granted: true }], ['GET', '/export', undefined]] as const) expect((await me.app(m, p, b)).body.error.code, p).toBe('email_unconfirmed');
  expect((await me.console('POST', '/stores', { name: 'My shop', website: NORRVIK })).body.error.code).toBe('email_unconfirmed');
  await me.auth('/update-user', { confirmBy: null, emailVerified: true, name: 'Sly' }); expect((await me.app('GET', '/me')).body.error.code).toBe('email_unconfirmed'); // cannot be switched off from outside
  expect((await me.app('POST', '/confirm', { code: '12' })).status).toBe(400); expect((await me.app('POST', '/confirm', { code: wrong() })).body.error.code).toBe('wrong_code');
  expect((await me.app('POST', '/confirm', { code: `${code().slice(0, 3)} ${code().slice(3)}` })).status).toBe(200); expect((await me.app('PUT', '/body', { input: BODY, consent: true })).status).toBe(200); expect((await me.app('POST', '/confirm/send', {})).body.error.code).toBe('already_confirmed');
});
it('a code cannot be guessed, reused or used by someone else', async () => {
  const { Browser, db, eq, t } = await load(), d = await db(), me = await new Browser().signUp('second@example.com'), first = code(), other = await new Browser().signUp('third@example.com');
  expect((await other.app('POST', '/confirm', { code: first })).body.error.code).toBe('wrong_code');
  const tries = await Promise.all(Array.from({ length: 9 }, () => me.app('POST', '/confirm', { code: first === '000000' ? '000001' : '000000' }))); expect(tries.filter((r) => r.body.error.code === 'wrong_code')).toHaveLength(5); expect((await me.app('POST', '/confirm', { code: first })).body.error.code).toBe('code_expired');
  expect((await me.app('POST', '/confirm/send', {})).status).toBe(200); const second = code(); await d.update(t.verification).set({ expiresAt: new Date(0) }); expect((await me.app('POST', '/confirm', { code: second })).body.error.code).toBe('code_expired');
  await me.app('POST', '/confirm/send', {}); expect(JSON.stringify(await d.select().from(t.verification))).not.toContain(code()); expect((await me.app('POST', '/confirm', { code: code() })).status).toBe(200); expect((await d.select().from(t.user).where(eq(t.user.email, 'second@example.com')))[0]).toMatchObject({ emailVerified: true, confirmBy: null });
});
it('a wrong address can be corrected, and the product is still there', async () => {
  const { Browser, PUBLIC, NORRVIK, SECRET, TEE, retailer, widget } = await load(); await (await import('../src/server/demo.ts')).seedDemoStores(); await retailer(SECRET.norrvik, 'POST', '/products', { products: [TEE] }); const link = await widget(NORRVIK, 'sessions', { key: PUBLIC.norrvik, productId: TEE.id, returnUrl: `${NORRVIK}/p/tee-01` });
  const me = new Browser(), stranger = new Browser(); await me.redeem(link.body.url.split('/').pop()); await me.signUp('typo@example.com'); const old = code();
  await stranger.auth('/request-password-reset', { email: 'typo@example.com', redirectTo: '/reset' }); expect(mails.at(-1)!.to).toBe('typo@example.com'); const token = mails.at(-1)!.text.match(/reset-password\/([\w-]+)/)![1];
  expect((await me.app('POST', '/confirm/send', { email: 'nonsense' })).status).toBe(400); expect((await me.app('POST', '/confirm/send', { email: 'first@example.com' })).body.error.code).toBe('address_taken');
  expect((await me.app('POST', '/confirm/send', { email: ' Right@Example.com ' })).status).toBe(200); expect(mails.at(-1)!.to).toBe('right@example.com'); expect((await stranger.auth('/reset-password', { newPassword: 'taken over by me', token })).status).toBe(400);
  expect((await me.app('POST', '/confirm', { code: old === code() ? wrong() : old })).body.error.code).toBe('wrong_code'); expect((await me.app('POST', '/confirm', { code: code() })).status).toBe(200); expect((await me.app('GET', '/me')).body.user.email).toBe('right@example.com');
  expect(me.cookies.has('bodyid_pending')).toBe(true); expect((await me.app('POST', '/confirm/send', { email: 'later@example.com' })).body.error.code).toBe('already_confirmed');
});
it('works when the mail provider is down, and unused accounts disappear after a week', async () => {
  const { Browser, db, eq, t } = await load(), { sweep } = await import('../src/server/services/privacy.ts'), all = async () => (await (await db()).select({ email: t.user.email }).from(t.user).where(eq(t.user.isAnonymous, false))).map((u) => u.email).sort();
  down = true; const me = await new Browser().signUp('late@example.com'); expect((await me.app('POST', '/confirm/send', {})).status).toBe(500); down = false; expect((await me.app('POST', '/confirm/send', {})).status).toBe(200);
  const everyone = ['first@example.com', 'late@example.com', 'right@example.com', 'second@example.com', 'third@example.com'], day = 86_400_000; await sweep(Date.now() + 6 * day); expect(await all()).toEqual(everyone); await sweep(Date.now() + 8 * day); expect(await all()).toEqual(['first@example.com', 'right@example.com', 'second@example.com']);
});
it('guests can look around without an email address', async () => { const { Browser } = await load(), g = new Browser(); await g.auth('/sign-in/anonymous', {}); expect((await g.app('POST', '/body/demo', { body: 'ida' })).status).toBe(200); });
