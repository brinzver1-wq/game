// Save prices for the published page: node scripts/snapshot.mjs [--quick] [SYMBOL ...]
// --quick leaves out the company filings, which change four times a year.
// Writes public/data/bars/*.csv, public/data/facts.json, public/data/manifest.json and, for all symbols, public/data/mood.json.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { SYMBOLS, BY_ID } from '../public/js/symbols.js';
import { bars, toCsv, quotes, facts, fx, dayOf, settle } from '../lib/feeds.mjs';
import { mood } from '../lib/mood.mjs';
import { parseBars } from '../public/js/data.js';
import { weekLine } from '../public/js/stats.js';
import { daysOf, score } from '../public/js/moodmath.js';

const out = new URL('../public/data/', import.meta.url), read = f => readFile(new URL(f, out), 'utf8').then(JSON.parse).catch(() => ({}));
const args = process.argv.slice(2), quick = args.includes('--quick'), pick = args.filter(a => !a.startsWith('--')).map(s => s.toUpperCase()), list = pick.length ? pick.map(s => BY_ID.get(s)).filter(Boolean) : SYMBOLS;
await mkdir(new URL('bars/', out), { recursive: true });
const F = await read('facts.json'), old = await read('manifest.json'), Q = old.q || {}, failed = [], rows = {}, rates = new Map();
const rate = (cur, sym) => { const k = cur + (sym.cur === '€' ? 'EUR' : 'USD'); if (!rates.has(k)) rates.set(k, fx(cur, k.slice(3))); return rates.get(k); };
const attempt = async (what, work) => { try { return await work(); } catch (e) { failed.push(`${what}: ${e.message}`); return null; } };

async function one(sym) {
  const n = rows[sym.s] = {};
  for (const base of ['1d', '5m', '1h']) await attempt(`${sym.s} ${base}`, async () => {
    const r = await bars(sym.s, base);
    if (r.length < 2) throw new Error('empty');
    n[base] = r;
  });
  if (sym.type === 'stock' && !quick) { const f = await attempt(`${sym.s} filings`, () => facts(sym.s, rate)); if (f) F[sym.s] = f; }
}
const queue = [...list];
await Promise.all(Array.from({ length: 8 }, async () => { while (queue.length) await one(queue.shift()); }));
Object.assign(Q, await quotes(list.map(s => s.s), true));
// The market moved while this ran: end every series on the same last price. A quote older than the newest bar gives way to it.
for (const { s } of list) { const b = rows[s]['5m']?.at(-1), q = Q[s]; if (b && q && b[0] > q.t) { q.p = b[4]; q.t = b[0]; } }
for (const { s } of list) for (const [base, r] of Object.entries(rows[s])) {
  const p = Q[s]?.p, b = r.at(-1), sym = BY_ID.get(s), day = typeof b[0] === 'string' ? b[0] : dayOf(sym, b[0]), now = p && dayOf(sym, Q[s].t);
  if (now === day) { b[4] = p; b[2] = Math.max(b[2], p); b[3] = Math.min(b[3], p); }                // never into the bar of another day
  else if (now > day) failed.push(`${s} ${base}: ends on ${day}, but the price is from ${now}`);
  const csv = toCsv(base === '1d' ? settle(sym, r, Q[s]) : r, sym.dec);
  await writeFile(new URL(`bars/${s}-${base}.csv`, out), csv);
  if (base === '1d' && p && BY_ID.get(s).type === 'stock') Q[s].line = weekLine(BY_ID.get(s), parseBars(csv), p);     // saves the page from loading every daily series
}
await writeFile(new URL('facts.json', out), JSON.stringify(F));
// With only some symbols renewed, the time on the page stays that of all the others.
await writeFile(new URL('manifest.json', out), JSON.stringify({ at: pick.length && old.at || Date.now(), q: Q }));

// Market sentiment, with the daily bars from above.
const M = pick.length ? null : await attempt('sentiment', async () => mood(await read('mood.json'), { daily: s => rows[s]?.['1d'] }));
if (M) await writeFile(new URL('mood.json', out), JSON.stringify(M));

const pct = (a, b) => ((a / b - 1) * 100).toFixed(2) + '%';
for (const { s } of list) {
  const q = Q[s], r = rows[s];
  if (!q) { failed.push(`${s} quote`); continue; }
  console.log(s.padEnd(6), String(q.p).padStart(10), pct(q.p, q.pc).padStart(8), (q.x ? `outside hours ${q.x} ${pct(q.x, q.p)}` : '').padEnd(32), ['1d', '1h', '5m'].map(b => `${b} ${r[b]?.length ?? '-'}`).join(', '), ' from', r['1d']?.[0][0]);
}
if (M) { const d = daysOf(M), v = score(M.raw).all; console.log(`\nSentiment on ${d.at(-1)}: ${v.at(-1).toFixed(1)}, the day before ${v.at(-2).toFixed(1)}`); }
if (failed.length) { console.log('\nMissing:\n' + failed.join('\n')); process.exitCode = 1; }
