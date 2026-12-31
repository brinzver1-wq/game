// Where prices and headlines come from. Used by the live server and the snapshot script.

import { BY_ID } from '../public/js/symbols.js';
import { tzOffset, tradeDay } from '../public/js/data.js';
import { ljseBars, ljseQuote, ljseNews } from './ljse.mjs';
import { pick } from './wire.mjs';

const HEAD = { 'user-agent': 'Mozilla/5.0 (compatible; trading-terminal)', accept: 'application/json,text/csv,*/*' };
const YAHOO = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const SEC = { '5m': 300, '1h': 3600, '1d': 86400 };
const wait = ms => new Promise(r => setTimeout(r, ms));

async function get(url, tries = 4, ms = 20000) {
  for (let i = 0; ; i++) {
    let r, err;
    try { r = await fetch(url, { headers: HEAD, signal: AbortSignal.timeout(ms) }); } catch (e) { err = e; }
    if (r?.ok) return r;
    const retry = err ? err.name !== 'TimeoutError' : r.status === 429 || r.status >= 500;       // a host that stays silent is not asked twice
    if (!retry || i >= tries - 1) throw new Error(`${new URL(url).host}: ${err ? err.cause?.code || err.message : 'HTTP ' + r.status}`);
    await wait(600 * 2 ** i);
  }
}
let turn = 0;
/** Yahoo runs two equivalent hosts. Use them in turn, and fall back to the other. */
export async function yahoo(path, ms) {
  const a = turn++ % 2;
  try { return await (await get(YAHOO[a] + path, 2, ms)).json(); } catch (e) {
    if (/HTTP 4(0|1|2[^9])/.test(e.message)) throw e;
    return (await get(YAHOO[1 - a] + path, 4, ms)).json();
  }
}
/** The result, or nothing if it takes too long. What arrives later is there for the next request. A clock that nobody needs any more is stopped, or a script would have to wait for it. */
const soon = (p, ms) => { let clock; return Promise.race([p, new Promise(go => { clock = setTimeout(go, ms); })]).finally(() => clearTimeout(clock)); };

/** The local date of a moment. */
const dateIn = (tz, t) => new Date((t + tzOffset(tz, t)) * 1000).toISOString().slice(0, 10);
/** The trading day a moment belongs to. Sunday evening's futures belong to Monday. */
export const dayOf = (sym, t) => new Date(tradeDay(sym, t) * 864e5).toISOString().slice(0, 10);

// ---------------------------------------------------------------- bars

