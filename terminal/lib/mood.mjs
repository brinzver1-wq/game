// Market sentiment: the daily measures behind the score, the breadth of the 500 largest US companies, and a mood for each market.
// The first run reads twenty years of prices for every company. After that the saved file holds the past, and two years are enough.

import { readFile } from 'node:fs/promises';
import { SYMBOLS, BY_ID } from '../public/js/symbols.js';
import { tzOffset } from '../public/js/data.js';
import { MEASURES, daysOf, back, priceMood } from '../public/js/moodmath.js';
import { yahoo, bars } from './feeds.mjs';

const NY = 'America/New_York', START = Date.UTC(2005, 0, 1) / 1000, iso = t => new Date((t + tzOffset(NY, t)) * 1000).toISOString().slice(0, 10);
const LIST = JSON.parse(await readFile(new URL('./us500.json', import.meta.url), 'utf8')), SECTORS = Object.entries(LIST.sectors).map(([name, v]) => [name, v.split(' ')]);
const US = SECTORS.flatMap(x => x[1]), MINE = SYMBOLS.filter(s => s.type === 'stock' && !s.isin);
const AI = MINE.filter(s => s.s === 'NVDA' || ['AI chips', 'Storage, optics, analog', 'AI cloud and software'].includes(s.group));
const GROUPS = [['ai', AI.map(s => s.y)], ['mine', MINE.map(s => s.y)], ...SECTORS], EVERY = [...new Set([...US, ...MINE.map(s => s.y)])];
/** Markets with a mood of their own. In a yield a rise means that the bonds are sold. */
const MARKETS = [['ES'], ['NQ'], ['RTY'], ['DAX'], ['SBITOP'], ['BTC'], ['GC'], ['CL'], ['HG'], ['DXY'], ['US10Y', true]];

/** `n` pieces of work at a time. */
async function each(list, n, work) { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await work(q.shift()); })); }
/** The closes of an answer by day. The newest one can still be missing there, but the quote has it. Rounded, because the same
 *  price comes as 12.34 from one place and as 12.340000152 from another, and that is no rise. */
function closes(r, C) {
  const m = new Map(), M = r.meta; (r.timestamp || []).forEach((t, i) => { if (C[i] > 0) m.set(iso(t), +C[i].toFixed(4)); });
  const d = M.regularMarketTime && iso(M.regularMarketTime); if (d && M.regularMarketPrice > 0 && d >= ([...m.keys()].at(-1) || '')) m.set(d, M.regularMarketPrice);
  return m;
}
async function chart(y, since) {
  const r = (await yahoo(`/v8/finance/chart/${encodeURIComponent(y)}?interval=1d&period1=${since}&period2=${Math.floor(Date.now() / 1000)}&includePrePost=false&events=div`)).chart?.result?.[0];
  if (!r?.timestamp) throw new Error(`${y}: no prices`);
  return { r, m: closes(r, r.indicators.quote[0].close) };
}
/** A fund with its dividends put back in, so that one which pays out every month does not seem to lose. */
function whole({ r, m }) {
  const pay = new Map(), out = new Map(); let v = 1, before = 0;
  for (const x of Object.values(r.events?.dividends || {})) pay.set(iso(x.date), x.amount);
  for (const [d, c] of [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1))) { if (before) v *= (c + (pay.get(d) || 0)) / before; before = c; out.set(d, v); }
  return out;
}
/** The answers for many symbols, twenty in one request. */
async function spark(list, range, take) {
  const parts = []; for (let i = 0; i < list.length; i += 20) parts.push(list.slice(i, i + 20));
  await each(parts, 6, async p => {
    const j = await yahoo(`/v7/finance/spark?symbols=${p.map(encodeURIComponent).join(',')}&range=${range}&interval=1d`);
    for (const x of j.spark?.result || []) { const r = x.response?.[0]; if (r?.meta) take(x.symbol, r); }
  });
}
/** Two years of closes for all shares. */
async function shares() { const out = new Map(); await spark(EVERY, '2y', (y, r) => out.set(y, closes(r, r.indicators?.quote?.[0]?.close || []))); return out; }
/** While the US exchanges are open, the source leaves out the day before, for every share and every index. The answer for one day
 *  alone knows how it ended. all: the closes by symbol. */
