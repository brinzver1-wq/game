// Where prices and headlines come from. Used by the live server and the snapshot script.

import { BY_ID } from '../public/js/symbols.js';
import { tzOffset, tradeDay } from '../public/js/data.js';
import { ljseBars, ljseQuote } from './ljse.mjs';

const HEAD = { 'user-agent': 'Mozilla/5.0 (compatible; trading-terminal)', accept: 'application/json,text/csv,*/*' };
const YAHOO = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const SEC = { '5m': 300, '1h': 3600, '1d': 86400 };
const wait = ms => new Promise(r => setTimeout(r, ms));

async function get(url, tries = 4) {
  for (let i = 0; ; i++) {
    let r, err;
    try { r = await fetch(url, { headers: HEAD, signal: AbortSignal.timeout(20000) }); } catch (e) { err = e; }
    if (r?.ok) return r;
    const retry = err || r.status === 429 || r.status >= 500;
    if (!retry || i >= tries - 1) throw new Error(`${new URL(url).host}: ${err ? err.cause?.code || err.message : 'HTTP ' + r.status}`);
    await wait(600 * 2 ** i);
  }
}
let turn = 0;
/** Yahoo runs two equivalent hosts. Use them in turn, and fall back to the other. */
async function yahoo(path) {
  const a = turn++ % 2;
  try { return await (await get(YAHOO[a] + path, 2)).json(); } catch (e) {
    if (/HTTP 4(0|1|2[^9])/.test(e.message)) throw e;
    return (await get(YAHOO[1 - a] + path)).json();
  }
}

