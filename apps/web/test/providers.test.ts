/** Adapters for outside services, tested against stand-in servers. The live services were not called. */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

type Reply = { status?: number; body: unknown }; const seen: { url: string; method: string; headers: IncomingMessage['headers']; body: Record<string, any> }[] = []; let answer: (path: string) => Reply = () => ({ body: {} }), server: Server; // eslint-disable-line
beforeAll(async () => {
  server = createServer((req, res) => { let s = ''; req.on('data', (c) => { s += c; }); req.on('end', () => { seen.push({ url: req.url!, method: req.method!, headers: req.headers, body: s ? JSON.parse(s) : {} }); const r = answer(req.url!); res.writeHead(r.status ?? 200, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.body)); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, { FASHN_API_KEY: 'fa-test', FASHN_BASE_URL: base, BODYGRAM_API_KEY: 'bg-test', BODYGRAM_ORG_ID: 'org_1', BODYGRAM_BASE_URL: base }); vi.resetModules();
});
afterAll(() => new Promise((r) => server.close(r)));
const jpeg = async () => new Uint8Array(await sharp({ create: { width: 40, height: 60, channels: 3, background: '#888888' } }).jpeg().toBuffer());

describe('FASHN', () => {
  it('sends the documented request and understands the answers', async () => {
    const { fashnProvider } = await import('../src/server/providers/fashn.ts'), { providerFor } = await import('../src/server/providers/index.ts'); expect(providerFor('photo').id).toBe('fashn'); // chosen over the demo as soon as a key exists
    answer = () => ({ body: { id: 'p-1', error: null } }); const pic = { data: await jpeg(), mime: 'image/jpeg' };
    const { jobId } = await fashnProvider.generateTryOn({ items: [{ product: { category: 'jeans' } }], photo: pic, productImage: pic } as never); expect(jobId).toBe('p-1');
    const r = seen.at(-1)!; expect(r).toMatchObject({ method: 'POST', url: '/v1/run' }); expect(r.headers.authorization).toBe('Bearer fa-test'); expect(r.body).toMatchObject({ model_name: 'tryon-v1.6', inputs: { category: 'bottoms', return_base64: true, moderation_level: 'conservative' } }); expect(r.body.inputs.model_image).toMatch(/^data:image\/jpeg;base64,/);
    answer = () => ({ body: { id: 'p-1', status: 'processing', output: null, error: null } }); expect((await fashnProvider.getJobStatus('p-1')).status).toBe('processing');
    answer = () => ({ body: { id: 'p-1', status: 'completed', output: [`data:image/jpeg;base64,${Buffer.from(pic.data).toString('base64')}`], error: null } }); const done = await fashnProvider.getJobStatus('p-1'); expect(done.status).toBe('completed'); expect(done.result!.data.length).toBe(pic.data.length);
    answer = () => ({ body: { id: 'p-1', status: 'failed', output: null, error: { name: 'PoseError', message: 'internal detail' } } }); const bad = await fashnProvider.getJobStatus('p-1'); expect(bad.status).toBe('failed'); expect(bad.error).toMatch(/whole body in view/); expect(bad.error).not.toContain('internal detail');
    answer = () => ({ status: 401, body: { error: 'Unauthorized' } }); await expect(fashnProvider.getJobStatus('p-1')).rejects.toThrow('401');
  });
});
describe('Bodygram', () => {
  it('converts millimetres to our measurements', async () => {
    const { bodygramProvider } = await import('../src/server/providers/body/index.ts'); answer = () => ({ body: { entry: { status: 'success', measurements: [{ name: 'bustGirth', unit: 'mm', value: 912 }, { name: 'waistGirth', unit: 'mm', value: 741 }, { name: 'unknownThing', unit: 'mm', value: 500 }] } } });
    const pic = { data: await jpeg(), mime: 'image/jpeg' }, r = await bodygramProvider.measure({ basics: { block: 'neutral', heightCm: 170, weightKg: 64 }, age: 41, scanAs: 'male', front: pic, right: pic }); expect(r.measurements).toEqual({ chest: 91.2, waist: 74.1 });
    expect(seen.at(-1)).toMatchObject({ url: '/api/orgs/org_1/scans', body: { photoScan: { height: 1700, weight: 64000, age: 41, gender: 'male' } } }); answer = () => ({ body: { entry: { status: 'failure' } } }); await expect(bodygramProvider.measure({ basics: { block: 'female', heightCm: 170, weightKg: 64 }, age: 41, scanAs: 'female', front: pic, right: pic })).rejects.toThrow();
  });
});
describe('with both services connected', () => {
  const upright = async () => { const f = new FormData(); f.set('file', new File([new Uint8Array(await sharp({ create: { width: 700, height: 1200, channels: 3, background: '#9a8f85' } }).jpeg().toBuffer())], 'me.jpg', { type: 'image/jpeg' })); return f; };
  it('photos go to a company only after a permission that names it, and only what is needed', async () => {
    const { BODY, Browser, waitForJob } = await import('./helpers.ts'), me = await new Browser().signUp('kai@example.com', 'Kai'); await me.app('PUT', '/body', { input: BODY, consent: true }); await me.app('POST', '/consent', { kind: 'body-photos', granted: true });
    const calls = () => seen.filter((r) => r.method === 'POST').length, before = calls(); expect((await me.app('GET', '/me')).body.services).toMatchObject({ bodyScan: { id: 'bodygram' }, photoTryOn: { id: 'fashn', demo: false, external: true } });
    // Body scan: nothing is sent without age, weight and permission. The two photos are gone right after.
    for (const v of ['front', 'right']) expect((await me.app('PUT', `/photos/${v}`, await upright())).status).toBe(200);
    const scan = { block: 'neutral', heightCm: 170, weightKg: 64, age: 41, scanAs: 'female' }; const missing = await me.app('POST', '/body/measure', { block: 'female', heightCm: 170 }); expect(missing.status).toBe(400); expect(missing.body.error.issues.map((i: { path: string }) => i.path).sort()).toEqual(['age', 'scanAs', 'weightKg']);
    expect((await me.app('POST', '/body/measure', scan)).body.error.code).toBe('consent_required'); expect(calls()).toBe(before);
    await me.app('POST', '/consent', { kind: 'external-scan', granted: true }); answer = () => ({ body: { entry: { status: 'success', measurements: [{ name: 'bustGirth', unit: 'mm', value: 905 }] } } });
    expect((await me.app('POST', '/body/measure', scan)).body.measurements).toEqual({ chest: 90.5 }); expect((await me.app('GET', '/me')).body.photos).toHaveLength(0); expect(JSON.stringify(seen.at(-1)!.body)).not.toMatch(/kai|example/i);
    // Photo try-on: the permission for the scan does not count here.
    const form = await upright(); form.set('data', JSON.stringify({ name: 'Found shirt', category: 'shirt', colour: '#6b7a5e', sizes: [{ label: 'M', garment: { chest: 56, length: 74 } }], mayUseImage: true })); const shirt = (await me.app('POST', '/products', form)).body, s = (await me.app('POST', '/tryons', { productId: shirt.id })).body, go = (again?: boolean) => me.app('POST', `/tryons/${s.id}/render`, { kind: 'photo', again });
    await me.app('PUT', '/photos/tryon', await upright()); const sent = calls(); expect((await go()).body.error.code).toBe('consent_required'); expect(calls()).toBe(sent);
    await me.app('POST', '/consent', { kind: 'external-photo', granted: true }); const out = `data:image/jpeg;base64,${Buffer.from(await jpeg()).toString('base64')}`; answer = (p) => ({ body: p === '/v1/run' ? { id: `p-${calls()}`, error: null } : { status: 'completed', output: [out], error: null } });
    const first = await waitForJob(me, (await go()).body.id); expect(first).toMatchObject({ status: 'completed', demo: false, provider: 'fashn' }); const run = seen.findLast((r) => r.url === '/v1/run')!; expect(Object.keys(run.body.inputs).sort()).toEqual(['category', 'garment_image', 'mode', 'model_image', 'moderation_level', 'output_format', 'return_base64', 'seed']);
    // Opening the page again costs nothing, asking for another picture does.
    const paid = calls(); expect((await go()).body.id).toBe(first.id); expect(calls()).toBe(paid); const second = await waitForJob(me, (await go(true)).body.id); expect(second.id).not.toBe(first.id); expect(calls()).toBe(paid + 1); expect(seen.findLast((r) => r.url === '/v1/run')!.body.inputs.seed).not.toBe(run.body.inputs.seed);
    // Without a picture of the product nobody is sent anywhere.
    const plain = new FormData(); plain.set('data', JSON.stringify({ name: 'No picture', category: 'shirt', sizes: [{ label: 'M', garment: { chest: 56 } }] })); const bare = (await me.app('POST', '/tryons', { productId: (await me.app('POST', '/products', plain)).body.id })).body; expect((await me.app('POST', `/tryons/${bare.id}/render`, { kind: 'photo' })).body.error.code).toBe('no_product_picture');
    // Taking the permission back removes the pictures made with it, and nothing more can be sent.
    await me.app('POST', '/consent', { kind: 'external-photo', granted: false }); for (const j of [first, second]) expect((await me.app('GET', `/jobs/${j.id}/result`)).status).toBe(404); expect((await go(true)).body.error.code).toBe('consent_required');
  });
  it('another company has to be agreed to again', async () => {
    const { db, t } = await import('../src/server/db/client.ts'), { consents, recordConsent } = await import('../src/server/services/profile.ts'), { eq } = await import('drizzle-orm'), d = await db(), [u] = await d.select().from(t.user).where(eq(t.user.email, 'kai@example.com'));
    await recordConsent(u.id, 'external-photo', true); expect((await consents(u.id))['external-photo']).toMatchObject({ granted: true, textVersion: expect.stringMatching(/ fashn$/) });
    await d.update(t.consent).set({ textVersion: '2026-12-24 some-other-service' }).where(eq(t.consent.kind, 'external-photo')); expect((await consents(u.id))['external-photo'].granted).toBe(false);
  });
});
describe('object storage', () => {
  it('signs requests like the AWS example', async () => {
    const { signS3 } = await import('../src/server/storage.ts'); // "GET Object" example from the AWS Signature Version 4 documentation
    const h = signS3({ bucket: 'examplebucket', endpoint: '', region: 'us-east-1', key: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }, 'GET', new URL('https://examplebucket.s3.amazonaws.com/test.txt'), '', new Date('2013-05-24T00:00:00Z'), { range: 'bytes=0-9' });
    expect(h.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
});
describe('the demo photo mode', () => {
  it('says inside the picture that no AI was used, also on a server without fonts', async () => {
    const { mockPhotoProvider: demo } = await import('../src/server/providers/mock-photo.ts'), { jobId } = await demo.generateTryOn({ photo: { data: await jpeg(), mime: 'image/jpeg' } } as never);
    const s = await vi.waitFor(async () => { const r = await demo.getJobStatus(jobId); if (r.status !== 'completed') throw new Error(r.status); return r; }, { timeout: 5000, interval: 200 });
    const banner = (input: Parameters<typeof sharp>[0]) => sharp(input).extract({ left: 0, top: 1104, width: 900, height: 96 }).removeAlpha().greyscale().raw().toBuffer(), [made, label] = await Promise.all([banner(Buffer.from(s.result!.data)), banner(path.join(import.meta.dirname, '../assets/demo-label.png'))]);
    expect(made.length).toBe(label.length); expect(made.reduce((n, v, i) => n + Math.abs(v - label[i]), 0) / made.length).toBeLessThan(4); expect(label.some((v) => v < 60)).toBe(true);
  });
});
describe('product pictures', () => {
  it('are never fetched from internal addresses', async () => {
    const { fetchImage, isPrivateAddress } = await import('../src/server/images.ts');
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '::', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2002:a00:1::', 'nonsense']) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']) expect(isPrivateAddress(ip), ip).toBe(false);
    // The name is checked at the moment of connecting: this server must never see a visitor.
    let visits = 0; const trap = createServer().on('connection', () => { visits++; }); await new Promise<void>((r) => trap.listen(0, r)); const { port } = trap.address() as AddressInfo;
    for (const u of [`https://localhost:${port}/x.png`, `https://127.0.0.1:${port}/x.png`, `https://[::1]:${port}/x.png`, `https://[::ffff:127.0.0.1]:${port}/x.png`, `https://2130706433:${port}/x.png`, `http://localhost:${port}/x.png`, 'file:///etc/passwd', 'nonsense']) expect(await fetchImage(u), u).toBeNull();
    expect(visits).toBe(0); await new Promise((r) => trap.close(r));
  });
  it('are loaded with limits, and redirects are not followed', async () => {
    const png = await jpeg(), shop = createServer((q, r) => { if (q.url === '/ok.jpg') { r.writeHead(200, { 'content-type': 'image/jpeg' }); r.end(png); } else if (q.url === '/moved.jpg') { r.writeHead(302, { location: '/ok.jpg' }); r.end(); } else if (q.url === '/huge.jpg') { r.writeHead(200, { 'content-type': 'image/jpeg' }); const more = () => { while (!r.destroyed && r.write(Buffer.alloc(1 << 20))); }; r.on('drain', more); more(); } else { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<p>'); } });
    await new Promise<void>((r) => shop.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${(shop.address() as AddressInfo).port}`, old = process.env.DEMO_NORRVIK_URL; process.env.DEMO_NORRVIK_URL = base; vi.resetModules();
    const { fetchImage } = await import('../src/server/images.ts'); expect(await fetchImage(`${base}/ok.jpg`)).toMatchObject({ mime: 'image/jpeg' }); for (const f of ['moved.jpg', 'huge.jpg', 'page.html']) expect(await fetchImage(`${base}/${f}`), f).toBeNull();
    // Without the demo shops there is no exception for their addresses.
    process.env.BODYID_DEMO = '0'; vi.resetModules(); expect(await (await import('../src/server/images.ts')).fetchImage(`${base}/ok.jpg`)).toBeNull(); delete process.env.BODYID_DEMO;
    if (old === undefined) delete process.env.DEMO_NORRVIK_URL; else process.env.DEMO_NORRVIK_URL = old; vi.resetModules(); shop.closeAllConnections(); await new Promise((r) => shop.close(r));
  });
  it('give the fabric colour, not the background', async () => { const { mainColour } = await import('../src/server/images.ts'), svg = '<svg width="400" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="500" fill="#f4f4f4"/><rect x="100" y="90" width="200" height="320" rx="20" fill="#7a2230"/><rect x="180" y="150" width="40" height="30" fill="#ffffff"/></svg>'; const c = await mainColour(await sharp(Buffer.from(svg)).png().toBuffer()); const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); expect(Math.hypot(r - 0x7a, g - 0x22, b - 0x30)).toBeLessThan(14); });
});
