/**
 * Two independent demo shops, each on its own address. They know BODY ID only through what any retailer gets:
 * the script tag with a publishable key, and the product API with a secret key.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { CATALOGUE, picture, type Item, type StoreId } from './catalogue/index.ts';
import { sendCatalogue } from './feed.ts';
import { html, json, type Raw } from './html.ts';
import { GROUPS, NOTICE, price, type Theme } from './theme.ts';
import { kiosk } from './themes/kiosk.ts';
import { norrvik } from './themes/norrvik.ts';

const APP = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, ''), require = createRequire(import.meta.url), publicDir = path.join(import.meta.dirname, '..', 'public');
const SHOPS: Record<StoreId, { theme: Theme; site: string; key: string; secret: string; port: number }> = {
  norrvik: { theme: norrvik, site: (process.env.DEMO_NORRVIK_URL ?? 'http://localhost:4001').replace(/\/$/, ''), key: 'pk_demo_norrvik_publishable', secret: process.env.DEMO_NORRVIK_SECRET ?? '', port: Number(process.env.DEMO_NORRVIK_PORT ?? 4001) },
  kiosk: { theme: kiosk, site: (process.env.DEMO_KIOSK_URL ?? 'http://localhost:4002').replace(/\/$/, ''), key: 'pk_demo_kiosk66_publishable', secret: process.env.DEMO_KIOSK_SECRET ?? '', port: Number(process.env.DEMO_KIOSK_PORT ?? 4002) },
};
const BASE = '*{box-sizing:border-box;min-width:0}:root{--gut:max(4vw,16px)}html{-webkit-text-size-adjust:100%}body{margin:0;overflow-x:clip}a{color:inherit;text-decoration:none}img{max-width:100%}.scroll{overflow-x:auto}a:focus-visible,button:focus-visible{outline:3px solid currentColor;outline-offset:3px}.sw i{display:block}[data-body-id-tryon]:empty{display:none}.empty{padding:64px var(--gut) 120px}.bag{list-style:none;margin:0;padding:0 var(--gut) 40px;max-width:760px}.bag li{display:grid;grid-template-columns:88px 1fr auto;gap:18px;align-items:center;padding:14px 0;border-bottom:1px solid rgba(0,0,0,.12)}.bag img{width:88px;height:auto}.bag button{min-height:44px;padding:0 14px;font:inherit;background:none;border:1px solid currentColor;cursor:pointer}.total{padding:0 var(--gut) 72px;max-width:760px}@media(prefers-reduced-motion:reduce){*{transition:none!important}}';

/** The shop's own page script: colour and size choice, bag, and what to do when someone comes back from BODY ID. */
const CLIENT = String.raw`
const bag=()=>JSON.parse(localStorage.getItem('bag')||'[]'),save=b=>{localStorage.setItem('bag',JSON.stringify(b));document.querySelectorAll('[data-bag]').forEach(e=>e.textContent=b.length)};save(bag());
const show=new URLSearchParams(location.search).get('show');document.querySelector('[data-group="'+show+'"]')?.setAttribute('aria-current','page');
const form=document.querySelector('[data-product]');
if(form){
  const P=JSON.parse(document.getElementById('product').textContent),btn=form.querySelector('[data-body-id-tryon]'),said=form.querySelector('[data-said]'),val=n=>form.querySelector('input[name='+n+']:checked')?.value??null;
  const sync=()=>{const c=form.querySelector('input[name=colour]:checked'),img=document.querySelector('[data-picture]');if(img.getAttribute('src')!==c.dataset.pictureSrc)img.src=c.dataset.pictureSrc;const n=form.querySelector('[data-colour-name]');if(n)n.textContent=c.value;btn?.setAttribute('data-colour',c.value);val('size')?btn?.setAttribute('data-size',val('size')):btn?.removeAttribute('data-size');document.querySelectorAll('[data-row]').forEach(r=>r.classList.toggle('on',r.dataset.row===val('size')))};
  form.addEventListener('change',sync);sync();
  form.addEventListener('submit',e=>{e.preventDefault();if(!val('size')){said.textContent='Choose a size first.';return}save([...bag(),{id:P.id,name:P.name,price:P.price,colour:val('colour'),size:val('size'),image:form.querySelector('input[name=colour]:checked').dataset.pictureSrc}]);said.textContent=P.name+' in size '+val('size')+' is in your bag.'});
  // Fired by the BODY ID script when a shopper returns with a size and colour.
  document.addEventListener('bodyid:return',e=>{const{productId,size,colour}=e.detail;if(productId!==P.id)return;for(const[n,v]of[['colour',colour],['size',size]]){const i=[...form.querySelectorAll('input[name='+n+']')].find(x=>x.value===v);if(i)i.checked=true}sync();said.textContent='Welcome back. '+(size?'Size '+size+' is selected.':'');if(said.getBoundingClientRect().bottom>innerHeight)said.scrollIntoView({block:'center'})});
}
const list=document.querySelector('[data-bag-list]');
if(list){const draw=()=>{const b=bag();document.querySelector('[data-empty]').hidden=!!b.length;document.querySelector('[data-total]').hidden=!b.length;document.querySelector('[data-sum]').textContent='€'+b.reduce((s,i)=>s+i.price,0);list.replaceChildren(...b.map((i,n)=>{const li=document.createElement('li'),im=new Image(88,110);im.src=i.image;im.alt='';const t=document.createElement('span');t.textContent=i.name+', '+i.colour+', size '+i.size+', €'+i.price;const x=document.createElement('button');x.textContent='Remove';x.onclick=()=>{save(bag().filter((_,q)=>q!==n));draw()};li.append(im,t,x);return li}))};draw()}
`;

