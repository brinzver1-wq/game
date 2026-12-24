/**
 * Renders the pictures of the start page, the demo bodies and the camera guide with the real engine and the demo shops'
 * real size charts. Nothing on the start page shows more than the product can do.
 *
 *   node apps/web/tools/pictures.ts [name ...]      (needs Playwright with Chromium)
 */
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { BodySolver, CATEGORY, cutFor, dress, encodeDressed, fitReport, parseBodyAsset, type BodyInput, type Category, type FabricName, type Fit, type FitProduct, type ShoeSpec } from '../../../packages/engine/src/index.ts';
import { CATALOGUE, type Item } from '../../stores/src/catalogue/index.ts';
import { DEMO_BODIES } from '../src/lib/demo-bodies.ts';

type Piece = [id: string, colour: string, size?: string];
export interface Shot { name: string; who: { input: BodyInput; avatar: object }; wear: Piece[]; w: number; h: number; yaw?: number; range?: [number, number]; fit?: boolean; outline?: boolean; tucked?: boolean }
const { ida, theo, mara } = DEMO_BODIES, HERO = { w: 940, h: 1240, yaw: -0.3 }, CARD = { w: 620, h: 840, yaw: -0.25, range: [-7, 193] as [number, number] }, SIZE = { w: 480, h: 640, yaw: -0.2, range: [62, 176] as [number, number] };
const GUIDE = { input: { block: 'neutral' as const, heightCm: 172, weightKg: 66 }, avatar: { ...ida.avatar, hairStyle: 'crop' } };
const SHOTS: Shot[] = [
  { name: 'look-1', who: ida, wear: [['nv-knit-mock', 'Oat'], ['nv-trouser-wide', 'Black'], ['nv-loafer', 'Black']], ...HERO, tucked: true },
  { name: 'look-2', who: ida, wear: [['k66-tee-shutter', 'White'], ['k66-bomber-night', 'Olive'], ['k66-jean-baggy', 'Light wash'], ['k66-runner-66', 'Silver']], ...HERO },
  { name: 'look-3', who: ida, wear: [['nv-dress-column', 'Bottle green'], ['nv-coat-wool', 'Camel'], ['nv-loafer', 'Oxblood']], ...HERO },
  { name: 'look-4', who: ida, wear: [['k66-hoodie-corner', 'Tomato'], ['k66-cargo-bay', 'Black'], ['k66-runner-66', 'Black']], ...HERO },
  { name: 'body-ida', who: ida, wear: [['nv-tee-everyday', 'Ecru'], ['nv-jean-straight', 'Mid blue'], ['nv-sneaker-court', 'White']], ...CARD },
  { name: 'body-theo', who: theo, wear: [['k66-hoodie-corner', 'Ash'], ['nv-chino-taper', 'Navy'], ['nv-sneaker-court', 'White']], ...CARD },
  { name: 'body-mara', who: mara, wear: [['nv-knit-mock', 'Charcoal'], ['nv-jean-straight', 'Mid blue'], ['nv-loafer', 'Oxblood']], ...CARD },
  ...(['S', 'M', 'L', 'XL'] as const).flatMap((s): Shot[] => [false, true].map((fit) => ({ name: `size-${s.toLowerCase()}${fit ? '-fit' : ''}`, who: theo, wear: [['nv-tee-everyday', 'Moss', s], ['nv-chino-taper', 'Sand']], ...SIZE, fit }))),
  { name: 'pose-front', who: GUIDE, wear: [], w: 540, h: 960, outline: true }, { name: 'pose-right', who: GUIDE, wear: [], w: 540, h: 960, yaw: -Math.PI / 2, outline: true },
];
const root = path.resolve(import.meta.dirname, '..', '..', '..'), assets = path.join(root, 'packages', 'engine', 'assets'), out = path.join(import.meta.dirname, '..', 'public', 'img'), items = Object.values(CATALOGUE).flat();
const FABRIC: Partial<Record<Category, FabricName>> = { 't-shirt': 'jersey', shirt: 'poplin', shoes: 'leather' };
const product = (i: Item): FitProduct => ({ category: i.category as Category, fit: (i.fit ?? 'regular') as Fit, fabric: (i.fabric ?? FABRIC[i.category as Category] ?? 'twill') as FabricName, stretchPct: i.stretchPct, construction: i.construction as FitProduct['construction'], sizes: i.sizes as FitProduct['sizes'] });
const pieces = (s: Shot) => s.wear.map(([id, colour, size]) => { const item = items.find((i) => i.id === id)!; return { item, p: product(item), c: item.colours.find((c) => c.name === colour)!, size }; });

