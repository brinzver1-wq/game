// Bars: loading, caching, and building all nine timeframes from three stored resolutions.

export const TIMEFRAMES = {
  '5m':  { base: '5m', sec: 300,   intraday: true,  name: '5 minutes' },
  '15m': { base: '5m', sec: 900,   intraday: true,  name: '15 minutes' },
  '30m': { base: '5m', sec: 1800,  intraday: true,  name: '30 minutes' },
  '1h':  { base: '1h', sec: 3600,  intraday: true,  name: '1 hour' },
  '4h':  { base: '1h', sec: 14400, intraday: true,  name: '4 hours' },
  'D':   { base: '1d', sec: 86400, intraday: false, name: 'Daily' },
  'W':   { base: '1d', sec: 604800, intraday: false, name: 'Weekly' },
  'M':   { base: '1d', sec: 2629800, intraday: false, name: 'Monthly' },
  'Y':   { base: '1d', sec: 31557600, intraday: false, name: 'Yearly' },
};
export const TF_KEYS = Object.keys(TIMEFRAMES);

/** True when the page is served by the bundled local server, which has a live price feed. */
export const LIVE = typeof location !== 'undefined' && /^(localhost$|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(location.hostname);

// ---------------------------------------------------------------- time zones

const offCache = new Map();
/** Seconds to add to a UTC timestamp to read it as wall-clock time in tz. */
export function tzOffset(tz, t) {
  if (tz === 'UTC') return 0;
  const day = Math.floor(t / 86400);
  let m = offCache.get(tz);
  if (!m) offCache.set(tz, m = new Map());
  let off = m.get(day);
  if (off === undefined) {
    // Noon UTC is after any daylight-saving switch of the day, and before every session that matters.
    const d = new Date((day * 86400 + 43200) * 1000);
    const p = {};
    for (const x of new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }).formatToParts(d)) p[x.type] = +x.value;
    off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) / 1000 - d.getTime() / 1000;
    m.set(day, off);
  }
  return off;
}

// ---------------------------------------------------------------- parsing

/** CSV with a header line: t,o,h,l,c,v. t is a date (daily) or epoch seconds (intraday). */
export function parseBars(text) {
  const lines = text.split('\n');
  const max = lines.length;
  const t = new Float64Array(max), o = new Float64Array(max), h = new Float64Array(max),
    l = new Float64Array(max), c = new Float64Array(max), v = new Float64Array(max);
  let n = 0;
  for (let i = 1; i < max; i++) {
    const s = lines[i];
    if (!s) continue;
    const f = s.split(',');
    const tt = f[0].length === 10 && f[0][4] === '-'
      ? Date.UTC(+f[0].slice(0, 4), +f[0].slice(5, 7) - 1, +f[0].slice(8, 10)) / 1000 : +f[0];
    const cc = +f[4];
    if (!cc || !isFinite(cc) || !isFinite(tt)) continue;
    t[n] = tt; o[n] = +f[1]; h[n] = +f[2]; l[n] = +f[3]; c[n] = cc; v[n] = +f[5] || 0;
    n++;
  }
  return slice({ t, o, h, l, c, v, n }, 0, n);
}
function slice(b, a, z) {
  return { n: z - a, t: b.t.slice(a, z), o: b.o.slice(a, z), h: b.h.slice(a, z), l: b.l.slice(a, z), c: b.c.slice(a, z), v: b.v.slice(a, z) };
}

/** Put newer bars on the end of older ones; equal timestamps are replaced. */
export function mergeBars(a, b) {
  if (!a || !a.n) return b;
  if (!b || !b.n) return a;
  let k = a.n;
  while (k > 0 && a.t[k - 1] >= b.t[0]) k--;
  const n = k + b.n, out = { n };
  for (const f of ['t', 'o', 'h', 'l', 'c', 'v']) {
    const x = new Float64Array(n);
    x.set(a[f].subarray(0, k)); x.set(b[f], k);
    out[f] = x;
  }
  return out;
}

// ---------------------------------------------------------------- sessions and grouping

/** Trading-day number of a bar. Futures open at 18:00 for the next day's session. */
export function tradeDay(sym, t) {
  return Math.floor((t + tzOffset(sym.tz, t) + (sym.type === 'future' ? 21600 : 0)) / 86400);
}
export function sessionNumbers(sym, b) {
  const s = new Int32Array(b.n);
  for (let i = 0; i < b.n; i++) s[i] = tradeDay(sym, b.t[i]);
  return s;
}

