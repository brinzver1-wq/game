/** What someone sees first: the chosen piece as part of a complete outfit, never on a half-dressed body. */
import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { readGlb } from '@bodyid/engine';
import { db, t } from '../src/server/db/client.ts';
import { seedDemoStores } from '../src/server/demo.ts';
import { BODY, Browser, HOODIE, JEANS, NORRVIK, retailer, SECRET, SHOES, TEE, waitForJob } from './helpers.ts';

type Item = { productId: string; colour: string; size: string; source: string; tucked?: boolean; product: { name: string; store: { name: string } | null } };
const me = new Browser(), idOf = new Map<string, string>();
const SHIRT = { ...TEE, id: 'shirt-01', name: 'Poplin shirt', category: 'shirt', url: `${NORRVIK}/p/shirt-01`, fabric: 'poplin', formality: 3, colours: [{ name: 'White', hex: '#f4f4f0' }], sizes: TEE.sizes.map((s) => ({ ...s, garment: { ...s.garment, chest: s.garment.chest + 3, sleeve: 60 } })) };
const MEN = { ...JEANS, id: 'jean-m', name: 'Mens jean', department: 'men', url: `${NORRVIK}/p/jean-m` };
const TINY = { ...JEANS, id: 'jean-kid', name: 'Kids jean', url: `${NORRVIK}/p/jean-kid`, sizes: [{ label: '8 years', garment: { waist: 27, hip: 34, rise: 19, inseam: 58, thigh: 20 } }] };

beforeAll(async () => {
  await seedDemoStores();
  expect((await retailer(SECRET.norrvik, 'POST', '/products', { products: [{ ...TEE, department: 'unisex', construction: { tuckable: true } }, { ...JEANS, department: 'women' }, MEN, TINY, SHOES, SHIRT] })).status).toBe(200);
  expect((await retailer(SECRET.kiosk, 'POST', '/products', { products: [HOODIE] })).status).toBe(200);
  await me.signUp('look@example.com'); expect((await me.app('PUT', '/body', { input: BODY, consent: true })).status).toBe(200);
  for (const p of (await me.app('GET', '/products')).body.items) idOf.set(p.name, p.id);
});
const open = async (name: string, more = {}) => { const r = await me.app('POST', '/tryons', { productId: idOf.get(name), ...more }); expect(r.status).toBe(200); return r.body as { id: string; productId: string; items: Item[] }; };
const names = (s: { items: Item[] }, source?: string) => s.items.filter((i) => !source || i.source === source).map((i) => i.product.name).sort();

