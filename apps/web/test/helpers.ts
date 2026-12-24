import { appApi, redeemLink } from '../src/server/api/app.ts';
import { consoleApi } from '../src/server/api/console.ts';
import { retailerApi, widgetEvents, widgetReturns, widgetSessions } from '../src/server/api/v1.ts';
import { authHandler } from '../src/server/auth.ts';
import { route } from '../src/server/http.ts';

export const APP = 'http://localhost:3000', NORRVIK = 'http://localhost:4001', KIOSK = 'http://localhost:4002';
export const SECRET = { norrvik: 'sk_test_norrvik_0000000000000000', kiosk: 'sk_test_kiosk66_0000000000000000' }, PUBLIC = { norrvik: 'pk_demo_norrvik_publishable', kiosk: 'pk_demo_kiosk66_publishable' };
type Any = any; // eslint-disable-line -- answers are checked by the tests themselves
export interface Answer { status: number; body: Any; headers: Headers }

/** Next.js hands our routes a wrapper around each request, which behaves differently in places. Node 24 refuses to copy it, for example. */
const wrapped = (r: Request): Request => new Proxy(r, { get: (o, key) => { const v = Reflect.get(o, key, o); return typeof v === 'function' ? v.bind(o) : v; } });
/** A browser: remembers cookies and sends the same headers a real one would. */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly origin: string | null;
  constructor(origin: string | null = APP) { this.origin = origin; }
  async request(handler: (r: Request) => Promise<Response>, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> {
    const form = body instanceof FormData;
    const r = await handler(wrapped(new Request(APP + path, { method, headers: { ...(this.origin && { origin: this.origin }), ...(this.cookies.size && { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') }), ...(body !== undefined && !form && { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : form ? body : JSON.stringify(body) })));
    for (const c of r.headers.getSetCookie()) { const [pair, ...attrs] = c.split(';'), i = pair.indexOf('='), name = pair.slice(0, i), value = pair.slice(i + 1); if (!value || attrs.some((a) => /max-age=0$/i.test(a.trim()))) this.cookies.delete(name); else this.cookies.set(name, value); }
    const data = new Uint8Array(await r.arrayBuffer()), json = r.headers.get('content-type')?.includes('json'); return { status: r.status, headers: r.headers, body: json ? JSON.parse(new TextDecoder().decode(data)) : data };
  }
  app(method: string, path: string, body?: unknown) { return this.request((r) => appApi(r, undefined), method, `/api/app${path}`, body); }
  console(method: string, path: string, body?: unknown) { return this.request((r) => consoleApi(r, undefined), method, `/api/console${path}`, body); }
  auth(path: string, body?: unknown) { return this.request(authHandler, body === undefined ? 'GET' : 'POST', `/api/auth${path}`, body); }
  redeem(token: string) { return this.request((r) => route((q) => redeemLink(q))(r, undefined), 'POST', '/api/redeem', { token }); }
  async signUp(email: string, name = 'Test') { const r = await this.auth('/sign-up/email', { email, name, password: 'correct horse battery', adultConfirmedAt: new Date().toISOString() }); if (r.status !== 200) throw new Error(`sign-up: ${r.status} ${JSON.stringify(r.body)}`); return this; }
}
const server = new Browser(null);
/** Server-to-server call from a shop. */
export const retailer = (secret: string, method: string, path: string, body?: unknown) => server.request((r) => retailerApi(r, undefined), method, `/api/v1${path}`, body, { authorization: `Bearer ${secret}` });
/** Call from the shop's web page. */
export const widget = (origin: string | null, path: 'sessions' | 'events' | 'returns', body: unknown) => new Browser(origin).request({ sessions: widgetSessions, events: widgetEvents, returns: widgetReturns }[path], 'POST', `/api/v1/widget/${path}`, body);

export const BODY = { block: 'female', heightCm: 170, weightKg: 64, measurements: { chest: 90, waist: 73, hips: 99 } };
export const TEE = {
  id: 'tee-01', name: 'Everyday tee', brand: 'Norrvik', category: 't-shirt', url: `${NORRVIK}/p/tee-01`, price: { amount: 29, currency: 'EUR' }, images: [], fit: 'regular', fabric: 'jersey', styles: ['minimalist', 'casual'],
  colours: [{ name: 'Ecru', hex: '#e9e4d6' }, { name: 'Ink', hex: '#1d2430' }],
  sizes: [{ label: 'S', garment: { chest: 47, length: 66, shoulder: 41, sleeve: 20 } }, { label: 'M', garment: { chest: 50, length: 68, shoulder: 43, sleeve: 21 } }, { label: 'L', garment: { chest: 54, length: 70, shoulder: 45, sleeve: 22 } }],
};
export const JEANS = {
  id: 'jean-01', name: 'Straight jean', brand: 'Norrvik', category: 'jeans', url: `${NORRVIK}/p/jean-01`, images: [], fit: 'regular', fabric: 'denim', styles: ['minimalist', 'casual'], colours: [{ name: 'Mid blue', hex: '#3f5f86' }],
  sizes: [{ label: '36', garment: { waist: 37, hip: 50, rise: 27, inseam: 78, thigh: 30, knee: 22, hem: 20 } }, { label: '38', garment: { waist: 39, hip: 52, rise: 27.5, inseam: 78, thigh: 31, knee: 22.5, hem: 20 } }, { label: '40', garment: { waist: 41, hip: 54, rise: 28, inseam: 79, thigh: 32, knee: 23, hem: 20.5 } }],
};
export const SHOES = { id: 'shoe-01', name: 'Court shoe', brand: 'Norrvik', category: 'shoes', url: `${NORRVIK}/p/shoe-01`, images: [], styles: ['minimalist', 'casual'], colours: [{ name: 'White', hex: '#f2f1ec', shoe: { upper: '#f2f1ec' } }], sizes: ['38', '39', '40'].map((label) => ({ label })) };
export const HOODIE = { id: 'hood-9', name: 'Corner hoodie', brand: 'Kiosk 66', category: 'hoodie', url: `${KIOSK}/goods/hood-9`, images: [], fit: 'oversized', styles: ['streetwear', 'oversized'], colours: [{ name: 'Ash', hex: '#a9a9a6' }], sizes: [{ label: '1', body: { chest: [84, 92] } }, { label: '2', body: { chest: [92, 100] } }, { label: '3', body: { chest: [100, 110] } }] };

export async function waitForJob(b: Browser, id: string, seconds = 45): Promise<Any> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) { const { body } = await b.app('GET', `/jobs/${id}`); if (body.status === 'completed' || body.status === 'failed') return body; await new Promise((r) => setTimeout(r, 150)); }
  throw new Error('The job did not finish');
}
