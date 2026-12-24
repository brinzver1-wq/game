/** Starts BODY ID inside a page and shows its real screens. Takes over what the web framework does: find the page, run it, react to links. */
import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/instrument-sans/index.css';
import '@/styles/base.css';
import '@/styles/screens.css';
import { Fragment, startTransition, useLayoutEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { DefaultLoadingManager, ImageLoader } from 'three';
import ErrorPage from '@/app/error';
import NotFoundPage from '@/app/not-found';
import { Toasts } from '@/components/ui';
import { currentUser } from '@/server/page';
import { BODY } from './globals.ts';
import { APP, host, shopFile } from './hosts.ts';
import { Go, Missing, Path } from './next.tsx';
import { files } from './node.ts';
import { useParts } from './pglite.ts';
import { place } from './place.ts';
import { start, widget } from './server.ts';
import routes from 'preview:routes';
import migrations from 'preview:migrations';
import sizes from 'preview:sizes';

// ------------------------------------------------------------------ pages
interface Screen { path: string; node: ReactNode; turn: number; y: number }
let turn = 0, put: ((s: Screen) => void) | null = null, first: Screen | null = null;

async function build(path: string): Promise<ReactNode> {
  const u = new URL(path, APP), parts = u.pathname.split('/').filter(Boolean);
  const r = routes.find((x) => x.parts.length === parts.length && x.parts.every((p, i) => p.startsWith('[') || p === parts[i])); if (!r) return <NotFoundPage />;
  const params = Object.fromEntries(r.parts.flatMap((p, i) => (p.startsWith('[') ? [[p.slice(1, -1), decodeURIComponent(parts[i])]] : [])));
  let node: ReactNode = <Fragment key={u.pathname}>{await r.page({ params: Promise.resolve(params), searchParams: Promise.resolve(Object.fromEntries(u.searchParams)) })}</Fragment>;
  for (const layout of r.layouts) node = await layout({ children: node });
  return node;
}
/** `how`: a new step, instead of the current one, or back to an earlier one. */
async function show(path: string, how: 'push' | 'replace' | { y: number }): Promise<void> {
  const mine = ++turn, before = place.path; place.path = path; let node: ReactNode;
  try { node = await build(path); } catch (e) {
    if (mine !== turn) return; if (e instanceof Go) { place.path = before; return show(e.to, how); }
    node = e instanceof Missing ? <NotFoundPage /> : <ErrorPage error={e as Error} reset={() => void show(path, 'replace')} />;
  }
  if (mine !== turn) return;
  if (how === 'push') { history.replaceState({ ...history.state, y: scrollY }, ''); history.pushState({ path, y: 0 }, ''); } else if (how === 'replace') history.replaceState({ path, y: scrollY }, '');
  try { sessionStorage.setItem('path', path); } catch { /* only a convenience */ }
  const s = { path, node, turn: mine, y: typeof how === 'object' ? how.y : how === 'replace' && new URL(before, APP).pathname === new URL(path, APP).pathname ? scrollY : 0 };
  if (put) { const p = put; startTransition(() => p(s)); } else first = s;
}
place.go = (to, replace) => {
  const shop = shopFile(to); if (shop) return host().openShop(shop.shop, shop.file);
  const u = new URL(to, new URL(place.path, APP)); if (u.origin !== APP) return void window.open(to, '_blank');
  void show(u.pathname + u.search, replace ? 'replace' : 'push');
};
addEventListener('popstate', (e) => { const s = e.state as { path?: string; y?: number } | null; if (s?.path) void show(s.path, { y: s.y ?? 0 }); });
document.addEventListener('click', (e) => {
  const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]'), to = a?.getAttribute('href'); if (!a || !to || e.defaultPrevented || e.button || to.startsWith('#') || a.hasAttribute('download')) return;
  if (to.startsWith('/') || shopFile(to)) { e.preventDefault(); place.go(to, 'replace' in a.dataset); } else a.target = '_blank';
});
function App() {
  const [s, set] = useState(first!); put = set;
  useLayoutEffect(() => { scrollTo(0, s.y); }, [s]);
  return <Path value={new URL(s.path, APP).pathname}><Toasts>{s.node}</Toasts></Path>;
}

// ------------------------------------------------------------------ start
/** Pictures for the 3D view: those of the engine are files next to this page, a shopper's own ones come out of the browser's storage. */
const loadImage = ImageLoader.prototype.load;
ImageLoader.prototype.load = function (url, done, step, failed) {
  if (url.startsWith('/api/app/')) void fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(url)))).then((b) => loadImage.call(this, URL.createObjectURL(b), done, step, failed), failed);
  else loadImage.call(this, url, done, step, failed);
  return document.createElement('img');
};
let got = 0; const all = Object.values(sizes).reduce((a, b) => a + b, 0);
/** Loads one of this page's own files and reports every piece that arrives. */
async function load(name: string): Promise<Blob> {
  const r = await fetch(name); if (!r.ok || !r.body) throw new Error(`${name}: ${r.status}`);
  const parts: BlobPart[] = [], reader = r.body.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) return new Blob(parts); parts.push(value); got += value.length; host().progress(got, all); }
}
const packed = async (name: string) => { const s = atob((JSON.parse(await (await load(name)).text()) as { base64: string }).base64), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); return b; };
const code = async (name: string) => WebAssembly.compile(await (await load(name)).arrayBuffer());

async function run() {
  // The phone app saves files from the page around it. So does this page.
  (window as Window & { ReactNativeWebView?: object }).ReactNativeWebView = { postMessage: (m: string) => { const f = JSON.parse(m) as { name: string; base64: string }; host().save(f.name, f.base64); } };
  DefaultLoadingManager.setURLModifier((u) => shopFile(u)?.file ?? u.replace(/^\/api\/model\//, 'model/'));
  const [pgliteWasmModule, initdbWasmModule, data, body, label] = await Promise.all([code('db.wasm'), code('initdb.wasm'), packed('db.json'), packed('body.json'), load('model/demo-label.png')]);
  useParts({ pgliteWasmModule, initdbWasmModule, fsBundle: new Blob([data]) }); files.set(BODY, body); files.set('/apps/web/assets/demo-label.png', new Uint8Array(await label.arrayBuffer()));
  for (const [name, text] of Object.entries(migrations)) files.set(`/apps/web/drizzle/${name}`, text);
  await start();
  const known = !!(await currentUser()); let path = known ? '/home' : '/'; try { path = (known && sessionStorage.getItem('path')) || path; } catch { /* only a convenience */ }
  await show(path, 'replace'); createRoot(document.getElementById('root')!).render(<App />);
  host().app = { open: (p) => place.go(p), widget }; host().ready(known);
}
run().catch((e) => { console.error('[preview]', e); host().failed(); });
