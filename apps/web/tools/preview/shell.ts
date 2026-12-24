/** A small browser of its own: the app and the two shops as tabs, because in real life they are separate websites. */
import type { Host, ShopId } from './hosts.ts';

type Tab = 'app' | ShopId;
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T, main = document.querySelector('main')!, cover = el('cover'), begin = el<HTMLButtonElement>('start');
const frames: Partial<Record<Tab, HTMLIFrameElement>> = { app: el<HTMLIFrameElement>('app') }, NAMES = { app: 'BODY ID', norrvik: 'Norrvik', kiosk: 'Kiosk 66' };
let tab: Tab = 'app', wake: (() => void) | null = null;
const ready = new Promise<void>((ok) => { wake = ok; });

function show(next: Tab, file?: string) {
  tab = next; cover.hidden = true; let f = frames[next];
  if (!f) { f = document.createElement('iframe'); f.title = NAMES[next]; f.src = file ?? `shop/${next}/index.html`; main.append(f); frames[next] = f; } else if (file) f.src = file;
  for (const [k, x] of Object.entries(frames)) x.inert = k !== next;
  for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) b.toggleAttribute('aria-current', b.dataset.tab === next);
  f.focus();
}
const say = (text: string) => { const p = el('said'); p.textContent = text; p.hidden = false; setTimeout(() => { p.hidden = true; }, 5000); };
const mb = (n: number) => Math.round(n / 1e6);

const preview: Host = {
  app: null,
  progress(done, total) { el<HTMLProgressElement>('bar').value = done / total; el('note').textContent = done < total ? `Loading, ${mb(done)} of ${mb(total)} MB` : 'Starting the database and the shops'; },
  ready(known) { wake!(); el('load').hidden = true; begin.hidden = false; if (known) show(tab); },
  failed() { el('bar').hidden = true; el('note').textContent = 'The preview could not start in this browser. Reload the page, or open it in a current version of Chrome, Safari or Firefox.'; if (cover.hidden) cover.hidden = false; },
  openApp(path) { show('app'); void ready.then(() => preview.app!.open(path)); },
  openShop: (shop, file) => show(shop, file),
  async save(name, base64) {
    const claude = (window as Window & { claude?: { use(name: 'downloads'): Promise<{ save(f: { filename: string; data: Blob }): Promise<unknown> } | null> } }).claude, d = await claude?.use('downloads').catch(() => null);
    if (!d) return say('This page is not allowed to save files. The installed app can.');
    try { await d.save({ filename: name, data: new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]) }); } catch { say('The file was not saved.'); }
  },
};
/** Shops may be opened while the app is still loading. Their button then waits for it. */
(window as Window & { preview?: Host }).preview = Object.assign(preview, { widget: (path: string, body: string, shop: ShopId) => ready.then(() => preview.app!.widget(path, body, shop)) });
for (const b of document.querySelectorAll<HTMLElement>('[data-tab]')) b.addEventListener('click', () => { const t = b.dataset.tab as Tab; if (t === 'app' && begin.hidden) { tab = 'app'; for (const x of document.querySelectorAll<HTMLElement>('[data-tab]')) x.toggleAttribute('aria-current', x === b); cover.hidden = false; } else show(t); });
begin.addEventListener('click', () => show(tab === 'app' ? 'app' : tab));
document.querySelector('[data-about]')!.addEventListener('click', () => { cover.hidden = !cover.hidden && !begin.hidden; if (!begin.hidden) begin.textContent = 'Continue'; });
