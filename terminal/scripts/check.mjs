// Checks every briefing, projection, weekly pick and the sentiment page against the saved prices: node scripts/check.mjs
// Prints problems and exits with 1 if there are any. With --data a text that time has overtaken is not a problem.

import { readFile, readdir } from 'node:fs/promises';
import { SYMBOLS, BY_ID } from '../public/js/symbols.js';
import { parseBars, tradeDay } from '../public/js/data.js';
import { dailyStats } from '../public/js/stats.js';
import { MEASURES, daysOf, score, back, priceMood } from '../public/js/moodmath.js';
import { checkNote, checkWeek, checkMood } from '../lib/checks.mjs';

const dir = new URL('../public/data/', import.meta.url), bad = [], old = [], note = [];
const take = (who, r) => { for (const [to, list] of [[bad, r.bad], [old, r.old], [note, r.note]]) to.push(...list.map(t => `${who}: ${t}`)); };
const read = async p => readFile(new URL(p, dir), 'utf8').catch(() => null);
const man = JSON.parse(await read('manifest.json') || '{"q":{}}');
const today = new Date(man.at || Date.now()).toISOString().slice(0, 10);

for (const sym of SYMBOLS) {
  const say = t => bad.push(`${sym.s}: ${t}`), csv = await read(`bars/${sym.s}-1d.csv`), raw = await read(`notes/${sym.s}.json`);
  if (!csv) { say('no daily prices'); continue; }
  const b = parseBars(csv), px = man.q[sym.s]?.p ?? b.c[b.n - 1], st = dailyStats(b, px);
  for (let i = 0; i < b.n; i++) if (b.h[i] < Math.max(b.o[i], b.c[i]) - 1e-6 || b.l[i] > Math.min(b.o[i], b.c[i]) + 1e-6 || (i && b.t[i] <= b.t[i - 1])) { say(`broken bar at row ${i}`); break; }
  // The newest candle belongs to the day of the price, the one before ends where the day change begins, no day is
  // missing between them, and a candle covers what was traded inside it.
  const q = man.q[sym.s], iso = d => new Date(d * 864e5).toISOString().slice(0, 10), mins = parseBars(await read(`bars/${sym.s}-5m.csv`) || 't,o,h,l,c,v'), D = new Map();
  if (!q) say('no price');
  else if (iso(b.t[b.n - 1] / 86400) !== iso(tradeDay(sym, q.t))) say(`daily candles end on ${iso(b.t[b.n - 1] / 86400)}, the price is from ${iso(tradeDay(sym, q.t))}`);
  else if (Math.abs(b.c[b.n - 2] / q.pc - 1) > 0.003) say(`the day before closes at ${b.c[b.n - 2]}, but the day change counts from ${q.pc}`);
  for (let i = 0; i < mins.n; i++) { const d = tradeDay(sym, mins.t[i]), x = D.get(d) || [-Infinity, Infinity, 0]; D.set(d, [Math.max(x[0], mins.h[i]), Math.min(x[1], mins.l[i]), x[2] + 1]); }
  const row = new Map(Array.from(b.t, (t, i) => [t / 86400, i])), usual = [...D.values()].map(x => x[2]).sort((x, y) => x - y)[D.size >> 1], small = [];
  for (const [d, [h, l, n]] of D) { const i = row.get(d); if (i === undefined) { if (n > usual * 0.7) say(`no daily candle for ${iso(d)}`); } else if (h > b.h[i] * 1.003 || l < b.l[i] * 0.997) small.push(iso(d)); }
  if (small.length > 4) say(`daily candles smaller than their five-minute bars on ${small.length} days, last ${small.at(-1)}`);
  // Intraday bars can't hold much more volume than the whole day. If they do, the volume profile is bent.
  const five = await read(`bars/${sym.s}-5m.csv`), sums = new Map(), key = t => new Date(t * 1000).toISOString().slice(0, 10);
  if (five && (sym.type === 'stock' || sym.isin)) {
    const f = parseBars(five), whole = new Map(Array.from(b.t, (t, i) => [key(t), b.v[i]]));
    for (let i = 0; i < f.n; i++) sums.set(key(f.t[i]), (sums.get(key(f.t[i])) || 0) + f.v[i]);
    for (const [d, v] of sums) if (whole.get(d) > 0 && v > whole.get(d) * 1.1) say(`too much volume in the five-minute bars of ${d}`);
  }
  if (!raw) { say('no notes'); continue; }
  take(sym.s, checkNote(sym, JSON.parse(raw), px, st, today));
}
const W = JSON.parse(await read('notes/week.json') || 'null');
if (W) take('week', checkWeek(W, man.q)); else bad.push('week: missing');
// Sentiment: the numbers are complete, belong to the day of the prices and agree with them, and the text is up to date.
const M = JSON.parse(await read('mood.json') || 'null'), T = JSON.parse(await read('notes/mood.json') || 'null'), gone = t => bad.push('sentiment: ' + t);
if (!M) gone('no numbers');
else {
  const D = daysOf(M), n = D.length, S = score(M.raw), es = parseBars(await read('bars/ES-1d.csv') || 't,o,h,l,c,v'), us = parseBars(await read('bars/JPM-1d.csv') || 't,o,h,l,c,v'), iso = t => new Date(t * 1000).toISOString().slice(0, 10);
  if (D.some((d, i) => i && d <= D[i - 1])) gone('days out of order');
  for (const k of MEASURES) { if (M.raw[k].length !== n) gone(`${k}: ${M.raw[k].length} values for ${n} days`); if (M.raw[k].slice(-600).some(v => v === null)) gone(`${k}: a gap in the last two years`); }
  if (M.spx.length !== n || M.spx.some(v => !(v > 0))) gone('S&P 500 incomplete');
  if (!(S.all[n - 1] >= 0 && S.all[n - 1] <= 100)) gone('no score');
  if (us.n && D[n - 1] !== iso(us.t[us.n - 1])) gone(`ends on ${D[n - 1]}, US shares on ${iso(us.t[us.n - 1])}`);
  const c = new Map(Array.from(es.t, (t, i) => [iso(t), es.c[i]])); for (let i = n - 250; i < n; i++) if (c.has(D[i]) && Math.abs(M.spx[i] / c.get(D[i]) - 1) > 0.025) gone(`S&P 500 ${M.spx[i]} on ${D[i]}, the futures closed at ${c.get(D[i])}`);
  const B = M.breadth; if (B.n < 480 || B.up + B.down + B.flat < 480 || [...B.a20, ...B.a50, ...B.a200].some(v => !(v >= 0 && v <= 100))) gone('breadth incomplete');
  if (M.groups.length !== 13 || M.groups.some(g => !(g.n > 10) || g.r === null || g.d === null)) gone('groups incomplete');
  if (M.markets.length !== 11) gone(`${M.markets.length} markets`);
  for (const m of M.markets) {
    const b = parseBars(await read(`bars/${m.s}-1d.csv`) || 't,o,h,l,c,v'), year = BY_ID.get(m.s).type === 'crypto' ? 365 : 252, from = Math.max(0, b.n - 3 * year), v = priceMood(Array.from(b.c).slice(from), year, m.s === 'US10Y'), ds = Array.from(b.t, iso).slice(from), i = v.length - 1;
    for (const [k, j] of [['v', i], ['w', back(ds, i, { d: 7 })], ['m', back(ds, i, { m: 1 })]]) if (!(Math.abs(v[j] - m[k]) < 0.4)) gone(`${m.s}: mood ${m[k]}, from its prices ${v[j]?.toFixed(1)}`);
  }
}
if (T) take('sentiment', checkMood(T, today)); else gone('no text');
for (const f of await readdir(new URL('notes/', dir)).catch(() => [])) { const t = await read('notes/' + f); if (/placeholder|lorem|TODO/i.test(t) || /\b(NaN|undefined|Infinity|null)\b/.test(t)) bad.push(`${f}: unfinished text`); }
if (note.length) console.log('Outside the usual range (needs a reason in the text):\n  ' + note.join('\n  '));
if (old.length) console.log('Overtaken by time:\n  ' + old.join('\n  '));
console.log(bad.length ? 'Problems:\n  ' + bad.join('\n  ') : `All ${SYMBOLS.length} instruments, the weekly list and the sentiment page check out${old.length ? ', apart from the points above' : ''}.`);
process.exitCode = bad.length || (old.length && !process.argv.includes('--data')) ? 1 : 0;