function group(b, keyOf) {
  const n = b.n, t = [], o = [], h = [], l = [], c = [], v = [];
  let last = NaN, j = -1;
  for (let i = 0; i < n; i++) {
    const k = keyOf(b.t[i]);
    if (k !== last) {
      last = k; j++;
      t.push(b.t[i]); o.push(b.o[i]); h.push(b.h[i]); l.push(b.l[i]); c.push(b.c[i]); v.push(b.v[i]);
    } else {
      if (b.h[i] > h[j]) h[j] = b.h[i];
      if (b.l[i] < l[j]) l[j] = b.l[i];
      c[j] = b.c[i]; v[j] += b.v[i];
    }
  }
  const f = Float64Array.from.bind(Float64Array);
  return { n: t.length, t: f(t), o: f(o), h: f(h), l: f(l), c: f(c), v: f(v) };
}

export function resample(sym, base, tf) {
  switch (tf) {
    case '5m': case '1h': case 'D': return base;
    case '15m': return group(base, t => Math.floor(t / 900));
    case '30m': return group(base, t => Math.floor(t / 1800));
    case '4h': {
      const open = sym.type === 'future' ? -21600 : (sym.open ?? 34200);
      return group(base, t => {
        const d = tradeDay(sym, t);
        return d * 100 + Math.floor((t + tzOffset(sym.tz, t) - (d * 86400 + open)) / 14400);
      });
    }
    case 'W': return group(base, t => Math.floor((t / 86400 + 3) / 7));
    case 'M': return group(base, t => { const d = new Date(t * 1000); return d.getUTCFullYear() * 12 + d.getUTCMonth(); });
    case 'Y': return group(base, t => new Date(t * 1000).getUTCFullYear());
  }
  throw new Error('Unknown timeframe ' + tf);
}

/** Timestamps for the empty space right of the last bar, so the axis and drawings reach into the future. */
export function futureTimes(sym, b, tf, count) {
  const out = new Float64Array(count);
  if (!b.n) return out;
  let t = b.t[b.n - 1];
  const T = TIMEFRAMES[tf];
  const wd = x => new Date(x * 1000).getUTCDay(), daily = sym.type === 'crypto';      // crypto trades every day, around the clock
  if (!T.intraday) {
    for (let i = 0; i < count; i++) {
      if (tf === 'D') { do t += 86400; while (!daily && (wd(t) === 0 || wd(t) === 6)); }
      else if (tf === 'W') t += 604800;
      else { const d = new Date(t * 1000); if (tf === 'M') d.setUTCMonth(d.getUTCMonth() + 1, 1); else d.setUTCFullYear(d.getUTCFullYear() + 1, 0, 2); t = d.getTime() / 1000; }
      out[i] = t;
    }
    return out;
  }
  const fut = sym.type === 'future';
  const open = fut ? 64800 : (sym.open ?? 34200), close = fut ? 61200 : (sym.close ?? 57600);
  for (let i = 0; i < count; i++) {
    t += T.sec;
    if (daily) { out[i] = t; continue; }
    for (let guard = 0; guard < 4000; guard++) {
      const w = t + tzOffset(sym.tz, t), s = ((w % 86400) + 86400) % 86400, d = wd(w);
      const ok = fut
        ? !(s >= close && s < open) && d !== 6 && !(d === 5 && s >= close) && !(d === 0 && s < open)
        : d !== 0 && d !== 6 && s >= open && s < close;
      if (ok) break;
      // Jump to the next opening time.
      const midnight = t - s;
      t = midnight + open + (s >= open ? 86400 : 0);
      if (!fut && s < open) t = midnight + open;
    }
    out[i] = t;
  }
  return out;
}

// ---------------------------------------------------------------- store

const raw = new Map();      // "NVDA|5m" -> Promise<bars>
const built = new Map();    // "NVDA|15m" -> bars
const later = new Map();    // "NVDA|5m" -> { at, bars }: rows from the hourly update, which replace the end of the stored series
const listeners = new Set();
export const onBars = fn => (listeners.add(fn), () => listeners.delete(fn));
/** Keep a series with newer bars and tell the charts. */
function put(s, base, bars) {
  raw.set(s + '|' + base, Promise.resolve(bars));
  for (const tf of TF_KEYS) if (TIMEFRAMES[tf].base === base) built.delete(s + '|' + tf);
  for (const fn of listeners) fn(s, base);
}

