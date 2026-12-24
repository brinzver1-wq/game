/**
 * The server of BODY ID inside a page. Routes, services, database schema and the public API are the real ones from `src/server`.
 * This file only does what the web framework does otherwise: hand over requests, keep the cookie, and start everything.
 */
import { CATALOGUE } from '../../../stores/src/catalogue/index.ts';
import { sendCatalogue } from '../../../stores/src/feed.ts';
import { appApi, redeemLink } from '../../src/server/api/app.ts';
import { consoleApi } from '../../src/server/api/console.ts';
import { retailerApi, widgetEvents, widgetReturns, widgetSessions } from '../../src/server/api/v1.ts';
import { db, t } from '../../src/server/db/client.ts';
import { seedDemoStores } from '../../src/server/demo.ts';
import { sweep } from '../../src/server/services/privacy.ts';
import { BODY } from './globals.ts';
import { APP, shopFile, SHOPS, type ShopId } from './hosts.ts';
import { files } from './node.ts';
import { keep, kept } from './storage.ts';

/** Browsers drop `set-cookie` from a response made in a page, so it is read before that happens. */
const Native = globalThis.Response;
class Answer extends Native {
  readonly cookie: string | null;
  constructor(body?: BodyInit | null, init?: ResponseInit) { super(body, init); this.cookie = new Headers(init?.headers).get('set-cookie'); }
  static override json(data: unknown, init?: ResponseInit) { return new Answer(JSON.stringify(data), { ...init, headers: { 'content-type': 'application/json', ...(init?.headers as Record<string, string>) } }); }
}
globalThis.Response = Answer;
export const jar = new Map<string, string>();

type Handler = (req: Request, ctx: unknown) => Promise<Response>;
const ROUTES: [string, Handler][] = [
  ['/api/app/', appApi], ['/api/console/', consoleApi], ['/api/redeem', redeemLink],
  ['/api/v1/widget/sessions', widgetSessions], ['/api/v1/widget/events', widgetEvents as Handler], ['/api/v1/widget/returns', widgetReturns as Handler], ['/api/v1/', retailerApi],
];
export async function serve(path: string, o: { method?: string; body?: BodyInit | null; headers?: HeadersInit } = {}, origin: string = APP): Promise<Response> {
  if (path === '/api/model/body.gz') return new Answer(files.get(BODY) as Uint8Array<ArrayBuffer>);
  const handler = ROUTES.find(([p]) => path.startsWith(p))?.[1]; if (!handler) return new Answer('Not found', { status: 404 });
  const headers = new Headers(o.headers); headers.set('origin', origin); if (origin === APP && jar.size) headers.set('cookie', [...jar].map((c) => c.join('=')).join('; '));
  const res = (await handler({ url: APP + path, method: o.method ?? 'GET', headers, json: async () => JSON.parse(String(o.body)), formData: async () => o.body } as unknown as Request, undefined)) as Answer;
  const c = res.cookie?.match(/^([^=]+)=([^;]*).*Max-Age=(\d+)/); if (c) { if (Number(c[3])) jar.set(c[1], c[2]); else jar.delete(c[1]); }
  soon(); return res;
}
const native = globalThis.fetch.bind(globalThis);
/** `/api/…` is answered here, pictures of the shops are files next to this page, everything else goes out as usual. */
globalThis.fetch = (input, init) => {
  const raw = input instanceof Request ? input.url : String(input), u = new URL(raw, APP);
  return u.origin === APP && u.pathname.startsWith('/api/') ? serve(u.pathname + u.search, { method: init?.method, body: init?.body, headers: init?.headers }) : native(shopFile(raw)?.file ?? input, init);
};
/** Calls from the button in a shop, with the shop's own address as origin. */
export async function widget(path: string, body: string, shop: ShopId) { const r = await serve(path, { method: 'POST', body }, SHOPS[shop]); return { status: r.status, body: await r.text() }; }

// ------------------------------------------------------------------ what is remembered between visits
/** Parents before children, so that everything can be put back in this order. */
const TABLES = ['user', 'retailer', 'product', 'retailerMember', 'consent', 'bodyProfile', 'bodyScan', 'handoff', 'connectedStore', 'tryOnSession', 'tryOnJob', 'outfitRecommendation', 'savedOutfit', 'wardrobeItem', 'event'] as const;
type Saved = { version: 1; cookies: [string, string][]; tables: Record<string, object[]> };
export async function remember(): Promise<void> {
  const d = await db(), tables: Saved['tables'] = {}; for (const n of TABLES) tables[n] = await d.select().from(t[n]);
  await keep('database', { version: 1, cookies: [...jar], tables } satisfies Saved);
}
let timer = 0;
const soon = () => { clearTimeout(timer); timer = window.setTimeout(() => void remember().catch((e) => console.warn('[preview] could not be kept', e)), 700); };

export async function start(): Promise<void> {
  const d = await db(), old = await kept<Saved>('database');
  if (old?.version === 1) await d.transaction(async (tx) => { for (const n of TABLES) if (old.tables[n]?.length) await tx.insert(t[n]).values(old.tables[n] as never); }).then(() => { for (const [k, v] of old.cookies) jar.set(k, v); }, (e) => console.warn('[preview] an older visit could not be loaded', e));
  await seedDemoStores(); await sweep();
  const env = { norrvik: 'sk_only_inside_this_page_norrvik', kiosk: 'sk_only_inside_this_page_kiosk66' }, brand = { norrvik: 'Norrvik', kiosk: 'Kiosk 66' };
  for (const s of Object.keys(SHOPS) as ShopId[]) await sendCatalogue({ app: APP, secret: env[s], brand: brand[s], site: SHOPS[s], items: CATALOGUE[s], tries: 1 });
}
