/**
 * Builds BODY ID as one page that needs no server, to show it to someone: the real screens, the real server code on a Postgres
 * that runs in the browser, the 3D engine in a worker, and both demo shops as inner pages. Not for real use: there are no accounts.
 *
 *   npm run preview        writes .data/preview, open it through any static web server
 */
import { build, type Plugin } from 'esbuild';
import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, globSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';
import { SHOPS, shopFile, type ShopId } from './hosts.ts';

const here = import.meta.dirname, web = path.join(here, '..', '..'), root = path.join(web, '..', '..'), src = path.join(web, 'src'), assets = path.join(root, 'packages', 'engine', 'assets'), out = path.join(root, '.data', 'preview'), require = createRequire(import.meta.url);
const pglite = path.dirname(require.resolve('@electric-sql/pglite')), put = (name: string, data: string | Uint8Array) => { const p = path.join(out, name); mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, data); };
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });

// ------------------------------------------------------------------ files the page loads itself
/** Web hosts for pages often refuse unknown file types, so plain bytes travel as text. */
const pack = (from: string, to: string) => put(to, JSON.stringify({ base64: readFileSync(from).toString('base64') }));
copyFileSync(path.join(pglite, 'pglite.wasm'), path.join(out, 'db.wasm')); copyFileSync(path.join(pglite, 'initdb.wasm'), path.join(out, 'initdb.wasm')); pack(path.join(pglite, 'pglite.data'), 'db.json'); pack(path.join(assets, 'body.bin'), 'body.json');
for (const f of ['skin-masks.webp', 'layer-mask.webp']) put(`model/${f}`, readFileSync(path.join(assets, f))); put('model/demo-label.png', readFileSync(path.join(web, 'assets', 'demo-label.png')));
cpSync(path.join(web, 'public', 'img'), path.join(out, 'img'), { recursive: true });
for (const [from, to] of [[path.join(web, 'public', 'widget.js'), 'widget.js'], [path.join(here, 'bridge.js'), 'bridge.js'], [path.join(here, 'index.html'), 'index.html'], [path.join(here, 'app.html'), 'app.html']]) copyFileSync(from, path.join(out, to));

// ------------------------------------------------------------------ pages, server and engine
const REPLACED: Record<string, string> = { 'server/auth.ts': 'auth.ts', 'server/crypto.ts': 'crypto.ts', 'server/storage.ts': 'storage.ts', 'lib/auth-client.ts': 'auth-client.ts' };
const PACKAGES: Record<string, string> = { 'next/link': 'next.tsx', 'next/navigation': 'next.tsx', 'next/headers': 'next.tsx', sharp: 'sharp.ts', '@electric-sql/pglite': 'pglite.ts', '@bodyid/engine/body/transport': 'transport.ts' };
const NODE = new Set(['fs', 'fs/promises', 'path', 'os', 'crypto', 'net', 'dns', 'http', 'https']), EMPTY = /^(server-only|postgres|drizzle-orm\/postgres-js.*)$/;
/** Pages that would be wrong here: those of accounts, and the one on data, which gets a note at the top. */
const OWN: Record<string, string> = { signup: 'pages.tsx', login: 'pages.tsx', forgot: 'pages.tsx', reset: 'pages.tsx', confirm: 'pages.tsx', privacy: 'privacy.tsx' }, q = JSON.stringify;
function routes(): string {
  const app = path.join(src, 'app'), pages = globSync('**/page.tsx', { cwd: app }).filter((p) => !p.includes('dev/')).sort(), lines: string[] = [], list: string[] = [];
  pages.forEach((p, n) => {
    const dirs = path.dirname(p).split(path.sep).filter((d) => d !== '.'), parts = dirs.filter((d) => !d.startsWith('(')), own = OWN[parts[0] ?? ''];
    const layouts = dirs.map((_, i) => path.join(app, ...dirs.slice(0, i + 1), 'layout.tsx')).filter((f) => existsSync(f)).reverse();
    lines.push(`import p${n} from ${q(own ? path.join(here, own) : path.join(app, p))};`, ...layouts.map((f, i) => `import l${n}_${i} from ${q(f)};`)); list.push(`{ parts: ${q(parts)}, page: p${n}, layouts: [${layouts.map((_, i) => `l${n}_${i}`).join(', ')}] }`);
  });
  return `${lines.join('\n')}\nexport default [${list.join(',\n')}];`;
}
const migrations = () => Object.fromEntries(globSync('**/*.{sql,json}', { cwd: path.join(web, 'drizzle') }).map((f) => [f.split(path.sep).join('/'), readFileSync(path.join(web, 'drizzle', f), 'utf8')]));
const sizes = () => Object.fromEntries(['db.wasm', 'initdb.wasm', 'db.json', 'body.json', 'model/demo-label.png'].map((f) => [f, statSync(path.join(out, f)).size]));
const standIns = (worker = false): Plugin => ({ name: 'stand-ins', setup(b) {
  b.onResolve({ filter: /^preview:/ }, (a) => ({ path: a.path, namespace: 'made' })); b.onLoad({ filter: /.*/, namespace: 'made' }, (a) => ({ contents: a.path === 'preview:routes' ? routes() : `export default ${q(a.path === 'preview:sizes' ? sizes() : migrations())}`, resolveDir: here, loader: 'ts' }));
  b.onResolve({ filter: /^real-pglite$/ }, () => ({ path: path.join(pglite, 'index.js') }));
  b.onResolve({ filter: /^react\/jsx-runtime$/ }, (a) => (a.importer.endsWith(path.join('preview', 'jsx-runtime.ts')) ? null : { path: path.join(here, 'jsx-runtime.ts') }));
  b.onResolve({ filter: /^[^./]/ }, (a) => {
    const name = a.path.replace(/^node:/, ''); if (Object.hasOwn(PACKAGES, a.path)) return { path: path.join(here, PACKAGES[a.path]) };
    if (worker && name === 'worker_threads') return { path: path.join(here, 'worker-threads.ts') };
    return isBuiltin(a.path) ? (NODE.has(name) && !a.importer.startsWith(pglite) ? { path: path.join(here, 'node.ts') } : { path: a.path, namespace: 'empty' }) : EMPTY.test(a.path) ? { path: a.path, namespace: 'empty' } : null;
  });
  b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: 'module.exports = {}' }));
  b.onLoad({ filter: /[\\/]src[\\/](server|lib)[\\/][\w-]+\.ts$/ }, (a) => { const to = REPLACED[path.relative(src, a.path).split(path.sep).join('/')]; return to ? { contents: `export * from ${q(`./${to}`)};`, resolveDir: here } : null; });
} });
const common = { bundle: true, minify: true, outdir: out, target: 'es2022', logLevel: 'warning', legalComments: 'none', assetNames: 'font/[name]', loader: { '.woff2': 'file' } } as const;
await build({ ...common, entryPoints: [path.join(here, 'app.tsx')], format: 'esm', jsx: 'automatic', plugins: [standIns()], inject: [path.join(here, 'globals.ts')], define: { 'process.env.NODE_ENV': '"production"', location: 'previewLocation', 'window.location': 'previewLocation', 'window.history': 'previewHistory' } });
await build({ ...common, entryPoints: { drape: path.join(here, 'worker.ts') }, format: 'iife', plugins: [standIns(true)] });
await build({ ...common, entryPoints: [path.join(here, 'shell.ts'), path.join(here, 'shell.css')], format: 'iife' });