describe('the first look', () => {
  it('dresses the rest of the body in clothes from the same shop, in sizes that fit', async () => {
    const s = await open('Everyday tee', { colour: 'Ink', size: 'L' });
    expect(s.items[0]).toMatchObject({ productId: s.productId, colour: 'Ink', size: 'L', source: 'selected' }); // exactly what was chosen
    expect(names(s, 'suggested')).toEqual(['Court shoe', 'Straight jean']); // not the men's jean, not the children's one, nothing from another shop
    expect(s.items.find((i) => i.product.name === 'Straight jean')!.size).toBe('38');
  });
  it('tucks a top in when the trousers are what someone came to see', async () => {
    const s = await open('Straight jean'), top = s.items.find((i) => ['Everyday tee', 'Poplin shirt'].includes(i.product.name))!;
    expect(s.items[0].source).toBe('selected'); expect(top).toMatchObject({ source: 'suggested', tucked: true }); expect(names(s)).toHaveLength(3);
  });
  it('asks another connected shop only for what this one does not have', async () => {
    const s = await open('Corner hoodie'), from = Object.fromEntries(s.items.map((i) => [i.product.name, i.product.store!.name])); expect(from['Corner hoodie']).toBe('Kiosk 66');
    expect(names(s, 'suggested')).toEqual(['Court shoe', 'Straight jean']); expect(from['Straight jean']).toBe('Norrvik'); expect(s.items.map((i) => i.product.name)).toEqual(['Corner hoodie', 'Straight jean', 'Court shoe']);
  });
  it('never mixes demo products into the range of a real shop', async () => {
    const d = await db(), real = (yes: boolean) => d.update(t.retailer).set({ demo: !yes }).where(eq(t.retailer.slug, 'kiosk'));
    await real(true); try { expect(names(await open('Corner hoodie'))).toEqual(['Corner hoodie']); } finally { await real(false); }
  });
  it('uses clothes someone already has, in the size they have them', async () => {
    const w = await me.app('POST', '/wardrobe', { productId: idOf.get('Straight jean'), colour: 'Mid blue', size: '40' }); expect(w.status).toBe(201);
    const s = await open('Corner hoodie'); expect(s.items[1]).toMatchObject({ source: 'owned', size: '40', product: { name: 'Straight jean' } });
    expect((await me.app('DELETE', `/wardrobe/${w.body.id}`)).status).toBe(200);
  });
  it('keeps the pieces in order, and lets a new piece take the place of an old one', async () => {
    const s = await open('Everyday tee'), order = (v: { items: Item[] }) => v.items.map((i) => i.product.name), set = async (items: unknown[]) => (await me.app('PATCH', `/tryons/${s.id}`, { items })).body, strip = ({ productId, colour, size, source }: Item) => ({ productId, colour, size, source });
    expect(order(s)).toEqual(['Everyday tee', 'Straight jean', 'Court shoe']); expect(order(await set(s.items.map(strip)))).toEqual(order(s));
    const swapped = await set([...s.items.map(strip), { productId: idOf.get('Mens jean'), source: 'suggested' }]); expect(order(swapped)).toEqual(['Everyday tee', 'Court shoe', 'Mens jean']);
    expect((await me.app('PATCH', `/tryons/${s.id}`, { items: s.items.slice(1).map(strip) })).body.error.code).toBe('main_item_missing');
  });
  it('keeps the rest of the outfit when the same piece is compared in another size', async () => {
    const a = await open('Everyday tee', { size: 'M' }); await me.app('PATCH', `/tryons/${a.id}`, { items: a.items.filter((i) => i.product.name !== 'Court shoe').map(({ productId, colour, size, source }) => ({ productId, colour, size, source })) });
    const b = await open('Everyday tee', { size: 'L', like: a.id }); expect(b.items[0].size).toBe('L'); expect(names(b)).toEqual(['Everyday tee', 'Straight jean']);
    const other = await new Browser().signUp('other@example.com'); await other.app('PUT', '/body', { input: BODY, consent: true });
    expect((await other.app('POST', '/tryons', { productId: a.productId, like: a.id })).status).toBe(404); // someone else's try-on
  });
  it('can show and save the chosen piece without the rest', async () => {
    const s = await open('Everyday tee'), draw = async (only: boolean) => { const j = (await me.app('POST', `/tryons/${s.id}/render`, { only })).body; expect((await waitForJob(me, j.id)).status).toBe('completed'); return readGlb((await me.app('GET', `/jobs/${j.id}/result`)).body).meshes.map((m) => m.name.split(':')[0]); };
    expect(new Set(await draw(true))).toEqual(new Set([s.productId])); expect(new Set(await draw(false))).toEqual(new Set([s.productId, idOf.get('Straight jean'), 'shoes']));
    expect((await me.app('POST', '/outfits', { sessionId: s.id, name: 'Just the tee', only: true })).body.items.map((i: Item) => i.productId)).toEqual([s.productId]);
  });
});

it('stores the department of a product and gives it back', async () => {
  const list = (await retailer(SECRET.norrvik, 'GET', '/products')).body, of = (id: string) => (list.products ?? list.items).find((p: { id: string }) => p.id === id).department;
  expect(of('jean-m')).toBe('men'); expect(of('shoe-01') ?? null).toBeNull();
  expect((await retailer(SECRET.norrvik, 'POST', '/products', { products: [{ ...TEE, department: 'dogs' }] })).status).toBe(400);
});
