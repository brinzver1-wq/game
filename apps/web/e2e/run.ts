/** Walks through BODY ID the way people do, in a real browser, against the running app and both demo shops.
 *  npm run test:e2e            uses the app on localhost:3000, or starts one with an empty database
 *  npm run test:e2e -- shop    runs only the journeys whose name contains "shop"
 *  E2E_DOMAIN=try.example.com npm run test:e2e    checks a server set up as in docs/07-hosting.md
 *  Pictures of failures are written to .data/e2e/. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import type { Browser, BrowserContextOptions, Page } from 'playwright';
import { fileFrom, whereTo } from '../../mobile/src/links.ts';

const root = path.resolve(import.meta.dirname, '../../..'), shots = path.join(root, '.data', 'e2e'), DOMAIN = process.env.E2E_DOMAIN;
const [APP, NORRVIK, KIOSK] = DOMAIN ? [`https://${DOMAIN}`, `https://norrvik.${DOMAIN}`, `https://kiosk.${DOMAIN}`] : ['http://localhost:3000', 'http://localhost:4001', 'http://localhost:4002'];
mkdirSync(shots, { recursive: true });
let launch: typeof import('playwright').chromium.launch;
try { const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright'); launch = chromium.launch.bind(chromium); } catch { console.error('Playwright is missing. Run: npm install && npx playwright install chromium'); process.exit(1); }

const healthy = async () => { try { return (await Promise.all([`${APP}/api/health`, NORRVIK, KIOSK].map((u) => fetch(u, { signal: AbortSignal.timeout(4000) })))).every((r) => r.ok); } catch { return false; } };
let app: ChildProcess | null = null, data = '';
/** Both shops send their products when they start. Until BODY ID has them, the button answers "try again in a moment". */
async function stocked() {
  for (const [shop, key] of [[NORRVIK, 'pk_demo_norrvik_publishable'], [KIOSK, 'pk_demo_kiosk66_publishable']]) {
    const productId = (await (await fetch(shop)).text()).match(/href="\/p\/([\w-]+)/)?.[1], ask = () => fetch(`${APP}/api/v1/widget/sessions`, { method: 'POST', headers: { origin: shop, 'content-type': 'application/json' }, body: JSON.stringify({ key, productId, returnUrl: `${shop}/p/${productId}` }) });
    for (let i = 0; !(await ask()).ok; i++) { if (i > 40) throw new Error(`BODY ID did not receive the products of ${shop}.`); await new Promise((r) => setTimeout(r, 500)); }
  }
}
async function start() {
  if (await healthy()) return console.log(`Using the app that is already running at ${APP}.\n`);
  if (DOMAIN) throw new Error(`${APP} or one of its two demo shops does not answer.`);
  data = mkdtempSync(path.join(tmpdir(), 'bodyid-e2e-')); console.log('Starting the app with an empty database …\n');
  app = spawn(process.execPath, [path.join(root, 'scripts/run.mjs'), 'dev'], { env: { ...process.env, BODYID_DATA_DIR: data }, stdio: 'ignore' });
  for (let i = 0; i < 90; i++) { await new Promise((r) => setTimeout(r, 1000)); if (await healthy()) return; }
  throw new Error('The app did not start within 90 seconds.');
}
function stop() { app?.kill(); if (data) setTimeout(() => rmSync(data, { recursive: true, force: true }), 500); }

const PASSWORD = 'correct horse battery', unique = () => `e2e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}@example.com`, PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, SMALL: BrowserContextOptions = { ...PHONE, viewport: { width: 360, height: 740 } }, DESK: BrowserContextOptions = { viewport: { width: 1040, height: 700 } };
let passed = 0; const failed: string[] = [];
/** One person with their own browser. Script errors and pages wider than the screen count as failures. */
class Visitor {
  page!: Page; readonly name: string; readonly errors: string[] = []; #broken = false; readonly width: number; readonly ctx;
  constructor(name: string, ctx: Awaited<ReturnType<Browser['newContext']>>, width: number) {
    this.name = name; this.ctx = ctx; this.width = width; ctx.setDefaultTimeout(20_000);
    ctx.on('page', (p) => { p.on('pageerror', (e) => this.errors.push(`${new URL(p.url()).pathname}: ${e.message}`)); p.on('response', (r) => { if (r.status() >= 500) this.errors.push(`${r.status()} ${r.url()}`); }); });
  }
  async step(what: string, fn: (p: Page) => Promise<void>) {
    if (this.#broken) return; const t = Date.now(), before = this.errors.length;
    try {
      await fn(this.page); const wide = await this.page.evaluate(() => document.documentElement.scrollWidth).catch(() => 0);
      if (wide > this.width + 1) throw new Error(`the page is ${wide} px wide on a ${this.width} px screen`);
      if (this.errors.length > before) throw new Error(`script error: ${this.errors.slice(before).join(' | ')}`);
      passed++; console.log(`  ok   ${this.name}: ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    } catch (e) { this.#broken = true; const file = path.join(shots, `${this.name}-${what}`.replace(/[^a-z0-9]+/gi, '-').slice(0, 80) + '.png'); await this.page.screenshot({ path: file }).catch(() => {}); failed.push(`${this.name}: ${what}`); console.log(`  FAIL ${this.name}: ${what}\n       ${(e as Error).message.split('\n').slice(0, 6).join('\n       ')}\n       at ${this.page.url()}\n       ${path.relative(root, file)}`); }
  }
  /** Follows a press on the shop's button: a new tab on computers, the same tab on phones. */
  async press(button: RegExp | string = 'Try it on with BODY ID') {
    const tab = this.width > 900 ? this.ctx.waitForEvent('page') : null; await this.page.getByRole('button', { name: button }).click(); if (tab) this.page = await tab;
  }
}
const expect = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const dressed = (p: Page) => p.getByText('3D estimate, not a photo').waitFor({ timeout: 45_000 });
/** The pieces of the try-on on screen, as the server knows them. */
const pieces = (p: Page) => p.evaluate(async () => ((await (await fetch(`/api/app/tryons/${location.pathname.split('/').pop()}`)).json()).items as { productId: string; colour: string; source: string; product: { name: string; slot: string; store: { name: string } | null } }[]).map((i) => ({ id: `${i.productId}|${i.colour}`, name: i.product.name, slot: i.product.slot, source: i.source, shop: i.product.store?.name })));
const signUp = async (p: Page, email: string) => { await p.getByLabel('Name').fill('Kim Example'); await p.getByLabel('Email address').fill(email); await p.getByLabel('Password').fill(PASSWORD); await p.getByRole('checkbox').check(); await p.getByRole('button', { name: 'Create account' }).click(); };
async function buildBody(v: Visitor, o: { height: string; chest?: string; waist?: string; hips?: string }) {
  await v.step('enters height and weight', async (p) => { await p.waitForURL('**/body/new**'); await p.locator('[data-ready]').waitFor({ timeout: 40_000 }); await p.getByRole('radio', { name: /women/i }).click(); await p.getByLabel('Height', { exact: true }).fill(o.height); await p.getByLabel('Weight (optional)').fill('66'); await p.getByRole('button', { name: 'Continue' }).click(); });
  await v.step(o.chest ? 'enters tape measurements' : 'skips the tape measurements', async (p) => { await p.getByRole('heading', { name: 'Your measurements' }).waitFor(); if (o.chest) { await p.getByLabel('Chest', { exact: true }).fill(o.chest); await p.getByLabel('Waist', { exact: true }).fill(o.waist!); await p.getByLabel('Hips', { exact: true }).fill(o.hips!); await p.getByRole('button', { name: 'Continue' }).click(); } else await p.getByRole('button', { name: 'Skip for now' }).click(); });
  await v.step('chooses a look, checks the body and agrees to storage', async (p) => { await p.getByRole('button', { name: 'Curly' }).click(); await p.getByRole('button', { name: 'Continue' }).click(); await p.getByRole('heading', { name: 'Does this look like you?' }).waitFor(); if (o.chest) expect(await p.locator('.facts').getByText(`${o.chest} cm`).count(), 'the review does not show the chest measurement'); const save = p.getByRole('button', { name: 'Save my body' }); expect(await save.isDisabled(), 'saving must be impossible without consent'); await p.getByRole('checkbox').check(); await save.click(); });
}

const journeys: Record<string, { options: BrowserContextOptions; run: (v: Visitor, browser: Browser) => Promise<void> }> = {
  'one body, two shops': { options: DESK, run: async (v, browser) => {
    const email = unique(); let first = '', version = 0; const body = async (p: Page) => (await (await p.request.get(`${APP}/api/app/me`)).json()).body as { version: number; measurements: { chest: { value: number } } };
    await v.step('creates an account from the start page', async (p) => { await p.goto(APP); await p.getByRole('link', { name: 'Create your BODY ID' }).first().click(); await p.waitForURL('**/signup**'); await signUp(p, email); });
    await buildBody(v, { height: '171', chest: '92', waist: '75', hips: '101' });
    await v.step('sees the saved body at home', async (p) => { await p.waitForURL('**/home'); await p.locator('[data-ready]').waitFor(); const b = await body(p); version = b.version; expect(b.measurements.chest.value === 92, 'the chest measurement changed'); });
    await v.step('picks a T-shirt at Norrvik in a colour and size', async (p) => { await p.goto(NORRVIK); await p.getByRole('link', { name: /Everyday tee/ }).first().click(); await p.waitForURL('**/p/**'); await p.locator('input[name=colour]').nth(1).check({ force: true }); await p.locator('input[name=size][value="M"]').check({ force: true }); });
    let colour = '';
    await v.step('presses the button and lands in BODY ID with that product', async (p) => { colour = (await p.locator('input[name=colour]:checked').getAttribute('value'))!; await v.press(); await v.page.waitForURL('**/try/**', { timeout: 30_000 }); await v.page.getByRole('heading', { level: 1, name: /Everyday tee/ }).waitFor(); expect(await v.page.locator('#main-piece').getByText(colour).count(), `the colour ${colour} was lost`); expect((await v.page.locator('.sizes [aria-checked=true], .sizes [aria-pressed=true]').first().textContent())?.startsWith('M'), 'the size was lost'); expect(!v.page.url().includes('?'), 'the address carries extra data'); });
    await v.step('sees it draped on the avatar with size advice', async () => { const p = v.page; await dressed(p); await p.getByText(/best match|closest|between/i).first().waitFor(); first = p.url(); });
    await v.step('sees it in a complete outfit from the same shop, clearly marked, and can hide the rest', async () => {
      const p = v.page, all = await pieces(p), full = p.getByRole('button', { name: 'Full outfit' }); expect(all.length === 3 && all.slice(1).every((i) => i.source === 'suggested' && i.shop === 'Norrvik') && ['bottom', 'shoes'].every((s) => all.some((i) => i.slot === s)), `the outfit is not complete: ${all.map((i) => i.name)}`);
      expect(await p.locator('.outfit').getByText('You picked this').count() === 1 && await p.locator('.outfit').getByText('Suggested').count() === 2, 'the chosen product and the suggestions are not marked');
      await full.click(); await p.getByLabel(/^Your body wearing Everyday tee\. /).waitFor(); await dressed(p); await full.click(); await p.getByLabel(/^Your body wearing Everyday tee, /).waitFor(); await dressed(p);
    });
    await v.step('turns, zooms and opens the fit map', async () => { const p = v.page; await p.getByRole('button', { name: 'Show the back' }).click(); await p.getByRole('button', { name: 'Show the front' }).click(); await p.getByRole('button', { name: 'Zoom in' }).click(); await p.getByRole('button', { name: 'Zoom out' }).click(); await p.getByRole('button', { name: 'Fit map' }).click(); await p.getByText('Loose', { exact: true }).waitFor(); await p.getByRole('button', { name: 'Fit map' }).click(); });
    await v.step('switches to another size', async () => { const p = v.page; await p.locator('.sizes').getByText('L', { exact: true }).first().click(); await p.waitForFunction(async (id) => (await (await fetch(`/api/app/tryons/${id}`)).json()).items[0].size === 'L', first.split('/').pop()); await dressed(p); });
    await v.step('wears another suggested outfit built from shop products', async () => {
      const p = v.page, before = await pieces(p), ids = (l: typeof before) => l.map((i) => i.id).sort().join(); await p.getByRole('button', { name: 'Elegant' }).click(); await p.locator('.ideas:not([aria-busy])').waitFor(); const wear = p.getByRole('button', { name: 'Wear idea 2' }); await wear.click();
      let now = before; for (let i = 0; i < 40 && ids(now) === ids(before); i++) { await p.waitForTimeout(250); now = await pieces(p); } expect(ids(now) !== ids(before) && now[0].id === before[0].id && now[0].source === 'selected', 'the outfit did not change around the chosen piece'); await dressed(p);
    });
    await v.step('saves the look', async () => { const p = v.page; await p.waitForTimeout(1200); await p.getByRole('button', { name: 'Save look' }).first().click(); const d = p.getByRole('dialog'); await d.getByLabel('Name').fill('Sunday'); await d.getByRole('button', { name: 'Save look' }).click(); await p.getByText('Saved to your looks').waitFor(); });
    await v.step('returns to the product page with the chosen size', async () => { const p = v.page; await p.getByRole('button', { name: /Back to Norrvik/ }).click(); await p.waitForURL(`${NORRVIK}/p/**`); await p.getByText('Size L is selected').waitFor(); expect(!p.url().includes('bodyid='), 'the one-time token stays in the address'); });
    await v.step('tries something at Kiosk 66 without a new body', async () => { const p = v.page; await p.goto(KIOSK); await p.getByRole('link', { name: /Corner hoodie/ }).first().click(); await p.waitForURL('**/p/**'); await v.press(/try it on with body id/i); await v.page.waitForURL('**/try/**', { timeout: 30_000 }); await v.page.getByRole('heading', { level: 1, name: /Corner hoodie/ }).waitFor(); await dressed(v.page); const b = await body(v.page); expect(b.version === version, 'the body was replaced'); });
    await v.step('compares the pieces of both shops on the same body', async () => {
      const p = v.page; await p.getByRole('link', { name: 'Compare with another piece' }).click(); await p.waitForURL('**/compare?**'); const heads = p.locator('.versus-table thead th'), quiet = () => p.waitForFunction(() => document.querySelector('.versus [data-ready]') && !document.querySelector('.versus-names .spin'), undefined, { timeout: 60_000 });
      expect(/Kiosk 66.*Corner hoodie/s.test(await heads.nth(0).innerText()) && /Norrvik.*Everyday tee/s.test(await heads.nth(1).innerText()), 'the two pieces are not next to each other'); await quiet(); expect(new URL(p.url()).searchParams.get('b') === first.split('/').pop(), 'the address does not name both try-ons');
      const sizes = p.getByRole('radiogroup', { name: 'Size of Corner hoodie, left' }), next = sizes.locator('[aria-checked=false]').first(), size = await next.locator('b').innerText(); await next.click(); await quiet(); await sizes.locator('[aria-checked=true]', { hasText: size }).waitFor(); expect(!(await p.locator('.versus .notice.bad').count()), 'a try-on could not be shown');
      await p.getByRole('button', { name: 'Change Everyday tee' }).click(); await p.getByRole('dialog').getByRole('button', { name: /Corner hoodie in/ }).click(); await p.waitForFunction(() => [...document.querySelectorAll('.versus-table thead b')].every((b) => b.textContent === 'Corner hoodie')); await quiet();
      const wornWith = p.locator('.versus-table tbody', { hasText: 'Worn with' }).locator('td'), names = [await wornWith.nth(0).innerText(), await wornWith.nth(1).innerText()]; expect(names[0].length > 5 && names[0] === names[1], `the two sizes are not shown with the same outfit: ${names.join(' / ')}`); await p.getByRole('button', { name: 'Full outfit' }).click(); await quiet(); expect(!(await p.locator('.versus .notice.bad').count()), 'a piece could not be shown alone');
    });
    await v.step('finds the look, both shops and the try-ons again', async () => { const p = v.page; await p.goto(`${APP}/looks`); await p.getByText('Sunday').waitFor(); const tried = p.locator('#tried li'), all = await tried.count(); expect(all >= 3 && (await tried.filter({ hasText: 'Everyday tee' }).count()) === 1, 'a try-on is missing from the list'); await p.getByRole('button', { name: 'Remove Corner hoodie from the list' }).first().click(); await p.getByText('Corner hoodie removed from the list').waitFor(); expect((await tried.count()) === all - 1, 'the try-on is still listed'); await p.goto(`${APP}/home`); await p.getByText('Recently tried on').waitFor(); await p.locator('.line-link', { hasText: 'Norrvik' }).waitFor(); await p.locator('.line-link', { hasText: 'Kiosk 66' }).waitFor(); });
    await v.step('still has everything after logging out and in', async () => { const p = v.page; await p.goto(`${APP}/settings`); await p.getByRole('button', { name: 'Log out' }).click(); await p.waitForURL(`${APP}/`); await p.goto(`${APP}/home`); await p.waitForURL('**/login**'); await p.getByLabel('Email address').fill(email); await p.getByLabel('Password').fill(PASSWORD); await p.getByRole('button', { name: 'Log in' }).click(); await p.waitForURL('**/home'); expect((await body(p)).version === version, 'the body is gone'); });
    await v.step('is the only one who can open the try-on', async () => { const other = await browser.newContext(); try { const p = await other.newPage(); await p.goto(`${APP}/demo`); await p.getByRole('button', { name: /Theo/ }).click(); await p.waitForURL('**/home'); const r = await p.goto(first); expect(r!.status() === 404, `a stranger got ${r!.status()}`); } finally { await other.close(); } });
  } },
  'from a shop on a phone': { options: PHONE, run: async (v) => {
    await v.step('presses the button without having an account', async (p) => { await p.goto(`${KIOSK}/`); await p.getByRole('link', { name: /Corner hoodie/ }).first().click(); await p.waitForURL('**/p/**'); await p.locator('input[name=size]').nth(1).check({ force: true }); await v.press(/try it on with body id/i); await p.waitForURL(/\/start/, { timeout: 30_000 }); await p.getByText('Corner hoodie').first().waitFor(); });
    await v.step('creates an account', async (p) => { await p.getByRole('link', { name: /Create your BODY ID|Create an account/ }).first().click(); await p.waitForURL('**/signup**'); await signUp(p, unique()); });
    await buildBody(v, { height: '165' });
    await v.step('continues with the hoodie, already chosen', async (p) => { await p.waitForURL('**/try/**', { timeout: 30_000 }); await p.getByRole('heading', { level: 1, name: /Corner hoodie/ }).waitFor(); await dressed(p); });
    await v.step('swaps the suggested trousers for other ones', async (p) => {
      const before = await pieces(p), was = before.find((i) => i.slot === 'bottom')!; expect(was?.source === 'suggested', 'no trousers were suggested'); await p.locator('.outfit li', { hasText: was.name }).locator('.piece').click(); await p.getByRole('button', { name: 'Swap' }).click(); await p.getByRole('dialog').locator('.picks button:not([disabled])').first().click();
      let now = before; for (let i = 0; i < 40 && now.some((q) => q.id === was.id); i++) { await p.waitForTimeout(250); now = await pieces(p); } expect(now.length === before.length && !now.some((q) => q.id === was.id) && now.some((q) => q.slot === 'bottom'), 'the trousers were not swapped'); await dressed(p);
    });
    await v.step('takes a piece off and adds it again', async (p) => {
      const shoe = (await pieces(p)).find((i) => i.slot === 'shoes')!; await p.locator('.outfit li', { hasText: shoe.name }).locator('.piece').click(); await p.getByRole('button', { name: 'Remove' }).click(); const add = p.getByRole('button', { name: 'Add shoes' }); await add.waitFor(); await dressed(p); expect(!(await pieces(p)).some((i) => i.slot === 'shoes'), 'the shoes are still there');
      await add.click(); await p.getByRole('dialog').locator('.picks button:not([disabled])').first().click(); await p.locator('.outfit').getByText(/shoe|sneaker|runner|boot/i).first().waitFor(); await dressed(p);
    });
    await v.step('goes back to the shop', async (p) => { await p.getByRole('button', { name: /Back to Kiosk 66/ }).click(); await p.waitForURL(`${KIOSK}/p/**`); await p.getByText('Welcome back').waitFor(); });
  } },
  // The phone app shows these same pages. Here its bridge is imitated, with the real rules from apps/mobile.
  'inside the phone app': { options: PHONE, run: async (v) => {
    const sent = async (p: Page, button: string) => { await p.getByText(button).click(); const m = await p.waitForFunction(() => (window as unknown as { sent: string[] }).sent.shift(), undefined, { timeout: 15_000 }); const f = fileFrom((await m.jsonValue()) as string); expect(f, 'the app would refuse this file'); return { ...f!, data: Buffer.from(f!.base64, 'base64') }; };
    await v.step('starts without an account on the start page', async (p) => { await v.ctx.addInitScript(() => Object.assign(window, { sent: [], ReactNativeWebView: { postMessage: (m: string) => (window as unknown as { sent: string[] }).sent.push(m) } })); await p.goto(`${APP}/start`); await p.getByRole('link', { name: 'Explore the demo' }).first().click(); await p.waitForURL('**/demo'); await p.locator('.demo-bodies button').first().click(); await p.waitForURL('**/home'); });
    await v.step('starts at home the next time', async (p) => { await p.goto(`${APP}/start`); await p.waitForURL('**/home'); });
    await v.step('hands the avatar and the data export to the share sheet', async (p) => {
      await p.goto(`${APP}/body`); const glb = await sent(p, 'Download avatar'); expect(glb.name === 'body-id-avatar.glb' && glb.data.subarray(0, 4).toString() === 'glTF', 'this is not a 3D file');
      await p.goto(`${APP}/settings`); const all = await sent(p, 'Download all my data'); expect(JSON.parse(all.data.toString()).body.measurements, 'the export has no measurements');
    });
    await v.step('opens the shop outside and stays usable', async (p) => {
      await p.goto(`${APP}/discover?store=ret_demo_norrvik`); await p.getByText('Everyday tee').first().click(); await p.waitForURL('**/try/**'); let outside = ''; await p.route(`${NORRVIK}/**`, (r) => { if (r.request().isNavigationRequest()) { outside = r.request().url(); return r.fulfill({ status: 204 }); } return r.continue(); });
      const b = p.getByRole('button', { name: 'Open at Norrvik' }); await b.click(); for (let i = 0; i < 40 && !outside; i++) await p.waitForTimeout(250); expect(whereTo(outside, APP) === 'browser' && outside.includes('/p/'), `the shop page was not opened: ${outside}`); await p.locator('button:not([disabled])', { hasText: 'Open at Norrvik' }).waitFor();
    });
  } },

  'looking around with a demo body': { options: SMALL, run: async (v) => {
    await v.step('borrows a demo body', async (p) => { await p.goto(APP); await p.getByRole('link', { name: 'Explore the demo' }).first().click(); await p.waitForURL('**/demo'); await p.getByRole('button', { name: /Mara/ }).click(); await p.waitForURL('**/home'); await p.getByRole('heading', { name: 'Demo body' }).waitFor(); });
    await v.step('tries on a product from the shop list', async (p) => { await p.goto(`${APP}/discover`); await p.getByPlaceholder('Search by name or colour').fill('jean'); await p.locator('.products button, .products a').first().click(); await p.waitForURL('**/try/**'); await dressed(p); });
    await v.step('is told that photos need an account', async (p) => { await p.getByRole('radio', { name: 'Photo' }).click(); await p.getByText(/account/i).first().waitFor(); });
    await v.step('sees every page without layout problems', async (p) => { for (const u of ['/home', '/discover', '/looks', '/compare', '/wardrobe', '/add', '/body', '/settings', '/privacy', '/business', '/business/docs', '/business/ret_demo_norrvik', '/business/ret_demo_norrvik?tab=products', '/business/ret_demo_norrvik?tab=setup', '/login', '/signup', '/forgot']) { await p.goto(APP + u); await p.getByRole('heading').first().waitFor(); const w = await p.evaluate(() => document.documentElement.scrollWidth); expect(w <= 361, `${u} is ${w} px wide`); } });
    await v.step('ends the demo and leaves nothing behind', async (p) => { await p.goto(`${APP}/settings`); await p.getByRole('button', { name: 'End the demo now' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'End the demo' }).click(); await p.waitForURL(`${APP}/`); expect((await p.request.get(`${APP}/api/app/me`)).status() === 401, 'the session still works'); });
  } },
  'a new shop joins': { options: DESK, run: async (v) => {
    let html = '', port = 0; const shop = createServer((_q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(html); }); await new Promise<void>((r) => shop.listen(0, () => r())); port = (shop.address() as { port: number }).port;
    const site = `http://localhost:${port}`;
    await v.step('registers in the console', async (p) => { await p.goto(`${APP}/business`); await p.getByRole('link', { name: 'Register a shop' }).click(); await p.waitForURL('**/signup**'); await signUp(p, unique()); await p.waitForURL('**/business/new'); await p.getByLabel('Shop name').fill('Third Shop'); await p.getByLabel('Website').fill(site); await p.getByRole('button', { name: 'Register shop' }).click(); await p.getByText(/^sk_/).waitFor(); await p.getByRole('link', { name: 'Continue to your shop' }).click(); await p.getByRole('heading', { name: 'Third Shop' }).waitFor(); });
    await v.step('adds a product and copies the code', async (p) => { const code = await p.getByLabel('Script tag').textContent(); await p.getByRole('link', { name: 'Products', exact: true }).click(); await p.getByRole('button', { name: 'Add products' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Add products' }).click(); await p.getByText('Garment measured').waitFor(); await p.getByRole('link', { name: 'Set up' }).click(); const button = await p.getByLabel('Button', { exact: true }).textContent(); html = `<!doctype html><title>Third Shop</title><h1>Oxford shirt</h1><p id="back"></p>${button}${code}<script>document.addEventListener('bodyid:return',e=>{back.textContent='Chosen: '+e.detail.size})</script>`; });
    const owner = v.page;
    await v.step('the button works on a shop BODY ID has never seen', async (p) => { await p.request.post(`${APP}/api/app/body/demo`, { data: { body: 'ida' }, headers: { origin: APP } }); await p.goto(site); await v.press(); await v.page.waitForURL('**/try/**', { timeout: 30_000 }); await v.page.getByRole('heading', { level: 1, name: 'Oxford shirt' }).waitFor(); await dressed(v.page); });
    await v.step('the choice travels back', async (p) => { await p.getByRole('button', { name: /Back to Third Shop/ }).click(); await p.waitForURL(`${site}/**`); await p.getByText(/Chosen: (S|M|L)/).waitFor(); });
    await v.step('the visit shows up in the console', async () => { v.page = owner; const p = owner; await p.goto(`${APP}/business`); await p.getByRole('link', { name: /Third Shop/ }).click(); await p.getByRole('link', { name: 'Overview' }).click(); await p.getByRole('row', { name: /Pressed it/ }).getByText('1', { exact: true }).waitFor(); await p.getByRole('cell', { name: 'Went back' }).waitFor(); });
    shop.close();
  } },
};

await start(); await stocked();
const want = process.argv[2]?.toLowerCase(), chosen = Object.entries(journeys).filter(([n]) => !want || n.includes(want)), t0 = Date.now(), browser = await launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  // Without a graphics card every browser needs most of a processor core for the 3D view.
  const lanes = Math.max(1, Math.min(chosen.length, Math.floor(availableParallelism() * 0.75)));
  await Promise.all(Array.from({ length: lanes }, async () => { for (let next = chosen.shift(); next; next = chosen.shift()) { const [name, j] = next; const ctx = await browser.newContext(j.options), v = new Visitor(name, ctx, j.options.viewport!.width); v.page = await ctx.newPage(); await j.run(v, browser).catch((e) => { failed.push(name); console.log(`  FAIL ${name}: ${(e as Error).message}`); }); await ctx.close().catch(() => {}); } }));
} finally { await browser.close(); stop(); }
console.log(`\n${passed} steps passed, ${failed.length} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(failed.length ? 1 : 0);
