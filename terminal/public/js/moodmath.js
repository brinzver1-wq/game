// Market sentiment: from the raw measures to one score. Pure functions, used by the page, the server and the checks.

export const ZONES = [[0, 'Extreme fear'], [25, 'Fear'], [45, 'Neutral'], [55, 'Greed'], [75, 'Extreme greed']];
/** The zone of a score, by the whole number the page shows. */
export const zone = v => ZONES.findLastIndex(z => Math.round(v) >= z[0]);
/** The measures behind the score. In each of them a high value means greed, a low one fear. */
export const MEASURES = ['trend', 'breadth', 'highs', 'vix', 'curve', 'credit', 'haven', 'appetite'];
const LOOK = 504, LEAST = 252;                    // trading days: two years back, and at least one

const known = v => v === v && v !== null && v !== undefined;
/** Where each value stands among the last two years up to that day: 0 is the lowest of them, 100 the highest. */
export function rank(a, look = LOOK, least = LEAST) {
  const n = a.length, out = new Float64Array(n).fill(NaN), S = new Float64Array(look + 1); let k = 0;      // S: the values of the window, in order
  const place = x => { let lo = 0, hi = k; while (lo < hi) { const m = (lo + hi) >> 1; if (S[m] < x) lo = m + 1; else hi = m; } return lo; };
  for (let i = 0; i < n; i++) {
    if (i >= look && known(a[i - look])) { S.copyWithin(place(a[i - look]), place(a[i - look]) + 1, k); k--; }
    const x = a[i]; if (!known(x)) continue;
    const less = place(x); S.copyWithin(less + 1, less, k); S[less] = x; k++;
    let same = 1; while (less + same < k && S[less + same] === x) same++;
    if (k >= least) out[i] = (less + (same - 1) / 2) / (k - 1) * 100;
  }
  return out;
}

/** Trading days of the file as dates. They are stored as steps from the first one. */
export function daysOf(d) { let t = Date.parse(d.first) / 864e5; return d.step.map(s => new Date((t += s) * 864e5).toISOString().slice(0, 10)); }

/** A complete file with the last weeks taken from a newer one, which begins at a day that both have. Without such a day it stays as it is. */
export function extend(d, tail) {
  const i = daysOf(d).indexOf(tail.first); if (i < 0) return d;
  const join = (a, b) => [...a.slice(0, i), ...b];
  return { ...tail, first: d.first, step: [...d.step.slice(0, i + 1), ...tail.step.slice(1)], spx: join(d.spx, tail.spx), raw: Object.fromEntries(MEASURES.map(k => [k, join(d.raw[k], tail.raw[k])])) };
}
/** The last `n` days of a file, in the same form. */
export function tailOf(d, n) {
  const i = Math.max(0, d.step.length - n);
  return { ...d, first: daysOf(d)[i], step: [0, ...d.step.slice(i + 1)], spx: d.spx.slice(i), raw: Object.fromEntries(MEASURES.map(k => [k, d.raw[k].slice(i)])) };
}

/** The score of every day: the plain average of all measures that have a place, once at least six do. */
export function score(raw) {
  const parts = Object.fromEntries(MEASURES.map(k => [k, rank(raw[k])])), n = raw[MEASURES[0]].length, all = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) { let s = 0, k = 0; for (const m of MEASURES) { const v = parts[m][i]; if (v === v) { s += v; k++; } } if (k >= 6) all[i] = s / k; }
  return { parts, all, from: all.findIndex(v => v === v) };
}

/** The last trading day on or before a date that lies some days, months or years before day i. */
export function back(days, i, { d = 0, m = 0, y = 0 }) {
  const [Y, M, D] = days[i].split('-').map(Number), last = new Date(Date.UTC(Y - y, M - m, 0)).getUTCDate();
  const want = new Date(Date.UTC(Y - y, M - 1 - m, Math.min(D, last) - d)).toISOString().slice(0, 10);
  let j = i; while (j > 0 && days[j] > want) j--;
  return j;
}

/** What the S&P 500 did in the month and the three months after days in each zone, and after all days. */
export const MONTH = 21, QUARTER = 63;
export function after(all, spx) {
  const n = all.length, sum = pick => {
    let days = 0, spells = 0, last = -1e9; const out = {};
    for (let i = 0; i < n; i++) if (all[i] === all[i] && pick(all[i])) { days++; if (i - last > MONTH) spells++; last = i; }       // more than a month apart: a new episode
    for (const [k, ahead] of [['m1', MONTH], ['m3', QUARTER]]) {
      const r = []; for (let i = 0; i + ahead < n; i++) if (all[i] === all[i] && pick(all[i])) r.push((spx[i + ahead] / spx[i] - 1) * 100);
      out[k] = { n: r.length, avg: r.reduce((s, x) => s + x, 0) / r.length, up: r.filter(x => x > 0).length / r.length * 100, worst: Math.min(...r), best: Math.max(...r) };
    }
    return { days, spells, ...out };
  };
  return { zones: ZONES.map((_, z) => sum(v => zone(v) === z)), all: sum(() => true) };
}

/** The mood of one market from its closing prices alone: the average of three places between 0 and 100. They are the distance
 *  from the average of half a year and the change in a month, both against the last two years, and the place in the 52-week range.
 *  flip: a rise means that the thing itself is sold, as with yields. Year: closing prices in a year. */
export function priceMood(c, year = 252, flip = false) {
  const n = c.length, half = Math.round(year / 2), month = Math.round(year / 12), far = new Array(n).fill(null), move = new Array(n).fill(null), place = new Float64Array(n).fill(NaN), out = new Float64Array(n).fill(NaN);
  for (let i = 0, s = 0; i < n; i++) {
    s += c[i]; if (i >= half) s -= c[i - half];
    if (i >= half - 1) far[i] = c[i] / (s / half) - 1;
    if (i >= month) move[i] = c[i] / c[i - month] - 1;
    if (i >= year - 1) { let hi = -Infinity, lo = Infinity; for (let j = i - year + 1; j <= i; j++) { if (c[j] > hi) hi = c[j]; if (c[j] < lo) lo = c[j]; } place[i] = hi > lo ? (c[i] - lo) / (hi - lo) * 100 : 50; }
  }
  const a = rank(far, 2 * year, year), b = rank(move, 2 * year, year);
  for (let i = 0; i < n; i++) { const v = (a[i] + b[i] + place[i]) / 3; out[i] = flip ? 100 - v : v; }
  return out;
}