/** Rows of [time, open, high, low, close, volume]; time is a date for daily bars, else epoch seconds. tail: only the newest. */
export async function bars(id, base, tail = false) {
  const rows = await fetched(id, base, tail);
  // On a day without trading Ljubljana has nothing new, and at times the source knows no short ranges. A page that slept
  // through the last session still needs it, so then the newest bars are the end of the whole series.
  if (rows.length || !tail) return rows;
  const month = base === '1h' && tail !== 'month' && !BY_ID.get(id).isin ? await fetched(id, base, 'month').catch(() => []) : [];
  return month.length ? month : (await kept(id, base, 6e4)).slice(-300);
}
async function fetched(id, base, tail) {
  const sym = BY_ID.get(id);
  if (!sym || !SEC[base]) throw new Error('Unknown series');
  // An empty series is a failure, so that nobody keeps it: the next request asks again. Only the newest bars may be missing.
  const some = rows => { if (!rows.length && !tail) throw new Error(`${id}: no prices`); return rows; };
  if (sym.isin) return some(await ljseBars(sym, base, tail, get));
  const now = Math.floor(Date.now() / 1000);
  const q = base === '5m' ? `interval=5m&range=${tail ? '1d' : '60d'}` : base === '1h' ? `interval=60m&range=${tail ? (tail === 'month' ? '1mo' : '5d') : '730d'}`
    : tail ? 'interval=1d&range=5d' : `interval=1d&period1=0&period2=${now}`;
  const ask = q => yahoo(`/v8/finance/chart/${encodeURIComponent(sym.y)}?${q}&includePrePost=false&events=split`);
  // 730d means trading days, about three years. A listing younger than that but older than two has to be asked by date.
  const j = await ask(q).catch(e => { if (base === '1h' && !tail && /HTTP 422/.test(e.message)) return ask(`interval=60m&period1=${now - 728 * 86400}&period2=${now}`); throw e; });
  const r = j.chart?.result?.[0];
  if (!r) throw new Error(`${id}: ${j.chart?.error?.description || 'no data'}`);
  let rows = some(tidy(r, sym, base));
  if (base === '5m' && !tail && torn(sym, rows)) rows = join(rows, await ask(q).then(j => tidy(j.chart.result[0], sym, base)).catch(() => []));
  // No volume, or none that can be trusted: for crypto it is only the change of a 24-hour total, so hours don't add up to days.
  if (sym.byTime && (base !== '1d' || sym.dry)) for (const b of rows) b[5] = 0;
  const gauge = sym.type === 'index' && sym.dry;
  if (base === '1d') {
    const sent = rows; rows = await filled(rows, r, sym, async () => { const j = await ask('interval=5m&range=5d'); return j.chart?.result?.[0]?.timestamp?.length ? j : ask('interval=5m&range=1mo'); });
    const fix = gauge ? steady : { future: mend, currency: closed }[sym.type];
    const out = fix ? fix(rows, fromHours(sym, await bars(id, '1h', tail && 'month').catch(() => []))) : rows;
    return sym.type === 'future' ? settled(out, sent, sym) : out;
  }
  if (gauge) return steady(rows);
  if (sym.type !== 'stock') return rows;
  const [days, fine] = await Promise.all([kept(id, '1d', 600e3), base === '1h' && (tail ? bars(id, '5m', true).catch(() => []) : kept(id, '5m', 15e3))]);
  return inside(weigh(rows, sym, r, fine, days), sym, days);
}

const keep = new Map();
/** Bars that help to repair others, kept for a moment: finished days don't change. */
function kept(id, base, ms) {
  const k = id + base; let x = keep.get(k);
  if (!x || Date.now() - x.at > ms) keep.set(k, x = { at: Date.now(), rows: bars(id, base).catch(() => { keep.delete(k); return []; }) });
  return x.rows;
}
/** Now and then an intraday bar holds a price from outside the session: a trade after the bell on a short day, or a
 *  misprint. The daily bar knows the true range of a finished day. */
export function inside(rows, sym, days) {
  const D = new Map(days.map(d => [d[0], d])), at = rows.map(b => dateIn(sym.tz, b[0])), ends = new Map(rows.map((b, i) => [at[i], b[4]]));
  D.delete(dateIn(sym.tz, Date.now() / 1000));                              // today is still moving
  const off = [...ends].filter(([k, c]) => D.has(k) && Math.abs(c / D.get(k)[4] - 1) > 0.02);
  if (off.length > ends.size * 0.05) return rows;                           // counted in other units, for example after a split
  return rows.filter((b, i) => {
    const d = D.get(at[i]); if (!d) return true;
    if (b[3] > d[2] * 1.005 || b[2] < d[3] * 0.995) return false;
    for (let j = 1; j < 5; j++) b[j] = Math.min(d[2], Math.max(d[3], b[j]));
    return true;
  });
}
/** Volatility and yields have no trades, so one wrong quote shows up as a long spike down that is gone a moment later.
 *  A day goes by its hours, because on wild days a deep low can be real. Some days also stop in the morning. */
function steady(rows, S) {
  for (const b of rows) {
    const x = S?.get(b[0]), low = S ? x?.[3] : Math.min(b[1], b[4]);
    if (b[3] < low * (S ? 0.95 : 0.8)) b[3] = low;
    if (x && (x[4] > b[2] || x[4] < b[3]) && Math.abs(x[4] / b[4] - 1) > 0.03) { b[2] = Math.max(b[2], x[2]); b[3] = Math.min(b[3], x[3]); b[4] = x[4]; }
  }
  return rows;
}