async function mended(spx, all) {
  const end = [...spx.m.keys()].sort().at(-1), gap = spx.r.timestamp.map(iso).filter(d => d < end).at(-1), open = [...all.keys()].filter(y => !all.get(y).has(gap));
  if (!gap || !open.length) return;
  await spark(open, '1d', (y, r) => { const t = r.meta.regularMarketTime, c = r.meta.chartPreviousClose; if (c > 0 && t && iso(t) === end) all.get(y).set(gap, +c.toFixed(4)); });
  if (!spx.m.has(gap)) throw new Error(`The day ${gap} is missing`);
}
async function sharesLong() { const out = new Map(); await each(EVERY, 10, async y => { const x = await chart(y, START).catch(() => null); if (x) out.set(y, x.m); }); return out; }

/** Values on the trading days of the S&P 500. A share that did not trade keeps its last price for up to three days. */
function onto(days, m) {
  const out = new Float64Array(days.length).fill(NaN); let last = NaN, gap = 0;
  for (let i = 0; i < days.length; i++) { const v = m.get(days[i]); if (v > 0) { last = v; gap = 0; } else gap++; if (gap <= 3) out[i] = last; }
  return out;
}
const mean = (a, i, k) => { if (i < k - 1) return NaN; let s = 0; for (let j = i - k + 1; j <= i; j++) s += a[j]; return s / k; };
const YEAR = 252;
/** For one share and every day: is it above its averages, and is it at its highest or lowest close of 52 weeks? 1, 0, or unknown. */
function marks(c) {
  const n = c.length, X = Object.fromEntries(['a20', 'a50', 'a200', 'hi', 'lo'].map(k => [k, new Float64Array(n).fill(NaN)])); let run = 0; const s = { 20: 0, 50: 0, 200: 0 };
  for (let i = 0; i < n; i++) {
    if (c[i] !== c[i]) { run = 0; s[20] = s[50] = s[200] = 0; continue; }
    run++;
    for (const k of [20, 50, 200]) { s[k] += c[i]; if (run > k) s[k] -= c[i - k]; if (run >= k) X['a' + k][i] = c[i] > s[k] / k ? 1 : 0; }
    if (run >= YEAR) { let h = -Infinity, l = Infinity; for (let j = i - YEAR + 1; j <= i; j++) { if (c[j] > h) h = c[j]; if (c[j] < l) l = c[j]; } X.hi[i] = c[i] >= h ? 1 : 0; X.lo[i] = c[i] <= l ? 1 : 0; }
  }
  return X;
}

const r = (v, d) => (v === v && v !== undefined ? +v.toFixed(d) : null);
let markets = null;                                // their long series are read again after a quarter of an hour

/**
 * Everything the page shows. saved: the file from an earlier run, which holds the past. daily: rows of daily bars for a symbol
 * of the terminal, if they are already here.
 */
