/**
 * Photo studio for the demo shops. Every product picture is a render of the digital garment that BODY ID drapes on
 * shoppers, so "the product in the shop" and "the product on you" are the same thing.
 *
 *   node apps/stores/tools/shoot.ts [product id ...]      (needs Playwright with Chromium)
 */
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { CATEGORY, cutFor, dress, encodeDressed, parseBodyAsset, BodySolver, type Category, type Fit, type FabricName, type FitProduct, type ShoeSpec } from '../../../packages/engine/src/index.ts';
import { CATALOGUE, picture, type Item } from '../src/catalogue/index.ts';

const root = path.resolve(import.meta.dirname, '..', '..', '..'), assets = path.join(root, 'packages', 'engine', 'assets'), out = path.join(import.meta.dirname, '..', 'public');
const WEIGHT: Partial<Record<Category, FabricName>> = { 't-shirt': 'jersey', shirt: 'poplin', shoes: 'leather' };
export const fitProductOf = (i: Item): FitProduct => ({ category: i.category as Category, fit: (i.fit ?? 'regular') as Fit, fabric: (i.fabric ?? WEIGHT[i.category as Category] ?? 'twill') as FabricName, stretchPct: i.stretchPct, construction: i.construction as FitProduct['construction'], sizes: i.sizes as FitProduct['sizes'] });

if (!isMainThread) {
  const solver = new BodySolver(parseBodyAsset(readFileSync(path.join(assets, 'body.bin'))));
  parentPort!.on('message', (id: string) => {
    const item = Object.values(CATALOGUE).flat().find((i) => i.id === id)!, p = fitProductOf(item), info = CATEGORY[p.category];
    const body = solver.mesh(solver.solve(item.for === 'women' ? { block: 'female', heightCm: item.shot?.tall ?? 173, weightKg: 61 } : { block: 'male', heightCm: item.shot?.tall ?? 184, weightKg: 78 }).shape);
    const row = p.sizes.find((s) => s.label === item.shot?.size) ?? p.sizes[Math.min(2, p.sizes.length - 1)];
    const d = dress(solver.asset, body, info.tryOn === 'drape' ? [{ id, cut: cutFor(p, row).cut, fabric: p.fabric, layer: info.layer }] : [], { shoes: info.tryOn === 'shoes' ? (p.construction?.shoe as ShoeSpec) : null, spacing: 1.45, frames: 130 });
    parentPort!.postMessage({ id, file: encodeDressed(d, {}) });
  });
} else {
  const only = process.argv.slice(2), items = Object.entries(CATALOGUE).flatMap(([store, list]) => list.map((item) => ({ store, item }))).filter(({ item }) => !only.length || only.includes(item.id));
  const files = new Map<string, Uint8Array>(), queue = items.filter(({ item }) => CATEGORY[item.category as Category].tryOn !== 'none').map(({ item }) => item.id);
  await Promise.all(Array.from({ length: Math.min(queue.length, Math.max(1, availableParallelism() - 1)) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url)), next = () => { const id = queue.shift(); if (id) w.postMessage(id); else void w.terminate().then(() => done()); };
    w.on('message', (m: { id: string; file: Uint8Array }) => { files.set(m.id, m.file); console.log('draped', m.id); next(); }); w.on('error', fail); next();
  })));
  const js = (await build({ entryPoints: [path.join(import.meta.dirname, 'studio.ts')], bundle: true, write: false, format: 'esm', target: 'es2022' })).outputFiles[0].text;
  const server = createServer((req, res) => {
    const u = req.url!.split('?')[0], glb = files.get(u.slice(1).replace('.glb', ''));
    if (u === '/') { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><body style="margin:0"><script type="module" src="/studio.js"></script>'); } else if (u === '/studio.js') { res.setHeader('content-type', 'text/javascript'); res.end(js); } else if (glb) res.end(glb); else { res.statusCode = 404; res.end(); }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); const port = (server.address() as { port: number }).port;
  const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright'), shots = items.flatMap(({ store, item }) => item.colours.map((c) => ({ store, item, c })));
  await Promise.all([0, 1, 2].map(async () => {
  const browser = await chromium.launch(), page = await browser.newPage(); page.on('pageerror', (e) => console.error(e)); page.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/`); await page.waitForFunction('window.shoot');
  for (let s = shots.shift(); s; s = shots.shift()) {
    const { store, item, c } = s;
    const p = fitProductOf(item), data = await page.evaluate((v) => (window as unknown as { shoot(v: unknown): Promise<string> }).shoot(v), { id: item.id, category: p.category, fabric: p.fabric, look: { ...item.look, ...c.look, colour: c.hex }, shoe: c.shoe, slot: CATEGORY[p.category].slot, tryOn: CATEGORY[p.category].tryOn } as unknown);
    const file = path.join(out, store, picture(item.id, c.name)); if (!existsSync(path.dirname(file))) mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(data.split(',')[1], 'base64')); console.log('shot', path.relative(root, file));
  }
  await browser.close();
  }));
  server.close();
}
