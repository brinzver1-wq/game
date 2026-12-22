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

/**
 * Volume by price for bars i0..i1. Each bar's volume is spread evenly between its low and high.
 * Rows sit on fixed multiples of `step`, so they stay put while the chart is panned.
 * byTime: every bar counts the same, which gives the time spent at each price.
 */
export function volumeProfile(b, i0, i1, step, byTime = false) {
  let lo = Infinity, hi = -Infinity;
  for (let i = i0; i <= i1; i++) { if (b.l[i] < lo) lo = b.l[i]; if (b.h[i] > hi) hi = b.h[i]; }
  if (!(hi >= lo)) return null;
  const r0 = Math.floor(lo / step), rows = Math.max(1, Math.floor(hi / step) - r0 + 1);
  if (rows > 4000) return null;
  const up = new Float64Array(rows), dn = new Float64Array(rows);
  let total = 0;
  for (let i = i0; i <= i1; i++) {
    const v = byTime ? 1 : b.v[i];
    if (!(v > 0)) continue;
    total += v;
    const side = b.c[i] >= b.o[i] ? up : dn;
    const L = b.l[i] / step - r0, H = b.h[i] / step - r0;
    const a = Math.floor(L), z = Math.min(rows - 1, Math.floor(H));
    if (z <= a) { side[Math.min(a, rows - 1)] += v; continue; }
    const per = v / (H - L);
    side[a] += (a + 1 - L) * per;
    for (let r = a + 1; r < z; r++) side[r] += per;
    side[z] += (H - z) * per;
  }
  if (!total) return null;
  let poc = 0, max = 0;
  for (let r = 0; r < rows; r++) { const t = up[r] + dn[r]; if (t > max) { max = t; poc = r; } }
  // Value area: grow from the busiest row, two rows at a time, until it holds 70% of the volume.
  let a = poc, z = poc, sum = max;
  const at = r => (r >= 0 && r < rows ? up[r] + dn[r] : 0);
  while (sum < total * 0.7 && (a > 0 || z < rows - 1)) {
    const above = z < rows - 1 ? at(z + 1) + at(z + 2) : -1;
    const below = a > 0 ? at(a - 1) + at(a - 2) : -1;
    if (above >= below) { sum += Math.max(0, above); z = Math.min(rows - 1, z + 2); }
    else { sum += Math.max(0, below); a = Math.max(0, a - 2); }
  }
  return {
    step, r0, rows, up, dn, max, total, pocRow: poc, vaLow: a, vaHigh: z,
    poc: (r0 + poc + 0.5) * step, val: (r0 + a) * step, vah: (r0 + z + 1) * step, lo, hi,
  };
}