// ------------------------------------------------------------------ shops, saved from the running demo shops
const PORT: Record<ShopId, number> = { norrvik: 4191, kiosk: 4192 }, ids = Object.keys(SHOPS) as ShopId[], at = (s: ShopId) => `http://localhost:${PORT[s]}`;
const shops = spawn(process.execPath, [path.join(root, 'apps', 'stores', 'src', 'server.ts')], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, APP_URL: 'http://app.invalid', DEMO_NORRVIK_PORT: String(PORT.norrvik), DEMO_KIOSK_PORT: String(PORT.kiosk), DEMO_NORRVIK_URL: at('norrvik'), DEMO_KIOSK_URL: at('kiosk'), DEMO_NORRVIK_SECRET: '', DEMO_KIOSK_SECRET: '' } });
try {
  for (const s of ids) {
    const get = async (p: string, tries = 40): Promise<string> => { try { const r = await fetch(at(s) + p); if (!r.ok) throw new Error(`${s}${p}: ${r.status}`); return await r.text(); } catch (e) { if (!tries) throw e; await new Promise((ok) => setTimeout(ok, 150)); return get(p, tries - 1); } };
    const file = (p: string) => shopFile(SHOPS[s] + p)!.file.slice(`shop/${s}/`.length), home = await get('/'), { products } = JSON.parse(await get('/products.json')) as { products: { id: string }[] };
    const save = async (p: string) => {
      let page = (await get(p)).replace(/ (href|src|data-picture-src)="(\/[^"]*)"/g, (_, a: string, to: string) => ` ${a}="${file(to)}"`);
      const show = p.match(/show=(.*)/)?.[1]; if (show) page = page.replace(`data-group="${show}"`, `data-group="${show}" aria-current="page"`);
      const old = 'src="http://app.invalid/widget.js"'; if (!page.includes(old)) throw new Error(`${s}${p} has no BODY ID script`);
      put(`shop/${s}/${file(p)}`, page.replace(`<script ${old}`, `<script src="../../bridge.js" data-shop="${s}" data-address="${SHOPS[s]}"></script><script src="../../widget.js"`));
    };
    for (const p of new Set(['/', '/bag', ...[...home.matchAll(/ href="(\/\?show=[\w-]+)"/g)].map((m) => m[1]), ...products.map((x) => `/p/${x.id}`)])) await save(p);
    const css = await get('/shop.css'); put(`shop/${s}/shop.css`, css.replace(/url\(\/font\/(\d)\)/g, 'url(font-$1.woff2)'));
    for (const [, n] of css.matchAll(/url\(\/font\/(\d)\)/g)) put(`shop/${s}/font-${n}.woff2`, new Uint8Array(await (await fetch(`${at(s)}/font/${n}`)).arrayBuffer()));
    put(`shop/${s}/shop.js`, (await get('/shop.js')).replaceAll("'bag'", `'bag-${s}'`)); // both shops share one origin here, but not one bag
    cpSync(path.join(root, 'apps', 'stores', 'public', s, 'img'), path.join(out, 'shop', s, 'img'), { recursive: true });
  }
} finally { shops.kill(); }

const list = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name)), total = list.reduce((n, f) => n + statSync(f).size, 0);
console.log(`${list.length} files, ${(total / 1e6).toFixed(1)} MB in ${path.relative(process.cwd(), out) || out}`);
