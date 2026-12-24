/** Adapters for outside services, tested against stand-in servers. The live services were not called. */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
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
    const pic = { data: await jpeg(), mime: 'image/jpeg' }, r = await bodygramProvider.measure({ basics: { block: 'female', heightCm: 170, weightKg: 64 }, front: pic, right: pic }); expect(r.measurements).toEqual({ chest: 91.2, waist: 74.1 });
    expect(seen.at(-1)).toMatchObject({ url: '/api/orgs/org_1/scans', body: { photoScan: { height: 1700, weight: 64000 } } }); answer = () => ({ body: { entry: { status: 'failure' } } }); await expect(bodygramProvider.measure({ basics: { block: 'female', heightCm: 170 }, front: pic, right: pic })).rejects.toThrow();
  });
});
describe('object storage', () => {
  it('signs requests like the AWS example', async () => {
    const { signS3 } = await import('../src/server/storage.ts'); // "GET Object" example from the AWS Signature Version 4 documentation
    const h = signS3({ bucket: 'examplebucket', endpoint: '', region: 'us-east-1', key: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }, 'GET', new URL('https://examplebucket.s3.amazonaws.com/test.txt'), '', new Date('2013-05-24T00:00:00Z'), { range: 'bytes=0-9' });
    expect(h.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
});
describe('product pictures', () => {
  it('are never fetched from internal addresses', async () => { const { fetchImage, isPrivateAddress } = await import('../src/server/images.ts'); for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1']) expect(isPrivateAddress(ip), ip).toBe(true); expect(isPrivateAddress('93.184.216.34')).toBe(false); expect(await fetchImage('https://localhost/x.png')).toBeNull(); expect(await fetchImage('http://169.254.169.254/latest/meta-data')).toBeNull(); expect(await fetchImage('file:///etc/passwd')).toBeNull(); });
  it('give the fabric colour, not the background', async () => { const { mainColour } = await import('../src/server/images.ts'), svg = '<svg width="400" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="400" height="500" fill="#f4f4f4"/><rect x="100" y="90" width="200" height="320" rx="20" fill="#7a2230"/><rect x="180" y="150" width="40" height="30" fill="#ffffff"/></svg>'; const c = await mainColour(await sharp(Buffer.from(svg)).png().toBuffer()); const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); expect(Math.hypot(r - 0x7a, g - 0x22, b - 0x30)).toBeLessThan(14); });
});
