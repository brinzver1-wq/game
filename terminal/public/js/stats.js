// Figures worked out from daily bars. Pure functions, used by the page and by the scripts.

import { ema, atr, rsi } from './indicators.js';

const lastOf = a => a[a.length - 1];

/** Trading days in a year: every day for crypto, whose last 31 bars span no more than a month. */
export const perYear = b => (b.n > 31 && b.t[b.n - 1] - b.t[b.n - 32] < 33 * 86400 ? 365 : 252);
/** The first bar of the last 52 weeks. Counted in days, because not every exchange is open equally often. */
export function yearStart(b) { const t = b.t[b.n - 1] - 364 * 86400; let i = b.n - 1; while (i > 0 && b.t[i - 1] >= t) i--; return i; }

/** Standard deviation of daily log returns over the last k days, as a yearly rate. */
export function realisedVol(c, k, year = 252) {
  const n = c.length; if (n < k + 1) return NaN;
  let s = 0, q = 0;
  for (let i = n - k; i < n; i++) { const r = Math.log(c[i] / c[i - 1]); s += r; q += r * r; }
  return Math.sqrt(Math.max(0, (q - s * s / k) / (k - 1)) * year);
}

export function dailyStats(b, px) {
  const n = b.n, c = b.c, last = px > 0 ? px : c[n - 1], Y = perYear(b);
  const ago = days => {                                   // close at or before a calendar date
    const t = b.t[n - 1] - days * 86400;
    if (b.t[0] > t) return NaN;
    let i = n - 1; while (i > 0 && b.t[i] > t) i--;
    return c[i];
  };
  const year = new Date(b.t[n - 1] * 1000).getUTCFullYear();
  let y = n - 1; while (y >= 0 && new Date(b.t[y] * 1000).getUTCFullYear() === year) y--;
  let hi = -Infinity, lo = Infinity, hiAt = 0, loAt = 0;
  for (let i = yearStart(b); i < n; i++) { if (b.h[i] > hi) { hi = b.h[i]; hiAt = b.t[i]; } if (b.l[i] < lo) { lo = b.l[i]; loAt = b.t[i]; } }
  let v = 0; const k = Math.min(20, n - 1); for (let i = n - 1 - k; i < n - 1; i++) v += b.v[i];
  const v60 = realisedVol(c, Math.min(60, n - 1), Y), v252 = n > 130 ? realisedVol(c, Math.min(Y, n - 1), Y) : v60;
  const vol = n > 130 ? (v60 + v252) / 2 : v60;
  const pct = x => (last / x - 1) * 100;
  return {
    last, n,
    ret: { '1 week': pct(ago(7)), '1 month': pct(ago(30)), '3 months': pct(ago(91)), '6 months': pct(ago(182)), 'This year': y >= 0 ? pct(c[y]) : NaN, '1 year': pct(ago(365)) },
    ema: Object.fromEntries([9, 20, 100, 200].map(m => [m, lastOf(ema(c, m))])),
    atr: lastOf(atr(b, 14)), rsi: lastOf(rsi(c, 14)),
    hi, lo, hiAt, loAt, avgVol: v / k, lastVol: b.v[n - 1],
    v20: realisedVol(c, Math.min(20, n - 1), Y), v60, v252, vol,
    /** One standard deviation over `days` of a year with 252 trading days, as a price range. */
    range: days => { const s = vol * Math.sqrt(days / 252); return [last * Math.exp(-s), last * Math.exp(s)]; },
  };
}
export const HORIZON = { m1: { days: 21, cal: 31, label: '1 month' }, m6: { days: 126, cal: 182, label: '6 months' }, y1: { days: 252, cal: 365, label: '1 year' } };

/** One sentence on where price sits against its averages. */
export function trend(s) {
  const e = s.ema, has = [9, 20, 100, 200].filter(k => e[k] === e[k]), above = has.filter(k => s.last > e[k]), below = has.filter(k => s.last <= e[k]);
  const list = a => a.join(', ').replace(/, (\d+)$/, ' and $1');
  if (has.length < 4) return !has.length ? 'Too new for daily averages.' : `${!below.length ? 'Above' : !above.length ? 'Below' : 'Around'} its ${list(has)}-day average${has.length > 1 ? 's' : ''}. Too new for the longer ones.`;
  if (!below.length) return 'Above all four averages: the trend is up on every horizon.';
  if (!above.length) return 'Below all four averages: the trend is down on every horizon.';
  const long = s.last > e[200], short = s.last > e[20];
  if (Math.abs(s.last / e[200] - 1) < 0.0025) return `At the 200-day average, the line between a long uptrend and a long downtrend. The short-term trend is ${short ? 'up' : 'down'}.`;
  if (long && !short) return 'A pullback inside a longer uptrend: above the 200-day average, below the 20-day.';
  if (!long && short) return 'A bounce inside a longer downtrend: above the 20-day average, still below the 200-day.';
  return `Mixed: above the ${list(above)}-day, below the ${list(below)}-day.`;
}

/** One line about a stock for the weekly list: price, moves and trend. */
export function weekLine(sym, b, px) {
  const s = dailyStats(b, px), pct = x => (x === x ? `${x > 0 ? '+' : ''}${x.toFixed(1)}%` : 'new');
  return `${sym.s} ${sym.name}: ${s.last.toFixed(sym.dec)}, week ${pct(s.ret['1 week'])}, month ${pct(s.ret['1 month'])}, normal week ±${((s.range(5)[1] / s.last - 1) * 100).toFixed(1)}%. ${trend(s)}`;
}
