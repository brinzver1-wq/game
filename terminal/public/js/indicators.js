// Pure maths on price series. Nothing here touches the page.

/** Exponential moving average, seeded with the simple average of the first n values. */
export function ema(src, n) {
  const out = new Float64Array(src.length).fill(NaN);
  if (src.length < n) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += src[i];
  let e = sum / n;
  out[n - 1] = e;
  const k = 2 / (n + 1);
  for (let i = n; i < src.length; i++) {
    e += (src[i] - e) * k;
    out[i] = e;
  }
  return out;
}

/** Wilder's relative strength index. */
export function rsi(close, n = 14) {
  const out = new Float64Array(close.length).fill(NaN);
  if (close.length <= n) return out;
  let up = 0, dn = 0;
  for (let i = 1; i <= n; i++) {
    const d = close[i] - close[i - 1];
    if (d > 0) up += d; else dn -= d;
  }
  up /= n; dn /= n;
  out[n] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
  for (let i = n + 1; i < close.length; i++) {
    const d = close[i] - close[i - 1];
    up = (up * (n - 1) + (d > 0 ? d : 0)) / n;
    dn = (dn * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
  }
  return out;
}

/** Average true range (Wilder). */
export function atr(b, n = 14) {
  const out = new Float64Array(b.n).fill(NaN);
  if (b.n <= n) return out;
  const tr = i => Math.max(b.h[i] - b.l[i], Math.abs(b.h[i] - b.c[i - 1]), Math.abs(b.l[i] - b.c[i - 1]));
  let a = 0;
  for (let i = 1; i <= n; i++) a += tr(i);
  a /= n;
  out[n] = a;
  for (let i = n + 1; i < b.n; i++) { a = (a * (n - 1) + tr(i)) / n; out[i] = a; }
  return out;
}

/** Volume-weighted average price, restarted whenever the session number changes. byTime: every bar counts the same. */
export function vwap(b, session, byTime = false) {
  const out = new Float64Array(b.n).fill(NaN);
  let pv = 0, vol = 0;
  for (let i = 0; i < b.n; i++) {
    if (i === 0 || session[i] !== session[i - 1]) { pv = 0; vol = 0; }
    const v = byTime ? 1 : b.v[i];
    pv += (b.h[i] + b.l[i] + b.c[i]) / 3 * v;
    vol += v;
    if (vol > 0) out[i] = pv / vol;
  }
  return out;
}

/** Heikin Ashi copy of the bars. */
export function heikin(b) {
  const o = new Float64Array(b.n), h = new Float64Array(b.n), l = new Float64Array(b.n), c = new Float64Array(b.n);
  for (let i = 0; i < b.n; i++) {
    c[i] = (b.o[i] + b.h[i] + b.l[i] + b.c[i]) / 4;
    o[i] = i ? (o[i - 1] + c[i - 1]) / 2 : (b.o[0] + b.c[0]) / 2;
    h[i] = Math.max(b.h[i], o[i], c[i]);
    l[i] = Math.min(b.l[i], o[i], c[i]);
  }
  return { ...b, o, h, l, c };
}

/** Round a raw step up to 1, 2, 2.5 or 5 times a power of ten. */
export function niceStep(raw) {
  if (!(raw > 0) || !isFinite(raw)) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

/** The step prices move in around bar `i`, read from the prices themselves. 0 if they follow none, as after a stock split. */
export function tickSize(b, i, dec) {
  const a = Math.max(0, Math.min(i, b.n - 1) - 300), z = Math.min(b.n - 1, a + 300), unit = Math.pow(10, -dec), V = [];
  let lo = Infinity, hi = -Infinity, best = 0;
  for (let k = a; k <= z; k++) { V.push(b.o[k], b.h[k], b.l[k], b.c[k]); if (b.l[k] < lo) lo = b.l[k]; if (b.h[k] > hi) hi = b.h[k]; }
  for (const m of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) {
    const s = m * unit;
    if (m > 1 && s > hi - lo) break;
    let off = 0;
    for (const v of V) { const q = v / s; if (Math.abs(q - Math.round(q)) > 0.02) off++; }
    if (off <= V.length * 0.01) best = s;
  }
  return best;
}

/** Rows for a profile, each around a price of its own: `step` apart, or on a log scale the same percentage apart. */
export const rowsAround = (step, log) => (log
  ? { min: 1e-9, row: p => Math.round(Math.log(Math.max(p, 1e-9)) / step), edge: r => Math.exp((r - 0.5) * step), mid: r => Math.exp(r * step) }
  : { row: p => Math.round(p / step), edge: r => (r - 0.5) * step, mid: r => r * step });
/** Rows between multiples of `step`. The value area then runs from edge to edge. */
const rowsBetween = step => ({ row: p => Math.floor(p / step), edge: r => r * step, mid: r => (r + 0.5) * step, outer: true });

/**
 * Volume by price for bars i0..i1. Each bar's volume is spread evenly over the prices between its low and high.
 * Rows have fixed places, so they stay put while the chart is panned. `rows` is a step or the result of rowsAround.
 * byTime: every bar counts the same, which gives the time spent at each price.
 * tick: the step prices move in. A bar from 250.0 to 250.5 in steps of 0.5 then counts half for each of its two prices.
 * A log scale has no place for what traded at zero or below, so that part is left out there.
 */
export function volumeProfile(b, i0, i1, rows, byTime = false, tick = 0) {
  const G = typeof rows === 'number' ? rowsBetween(rows) : rows, pad = tick / 2 * (1 - 1e-6);
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i <= i1; i++) { if (b.l[i] < lo) lo = b.l[i]; if (b.h[i] > hi) hi = b.h[i]; }
  if (!(hi >= lo)) return null;
  const r0 = G.row(lo - pad), n = Math.max(1, G.row(hi + pad) - r0 + 1);
  if (n > 20000) return null;
  const up = new Float64Array(n), dn = new Float64Array(n), edge = Float64Array.from({ length: n + 1 }, (_, r) => G.edge(r0 + r));
  let total = 0;
  for (let i = i0; i <= i1; i++) {
    let v = byTime ? 1 : b.v[i], L = b.l[i] - pad;
    if (!(v > 0)) continue;
    const side = b.c[i] >= b.o[i] ? up : dn, H = b.h[i] + pad;
    if (L < G.min) { if (H <= G.min) continue; v *= (H - G.min) / (H - L); L = G.min; }
    total += v;
    const a = Math.min(n - 1, Math.max(0, G.row(L) - r0)), z = Math.min(n - 1, G.row(H) - r0);
    if (z <= a) { side[a] += v; continue; }
    const per = v / (H - L);
    side[a] += (edge[a + 1] - L) * per;
    for (let r = a + 1; r < z; r++) side[r] += (edge[r + 1] - edge[r]) * per;
    side[z] += (H - edge[z]) * per;
  }
  if (!total) return null;
  let poc = 0, max = 0;
  for (let r = 0; r < n; r++) { const t = up[r] + dn[r]; if (t > max) { max = t; poc = r; } }
  // Value area: grow from the busiest row, two rows at a time, until it holds 70% of the volume.
  let a = poc, z = poc, sum = max;
  const at = r => (r >= 0 && r < n ? up[r] + dn[r] : 0);
  while (sum < total * 0.7 && (a > 0 || z < n - 1)) {
    const above = z < n - 1 ? at(z + 1) + at(z + 2) : -1;
    const below = a > 0 ? at(a - 1) + at(a - 2) : -1;
    if (above >= below) { sum += Math.max(0, above); z = Math.min(n - 1, z + 2); }
    else { sum += Math.max(0, below); a = Math.max(0, a - 2); }
  }
  if (!G.outer) { while (at(z) <= max * 1e-9) z--; while (at(a) <= max * 1e-9) a++; }       // never end on a price without trades
  // The price a row stands for. In the outermost rows only the part that was traded counts.
  const price = r => {
    const p = G.mid(r0 + r), l = Math.max(lo, edge[r]), h = Math.min(hi, edge[r + 1]);
    if (G.outer || (p >= l && p <= h)) return p;
    const m = (l + h) / 2, q = tick ? Math.round(m / tick) * tick : m;
    return q >= l - tick * 1e-6 && q <= h + tick * 1e-6 ? q : m;
  };
  return {
    row: p => G.row(p) - r0, edge, rows: n, up, dn, max, total, pocRow: poc, vaLow: a, vaHigh: z,
    poc: price(poc), val: G.outer ? edge[a] : price(a), vah: G.outer ? edge[z + 1] : price(z), lo, hi,
  };
}