const page = (id: StoreId, title: string, body: Raw, extra: Raw = html``) => {
  const { theme, key } = SHOPS[id];
  return html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><meta name="description" content="${theme.name}. ${NOTICE}"><meta name="robots" content="noindex"><link rel="icon" href="data:,"><link rel="stylesheet" href="/shop.css"></head><body>${theme.frame(body)}${extra}<script src="/shop.js" defer></script><script src="${APP}/widget.js" data-key="${key}" async></script></body></html>`.s;
};
const button = (i: Item) => html`<button type="button" data-body-id-tryon data-product-id="${i.id}"></button>`;
const related = (all: Item[], i: Item) => all.filter((x) => x.id !== i.id && x.category !== i.category).map((x) => ({ x, n: x.styles.filter((s) => i.styles.includes(s)).length })).sort((a, b) => b.n - a.n || a.x.id.localeCompare(b.x.id)).slice(0, 4).map(({ x }) => x);
const MIME: Record<string, string> = { '.webp': 'image/webp', '.woff2': 'font/woff2' };

for (const id of Object.keys(SHOPS) as StoreId[]) {
  const { theme, site, secret, port } = SHOPS[id], items = CATALOGUE[id] as Item[];
  createServer((req, res) => {
    const u = new URL(req.url ?? '/', site), send = (status: number, type: string, body: string, cache = 'no-cache') => { res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': cache, 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' }); res.end(req.method === 'HEAD' ? undefined : body); };
    const file = (p: string) => { if (!existsSync(p) || !statSync(p).isFile()) return send(404, 'text/plain', 'Not found'); res.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' }); createReadStream(p).pipe(res); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'Method not allowed');
    if (u.pathname === '/') { const show = u.searchParams.get('show'), pick = show && Object.hasOwn(GROUPS, show) ? GROUPS[show] : null; return send(200, 'text/html', page(id, theme.name, theme.home(pick ? items.filter(pick) : items, pick ? show : null))); }
    const item = u.pathname.startsWith('/p/') && items.find((i) => i.id === u.pathname.slice(3));
    if (item) return send(200, 'text/html', page(id, `${item.name}, ${theme.name}`, theme.product(item, button(item), related(items, item)), html`<script type="application/json" id="product">${json({ id: item.id, name: item.name, price: item.price })}</script>`));
    if (u.pathname === '/bag') return send(200, 'text/html', page(id, `Bag, ${theme.name}`, html`<h2 class="list">Your bag</h2><p class="empty" data-empty>Your bag is empty.</p><ul class="bag" data-bag-list></ul><p class="total" data-total hidden>Total <b data-sum></b>. ${NOTICE}</p>`));
    if (u.pathname === '/products.json') return send(200, 'application/json', JSON.stringify({ shop: theme.name, notice: NOTICE, products: items.map((i) => ({ ...i, url: `${site}/p/${i.id}`, images: i.colours.map((c) => site + picture(i.id, c.name)) })) }, null, 1));
    if (u.pathname === '/shop.js') return send(200, 'text/javascript', CLIENT);
    if (u.pathname === '/shop.css') return send(200, 'text/css', theme.fonts.map((f, n) => `@font-face{font-family:'${f.family}';src:url(/font/${n}) format('woff2');font-weight:${f.weight};font-display:swap}`).join('') + BASE + theme.css);
    const font = u.pathname.match(/^\/font\/(\d)$/); if (font && theme.fonts[Number(font[1])]) { const p = require.resolve(theme.fonts[Number(font[1])].file); res.writeHead(200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=86400' }); return void createReadStream(p).pipe(res); }
    if (/^\/img\/[a-z0-9-]+\.webp$/.test(u.pathname)) return file(path.join(publicDir, id, u.pathname));
    return send(404, 'text/html', page(id, 'Not found', html`<p class="empty">This page does not exist. <a href="/"><u>Back to the shop</u></a></p>`));
  }).listen(port, process.env.BODYID_HOST, () => console.log(`[shops] ${theme.name} is open at ${site} (${items.length} products from ${price(Math.min(...items.map((i) => i.price)))})`));
  if (secret) sendCatalogue({ app: APP, secret, brand: theme.brand, site, items }).then((m) => console.log(`[shops] ${m}`), (e) => console.error(`[shops] ${e.message}`)); else console.warn(`[shops] ${theme.name} has no BODY ID secret key, so its products are not sent. Run "npm run setup".`);
}