/** Yahoo's intraday share volume has three faults that would bend the volume profile and VWAP: on some days all of it
 *  is doubled, before a split it is still counted in old shares, and now and then a bar holds the day's running total
 *  instead of its own volume. Where there are five-minute bars, an hour is what they add up to. */
export function weigh(rows, sym, { meta, events }, fine, daily = []) {
  const days = new Map(), whole = new Map(daily.map(d => [d[0], d[5]]));
  for (const b of rows) { const k = dateIn(sym.tz, b[0]); if (days.has(k)) days.get(k).push(b); else days.set(k, [b]); }
  // Doubled numbers are all even, and a dozen of them in a row is no chance. Hours show it by adding up to more than the
  // day, and there the last one is correct.
  for (const [k, d] of days) {
    const v = d.map(b => b[5]).filter(Boolean);
    if (fine ? v.reduce((s, x) => s + x, 0) > whole.get(k) * 1.02 : v.length > 11 && v.every(x => x % 2 === 0)) for (const b of fine ? d.slice(0, -1) : d) b[5] /= 2;
  }
  for (const x of Object.values(events?.splits || {})) for (const b of rows) if (b[0] < x.date) b[5] *= x.numerator / x.denominator;
  for (const d of days.values()) (fine ? hours : steps)(d);
  if (fine) {
    const own = new Map(); let i = 0;
    for (const f of fine) { while (rows[i + 1]?.[0] <= f[0]) i++; if (rows[i] && f[0] >= rows[i][0] && f[0] < rows[i][0] + 3600) own.set(i, (own.get(i) || 0) + f[5]); }
    for (const [k, v] of own) if (v) rows[k][5] = v;
  } else {
    whole.set(dateIn(sym.tz, meta.regularMarketTime), meta.regularMarketVolume);
    for (const [k, d] of days) if (whole.get(k) > 0) capped(d, whole.get(k));
  }
  return rows;
}
/** The bars of a day can't add up to more than was traded. If they do, those that tower over the bars beside them are wrong. If there
 *  is none, what is left over sits in the biggest one, usually the opening. */
function capped(d, total) {
  for (let n = 0; n < 8; n++) {
    const over = d.reduce((s, b) => s + b[5], 0) - total; let top = null, usual = 0; if (over <= total * 0.03) return;
    d.forEach((b, i) => {
      const near = [d[i - 2], d[i - 1], d[i + 1], d[i + 2]].map(x => x?.[5]).filter(v => v > 0).sort((x, y) => x - y), u = near[(near.length - 1) >> 1] || 0;
      if (i && u && b[5] > u * 5 && b[5] - u > over * 0.2 && !(top && top[5] - usual >= b[5] - u)) { top = b; usual = u; }
    });
    if (top) { top[5] = usual; continue; }
    top = d.reduce((a, b) => (b[5] > a[5] ? b : a)); top[5] = Math.max(0, top[5] - over); return;
  }
}
/** Five-minute bars: a running total is about everything traded before it that day or more, and towers over the bars beside it. */
function steps(d) {
  let sum = 0;
  d.forEach((b, i) => {
    const v = b[5], next = d[i + 1]?.[5], near = [i > 1 ? d[i - 1][5] : 0, next < v * 0.97 ? next : 0].filter(x => x > 0), usual = near.reduce((s, x) => s + x, 0) / near.length;
    if (i && v >= sum * (i > 9 && next > usual * 0.1 ? 0.9 : 1) && v > usual * (i > 1 ? 5 : 4) && v - sum < sum * 0.3 + Math.max(...near) * 4) b[5] = Math.round(usual);
    sum += b[5];
  });
}
/** Hourly bars: one hour is empty and the next has the running total, so what the two traded together is known. */
function hours(d) {
  let sum = 0;
  d.forEach((b, i) => {
    if (i > 1 && b[5] >= sum && d[i - 1][5] < sum * 0.004) { const both = b[5] - sum; d[i - 1][5] += Math.round(both * 0.54); b[5] = Math.round(both * 0.46); sum += both; } else sum += b[5];
  });
}

/** From midnight in New York until the morning, the source leaves the day that has just ended open: a share has no close
 *  yet, an index or the dollar no prices at all. The quote knows the close of a share, five-minute bars know the rest. */