const dayFmt = new Map();
function dateIn(tz, t) {
  let f = dayFmt.get(tz);
  if (!f) dayFmt.set(tz, f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
  return f.format(new Date(t * 1000));
}

// ---------------------------------------------------------------- bars

/** Rows of [time, open, high, low, close, volume]; time is a date for daily bars, else epoch seconds. tail: only the newest. */
export async function bars(id, base, tail = false) {
  const sym = BY_ID.get(id);
  if (!sym || !SEC[base]) throw new Error('Unknown series');
  if (sym.isin) return ljseBars(sym, base, tail, get);
  const now = Math.floor(Date.now() / 1000);
  const q = base === '5m' ? `interval=5m&range=${tail ? '1d' : '60d'}` : base === '1h' ? `interval=60m&range=${tail ? (tail === 'month' ? '1mo' : '5d') : '730d'}`
    : tail ? 'interval=1d&range=5d' : `interval=1d&period1=0&period2=${now}`;
  const ask = q => yahoo(`/v8/finance/chart/${encodeURIComponent(sym.y)}?${q}&includePrePost=false`);
  // 730d means trading days, about three years. A listing younger than that but older than two has to be asked by date.
  const j = await ask(q).catch(e => { if (base === '1h' && !tail && /HTTP 422/.test(e.message)) return ask(`interval=60m&period1=${now - 728 * 86400}&period2=${now}`); throw e; });
  const r = j.chart?.result?.[0];
  if (!r) throw new Error(`${id}: ${j.chart?.error?.description || 'no data'}`);
  const rows = tidy(r, sym, base);
  return base === '1d' && sym.type === 'future' ? mend(sym, rows, await bars(id, '1h', tail && 'month').catch(() => [])) : rows;
}

/** In the week a futures contract expires, Yahoo's daily bars stay with it (the last one stops at the 9:30
 *  settlement) while the hourly bars are already on the next contract. Take those days from the hourly bars. */
function mend(sym, days, hourly) {
  const S = new Map();
  for (const [t, o, h, l, c, v] of hourly) {
    const k = new Date(tradeDay(sym, t) * 864e5).toISOString().slice(0, 10), x = S.get(k);
    if (!x) S.set(k, [k, o, h, l, c, v, 1]); else { x[2] = Math.max(x[2], h); x[3] = Math.min(x[3], l); x[4] = c; x[5] += v; x[6]++; }
  }
  return days.map((r, i) => {
    const x = S.get(r[0]); if (!x || x[6] < 18) return r;
    const off = [1, 2, 3].map(j => x[j] / r[j] - 1);
    if (off.every(v => v > 0.0025) || off.every(v => v < -0.0025)) return x.slice(0, 6);
    return r[5] === days[i - 1]?.[5] ? [...r.slice(0, 5), x[5]] : r;      // the volume is sometimes a copy of the day before
  });
}

function tidy(r, sym, base) {
  const T = r.timestamp || [], Q = r.indicators.quote[0], out = [], sec = SEC[base], daily = base === '1d';
  const session = t => (sym.type === 'future' ? new Date(tradeDay(sym, t) * 864e5).toISOString().slice(0, 10) : dateIn(sym.tz, t));     // Sunday evening's futures belong to Monday
  const local = t => Math.floor((t + tzOffset(sym.tz, t)) / 86400), end = r.meta.currentTradingPeriod?.regular?.end;
  const shut = t => sym.type === 'stock' && ((t + tzOffset(sym.tz, t)) % 86400 >= sym.close || t >= end);
  for (let i = 0; i < T.length; i++) {
    const c = Q.close[i]; if (!(c > 0)) continue;
    const o = Q.open[i] > 0 ? Q.open[i] : c, h = Math.max(Q.high[i] || c, o, c), l = Math.min(Q.low[i] > 0 ? Q.low[i] : c, o, c), v = Q.volume[i] || 0;
    const last = out[out.length - 1]; let t = daily ? session(T[i]) : T[i];
    // The bar still forming, and the closing price after the bell, can arrive as an extra row: fold them in.
    if (last && (daily ? last[0] === t : t - last[0] < sec || (shut(t) && local(t) === local(last[0])))) { last[2] = Math.max(last[2], h); last[3] = Math.min(last[3], l); last[4] = c; last[5] = Math.max(last[5], v); continue; }
    if (!daily && last && local(t) === local(last[0])) t = last[0] + Math.floor((t - last[0]) / sec) * sec;
    out.push([t, o, h, l, c, v]);
  }
  return out;
}

const num = x => String(+x.toFixed(x < 10 ? 4 : 2));
export const toCsv = rows => 't,o,h,l,c,v\n' + rows.map(r => `${r[0]},${num(r[1])},${num(r[2])},${num(r[3])},${num(r[4])},${Math.round(r[5])}`).join('\n') + '\n';

// ---------------------------------------------------------------- quotes and headlines

/** Last price, previous close, today's path and the price outside trading hours, for many symbols at once. */
export async function quotes(ids) {
  const all = ids.map(id => BY_ID.get(id)).filter(Boolean), list = all.filter(s => !s.isin), out = {};
  await Promise.all(all.filter(s => s.isin).map(async s => { const q = await ljseQuote(s, get).catch(() => null); if (q) out[s.s] = { p: q.p, pc: q.pc, t: q.t, spark: thin(q.path, 40) }; }));
  for (let i = 0; i < list.length; i += 15) {
    const part = list.slice(i, i + 15);
    const j = await yahoo(`/v7/finance/spark?symbols=${part.map(s => encodeURIComponent(s.y)).join(',')}&range=1d&interval=5m`);
    for (const x of j.spark?.result || []) {
      const s = part.find(p => p.y === x.symbol), r = x.response?.[0], m = r?.meta; if (!s || !m) continue;
      const path = (r.indicators?.quote?.[0]?.close || []).filter(v => v > 0).map(v => +v.toFixed(4));
      const q = out[s.s] = { p: m.regularMarketPrice, pc: m.previousClose ?? m.chartPreviousClose, t: m.regularMarketTime, spark: thin(path, 40) };
      if (m.hasPrePostMarketData && m.fulldayPrice > 0 && m.fulldayPrice !== q.p && !open(m)) q.x = m.fulldayPrice;
    }
  }
  return out;
}
const open = m => { const now = Date.now() / 1000, r = m.currentTradingPeriod?.regular; return !!r && now >= r.start && now < r.end; };
export function thin(a, n) { if (a.length <= n) return a; const out = []; for (let i = 0; i < n; i++) out.push(a[Math.round(i * (a.length - 1) / (n - 1))]); return out; }

export async function news(id) {
  const sym = BY_ID.get(id); if (!sym) throw new Error('Unknown symbol');
  const q = sym.type === 'stock' && !sym.isin ? sym.s : sym.short || sym.name;
  const j = await yahoo(`/v1/finance/search?q=${encodeURIComponent(q)}&newsCount=10&quotesCount=0&enableFuzzyQuery=false`);
  return (j.news || []).filter(n => /^https:/.test(n.link)).map(n => ({ h: n.title, src: n.publisher, url: n.link, t: n.providerPublishTime })).sort((a, b) => b.t - a.t).slice(0, 8);
}

// ---------------------------------------------------------------- company facts, from filings

const FIELDS = { sh: 'quarterlyOrdinarySharesNumber', rev: 'trailingOperatingRevenue', op: 'trailingOperatingIncome', ni: 'trailingNormalizedIncome', net: 'trailingNetIncome', fcf: 'trailingFreeCashFlow', cash: 'quarterlyCashCashEquivalentsAndShortTermInvestments', cash2: 'quarterlyCashAndCashEquivalents', debt: 'quarterlyTotalDebt', q: 'quarterlyOperatingRevenue' };
/** Shares, sales, profit, cash and debt, turned into the currency the price is quoted in with rate(). */
export async function facts(id, rate = async () => 1) {
  const sym = BY_ID.get(id); if (!sym || sym.type !== 'stock') return null;
  const now = Math.floor(Date.now() / 1000), code = encodeURIComponent(sym.f || sym.y);
  const [j, c] = await Promise.all([yahoo(`/ws/fundamentals-timeseries/v1/finance/timeseries/${code}?type=${Object.values(FIELDS).join(',')}&period1=${now - 900 * 86400}&period2=${now}`), yahoo(`/v8/finance/chart/${code}?interval=1d&range=1y&events=split`)]);
  const got = {}; let cur = '';
  for (const x of j.timeseries?.result || []) { const k = x.meta.type[0]; got[k] = (x[k] || []).filter(Boolean).map(y => { if (/Revenue|Income/.test(k)) cur ||= y.currencyCode; return [y.asOfDate, y.reportedValue.raw]; }); }
  const last = k => got[FIELDS[k]]?.at(-1)?.[1], q = got[FIELDS.q] || [], n = q.at(-1), ago = n && q.find(r => Math.abs(Date.parse(n[0]) - Date.parse(r[0]) - 365 * 864e5) < 20 * 864e5);
  const f = await rate(cur, sym), m = v => (v === undefined ? undefined : Math.round(v * f));
  const at = got[FIELDS.rev]?.at(-1)?.[0] || n?.[0]; if (!at) return null;
  // The share count is from the last filing: apply any split since then.
  let sh = last('sh'); const on = Date.parse(got[FIELDS.sh]?.at(-1)?.[0]) / 1000;
  for (const x of Object.values(c.chart?.result?.[0]?.events?.splits || {})) if (x.date > on) sh *= x.numerator / x.denominator;
  return { at, sh: sh && Math.round(sh / (sym.adr || 1)), rev: m(last('rev')), op: m(last('op')), ni: m(last('ni') ?? last('net')), fcf: m(last('fcf')), cash: m(last('cash') ?? last('cash2')), debt: m(last('debt')), grow: ago ? +((n[1] / ago[1] - 1) * 100).toFixed(1) : undefined, growAt: ago ? n[0] : undefined };
}
/** One unit of `cur` in `to`. */
export async function fx(cur, to) {
  if (!cur || cur === to) return 1;
  const j = await yahoo(`/v8/finance/chart/${cur}${to}=X?interval=1d&range=5d`);
  return j.chart.result[0].meta.regularMarketPrice;
}
