/** Nobody gets to see anyone else's body, results or products. */
import { beforeAll, describe, expect, it } from 'vitest';
import { db, t } from '../src/server/db/client.ts';
import { seedDemoStores } from '../src/server/demo.ts';
import { BODY, Browser, HOODIE, KIOSK, NORRVIK, PUBLIC, retailer, SECRET, TEE, waitForJob, widget } from './helpers.ts';

let ana: Browser, ben: Browser, sessionId = '', jobId = '', outfitId = '';
beforeAll(async () => {
  await seedDemoStores();
  await retailer(SECRET.norrvik, 'POST', '/products', { products: [TEE] }); await retailer(SECRET.kiosk, 'POST', '/products', { products: [HOODIE] });
  ana = await new Browser().signUp('ana@example.com'); ben = await new Browser().signUp('ben@example.com');
  await ana.app('PUT', '/body', { input: BODY, consent: true });
  const tee = (await ana.app('GET', '/products?q=tee')).body.items[0];
  sessionId = (await ana.app('POST', '/tryons', { productId: tee.id })).body.id; jobId = (await ana.app('POST', `/tryons/${sessionId}/render`, {})).body.id; await waitForJob(ana, jobId);
  outfitId = (await ana.app('POST', '/outfits', { sessionId, name: 'Mine' })).body.id;
});

describe('shoppers', () => {
  it('need to be signed in', async () => { for (const p of ['/me', '/outfits', `/tryons/${sessionId}`, `/jobs/${jobId}/result`, '/export', '/body/avatar.glb']) expect((await new Browser().app('GET', p)).status, p).toBe(401); });
  it('cannot open anything that belongs to someone else', async () => {
    for (const [m, p, body] of [['GET', `/tryons/${sessionId}`], ['PATCH', `/tryons/${sessionId}`, { items: [{ productId: 'x' }] }], ['POST', `/tryons/${sessionId}/render`, {}], ['POST', `/tryons/${sessionId}/outfits`, {}], ['POST', `/tryons/${sessionId}/return`], ['DELETE', `/tryons/${sessionId}`], ['GET', `/jobs/${jobId}`], ['GET', `/jobs/${jobId}/result`], ['PATCH', `/outfits/${outfitId}`, { name: 'x' }], ['POST', `/outfits/${outfitId}/open`], ['DELETE', `/outfits/${outfitId}`], ['POST', '/outfits', { sessionId, name: 'x' }]] as const) expect((await ben.app(m, p, body)).status, `${m} ${p}`).toBe(404);
    expect((await ana.app('GET', '/outfits')).body.items).toHaveLength(1);
  });
  it('are protected against requests from other websites', async () => {
    const evil = new Browser('https://evil.example'); for (const [k, v] of ana.cookies) evil.cookies.set(k, v);
    expect((await evil.app('DELETE', '/body')).status).toBe(403); expect((await evil.app('PATCH', '/me', { name: 'x' })).status).toBe(403);
    const none = new Browser(null); for (const [k, v] of ana.cookies) none.cookies.set(k, v); expect((await none.app('DELETE', '/body')).status).toBe(403);
    expect((await ana.app('GET', '/me')).body.body.version).toBe(1);
  });
  it('see their own hand-made products, others do not', async () => {
    const form = new FormData(); form.set('data', JSON.stringify({ name: 'Thrifted shirt', category: 'shirt', colour: '#6b7a5e', sizes: [{ label: 'M', garment: { chest: 56, length: 74 } }], owned: true }));
    const mine = await ana.app('POST', '/products', form); expect(mine.status).toBe(201);
    expect((await ana.app('GET', '/products?mine=1')).body.items).toHaveLength(1); expect((await ana.app('GET', '/wardrobe')).body.items).toHaveLength(1);
    expect((await ben.app('GET', '/products')).body.items.map((p: { name: string }) => p.name)).not.toContain('Thrifted shirt'); expect((await ben.app('GET', `/products/${mine.body.id}`)).status).toBe(404); expect((await ben.app('DELETE', `/products/${mine.body.id}`)).status).toBe(404); expect((await ben.app('POST', '/wardrobe', { productId: mine.body.id })).status).toBe(404);
    expect(JSON.stringify((await retailer(SECRET.norrvik, 'GET', '/products')).body)).not.toContain('Thrifted');
  });
  it('get clear answers to bad input', async () => {
    expect((await ana.app('PUT', '/body', { input: { ...BODY, heightCm: 30 } })).status).toBe(400); expect((await ana.app('PUT', '/body', { input: { ...BODY, measurements: { chest: 90, evil: 1 } } })).status).toBe(400);
    expect((await ana.app('GET', '/nothing/here')).status).toBe(404); expect((await ana.app('DELETE', '/me')).status).toBe(405);
  });
});