export async function filled(rows, r, sym, fine) {
  const Q = r.indicators.quote[0], M = r.meta, have = new Set(rows.map(x => x[0])), known = i => real(sym, Q.open[i]) && real(sym, Q.high[i]) && real(sym, Q.low[i]);
  const lost = (r.timestamp || []).map((t, i) => [dayOf(sym, t), i]).slice(-5).filter(([d]) => !have.has(d) && (sym.type === 'crypto' || new Date(d).getUTCDay() % 6));
  if (!lost.length) return rows;
  const end = d => (dayOf(sym, M.regularMarketTime) === d && real(sym, M.regularMarketPrice) ? M.regularMarketPrice : null);
  let S = new Map();
  if (!lost.every(([d, i]) => known(i) && end(d))) S = fromHours(sym, tidy((await fine().catch(() => null))?.chart?.result?.[0] || { indicators: { quote: [{}] }, meta: {} }, sym, '5m'));
  const usual = [...S].filter(([d]) => have.has(d)).map(([, x]) => x[6]).sort((a, b) => a - b), full = usual[usual.length >> 1] * 0.7 || 1;
  const add = lost.map(([d, i]) => {
    const x = S.get(d), own = known(i), c = end(d) ?? x?.[4]; if (!c || !(own || x?.[6] >= full)) return null;
    const [o, h, l] = own ? [Q.open[i], Q.high[i], Q.low[i]] : x.slice(1, 4);
    return [d, o, Math.max(h, o, c), Math.min(l, o, c), c, Q.volume?.[i] || x?.[5] || 0];
  }).filter(Boolean);
  return add.length ? [...rows, ...add].sort((a, b) => (a[0] < b[0] ? -1 : 1)) : rows;
}

/** Trading days put together from hourly bars. The last field counts the hours. */
function fromHours(sym, hourly) {
  const S = new Map();
  for (const [t, o, h, l, c, v] of hourly) {
    const k = dayOf(sym, t), x = S.get(k);
    if (!x) S.set(k, [k, o, h, l, c, v, 1]); else { x[2] = Math.max(x[2], h); x[3] = Math.min(x[3], l); x[4] = c; x[5] += v; x[6]++; }
  }
  return S;
}
/** In the week a futures contract expires, Yahoo's daily bars stay with it (the last one stops at the 9:30
 *  settlement) while the hourly bars are already on the next contract. Take those days from the hourly bars.
 *  For silver and copper, and for gold until 2020, the daily bars even follow the nearest month all year, although hardly
 *  anyone trades it: 36 contracts a day instead of 30,000. Where there are hours, they give such a day. Before that only
 *  its settlement can be trusted, so the day begins where the one before ended, as it does in a market that never sleeps. */
export function mend(days, S) {
  const quiet = r => r[5] < 1000, thin = days.filter(quiet).length > days.length * 0.3;
  return days.map((r, i) => {
    const x = S.get(r[0]), before = days[i - 1]?.[4];
    if (!x || x[6] < 18) return thin && quiet(r) && before && !x ? [r[0], before, Math.max(r[2], before), Math.min(r[3], before), r[4], r[5]] : r;
    const off = [1, 2, 3].map(j => x[j] / r[j] - 1), copy = r[5] === days[i - 1]?.[5];      // the volume is sometimes a copy of the day before
    if (off.every(v => v > 0.0025) || off.every(v => v < -0.0025)) return x.slice(0, 6);
    if ((!copy && r[5] < x[5] * 0.1) || r[2] - r[3] < (x[2] - x[3]) * 0.4) return x.slice(0, 6);
    return copy ? [...r.slice(0, 5), x[5]] : r;
  });
}

/** A day taken from the hours ends with its last trade. Today's change counts from the official settlement, which comes
 *  with the quote. */
