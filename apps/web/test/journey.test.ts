/** The whole story, on the API level: account, body, shop, try-on, outfit, save, second shop with the same body. */
import { beforeAll, describe, expect, it } from 'vitest';
import { readGlb } from '@bodyid/engine';
import { seedDemoStores } from '../src/server/demo.ts';
import { partnerFor } from '../src/server/services/tryon.ts';
import { BODY, Browser, HOODIE, JEANS, KIOSK, NORRVIK, PUBLIC, retailer, SECRET, SHOES, TEE, waitForJob, widget } from './helpers.ts';

beforeAll(async () => {
  await seedDemoStores();
  expect((await retailer(SECRET.norrvik, 'POST', '/products', { products: [TEE, JEANS, SHOES] })).body).toEqual({ created: 3, updated: 0 });
  expect((await retailer(SECRET.kiosk, 'POST', '/products', { products: [HOODIE] })).status).toBe(200);
});
const tokenOf = (url: string) => new URL(url).pathname.split('/').pop()!;

describe('main journey', () => {
  const me = new Browser(); let sessionId = '';

  it('keeps the chosen product while someone signs up and builds a body', async () => {
    const link = await widget(NORRVIK, 'sessions', { key: PUBLIC.norrvik, productId: 'tee-01', colour: 'Ink', returnUrl: `${NORRVIK}/p/tee-01?ref=mail` });
    expect(link.status).toBe(201); expect(link.body.url).toMatch(/^http:\/\/localhost:3000\/t\/[\w-]{32}$/); // nothing readable in the address
    expect((await me.redeem(tokenOf(link.body.url))).body.next).toBe('/start');
    await me.signUp('ana@example.com', 'Ana');
    expect((await me.app('POST', '/handoff')).body.error.code).toBe('no_body');
    expect((await me.app('PUT', '/body', { input: BODY })).body.error.code).toBe('consent_required');
    const b = await me.app('PUT', '/body', { input: BODY, consent: true });
    expect(b.status).toBe(200); expect(b.body.version).toBe(1); expect(b.body.measurements.waist).toMatchObject({ source: 'given' }); expect(b.body.measurements.thigh.source).toBe('estimated');
    const s = await me.app('POST', '/handoff'); expect(s.status).toBe(200); sessionId = s.body.sessionId;
    expect((await me.app('POST', '/handoff')).status).toBe(410);
  });

  it('opens with the right product, colour and a recommended size, as part of a complete look', async () => {
    const { body: s } = await me.app('GET', `/tryons/${sessionId}`);
    expect(s.items[0]).toMatchObject({ colour: 'Ink', size: 'M', source: 'selected' }); expect(s.items.slice(1).map((i: { source: string }) => i.source)).toEqual(['suggested', 'suggested']); expect(s.store.name).toBe('Norrvik');
    expect(s.items[0].report).toMatchObject({ recommended: 'M', basis: 'garment' });
  });

  it('drapes the garment on the body and reuses the result', async () => {
    const j = await me.app('POST', `/tryons/${sessionId}/render`, {}); expect(j.body).toMatchObject({ provider: 'drape-3d', demo: false });
    const done = await waitForJob(me, j.body.id); expect(done.status).toBe('completed');
    const file = await me.app('GET', `/jobs/${j.body.id}/result`), { meshes } = readGlb(file.body); expect(meshes.some((m) => m.pos.length > 3000)).toBe(true); expect(file.headers.get('cache-control')).toContain('private');
    expect((await me.app('POST', `/tryons/${sessionId}/render`, {})).body.id).toBe(j.body.id);
  });

  it('suggests an outfit from the catalogue and wears it', async () => {
    const { body } = await me.app('POST', `/tryons/${sessionId}/outfits`, { preset: 'minimalist' });
    expect(body.outfits.length).toBeGreaterThan(0); const picks = body.outfits[0].items; expect(picks.map((p: { product: { name: string } }) => p.product.name).sort()).toEqual(['Court shoe', 'Straight jean']);
    for (const p of picks) expect(p).toMatchObject({ source: 'suggested', reason: expect.stringMatching(/\w/) });
    const { body: before } = await me.app('GET', `/tryons/${sessionId}`);
    const s = await me.app('PATCH', `/tryons/${sessionId}`, { items: [...before.items, ...picks].map(({ productId, colour, size, source }) => ({ productId, colour, size, source })) });
    expect(s.status).toBe(200); expect(s.body.items).toHaveLength(3);
    const done = await waitForJob(me, (await me.app('POST', `/tryons/${sessionId}/render`, {})).body.id); expect(done.status).toBe('completed');
  });

  it('saves the look and goes back to the shop with only size and colour', async () => {
    const o = await me.app('POST', '/outfits', { sessionId, name: 'Friday' }); expect(o.status).toBe(201); expect(o.body.items).toHaveLength(3);
    expect((await me.app('GET', '/outfits')).body.items[0].name).toBe('Friday');
    const { body: back } = await me.app('POST', `/tryons/${sessionId}/return`), u = new URL(back.url); expect(u.origin + u.pathname).toBe(`${NORRVIK}/p/tee-01`); expect(u.searchParams.get('ref')).toBe('mail');
    const claim = await widget(NORRVIK, 'returns', { key: PUBLIC.norrvik, token: u.searchParams.get('bodyid') }); expect(claim.body).toEqual({ productId: 'tee-01', size: 'M', colour: 'Ink' });
    expect((await widget(NORRVIK, 'returns', { key: PUBLIC.norrvik, token: u.searchParams.get('bodyid') })).status).toBe(410);
  });

  it('uses the same body in a second shop with another kind of size chart', async () => {
    const link = await widget(KIOSK, 'sessions', { key: PUBLIC.kiosk, productId: 'hood-9', returnUrl: `${KIOSK}/goods/hood-9` }), { next } = (await me.redeem(tokenOf(link.body.url))).body; expect(next).toMatch(/^\/try\/try_/); // straight to the studio, no new profile
    const { body: s } = await me.app('GET', `/tryons/${next.split('/').pop()}`); expect(s.store.name).toBe('Kiosk 66'); expect(s.items[0].report.basis).toBe('body-chart'); expect(s.items[0].size).toBe('1');
    expect((await me.app('GET', '/me')).body.body.version).toBe(1); expect((await me.app('GET', '/stores')).body.items.filter((x: { connectedAt: string | null }) => x.connectedAt)).toHaveLength(2);
    expect((await waitForJob(me, (await me.app('POST', `/tryons/${s.id}/render`, {})).body.id)).status).toBe('completed');
  });

  it('keeps every try-on, finds the pair worth comparing and forgets one on request', async () => {
    const list = (await me.app('GET', '/tryons')).body; expect(list.more).toBe(false); expect(list.items.map((r: { store: string }) => r.store)).toEqual(['Kiosk 66', 'Norrvik']);
    const [kiosk, norrvik] = list.items, older = (await me.app('GET', `/tryons?before=${encodeURIComponent(kiosk.updatedAt)}`)).body.items; expect(older.map((r: { id: string }) => r.id)).toEqual([norrvik.id]); expect((await me.app('GET', '/tryons?before=yesterday')).status).toBe(400);
    // Two hoodies are equally close to the T-shirt, so the one tried on last is offered. The hoodie itself is compared with the T-shirt, not with its twin.
    const twin = (await me.app('POST', '/tryons', { productId: (await me.app('GET', '/products?q=hood')).body.items[0].id, size: '2' })).body, view = (await me.app('GET', `/tryons/${norrvik.id}`)).body, all = (await me.app('GET', '/tryons')).body.items;
    expect(partnerFor(view, all)).toBe(twin.id); expect(partnerFor(twin, all)).toBe(norrvik.id);
    const job = (await me.app('POST', `/tryons/${twin.id}/render`, {})).body; expect((await waitForJob(me, job.id)).status).toBe('completed');
    expect((await me.app('DELETE', `/tryons/${twin.id}`)).status).toBe(200); expect((await me.app('GET', `/tryons/${twin.id}`)).status).toBe(404); expect((await me.app('GET', `/jobs/${job.id}/result`)).status).toBe(404); expect((await me.app('GET', '/tryons')).body.items).toHaveLength(2);
    expect((await me.app('GET', '/outfits')).body.items).toHaveLength(1); // saved looks stay
  });

  it('shows the shop numbers, not people', async () => {
    const a = (await retailer(SECRET.norrvik, 'GET', '/analytics')).body; expect(a.totals).toMatchObject({ tryon_opened: 1, tryon_completed: 1, outfit_saved: 1, returned_to_store: 1 });
    const text = JSON.stringify([a, (await retailer(SECRET.norrvik, 'GET', '/tryons')).body]); for (const secret of ['ana@example.com', 'Ana', 'waist', 'heightCm', 'usr_']) expect(text).not.toContain(secret);
  });
});