describe('guests', () => {
  it('can explore with a ready-made body but cannot store personal data', async () => {
    const g = new Browser(); expect((await g.auth('/sign-in/anonymous', {})).status).toBe(200);
    const b = await g.app('POST', '/body/demo', { body: 'theo' }); expect(b.body).toMatchObject({ method: 'demo' });
    expect((await g.app('PUT', '/body', { input: BODY, consent: true })).status).toBe(403); expect((await g.console('POST', '/stores', { name: 'Shop', website: 'https://shop.example' })).status).toBe(403);
    const tee = (await g.app('GET', '/products?q=tee')).body.items[0], s = await g.app('POST', '/tryons', { productId: tee.id }); expect(s.status).toBe(200);
    await g.signUp('guest-to-user@example.com'); const me = (await g.app('GET', '/me')).body; expect(me.user.guest).toBe(false); expect(me.body).toBeNull(); expect((await g.app('GET', '/tryons')).body.items).toHaveLength(1);
  });
});

describe('retailers', () => {
  it('need a valid key', async () => { for (const k of ['sk_wrong_wrong_wrong_wrong_wrong', PUBLIC.norrvik, '']) expect((await retailer(k, 'GET', '/products')).status).toBe(401); });
  it('only see and change their own products', async () => {
    expect((await retailer(SECRET.kiosk, 'GET', '/products/tee-01')).status).toBe(404); expect((await retailer(SECRET.kiosk, 'DELETE', '/products/tee-01')).status).toBe(404); expect((await retailer(SECRET.kiosk, 'GET', '/products')).body.products.map((p: { id: string }) => p.id)).toEqual(['hood-9']);
    expect((await widget(KIOSK, 'sessions', { key: PUBLIC.kiosk, productId: 'tee-01', returnUrl: KIOSK })).status).toBe(404);
  });
  it('can start a try-on only from their own websites and only back to them', async () => {
    const v = { key: PUBLIC.norrvik, productId: 'tee-01', returnUrl: `${NORRVIK}/p/tee-01` };
    expect((await widget('https://evil.example', 'sessions', v)).status).toBe(403); expect((await widget(null, 'sessions', v)).status).toBe(403); expect((await widget(NORRVIK, 'sessions', { ...v, returnUrl: 'https://evil.example/' })).body.error.code).toBe('return_url_not_allowed'); expect((await widget(NORRVIK, 'sessions', { ...v, returnUrl: 'javascript:alert(1)' })).status).toBe(400);
  });
  it('links work once, and only for a short time', async () => {
    const link = await widget(NORRVIK, 'sessions', { key: PUBLIC.norrvik, productId: 'tee-01', returnUrl: NORRVIK }), tok = link.body.url.split('/').pop();
    const both = await Promise.all([ana.redeem(tok), ben.redeem(tok)]); expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
    const old = await widget(NORRVIK, 'sessions', { key: PUBLIC.norrvik, productId: 'tee-01', returnUrl: NORRVIK }); await (await db()).update(t.handoff).set({ expiresAt: new Date(Date.now() - 1000) }); expect((await ana.redeem(old.body.url.split('/').pop())).status).toBe(410);
  });
  it('manage their store in the console, others cannot', async () => {
    const made = await ben.console('POST', '/stores', { name: 'Ben Studio', website: 'https://ben.example/shop' }); expect(made.status).toBe(201); expect(made.body.secret).toMatch(/^sk_/); const { id } = made.body.store; expect(made.body.store.origins).toEqual(['https://ben.example']);
    expect(JSON.stringify((await ben.console('GET', `/stores/${id}`)).body)).not.toContain(made.body.secret); expect((await ana.console('GET', `/stores/${id}`)).status).toBe(404); expect((await ana.console('POST', `/stores/${id}/secret`)).status).toBe(404);
    expect((await retailer(made.body.secret, 'GET', '/store')).body.name).toBe('Ben Studio'); const next = (await ben.console('POST', `/stores/${id}/secret`)).body.secret; expect((await retailer(made.body.secret, 'GET', '/store')).status).toBe(401); expect((await retailer(next, 'GET', '/store')).status).toBe(200);
    expect(JSON.stringify(await (await db()).select().from(t.retailer))).not.toContain(next); // only a hash is stored
    const demo = (await ana.console('GET', '/stores')).body.stores.find((s: { name: string }) => s.name === 'Norrvik'); expect(demo.readOnly).toBe(true); expect((await ana.console('POST', `/stores/${demo.id}/secret`)).status).toBe(403);
  });
  it('stay out of the public list until they are checked, except for people who used their button', async () => {
    const owner = new Browser(), stranger = new Browser(), visitor = new Browser(), site = 'https://new-shop.example'; await owner.signUp('new-shop@example.com'); await stranger.signUp('stranger@example.com'); await visitor.signUp('visitor@example.com'); await visitor.app('PUT', '/body', { input: BODY, consent: true });
    const { store } = (await owner.console('POST', '/stores', { name: 'New shop', website: site })).body; await owner.console('POST', `/stores/${store.id}/products`, { products: [{ ...TEE, url: `${site}/tee` }] });
    const sees = async (b: Browser) => ({ products: (await b.app('GET', `/products?store=${store.id}`)).body.items.length as number, listed: (await b.app('GET', '/stores')).body.items.some((s: { id: string }) => s.id === store.id) as boolean });
    expect(await sees(owner)).toEqual({ products: 1, listed: true }); expect(await sees(stranger)).toEqual({ products: 0, listed: false }); expect(await sees(visitor)).toEqual({ products: 0, listed: false });
    const link = await widget(site, 'sessions', { key: store.publishableKey, productId: 'tee-01', returnUrl: `${site}/tee` }); expect((await visitor.redeem(link.body.url.split('/').pop())).status).toBe(200);
    expect(await sees(visitor)).toEqual({ products: 1, listed: true }); expect(await sees(stranger)).toEqual({ products: 0, listed: false });
  });
  it('get told what is wrong with a product', async () => {
    const r = await retailer(SECRET.norrvik, 'POST', '/products', { products: [{ ...TEE, colours: [{ name: 'Ink', hex: 'blue' }] }] }); expect(r.status).toBe(400); expect(r.body.error.issues[0].path).toBe('products.0.colours.0.hex');
    expect((await retailer(SECRET.norrvik, 'POST', '/products', { products: [{ ...TEE, sizes: [{ label: 'M', garment: { chest: 500 } }] }] })).status).toBe(400); expect((await retailer(SECRET.norrvik, 'POST', '/products', { products: [TEE, TEE] })).body.error.code).toBe('duplicate_ids'); expect((await retailer(SECRET.norrvik, 'POST', '/products', { products: [{ ...TEE, url: 'http://plain.example/x' }] })).status).toBe(400);
  });
});