async function settled(days, raw, sym) {
  if (days.slice(-3).every(r => raw.includes(r))) return days;
  const m = [...await lines([sym], '1d').catch(() => [])][0]?.[1].m, c = m?.previousClose;
  const i = m ? days.findLastIndex(r => r[0] < dayOf(sym, m.regularMarketTime)) : -1, r = days[i];
  if (r && !raw.includes(r) && c > r[3] * 0.995 && c < r[2] * 1.005) days[i] = [r[0], r[1], Math.max(r[2], c), Math.min(r[3], c), c, r[5]];
  return days;
}

/** Yahoo's daily currency bars repeat the open as the close, and a few days of 2008 hold prices of another month.
 *  Take the last years from the hourly bars. Before that a day ends where the next one opens. */
function closed(days, S) {
  const far = (a, b) => Math.abs(a[1] / b[1] - 1) > 0.03, have = new Set(days.map(r => r[0]));
  const more = [...S.values()].filter(x => x[6] > 18 && x[0] > days[0][0] && !have.has(x[0])).map(x => x.slice(0, 6));      // Good Friday and Easter Monday are missing
  if (more.length) days = [...days, ...more].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const ok = days.filter((r, i) => !(i && days[i + 1] && far(r, days[i - 1]) && far(r, days[i + 1]) && !far(days[i - 1], days[i + 1])));
  return ok.map((r, i) => {
    const x = S.get(r[0]), c = ok[i + 1]?.[1];
    if (x && (x[6] > 18 || !c)) return x.slice(0, 6);
    return c && Math.abs(r[4] / r[1] - 1) < 0.0004 ? [r[0], r[1], Math.max(r[2], c), Math.min(r[3], c), c, 0] : r;
  });
}

/** The source runs on many machines, and now and then one of them lacks an hour or two that the others have. Stocks and
 *  indices trade without a break, so five-minute bars that stop for half an hour within a day are worth a second request. */
const torn = (sym, rows) => (sym.type === 'stock' || sym.type === 'index') && rows.some((b, i) => i && b[0] - rows[i - 1][0] > 1800 && b[0] - rows[i - 1][0] < 30000);
/** Two answers for the same series in one: what only the second one has goes into the holes of the first. */
function join(rows, more) {
  const have = new Set(rows.map(b => b[0])), add = more.filter(b => !have.has(b[0]) && b[0] > rows[0][0] && b[0] < rows.at(-1)[0]);
  return add.length ? [...rows, ...add].sort((a, b) => a[0] - b[0]) : rows;
}

/** A price that can be real. Only crude oil has ever traded below zero, on 20 and 21 April 2020. */
const real = (sym, p) => p > 0 || (sym.below && p < 0);

function tidy(r, sym, base) {
  const T = r.timestamp || [], Q = r.indicators.quote[0], out = [], sec = SEC[base], daily = base === '1d';
  const local = t => Math.floor((t + tzOffset(sym.tz, t)) / 86400), end = r.meta.currentTradingPeriod?.regular?.end;
  const shut = t => (sym.type === 'stock' || sym.type === 'index') && ((t + tzOffset(sym.tz, t)) % 86400 >= sym.close || t >= end);
  for (let i = 0; i < T.length; i++) {
    const c = Q.close[i]; if (!real(sym, c)) continue;
    const o = real(sym, Q.open[i]) ? Q.open[i] : c, h = Math.max(Q.high[i] || c, o, c), l = Math.min(real(sym, Q.low[i]) ? Q.low[i] : c, o, c), v = Q.volume[i] || 0;
    const last = out[out.length - 1]; let t = daily ? dayOf(sym, T[i]) : T[i];
    // The bar still forming, and the closing price after the bell, can arrive as an extra row: fold them in.
    if (last && (daily ? last[0] === t : t - last[0] < sec || (shut(t) && local(t) === local(last[0])))) { last[2] = Math.max(last[2], h); last[3] = Math.min(last[3], l); last[4] = c; last[5] = Math.max(last[5], v); continue; }
    if (!daily && last && local(t) === local(last[0])) t = last[0] + Math.floor((t - last[0]) / sec) * sec;
    out.push([t, o, h, l, c, v]);
  }
  return out;
}

