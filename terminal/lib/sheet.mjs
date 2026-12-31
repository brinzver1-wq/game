// The sheet of numbers that a text about a symbol is written from: price, moves, averages, levels, ranges and company figures.
// Everything on it comes from the saved prices, so a text can name levels without anyone having to look them up.

import { tradeDay } from '../public/js/data.js';
import { dailyStats, trend, HORIZON } from '../public/js/stats.js';
import { volumeProfile, niceStep } from '../public/js/indicators.js';
import { fmtPrice, fmtPct, fmtMove, fmtFull } from '../public/js/chart.js';
import { company } from '../public/js/panel.js';

const say = (t, o) => new Date(t * 1000).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...o });
/** The day of a daily bar: "Tue 22 Dec", with the year if it is not the current one. */
const dayName = (t, now, wd = true) => say(t, { ...(wd && { weekday: 'short' }), ...(new Date(t * 1000).getUTCFullYear() !== new Date(now * 1000).getUTCFullYear() && { year: 'numeric' }) }).replace(',', '');
export const nyClock = ms => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' }).replace(',', '') + ' New York time';

/** Price gaps of the last two months that have not been traded through since, newest first: [day, bottom, top]. */
export function gaps(b, days = 42) {
  const out = [];
  for (let i = Math.max(1, b.n - days); i < b.n; i++) {
    let lo = Infinity, hi = -Infinity; for (let j = i; j < b.n; j++) { lo = Math.min(lo, b.l[j]); hi = Math.max(hi, b.h[j]); }
    if (lo > b.h[i - 1] * 1.004) out.push([b.t[i], b.h[i - 1], lo]); else if (hi < b.l[i - 1] * 0.996) out.push([b.t[i], hi, b.l[i - 1]]);
  }
  return out.reverse().slice(0, 3);
}

/** How many daily closes in a row were higher (above zero) or lower (below zero) than the one before, up to the last bar. */
export function streak(b) {
  let k = 0;
  for (let i = b.n - 1; i > 0; i--) { const d = Math.sign(b.c[i] - b.c[i - 1]); if (!d || (k && d !== Math.sign(k))) break; k += d; }
  return k;
}
const row = k => (Math.abs(k) > 1 ? `${Math.abs(k)} ${k > 0 ? 'gains' : 'losses'} in a row` : k ? 'no row, the day before went the other way' : 'no row, the close is unchanged');

/** q: the quote. daily, five: bars. facts: figures from the filings, if there are any. at: when the prices were saved. */
export function sheet(sym, q, daily, five, facts, at) {
  const b = daily, n = b.n, st = dailyStats(b, q.p), f = v => fmtPrice(v, sym.dec) + (sym.unit || ''), now = b.t[n - 1], move = (a, z) => fmtMove(sym, a, z, 1);
  const span = (a, z) => { let hi = a, lo = a; for (let i = a; i <= z; i++) { if (b.h[i] > b.h[hi]) hi = i; if (b.l[i] < b.l[lo]) lo = i; } return `${f(b.l[lo])} (${dayName(b.t[lo], now, false)}) to ${f(b.h[hi])} (${dayName(b.t[hi], now, false)})`; };
  const month = i => new Date(b.t[i] * 1000).getUTCMonth(), name = i => new Date(b.t[i] * 1000).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
  let m = n - 1; while (m > 0 && month(m - 1) === month(n - 1)) m--;
  let l = m - 1; while (l > 0 && month(l - 1) === month(m - 1)) l--;
  let top = 0; for (let i = 0; i < n; i++) if (b.h[i] > b.h[top]) top = i;
  const P = five?.n ? volumeProfile(five, 0, five.n - 1, niceStep((Math.max(...five.h) - Math.min(...five.l)) / 80), sym.byTime) : null, G = sym.type === 'stock' ? gaps(b) : [], co = company(sym, facts, st.last);
  const range = k => { const [a, z] = st.range(HORIZON[k].days); return `${f(a)} to ${f(z)}`; };
  return [
    `${sym.s} ${sym.name}: ${fmtFull(sym, q.p)}, ${move(q.p, q.pc)} on the day (it counts from ${f(q.pc)}). Last trade ${nyClock(q.t * 1000)}.${q.x ? ` Outside the session ${f(q.x)}, ${fmtPct((q.x / q.p - 1) * 100)}.` : ''}${tradeDay(sym, at / 1000) > tradeDay(sym, q.t) ? ' That was not today.' : ''}`,
    `Moves: ${Object.entries(st.ret).filter(([, v]) => v === v).map(([k, v]) => `${k} ${move(st.last, st.last / (1 + v / 100))}`).join(', ')}.`,
    `Daily averages: ${[9, 20, 100, 200].filter(k => st.ema[k] === st.ema[k]).map(k => `${k}-day ${f(st.ema[k])}`).join(', ')}. ${trend(st)}`,
    `Last days (open, high, low, close): ${Array.from({ length: Math.min(6, n - 1) }, (_, k) => n - 1 - k).map(i => `${dayName(b.t[i], now)} ${[b.o[i], b.h[i], b.l[i], b.c[i]].map(f).join(' ')} (${move(b.c[i], b.c[i - 1])})`).join('; ')}. Up to ${dayName(now, now)}: ${row(streak(b))}.`,
    `Lows and highs: ${name(n - 1)} ${span(m, n - 1)}${m > 0 ? `; ${name(m - 1)} ${span(l, m - 1)}` : ''}; 52 weeks ${f(st.lo)} (${dayName(st.loAt, now, false)}) to ${f(st.hi)} (${dayName(st.hiAt, now, false)}); highest ever here ${f(b.h[top])} (${dayName(b.t[top], now, false)}).`,
    G.length > 0 && `Open price gaps: ${G.map(([t, a, z]) => `${dayName(t, now, false)} between ${f(a)} and ${f(z)}`).join('; ')}.`,
    P && `Last ${sym.isin ? 'year' : '60 days'}: ${sym.byTime ? 'the price stood longest at' : 'most traded price'} ${f(P.poc)}, value area ${f(P.val)} to ${f(P.vah)}.`,
    `One standard deviation (${(st.vol * 100).toFixed(0)}% a year): one month ${range('m1')}, six months ${range('m6')}, one year ${range('y1')}. Normal week ±${((st.range(5)[1] / st.last - 1) * 100).toFixed(1)}%. RSI ${st.rsi.toFixed(0)}.`,
    co.length > 0 && `From the filings: ${co.map(c => `${c[0]} ${c[1]}${c[2] ? ` (${c[2]})` : ''}`).join(', ')}.`,
  ].filter(Boolean).join('\n');
}
