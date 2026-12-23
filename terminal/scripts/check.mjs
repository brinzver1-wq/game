// Checks every briefing, projection, weekly pick and the sentiment page against the saved prices: node scripts/check.mjs
// Prints problems and exits with 1 if there are any.

import { readFile, readdir } from 'node:fs/promises';
import { SYMBOLS, BY_ID } from '../public/js/symbols.js';
import { parseBars, tradeDay } from '../public/js/data.js';
import { dailyStats, HORIZON } from '../public/js/stats.js';
import { MEASURES, daysOf, score, back, priceMood } from '../public/js/moodmath.js';

const dir = new URL('../public/data/', import.meta.url), bad = [], note = [];
const read = async p => readFile(new URL(p, dir), 'utf8').catch(() => null);
const man = JSON.parse(await read('manifest.json') || '{"q":{}}');
const today = new Date(man.at || Date.now()).toISOString().slice(0, 10);
const https = u => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/?\S*$/i.test(u || '');
const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));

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
  const N = JSON.parse(raw), B = N.brief, P = N.proj;
  if (!B?.bottom || B.points?.length < 3) say('briefing is thin');
  if (!(B?.news?.length >= 4)) say(`only ${B?.news?.length || 0} news items`);
  for (const n of B?.news || []) { if (!https(n.url)) say(`bad link: ${n.h}`); if (!isDay(n.d) || n.d > today) say(`bad date ${n.d}: ${n.h}`); if (![1, 0, -1].includes(n.imp) || !n.why || !n.src) say(`incomplete: ${n.h}`); }
  for (const n of B?.next || []) if (!isDay(n.d) || n.d < today) say(`"coming up" is in the past: ${n.d} ${n.e}`);
  if (!P) { say('no projections'); continue; }
  if (Math.abs(P.px / px - 1) > 0.03) say(`projection price ${P.px} against ${px} now`);
  let prev = 0;
  for (const [k, H] of Object.entries(HORIZON)) {
    const x = P[k]; if (!x) { say(`no ${k}`); continue; }
    if (!(x.bear < x.base && x.base < x.bull)) say(`${k}: cases out of order`);
    if (x.p?.reduce((a, c) => a + c, 0) !== 100) say(`${k}: chances add to ${x.p?.reduce((a, c) => a + c, 0)}`);
    if (!(x.why?.length > 120)) say(`${k}: explanation too short`);
    const w = x.bull - x.bear; if (w <= prev) say(`${k}: range is not wider than the one before`); prev = w;
    const [lo, hi] = st.range(H.days), r = v => Math.log(v / px) / (st.vol * Math.sqrt(H.days / 252));
    if (r(x.bear) < -1.6 || r(x.bear) > -0.4 || r(x.bull) > 1.9 || r(x.bull) < 0.4) note.push(`${sym.s} ${k}: bear ${r(x.bear).toFixed(2)}σ, bull ${r(x.bull).toFixed(2)}σ (1σ is ${lo.toFixed(Math.min(sym.dec, 3))} to ${hi.toFixed(Math.min(sym.dec, 3))})`);
  }
}
const W = JSON.parse(await read('notes/week.json') || 'null');
if (!W) bad.push('week: missing');
else {
  if (W.picks.length !== 20) bad.push(`week: ${W.picks.length} picks`);
  if (new Set(W.picks.map(p => p.s)).size !== W.picks.length) bad.push('week: a symbol appears twice');
  for (const p of W.picks) {
    const px = man.q[p.s]?.p;
    if (!BY_ID.has(p.s)) bad.push(`week: unknown ${p.s}`);
    if (!(p.below < px && px < p.above)) bad.push(`week ${p.s}: price ${px} is not between ${p.below} and ${p.above}`);
    if (!p.why || !p.expect || !p.when || !p.src?.length) bad.push(`week ${p.s}: incomplete`);
    for (const x of p.src || []) if (!https(x.url)) bad.push(`week ${p.s}: bad link`);
  }
}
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
if (!T) gone('no text');
else {
  if (T.at.slice(0, 10) !== today) gone(`text from ${T.at.slice(0, 10)}`);
  if (T.drives.length < 3 || T.drives.some(d => ![1, 0, -1].includes(d.dir) || !d.src.length || d.src.some(x => !https(x.url)))) gone('a reason without direction or source');
  if (!T.up.length || !T.down.length || T.polls.length < 6) gone('text is thin');
  for (const p of T.polls) if (!isDay(p.d) || p.d > today || Date.parse(today) - Date.parse(p.d) > 45 * 864e5 || !https(p.url) || !p.src || !p.val || !p.note || !['fear', 'neutral', 'greed'].includes(p.tone)) gone(`survey incomplete or old: ${p.name} ${p.d}`);
}
for (const f of await readdir(new URL('notes/', dir)).catch(() => [])) { const t = await read('notes/' + f); if (/placeholder|lorem|TODO/i.test(t) || /\b(NaN|undefined|Infinity|null)\b/.test(t)) bad.push(`${f}: unfinished text`); }
if (note.length) console.log('Outside the usual range (needs a reason in the text):\n  ' + note.join('\n  '));
console.log(bad.length ? 'Problems:\n  ' + bad.join('\n  ') : `All ${SYMBOLS.length} instruments, the weekly list and the sentiment page check out.`);
process.exitCode = bad.length ? 1 : 0;