/** For about a day the source's daily bar of the last session ends on the last trade. The quote knows the official close at once, so header and chart agree. */
export function settle(sym, rows, q) {
  const r = q?.pc > 0 && rows[rows.findLastIndex(r => r[0] < dayOf(sym, q.t))];
  if (r && Math.abs(r[4] / q.pc - 1) < 0.005) { r[4] = q.pc; r[2] = Math.max(r[2], q.pc); r[3] = Math.min(r[3], q.pc); }
  return rows;
}

export function toCsv(rows, dec = 2) {
  const num = x => String(+x.toFixed(x < 10 ? Math.max(4, dec + 1) : Math.max(2, dec)));
  return 't,o,h,l,c,v\n' + rows.map(r => `${r[0]},${num(r[1])},${num(r[2])},${num(r[3])},${num(r[4])},${Math.round(r[5])}`).join('\n') + '\n';
}

// ---------------------------------------------------------------- quotes and headlines

/** Last price, previous close, the recent path and the price outside trading hours, for many symbols at once. One source
 *  that stays silent must not hold up the others, so every part has its own time limit. patient: wait for all of them. */
export async function quotes(ids, patient = false) {
  const all = ids.map(id => BY_ID.get(id)).filter(Boolean), list = all.filter(s => !s.isin), out = {};
  const home = Promise.all(all.filter(s => s.isin).map(async s => { const q = await ljseQuote(s, get).catch(() => null); if (q) out[s.s] = { p: q.p, pc: q.pc, t: q.t, spark: thin(q.path, 40) }; }));
  const parts = []; for (let i = 0; i < list.length; i += 15) parts.push(list.slice(i, i + 15));
  const got = await Promise.allSettled(parts.map(async part => {
    const [today] = await Promise.all([lines(part, '1d'), soon(recall(part), 6000), soon(days(part), 6000)]);
    for (const [s, { m, rows }] of today) {
      if (!m.regularMarketPrice || !m.regularMarketTime) continue;
      const q = out[s.s] = { p: m.regularMarketPrice, pc: before(s, m.regularMarketTime) ?? m.previousClose ?? m.chartPreviousClose, t: m.regularMarketTime, spark: thin(path(s, rows, m), 40) };
      if (s.type === 'stock' && m.hasPrePostMarketData && m.fulldayPrice > 0 && m.fulldayPrice !== q.p && !open(m)) q.x = m.fulldayPrice;
    }
  }));
  await soon(home, patient || !list.length ? 30000 : 1500);
  // Some prices missing is fine, the page keeps its last ones. None at all is not an answer.
  if (!list.some(s => out[s.s]) && list.length) throw got.find(r => r.reason)?.reason || new Error('The price source sent no prices');
  return out;
}
/** Five-minute closes of up to 15 symbols, as [time, close]. */
async function lines(part, range) {
  const j = await yahoo(`/v7/finance/spark?symbols=${part.map(s => encodeURIComponent(s.y)).join(',')}&range=${range}&interval=5m`, 6000), out = new Map();
  for (const x of j.spark?.result || []) {
    const s = part.find(p => p.y === x.symbol), r = x.response?.[0]; if (!s || !r?.meta) continue;
    const C = r.indicators?.quote?.[0]?.close || [];
    out.set(s, { m: r.meta, rows: (r.timestamp || []).map((t, i) => [t, C[i]]).filter(r => real(s, r[1])).map(r => [r[0], +r[1].toFixed(4)]) });
  }
  return out;
}
const SESSION = 78, past = new Map();            // five-minute steps in a US trading day; closes of the last days
/** Fetch the days before today now and then: they hardly change. Without them the line is just today's.
 *  For some symbols the source knows no short ranges (all futures, since the end of 2026). Their line comes from the candles. */