/** Bars from the live server, or null if it has none or stays silent. The first year of trades from Ljubljana takes a while. */
const fromServer = (sym, base, tail) => fetch(`api/bars?s=${encodeURIComponent(sym.s)}&i=${base}${tail ? '&tail=1' : ''}`, { signal: AbortSignal.timeout(tail ? 15000 : sym.isin ? 90000 : 30000) })
  .then(r => (r.ok ? r.text() : null)).then(t => (t ? parseBars(t) : null)).catch(() => null);

async function fetchBase(sym, base) {
  const live = LIVE && await fromServer(sym, base);
  if (live?.n) return live;
  const r = await fetch(`data/bars/${sym.s}-${base}.csv`).catch(() => null);
  if (!r || !r.ok) throw new Error(`No ${base} data for ${sym.s}`);
  return parseBars(await r.text());
}

export function loadBase(sym, base) {
  const k = sym.s + '|' + base;
  if (!raw.has(k)) {
    const p = fetchBase(sym, base).then(b => mergeBars(b, later.get(k)?.bars));
    raw.set(k, p);
    p.catch(() => raw.delete(k));
  }
  return raw.get(k);
}

export async function loadBars(sym, tf) {
  const k = sym.s + '|' + tf;
  if (built.has(k)) return built.get(k);
  const base = await loadBase(sym, TIMEFRAMES[tf].base);
  const b = resample(sym, base, tf);
  built.set(k, b);
  return b;
}

const asked = new Set(), holes = new Map();      // series with a request on its way; series with a gap, and when it was last tried to close it
/** Live mode: pull the newest bars for one resolution and tell the charts what changed. */
export async function refreshBase(sym, base) {
  const k = sym.s + '|' + base;
  if (asked.has(k)) return null;
  asked.add(k);
  try { return await freshBars(sym, base, k); } finally { asked.delete(k); }
}
async function freshBars(sym, base, k) {
  const tail = await fromServer(sym, base, true); if (!tail?.n) return null;
  let cur = await loadBase(sym, base).catch(() => null); if (!cur?.n) return null;       // a few new bars are never taken for the whole series
  // The newest bars do not reach back to ours: a new session, or the page slept through one. Load everything again, so no hole stays.
  if (tail.t[0] > cur.t[cur.n - 1] || holes.has(k)) {
    const due = !(Date.now() - holes.get(k) < 60000), all = due ? await fromServer(sym, base) : null;
    if (all?.n && all.t[all.n - 1] >= cur.t[cur.n - 1]) { cur = all; holes.delete(k); } else if (due) holes.set(k, Date.now());
  }
  const next = mergeBars(cur, tail);
  put(sym.s, base, next);
  return next;
}

// ---------------------------------------------------------------- the hourly update of the online page

const number = v => typeof v === 'number' && isFinite(v);
/** Bars in order and without holes in a row, as a chart needs them. */
const usable = b => b.n > 0 && b.t.every((t, i) => (!i || t > b.t[i - 1]) && b.h[i] >= b.l[i] && isFinite(b.o[i] + b.h[i] + b.l[i]));
/** The newest rows of many series, { "NVDA|5m": lines of t,o,h,l,c,v }, saved at `at`. Series that are on screen change at once, the others when they are loaded. */
export function takeRows(at, rows) {
  for (const [k, text] of Object.entries(rows || {})) {
    const [s, base] = k.split('|');
    if (typeof text !== 'string' || !['5m', '1h', '1d'].includes(base) || later.get(k)?.at >= at) continue;
    const bars = parseBars('\n' + text); if (!usable(bars)) continue;
    later.set(k, { at, bars });
    raw.get(k)?.then(cur => put(s, base, mergeBars(cur, bars))).catch(() => { /* not loaded: the next try takes the rows along */ });
  }
}
/** Prices in the form of the stored ones. An entry without real numbers does not count. */
export function cleanQuotes(q) {
  const out = {};
  for (const [s, x] of Object.entries(q || {})) if (x && x.p && x.pc && [x.p, x.pc, x.t].every(number)) {
    out[s] = { p: x.p, pc: x.pc, t: x.t, spark: Array.isArray(x.spark) ? x.spark.filter(number) : [] };
    if (number(x.x) && x.x > 0) out[s].x = x.x;
    if (typeof x.line === 'string') out[s].line = x.line;
  }
  return out;
}