export async function mood(saved, { daily = null, full = false } = {}) {
  const old = !full && saved?.step?.length > 600 && MEASURES.every(k => saved.raw?.[k]?.length === saved.step.length) ? { ...saved, days: daysOf(saved) } : null;
  if (old && Date.now() - Date.parse(old.days.at(-1)) > 200 * 864e5) return mood(null, { daily });
  const since = old ? Math.floor(Date.now() / 1000) - 800 * 86400 : START, FUNDS = ['HYG', 'IEI', 'SPY', 'IEF', 'SPHB', 'SPLV'];
  const [spx, vix, vixNow, vix3, S, ...funds] = await Promise.all([
    chart('^GSPC', since), old ? chart('^VIX', since).then(x => x.m) : bars('VIX', '1d').then(b => new Map(b.map(x => [x[0], x[4]]))), bars('VIX', '1d', true).catch(() => []), chart('^VIX3M', since),
    old ? shares() : sharesLong(), ...FUNDS.map(y => chart(y, since)),
  ]);
  if (S.size < EVERY.length * 0.95) throw new Error(`Only ${S.size} of ${EVERY.length} shares have prices`);
  for (const b of vixNow) vix.set(b[0], b[4]);                      // these bars have yesterday, where the source leaves it out
  await mended(spx, new Map([...S, ['^GSPC', spx.m], ['^VIX', vix], ['^VIX3M', vix3.m], ...FUNDS.map((y, i) => [y, funds[i].m])]));
  const vix3m = vix3.m, [hyg, iei, spy, ief, wild, calm] = funds.map(whole);
  const days = [...spx.m.keys()].sort(), n = days.length, last = n - 1, on = m => onto(days, m), P = on(spx.m), V = on(vix), V3 = on(vix3m);
  const M = new Map([...S].map(([y, m]) => [y, marks(on(m))])), of = list => list.map(y => M.get(y)).filter(Boolean), all = of(US);
  const share = (list, k, i) => { let s = 0, c = 0; for (const x of list) { const v = x[k][i]; if (v === v) { s += v; c++; } } return c ? s / c * 100 : NaN; };
  /** One fund against another: how far the ratio is from its average of 50 days, in percent. */
  const against = (a, b) => { const z = on(b), l = on(a).map((v, i) => Math.log(v / z[i])); return i => (l[i] - mean(l, i, 50)) * 100; };
  const credit = against(hyg, iei), haven = against(spy, ief), appetite = against(wild, calm), net = days.map((_, i) => share(all, 'hi', i) - share(all, 'lo', i));
  const RAW = {
    trend: i => (P[i] / mean(P, i, 125) - 1) * 100, breadth: i => share(all, 'a50', i), highs: i => mean(net, i, 5),
    vix: i => (1 - V[i] / mean(V, i, 50)) * 100, curve: i => (1 - V[i] / V3[i]) * 100, credit, haven, appetite,
  };
  // The past comes from the file. Its last two weeks are worked out again, because the newest day may have been half finished.
  const first = old ? Math.max(YEAR + 5, days.indexOf(old.days.at(-10)) >= 0 ? days.indexOf(old.days.at(-10)) : n) : 125;
  if (first >= n) return mood(null, { daily });                     // the file ends before the years that were read
  const keep = old ? old.days.findIndex(d => d >= days[first]) : 0, cut = a => (old ? a.slice(0, keep) : []), idx = days.map((_, i) => i).slice(first);
  const D = [...(old ? old.days.slice(0, keep) : []), ...days.slice(first)], stamp = D.map(d => Date.parse(d) / 864e5);
  const raw = Object.fromEntries(MEASURES.map(k => [k, [...cut(old?.raw[k]), ...idx.map(i => r(RAW[k](i), k === 'breadth' ? 2 : 3))]]));

  const ago = { w: back(days, last, { d: 7 }), m: back(days, last, { m: 1 }) }, at = (list, k) => [last, ago.w, ago.m].map(i => r(share(list, k, i), 1));
  const px = y => on(S.get(y) || new Map()), move = (y, i, j) => { const c = px(y); return (c[i] / c[j] - 1) * 100; };
  const middle = a => { const s = a.filter(v => v === v).sort((x, y) => x - y), k = s.length; return k ? (s[(k - 1) >> 1] + s[k >> 1]) / 2 : NaN; };
  const step = US.map(y => move(y, last, last - 1)).filter(v => v === v), five = k => r(mean(days.map((_, i) => share(all, k, i)), last, 5), 2);
  const q = spx.r.meta, hours = q.currentTradingPeriod?.regular, t = q.regularMarketTime;
  if (!markets || daily || Date.now() - markets.at > 9e5) {
    const list = []; await each(MARKETS, 4, async ([s, flip]) => {
      const b = await (daily ? daily(s) : bars(s, '1d').catch(() => null)); if (!(b?.length > 600)) return;
      const year = BY_ID.get(s).type === 'crypto' ? 365 : 252, part = b.slice(-3 * year), c = part.map(x => x[4]), v = priceMood(c, year, flip), ds = part.map(x => x[0]), i = c.length - 1, w = back(ds, i, { d: 7 }), m = back(ds, i, { m: 1 });
      list.push({ s, v: r(v[i], 1), w: r(v[w], 1), m: r(v[m], 1), p: c[i], p0: c[m] });
    });
    markets = { at: Date.now(), list: MARKETS.map(([s]) => list.find(x => x.s === s)).filter(Boolean) };
  }
  return {
    at: Date.now(), t, open: !!hours && t >= hours.start && t < hours.end && Date.now() / 1000 < hours.end + 60,
    first: D[0], step: stamp.map((v, i) => (i ? v - stamp[i - 1] : 0)), spx: [...cut(old?.spx), ...idx.map(i => r(P[i], 2))], raw,
    now: { vix: r(V[last], 2), vix3m: r(V3[last], 2), hi: five('hi'), lo: five('lo') },
    breadth: { n: all.length, list: LIST.at, a20: at(all, 'a20'), a50: at(all, 'a50'), a200: at(all, 'a200'), up: step.filter(v => v > 0).length, down: step.filter(v => v < 0).length, flat: step.filter(v => v === 0).length, hi: all.filter(x => x.hi[last] === 1).length, lo: all.filter(x => x.lo[last] === 1).length },
    groups: GROUPS.map(([name, list]) => ({ name, n: of(list).length, a50: at(of(list), 'a50'), a200: at(of(list), 'a200'), r: r(middle(list.map(y => move(y, last, ago.m))), 1), d: r(middle(list.map(y => move(y, last, last - 1))), 2) })),
    markets: markets.list,
  };
}