async function recall(part) {
  const due = part.filter(s => !(Date.now() - past.get(s)?.at < (past.get(s)?.now ? 600e3 : 1800e3))); if (!due.length) return;
  await Promise.all([...await lines(due, '5d').catch(() => [])].map(async ([s, { rows }]) => {
    if (rows.length) return past.set(s, { at: Date.now(), rows });
    const all = (await kept(s.s, '5m', 6e4)).slice(-400).map(b => [b[0], +b[4].toFixed(4)]), d = all.length && dayOf(s, all.at(-1)[0]);
    if (d) past.set(s, { at: Date.now(), rows: all, now: all.filter(r => dayOf(s, r[0]) === d) });
  }));
}
/** Yahoo's previous close is a day too old for some indices and currencies, so theirs comes from the daily bars. */
const daily = new Map();
async function days(part) {
  await Promise.all(part.filter(s => (s.type === 'index' || s.kind === 'Currency') && !(Date.now() - daily.get(s)?.at < 600e3)).map(async s => { const rows = await bars(s.s, '1d', true).catch(() => null); if (rows) daily.set(s, { at: Date.now(), rows }); }));
}
const before = (s, t) => daily.get(s)?.rows.findLast(r => r[0] < dayOf(s, t))?.[4];
/** Today so far, led in by the session before: at least one full trading day, and always the step from the last close to today. */
function path(s, today, m) {
  if (!today.length && past.get(s)?.now) today = [...past.get(s).now.filter(r => r[0] <= m.regularMarketTime), [m.regularMarketTime, m.regularMarketPrice]];
  const start = today[0]?.[0] ?? Infinity, before = (past.get(s)?.rows || []).filter(r => r[0] < start);
  return [...before.slice(-Math.max(6, SESSION - today.length)), ...today].map(r => r[1]);
}
const open = m => { const now = Date.now() / 1000, r = m.currentTradingPeriod?.regular; return !!r && now >= r.start && now < r.end; };
export function thin(a, n) { if (a.length <= n) return a; const out = []; for (let i = 0; i < n; i++) out.push(a[Math.round(i * (a.length - 1) / (n - 1))]); return out; }

/** Everything new that the source finds under a symbol, whether it is about it or not. */
export async function heap(id) {
  const sym = BY_ID.get(id); if (!sym) throw new Error('Unknown symbol');
  if (sym.isin) return ljseNews(sym, get);
  const words = [sym.ask || (sym.type === 'stock' && !sym.isin ? sym.y : sym.short || sym.name), sym.ask && sym.y, sym.short || sym.name];
  for (const q of new Set(words.filter(Boolean))) {
    const j = await yahoo(`/v1/finance/search?q=${encodeURIComponent(q)}&newsCount=30&quotesCount=0&enableFuzzyQuery=false`), list = (j.news || []).filter(n => /^https:/.test(n.link));
    if (list.length) return list.map(n => ({ h: n.title, src: n.publisher, url: n.link, t: n.providerPublishTime }));
  }
  return [];
}
/** The newest headlines about a symbol. */
export const news = async id => pick(BY_ID.get(id), await heap(id));

// ---------------------------------------------------------------- company facts, from filings

const FIELDS = { sh: 'quarterlyOrdinarySharesNumber', rev: 'trailingOperatingRevenue', op: 'trailingOperatingIncome', ni: 'trailingNormalizedIncome', net: 'trailingNetIncome', com: 'trailingDilutedNIAvailtoComStockholders', fcf: 'trailingFreeCashFlow', cash: 'quarterlyCashCashEquivalentsAndShortTermInvestments', cash2: 'quarterlyCashAndCashEquivalents', debt: 'quarterlyTotalDebt', q: 'quarterlyOperatingRevenue' };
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
  return { at, sh: sh && Math.round(sh / (sym.adr || 1)), rev: m(last('rev')), op: m(last('op')), ni: m((sym.common ? last('com') : undefined) ?? last('ni') ?? last('net')), fcf: m(last('fcf')), cash: m(last('cash') ?? last('cash2')), debt: m(last('debt')), grow: ago ? +((n[1] / ago[1] - 1) * 100).toFixed(1) : undefined, growAt: ago ? n[0] : undefined };
}
/** One unit of `cur` in `to`. */
export async function fx(cur, to) {
  if (!cur || cur === to) return 1;
  const j = await yahoo(`/v8/finance/chart/${cur}${to}=X?interval=1d&range=5d`);
  return j.chart.result[0].meta.regularMarketPrice;
}