if (!isMainThread) {
  const solver = new BodySolver(parseBodyAsset(readFileSync(path.join(assets, 'body.bin'))));
  parentPort!.on('message', (name: string) => {
    const s = SHOTS.find((q) => q.name === name)!, solved = solver.solve(s.who.input), body = solver.mesh(solved.shape), all = pieces(s), shoe = all.find((q) => q.p.category === 'shoes');
    const garments = all.filter((q) => CATEGORY[q.p.category].tryOn === 'drape').map((q) => { const label = q.size ?? fitReport(q.p, solved, 'as-designed').recommended, row = q.p.sizes.find((r) => r.label === label) ?? q.p.sizes[1]; return { id: q.item.id, cut: cutFor(q.p, row).cut, fabric: q.p.fabric, layer: CATEGORY[q.p.category].layer, ...(s.tucked && CATEGORY[q.p.category].slot === 'top' ? { tucked: true } : {}), padded: (q.item.look as { details?: string[] } | undefined)?.details?.includes('quilted') }; }).sort((a, b) => a.layer - b.layer);
    parentPort!.postMessage({ name, shape: solved.shape, file: garments.length || shoe ? encodeDressed(dress(solver.asset, body, garments, { shoes: (shoe?.p.construction?.shoe as ShoeSpec) ?? null, spacing: 1.5, frames: 120 }), {}) : null });
  });
} else {
  const only = process.argv.slice(2), todo = SHOTS.filter((s) => !only.length || only.includes(s.name)), queue = todo.map((s) => s.name), files = new Map<string, { shape: unknown; file: Uint8Array | null }>();
  await Promise.all(Array.from({ length: Math.min(queue.length, Math.max(1, availableParallelism() - 1)) }, () => new Promise<void>((done, fail) => {
    const w = new Worker(new URL(import.meta.url)), next = () => { const n = queue.shift(); if (n) w.postMessage(n); else void w.terminate().then(() => done()); };
    w.on('message', (m: { name: string; shape: unknown; file: Uint8Array | null }) => { files.set(m.name, m); console.log('dressed', m.name); next(); }); w.on('error', fail); next();
  })));
  const js = (await build({ entryPoints: [path.join(import.meta.dirname, 'pictures.page.ts')], bundle: true, write: false, format: 'esm', target: 'es2022' })).outputFiles[0].text;
  const server = createServer((req, res) => {
    const u = decodeURIComponent(req.url!.split('?')[0]).slice(1), f = files.get(u)?.file;
    if (!u) { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><body style="margin:0"><script type="module" src="/page.js"></script>'); } else if (u === 'page.js') { res.setHeader('content-type', 'text/javascript'); res.end(js); } else if (f) res.end(f); else if (/^[\w-]+\.(bin|webp)$/.test(u)) res.end(readFileSync(path.join(assets, u))); else { res.statusCode = 404; res.end(); }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); const port = (server.address() as { port: number }).port, { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');
  mkdirSync(out, { recursive: true });
  await Promise.all([0, 1].map(async () => {
    const browser = await chromium.launch(), page = await browser.newPage(); page.on('pageerror', (e) => console.error(e)); await page.goto(`http://127.0.0.1:${port}/`); await page.waitForFunction('window.shoot');
    for (let s = todo.shift(); s; s = todo.shift()) {
      const worn = pieces(s).map(({ item, p, c }) => ({ id: p.category === 'shoes' ? 'shoes' : item.id, fabric: p.fabric, look: { ...item.look, ...c.look, colour: c.hex }, legs: ['bottom', 'dress'].includes(CATEGORY[p.category].slot), ...(c.shoe && { shoe: c.shoe }) }));
      const data = await page.evaluate((v) => (window as unknown as { shoot(v: unknown): Promise<string> }).shoot(v), { ...s, shape: files.get(s.name)!.shape, dressed: !!files.get(s.name)!.file, avatar: s.who.avatar, worn, who: undefined, wear: undefined });
      writeFileSync(path.join(out, `${s.name}.webp`), Buffer.from(data.split(',')[1], 'base64')); console.log('picture', s.name);
    }
    await browser.close();
  }));
  server.close();
}
