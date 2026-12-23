// Canvas chart engine: candles, EMAs, volume profile, projection fan, drawings.
// Two stacked canvases: `base` holds everything that moves with the data, `over` holds
// the crosshair and drawings, so hovering never repaints the candles.

import { ema, rsi, vwap, heikin, volumeProfile, rowsAround, tickSize, niceStep } from './indicators.js';
import { TIMEFRAMES, tzOffset, futureTimes, sessionNumbers } from './data.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const two = n => (n < 10 ? '0' + n : '' + n);

export const EMA_SET = [9, 20, 100, 200];
const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618];

/** Points of each kind of drawing. */
const POINTS = { line: 2, ray: 2, hline: 1, rect: 2, fib: 2, vpr: 2, pos: 3 };
/** The saved drawings that can be shown: the same list if nothing is wrong with it. */
export function cleanDraws(v) {
  const ok = d => POINTS[d?.type] > 0 && Array.isArray(d.pts) && d.pts.length === POINTS[d.type] && d.pts.every(p => Number.isFinite(p?.t) && Number.isFinite(p?.p));
  return !Array.isArray(v) ? [] : v.every(ok) ? v : v.filter(ok);
}

export function fmtPrice(p, dec = 2) {
  if (!isFinite(p)) return '–';
  const s = Math.abs(p).toFixed(dec), dot = s.indexOf('.');
  let a = dot < 0 ? s : s.slice(0, dot);
  const b = dot < 0 ? '' : s.slice(dot);
  a = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (p < 0 ? '−' : '') + a + b;
}
export function fmtVol(v) {
  if (!(v > 0)) return '0';
  const u = v >= 1e12 ? [1e12, 'T'] : v >= 1e9 ? [1e9, 'B'] : v >= 1e6 ? [1e6, 'M'] : v >= 1e3 ? [1e3, 'K'] : [1, ''];
  const x = v / u[0];
  return (x >= 100 || u[1] === '' ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)) + u[1];
}
export const fmtPct = (x, d = 2) => (!isFinite(x) ? '–' : (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(d) + '%');

/** A move from one price to another. A yield moves in basis points, everything else in percent. */
export const fmtMove = (sym, now, before, d = 2) => (sym.unit !== '%' ? fmtPct((now - before) / Math.abs(before) * 100, d) : fmtPct((now - before) * 100, Math.abs(now - before) < 0.1 ? 1 : 0).replace('%', ' bp'));
/** A price with its currency sign or unit. */
export const fmtFull = (sym, p, dec = sym.dec) => (sym.cur || '') + fmtPrice(p, dec) + (sym.unit || '');

/** Canvas needs resolved colours, so read each CSS variable through a probe element. */
export function readTheme(el = document.body) {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  el.append(probe);
  const get = v => { probe.style.color = `var(--${v})`; return getComputedStyle(probe).color; };
  const T = {};
  for (const k of ['bg', 'panel', 'line', 'line2', 'ink', 'mute', 'accent', 'onaccent', 'up', 'down', 'e9', 'e20', 'e100', 'e200', 'vwap', 'vp', 'draw']) T[k] = get(k);
  probe.remove();
  T.font = getComputedStyle(el).fontFamily;
  return T;
}

export class Chart {
  constructor(host, hooks = {}) {
    this.host = host;
    this.hooks = hooks;
    this.base = document.createElement('canvas');
    this.over = document.createElement('canvas');
    host.append(this.base, this.over);
    this.g = this.base.getContext('2d', { alpha: false });
    this.q = this.over.getContext('2d');
    this.o = {
      type: 'candles', log: false, ema: { 9: true, 20: true, 100: true, 200: true },
      vol: true, vp: 'visible', vwap: false, rsi: false, levels: true, proj: false, magnet: true,
    };
    this.theme = readTheme();
    this.bars = null; this.view = null; this.sym = null; this.tf = 'D';
    this.times = new Float64Array(0);
    this.fine = [];
    this.tz = 'America/New_York';
    this.bw = 8; this.ri = 0;
    this.W = 0; this.H = 0; this.axisW = 66; this.axisH = 26;
    this.a = 0; this.b = 1; this.auto = true;
    this.vel = 0; this.zoom = null; this.glide = null;
    this.cross = null; this.ghost = null;
    this.draws = []; this.sel = null; this.tool = null; this.pending = null; this.measure = null;
    this.undoStack = []; this.redoStack = [];
    this.levels = []; this.proj = null;
    this.vpCache = new Map(); this.stepOf = new WeakMap();
    this.tags = []; this.boxes = [];
    this.dirty = 3; this.raf = 0; this.last = 0;
    this.pointers = new Map();
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.loop = this.loop.bind(this);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.sharpen = () => { this.screen?.removeEventListener('change', this.sharpen); this.screen = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`); this.screen.addEventListener('change', this.sharpen); this.resize(); };
    this.bind();
    this.layout();
    this.sharpen();        // again whenever the window moves to a sharper or a coarser screen: its size stays the same then, so the observer is silent
  }

  destroy() { this.ro.disconnect(); this.screen.removeEventListener('change', this.sharpen); cancelAnimationFrame(this.raf); this.base.remove(); this.over.remove(); this.dead = true; }

  // -------------------------------------------------------------- inputs

  setTheme() { this.theme = readTheme(); this.touch(3); }

  setOptions(o) {
    const wasLog = this.o.log, wasType = this.o.type;
    Object.assign(this.o, o);
    if (o.ema) this.o.ema = { ...o.ema };
    if (wasLog !== this.o.log) this.snapY = true;
    if (wasType !== this.o.type && this.bars) this.derive();
    this.layout();
    this.touch(3);
  }

  /** New series. `keep`: 'view' for a live update, 'date' to stay at the same date, 'zoom' to keep the bar width. */
  setData(sym, tf, bars, tz, keep) {
    const old = this.bars, oldN = old ? old.n : 0, gap = this.ri - (oldN - 1);
    const sameSeries = this.sym && this.sym.s === sym.s && this.tf === tf;
    const edge = old && this.awayFromLatest() ? this.timeAt(this.ri) : null;
    this.sym = sym; this.tf = tf; this.bars = bars; this.tz = tz;
    this.intraday = TIMEFRAMES[tf].intraday;
    this.derive();
    if (keep === 'view' && sameSeries) {
      // Follow new bars only if the newest one was on screen.
      if (gap > -2) { this.ri += bars.n - oldN; if (this.act?.k === 'pan') this.act.ri += bars.n - oldN; }
    } else {
      this.vel = 0; this.zoom = null; this.glide = null; this.act = null; this.pinch = null;
      this.auto = true;
      if (keep === 'zoom' && old && this.bw >= 2 && !this.o.proj) this.ri = bars.n - 1 + clamp(gap, 2, this.W / this.bw * 0.4);
      else {
        this.home(false);
        if (keep === 'date' && edge !== null && edge >= bars.t[0]) this.ri = this.indexOf(edge);
      }
      this.snapY = true;
      this.measure = null; this.pending = null;
    }
    this.limit();
    this.touch(3);
  }

  derive() {
    const b = this.bars;
    this.view = this.o.type === 'heikin' ? heikin(b) : b;
    this.ema = {};
    for (const n of EMA_SET) this.ema[n] = ema(b.c, n);
    this.rsi = rsi(b.c, 14);
    this.sess = this.intraday ? sessionNumbers(this.sym, b) : null;
    this.vwap = this.intraday ? vwap(b, this.sess, this.sym.byTime) : null;
    this.hasVol = b.v.some(v => v > 0);
    const F = this.tf === 'D' ? (this.sym.type === 'crypto' ? 400 : 275) : this.tf === 'W' ? 57 : this.tf === 'M' ? 16 : this.tf === 'Y' ? 4 : 240;
    const fut = futureTimes(this.sym, b, this.tf, F);
    this.times = new Float64Array(b.n + F);
    this.times.set(b.t); this.times.set(fut, b.n);
    this.sec = TIMEFRAMES[this.tf].sec;
    this.vpCache.clear(); this.dayRows = null;
    this.weigh();
  }

  setTimezone(tz) { this.tz = tz; if (this.bars) { this.weigh(); this.touch(3); } }
  /** Finer bars for the volume profile, finest first. */
  setFine(list) { this.fine = list.filter(x => x && x.n); this.vpCache.clear(); this.touch(1); }
  /** Height covered by the legend at the top of the plot. */
  setTop(px) { if (px !== this.top) { this.top = px; this.touch(1); } }
  setLevels(l) { this.levels = l || []; this.touch(1); }
  setProjection(p) { this.proj = p; this.touch(1); }
  setDrawings(d) { this.draws = d || []; this.sel = null; this.undoStack = []; this.redoStack = []; this.touch(2); }
  setTool(t) { this.tool = t; this.pending = null; if (t) this.sel = null; this.cursor(); this.touch(2); this.hooks.onSelect?.(null); }

  // -------------------------------------------------------------- geometry

  resize() {
    const r = this.host.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (r.width < 40 || r.height < 40) return;      // hidden: keep the last real size
    const w = r.width, h = r.height;
    if (w === this.cw && h === this.ch && dpr === this.dpr) return;
    const first = !this.cw;
    this.cw = w; this.ch = h; this.dpr = dpr;
    for (const c of [this.base, this.over]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + 'px'; c.style.height = h + 'px'; }
    this.layout();
    if (this.bars) {
      if (first) this.home(false);   // later resizes keep the right edge where it was
      this.limit();
    }
    this.snapY = true;
    this.paint();   // repaint at once: a resized canvas is blank
  }

  layout() {
    this.W = (this.cw || 700) - this.axisW;
    this.H = (this.ch || 500) - this.axisH;
    this.rsiH = this.o.rsi ? clamp(Math.round(this.H * 0.2), 56, 130) : 0;
    this.mainH = this.H - this.rsiH;
  }

  x(i) { return this.W - (this.ri - i) * this.bw; }
  idx(x) { return this.ri - (this.W - x) / this.bw; }
  t(p) { return this.o.log ? Math.log(Math.max(p, 1e-9)) : p; }
  y(p) { return (this.b - this.t(p)) / (this.b - this.a) * this.mainH; }
  price(y) { const v = this.b - y / this.mainH * (this.b - this.a); return this.o.log ? Math.exp(v) : v; }

  indexOf(t) {
    const a = this.times, n = a.length;
    if (!n) return 0;
    if (t <= a[0]) return (t - a[0]) / this.sec;
    if (t >= a[n - 1]) return n - 1 + (t - a[n - 1]) / this.sec;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m; else hi = m; }
    return lo + (t - a[lo]) / (a[hi] - a[lo]);
  }
  timeAt(i) {
    const a = this.times, n = a.length;
    if (i <= 0) return a[0] + i * this.sec;
    if (i >= n - 1) return a[n - 1] + (i - n + 1) * this.sec;
    const k = Math.floor(i);
    return a[k] + (a[k + 1] - a[k]) * (i - k);
  }

  visible() {
    const n = this.bars ? this.bars.n : 0;
    return [clamp(Math.floor(this.idx(0)), 0, n - 1), clamp(Math.ceil(this.idx(this.W)), 0, n - 1)];
  }

  limit() {
    if (!this.bars) return;
    const n = this.bars.n;
    this.bw = clamp(this.bw, Math.min(1.5, this.W / (n + 20)), 160);
    const span = this.W / this.bw;
    this.ri = clamp(this.ri, Math.min(4, n - 1), Math.max(n - 1 + span * 0.85, n - 1 + 3));
    if (this.o.proj && !this.intraday) this.ri = Math.min(this.ri, Math.max(this.times.length - 1 + span * 0.12, n));
  }

  /** Default view: recent bars with a little air on the right. */
  home(animate = true) {
    if (!this.bars) return;
    const n = this.bars.n;
    let want;
    if (this.o.proj && this.proj && !this.intraday) {
      // Some history, the whole fan, and room for its last labels.
      const end = this.indexOf(this.proj.h[this.proj.h.length - 1].t), from = n - 1 - Math.round((end - n) * (this.W < 520 ? 0.55 : 0.8));
      want = { from, to: end + 96 * (end - from) / Math.max(60, this.W - 96) };
    } else want = this.recent();
    this.auto = true;
    this.fit(want.from, want.to, animate);
  }

  /** Newest bars at a comfortable width, with room on the right for the volume profile. */
  recent() {
    const n = this.bars.n, count = Math.min(clamp(Math.round(this.W / 7.5), 40, 180), n + 4);
    return { from: n - count, to: n - 1 + this.air(count) };
  }
  /** Bars left empty after the newest one: room for the profile and for the names of averages and levels. */
  air(span) { return Math.max(3, span * (this.o.vp === 'visible' ? 0.13 : 0.06), this.o.vp === 'off' ? 0 : span * Math.min(66, this.W * 0.24) / this.W); }

  fit(from, to, animate = true) {
    const bw = clamp(this.W / Math.max(2, to - from), 0.05, 60);
    this.vel = 0; this.zoom = null;
    if (!animate || this.still) { this.bw = bw; this.ri = to; this.limit(); this.snapY = true; this.touch(3); return; }
    this.glide = { b0: this.bw, b1: bw, r0: this.ri, r1: to, s: 0 };
    this.touch(3);
  }

  zoomBy(f, x = this.W * 0.7) {
    // While the newest bar is on screen, zooming out reveals history instead of empty space ahead.
    const gap = this.W - this.x(this.bars.n - 1);
    const z = this.zoom && Math.abs(this.zoom.x - x) < 2 ? this.zoom : { x, i: this.idx(x), bw: this.bw, gap: gap >= 0 ? Math.max(gap, this.W * 0.06) : null };
    z.bw = clamp(z.bw * f, Math.min(1.5, this.W / (this.bars.n + 20)), 160);
    this.zoom = z; this.glide = null; this.vel = 0;
    this.touch(3);
  }
  panBy(px) { this.glide = null; this.zoom = null; this.ri -= px / this.bw; this.limit(); this.touch(3); }

  // -------------------------------------------------------------- frame loop

  touch(f) { this.dirty |= f; if (!this.raf && !this.dead) { this.raf = requestAnimationFrame(this.loop); } }

  loop(ts) {
    this.raf = 0;
    if (this.dpr !== Math.min(window.devicePixelRatio || 1, 3)) this.resize();
    const dt = clamp(ts - this.last, 1, 40);
    this.last = ts;
    let more = false;
    if (this.bars) {
      if (this.glide) {
        const G = this.glide;
        G.s = Math.min(1, G.s + dt / 320);
        const e = 1 - Math.pow(1 - G.s, 3);
        this.bw = G.b0 * Math.pow(G.b1 / G.b0, e);
        this.ri = G.r0 + (G.r1 - G.r0) * e;
        if (G.s >= 1) this.glide = null; else more = true;
        this.dirty |= 3;
      } else if (this.zoom) {
        const z = this.zoom, k = 1 - Math.exp(-dt / 48);
        this.bw *= Math.pow(z.bw / this.bw, k);
        if (Math.abs(z.bw / this.bw - 1) < 0.002) { this.bw = z.bw; this.zoom = null; } else more = true;
        this.ri = z.i + (this.W - z.x) / this.bw;
        if (z.gap !== null) this.ri = Math.min(this.ri, this.bars.n - 1 + z.gap / this.bw);
        this.limit();
        this.dirty |= 3;
      } else if (this.vel) {
        this.ri -= this.vel * dt / this.bw;
        this.vel *= Math.exp(-dt / 260);
        const before = this.ri;
        this.limit();
        if (Math.abs(this.vel) < 0.02 || this.ri !== before) this.vel = 0; else more = true;
        this.dirty |= 3;
      }
      if (this.dirty & 1 && this.auto) {
        const r = this.range();
        if (r) {
          if (this.snapY || this.still) { this.a = r.a; this.b = r.b; }
          else {
            const k = 1 - Math.exp(-dt / 60), s = r.b - r.a;
            this.a += (r.a - this.a) * k; this.b += (r.b - this.b) * k;
            if (Math.abs(r.a - this.a) + Math.abs(r.b - this.b) > s * 0.0015) more = true; else { this.a = r.a; this.b = r.b; }
          }
        }
      }
      this.snapY = false;
    }
    const what = this.dirty; this.dirty = 0;         // drawing can ask for another picture, when the price axis has to change its width
    this.draw(what);
    if (what & 1) this.hooks.onView?.();
    if (more) { this.dirty = 1 | 2; this.touch(0); }
  }

  /** Synchronous repaint, used after a resize and by tests. */
  paint() {
    if (this.bars && this.auto) { const r = this.range(); if (r) { this.a = r.a; this.b = r.b; } }
    this.snapY = false;
    this.draw(3);
  }

  range() {
    const v = this.view, [i0, i1] = this.visible();
    let lo = Infinity, hi = -Infinity;
    for (let i = i0; i <= i1; i++) {
      let l = v.l[i]; if (l <= 0 && this.o.log) l = Math.min(...[v.o[i], v.h[i], v.c[i]].filter(p => p > 0));      // there is no zero on a log scale: such a bar runs off the bottom
      if (l < lo) lo = l; if (v.h[i] > hi) hi = v.h[i];
    }
    if (!(hi >= lo)) return null;
    let a = this.t(lo), b = this.t(hi);
    const span = Math.max(b - a, Math.abs(b) * 1e-4, 1e-9);
    // Averages may stretch the scale, but never so far that the candles get squashed.
    let ea = Infinity, eb = -Infinity;
    const step = Math.max(1, Math.floor((i1 - i0) / 200));
    for (const n of EMA_SET) {
      if (!this.o.ema[n]) continue;
      const e = this.ema[n];
      for (let i = i0; i <= i1; i += step) { const x = e[i]; if (x === x) { const q = this.t(x); if (q < ea) ea = q; if (q > eb) eb = q; } }
    }
    if (ea < a) a = Math.max(ea, a - span * 0.3);
    if (eb > b) b = Math.min(eb, b + span * 0.3);
    let head = this.top || 0;
    if (this.o.proj && this.proj && !this.intraday) {
      head += 12;                                                                      // half the height of the label at the highest point
      const L = this.idx(0), R = this.idx(this.W);
      for (const h of this.proj.h) {
        const i = this.indexOf(h.t);
        if (i >= L && i <= R + 2) { a = Math.min(a, this.t(h.bear)); b = Math.max(b, this.t(h.bull)); }
      }
    }
    const m = Math.max(b - a, span * 0.02), top = clamp(head / this.mainH, 0.07, 0.24), bot = this.o.vol && this.hasVol ? 0.17 : 0.07;
    const tot = m / (1 - top - bot);
    return { a: a - tot * bot, b: b + tot * top };
  }

  // -------------------------------------------------------------- time axis

  weigh() {
    const T = this.times, n = T.length, w = new Uint8Array(n);
    this.byW = new Map();
    let pd = NaN, pm = NaN, py = NaN;
    for (let i = 0; i < n; i++) {
      const loc = this.intraday ? T[i] + tzOffset(this.tz, T[i]) : T[i];
      const day = Math.floor(loc / 86400);
      let k;
      if (day !== pd) {
        const d = new Date(day * 86400000), m = d.getUTCMonth(), y = d.getUTCFullYear();
        k = y !== py ? 9 : m !== pm ? 8 : 7;
        if (k === 7 && !this.intraday) k = d.getUTCDay() === 1 || (T[i] - T[i - 1]) > 86400 * 1.5 ? 7 : 6;
        pd = day; pm = m; py = y;
      } else {
        const s = loc - day * 86400;
        k = s % 21600 === 0 ? 5 : s % 10800 === 0 ? 4 : s % 3600 === 0 ? 3 : s % 1800 === 0 ? 2 : s % 900 === 0 ? 1 : 0;
      }
      w[i] = k;
      let l = this.byW.get(k); if (!l) this.byW.set(k, l = []);
      l.push(i);
    }
    if (this.tf !== 'Y') w[0] = Math.min(w[0], this.tf === 'M' ? 8 : 7);
    this.weight = w; this.tickCache = { gap: 0, list: [] };
  }

  ticks() {
    const gap = Math.max(1, Math.ceil((this.intraday ? 78 : 64) / this.bw));
    if (this.tickCache.gap === gap) return this.tickCache.list;
    let prev = [];
    for (let k = 9; k >= 0; k--) {
      const L = this.byW.get(k); if (!L) continue;
      const cur = []; let p = 0, left = -Infinity;
      for (const i of L) {
        while (p < prev.length && prev[p] < i) { left = prev[p]; cur.push(prev[p++]); }
        const right = p < prev.length ? prev[p] : Infinity;
        if (i - left >= gap && right - i >= gap) { cur.push(i); left = i; }
      }
      while (p < prev.length) cur.push(prev[p++]);
      prev = cur;
    }
    this.tickCache = { gap, list: prev };
    return prev;
  }

  tickLabel(i) {
    const loc = this.intraday ? this.times[i] + tzOffset(this.tz, this.times[i]) : this.times[i];
    const d = new Date(loc * 1000), k = this.weight[i];
    if (k === 9) return '' + d.getUTCFullYear();
    if (k === 8) return MON[d.getUTCMonth()];
    if (k >= 6) return this.intraday ? DAY[d.getUTCDay()] + ' ' + d.getUTCDate() : '' + d.getUTCDate();
    return two(d.getUTCHours()) + ':' + two(d.getUTCMinutes());
  }

  /** Full date for the crosshair and legend. */
  when(t) {
    const loc = this.intraday ? t + tzOffset(this.tz, t) : t, d = new Date(loc * 1000);
    if (this.tf === 'Y') return '' + d.getUTCFullYear();
    if (this.tf === 'M') return MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
    const s = DAY[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + String(d.getUTCFullYear()).slice(2);
    return this.intraday ? s + '  ' + two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) : s;
  }

  priceTicks() {
    const out = [], lo = this.price(this.mainH), hi = this.price(0);
    if (!(hi > lo)) return out;
    if (this.o.log && hi / Math.max(lo, 1e-9) > 1.9) {
      const pxDec = this.mainH / ((this.b - this.a) / Math.LN10);
      const set = pxDec > 620 ? [1, 1.1, 1.2, 1.35, 1.5, 1.75, 2, 2.25, 2.5, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9]
        : pxDec > 330 ? [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8] : pxDec > 170 ? [1, 1.5, 2, 3, 5, 7] : pxDec > 100 ? [1, 2, 5] : pxDec > 60 ? [1, 3] : [1];
      for (let e = Math.floor(Math.log10(Math.max(lo, hi * 1e-30))); e <= Math.ceil(Math.log10(hi)); e++) for (const m of set) { const p = m * Math.pow(10, e); if (p >= lo && p <= hi) out.push(p); }
      return out;
    }
    const step = niceStep((hi - lo) / Math.max(2, this.mainH / 52));
    for (let k = Math.ceil(lo / step); k * step <= hi; k++) if (k >= 0 || this.sym.below) out.push(k * step);
    return out;
  }

  // -------------------------------------------------------------- drawing: base layer

  draw(which) {
    if (which & 1) this.drawBase();
    if (which & 3) this.drawOver();
  }

  font(g, px, w = 500) { g.font = `${w} ${px}px ${this.theme.font}`; }

  drawBase() {
    if (!this.cw) return;
    const g = this.g, T = this.theme, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.globalAlpha = 1;
    g.fillStyle = T.bg;
    g.fillRect(0, 0, this.cw, this.ch);
    if (!this.bars || !this.bars.n) return;
    const s1 = 1 / dpr, snap = v => Math.round(v * dpr) / dpr;
    const W = this.W, H = this.H, M = this.mainH;

    // Fit the price axis to its longest label, in steps so it does not jitter while panning.
    this.font(g, 12);
    const pt = this.priceTicks(), dec = this.sym.dec;
    let need = g.measureText(fmtPrice(this.bars.c[this.bars.n - 1], dec)).width;
    if (pt.length) need = Math.max(need, g.measureText(fmtPrice(pt[pt.length - 1], dec)).width);
    need = Math.ceil((need + 20) / 6) * 6;
    if (need > this.axisW || need < this.axisW - 14) { this.axisW = need; this.layout(); this.touch(3); }

    // Grid
    g.fillStyle = T.line;
    for (const p of pt) { const y = snap(this.y(p)); g.fillRect(0, y, W, s1); }
    const tk = this.ticks(), L = this.idx(-40), R = this.idx(W + 40);
    let a = 0, z = tk.length;
    while (a < z) { const m = (a + z) >> 1; if (tk[m] < L) a = m + 1; else z = m; }
    const shown = [];
    for (let k = a; k < tk.length && tk[k] <= R; k++) shown.push(tk[k]);
    for (const i of shown) g.fillRect(snap(this.x(i)), 0, s1, H);

    g.save();
    g.beginPath(); g.rect(0, 0, W, M); g.clip();
    const [i0, i1] = this.visible();
    this.boxes = []; this.marks = []; this.tags = []; this.vpShown = null;
    if (this.intraday) this.drawSessions(g, i0, i1, snap, s1);
    if (this.o.vp !== 'off') this.drawProfile(g, i0, i1);
    if (this.o.vol) this.drawVolume(g, i0, i1);
    if (this.o.proj && this.proj && !this.intraday) this.drawProjection(g);
    this.drawSeries(g, i0, i1);
    this.drawLines(g, i0, i1);
    if (this.o.levels) this.drawLevels(g, snap, s1);
    for (const m of this.marks) this.profileWords(g, m, this.boxes);
    g.restore();
    if (this.rsiH) this.drawRsi(g, i0, i1, snap, s1);

    // Axes
    g.fillStyle = T.bg;
    g.fillRect(W, 0, this.axisW, this.ch);
    g.fillRect(0, H, this.cw, this.axisH);
    g.fillStyle = T.line2;
    g.fillRect(snap(W), 0, s1, H);
    g.fillRect(0, snap(H), this.cw, s1);
    g.fillStyle = T.mute;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    this.font(g, 12);
    for (const p of pt) { const y = this.y(p); if (y > 8 && y < M - 7 && !this.tags.some(t => Math.abs(t.at - y) < 15)) g.fillText(fmtPrice(p, dec), W + 9, y + 0.5); }
    g.textAlign = 'center';
    for (const i of shown) {
      const x = this.x(i); if (x < 14 || x > W - 6) continue;
      const big = this.weight[i] >= 8 || (this.intraday && this.weight[i] >= 6);
      this.font(g, 12, big ? 700 : 500);
      g.fillStyle = big ? T.ink : T.mute;
      g.fillText(this.tickLabel(i), x, H + this.axisH / 2 + 1);
    }

    // Last price
    const n = this.bars.n, last = this.bars.c[n - 1], ly = this.y(last);
    if (ly > 0 && ly < M) {
      g.fillStyle = T.ink; g.globalAlpha = 0.55;
      for (let x = 0; x < W; x += 5) g.fillRect(x, snap(ly), 2, s1);
      g.globalAlpha = 1;
    }
    this.drawTags(g);
    this.tag(g, clamp(ly, 10, M - 10), fmtPrice(last, dec), T.accent, T.onaccent, 700);
  }

  tag(g, y, text, bg, fg, w = 600) {
    this.font(g, 12, w);
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(this.W + 1, y - 10, this.axisW - 3, 20, 3); g.fill();
    g.fillStyle = fg; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(text, this.W + 9, y + 0.5);
  }

  drawSessions(g, i0, i1, snap, s1) {
    const S = this.sess, T = this.theme;
    const per = this.tf === '4h' ? 6 : 86400 / this.sec;
    if (per * this.bw < 44) return;
    g.fillStyle = T.line2;
    for (let i = Math.max(1, i0); i <= i1; i++) if (S[i] !== S[i - 1]) g.fillRect(snap(this.x(i) - this.bw / 2), 0, s1, this.mainH);
  }

  /** Which bars feed the profile: the finest loaded series that reaches back to the left edge. */
  profileSource(i0, i1) {
    const t0 = this.bars.t[i0], t1 = i1 + 1 < this.times.length ? this.times[i1 + 1] : Infinity;
    for (const f of this.fine) {
      if (f.t[0] > t0 + 86400 * 4) continue;
      const lb = t => { let a = 0, z = f.n; while (a < z) { const m = (a + z) >> 1; if (f.t[m] < t) a = m + 1; else z = m; } return a; };
      const a = lb(t0), z = lb(t1) - 1;
      if (z > a) return [f, a, z];
    }
    return [this.bars, i0, i1];
  }

  /** The step prices moved in at bar `i` of a series. */
  tick(src, i) {
    let m = this.stepOf.get(src); if (!m) this.stepOf.set(src, m = new Map());
    const k = Math.ceil(i / 100);
    if (!m.has(k)) m.set(k, tickSize(src, k * 100, this.sym.dec));
    return m.get(k);
  }

  wideLog() { return this.o.log && this.price(0) / Math.max(this.price(this.mainH), 1e-9) > 1.9; }

  /** Rows about `px` high for the bars i0..i1: around prices that really trade, or equally high on a wide log scale. */
  rows(i0, i1, px) {
    const [src, , z] = this.profileSource(i0, i1), n = clamp(this.mainH / px, 24, 110), log = this.wideLog(), v = this.bars, tick = log ? 0 : this.tick(src, z);
    let lo = Infinity, hi = -Infinity;
    for (let i = i0; i <= i1; i++) { if (v.l[i] < lo) lo = v.l[i]; if (v.h[i] > hi) hi = v.h[i]; }
    let s = niceStep(Math.max((log ? this.b - this.a : this.price(0) - this.price(this.mainH)) / n, (log ? this.t(hi) - this.t(lo) : hi - lo) / 3500));
    if (tick) { s = Math.max(s, tick); while (Math.abs(s / tick - Math.round(s / tick)) > 1e-6) s = niceStep(s * 1.01); }
    return { key: (log ? 'log' : '') + s + '|' + tick, G: rowsAround(s, log), tick };
  }

  profile(i0, i1, R) {
    const [src, a, z] = this.profileSource(i0, i1);
    const key = a + '|' + z + '|' + R.key + '|' + src.n + '|' + src.v[z] + '|' + src.c[z];
    let P = this.vpCache.get(key);
    if (P === undefined) {
      P = volumeProfile(src, a, z, R.G, this.sym.byTime, R.tick);
      if (P) P.tick = R.tick;
      if (this.vpCache.size > 400) this.vpCache.clear();
      this.vpCache.set(key, P);
    }
    return P;
  }

  get byDay() { return this.o.vp === 'session' && this.intraday && this.tf !== '4h'; }
  /** First and last bar of the trading day that bar `i` belongs to. */
  dayOf(i) { const S = this.sess; let a = i, z = i; while (a > 0 && S[a - 1] === S[i]) a--; while (z + 1 < this.bars.n && S[z + 1] === S[i]) z++; return [a, z]; }
  /** Profile of that day, in the rows now on screen. */
  dayProfile(i) { return this.byDay && this.dayRows ? this.profile(...this.dayOf(i), this.dayRows) : null; }

  drawProfile(g, i0, i1) {
    if (this.byDay) {
      const R = this.dayRows = this.rows(i0, i1, 7), n = this.bars.n;
      for (let i = i0; i <= i1;) {
        const [a, z] = this.dayOf(i);
        const P = this.profile(a, z, R), left = this.x(a) - this.bw / 2, x1 = this.x(z) + this.bw / 2, newest = z >= i1, last = z === n - 1;
        // The day that is still running gets a readable width from its first minutes on.
        const w = Math.max(Math.min((x1 - left) * 0.72, this.W * 0.45), last ? Math.min(90, this.W * 0.3) : 0);
        if (P && w > 14) {
          // While the start of a day is off the screen, its profile waits at the left edge until the end of the day pushes it out.
          const x0 = Math.max(left, last ? 0 : Math.min(0, x1 - w)), m = { P, x0, x1: newest ? this.W : x1 };
          this.profileRows(g, P, x0, w, 1);
          this.profileLines(g, m);
          if (newest) this.nameLevels(P); else this.marks.push(m);
        }
        i = z + 1;
      }
      return;
    }
    const P = this.profile(i0, i1, this.rows(i0, i1, 6.5));
    if (!P) return;
    const left = this.o.proj && !this.intraday, w = clamp(this.W * 0.19, 46, 240);
    this.profileRows(g, P, left ? 0 : this.W, w, left ? 1 : -1);
    const m = left ? { P, x0: 0, x1: w, more: 100 } : { P, x0: this.W - w, x1: this.W };
    this.profileLines(g, m);
    if (left) this.marks.push(m); else this.nameLevels(P);
    this.vpShown = { P, left, w };
  }

  /** The bars of a profile. They start at x0 and point right (dir 1) or left (-1); w is the length of the longest. */
  profileRows(g, P, x0, w, dir) {
    const T = this.theme;
    for (let r = 0; r < P.rows; r++) {
      const tot = P.up[r] + P.dn[r]; if (!tot) continue;
      let y1 = this.y(P.edge[r]), y0 = this.y(P.edge[r + 1]);
      if (y1 < 0 || y0 > this.mainH) continue;
      if (y1 - y0 > 17) { y0 = (y0 + y1) / 2 - 8; y1 = y0 + 17; }        // prices far apart: a slim bar on each, not a wall
      const h = Math.max(1, y1 - y0 - (y1 - y0 > 3 ? 1 : 0)), wu = P.up[r] / P.max * w, wd = P.dn[r] / P.max * w;
      if (r === P.pocRow) { g.globalAlpha = 0.85; g.fillStyle = T.accent; g.fillRect(dir > 0 ? x0 : x0 - wu - wd, y0, wu + wd, h); continue; }
      g.globalAlpha = r >= P.vaLow && r <= P.vaHigh ? 0.36 : 0.16;
      g.fillStyle = T.up; g.fillRect(dir > 0 ? x0 : x0 - wu, y0, wu, h);
      g.fillStyle = T.down; g.fillRect(dir > 0 ? x0 + wu : x0 - wu - wd, y0, wd, h);
    }
    g.globalAlpha = 1;
  }

  /** Lines at the point of control and at the edges of the value area. */
  profileLines(g, { P, x0, x1 }) {
    const T = this.theme;
    for (const [p, s] of [[P.poc, 'POC'], [P.vah, 'VAH'], [P.val, 'VAL']]) {
      const y = this.y(p); if (y < 0 || y > this.mainH) continue;
      g.fillStyle = s === 'POC' ? T.accent : T.mute; g.globalAlpha = s === 'POC' ? 0.9 : 0.7;
      g.fillRect(x0, Math.round(y), x1 - x0, 1);
      g.globalAlpha = 1;
    }
  }

  /** The prices of these lines, written where no candle is in the way. */
  profileWords(g, { P, x0, x1, more = 0 }, boxes) {
    const T = this.theme, half = Math.min(9, (this.y(P.edge[P.pocRow]) - this.y(P.edge[P.pocRow + 1])) / 2);
    this.font(g, 11, 700);
    for (const [p, s, ys] of [[P.vah, 'VAH', [-8]], [P.val, 'VAL', [9]], [P.poc, 'POC', [-half - 7, half + 8]]]) {
      const y = this.y(p); if (y < 0 || y > this.mainH || (p === P.poc && s !== 'POC')) continue;
      this.place(g, s + ' ' + fmtPrice(p, this.sym.dec), x0 + 3, x1 + more, ys.map(d => y + d), s === 'POC' ? T.ink : T.mute, boxes);
    }
  }

  /** Writes `text` in the first free stretch between xa and xb, at the first height that has one. Nothing is written if a candle or another word is always in the way. */
  place(g, text, xa, xb, heights, color, boxes) {
    const tw = g.measureText(text).width, v = this.view, half = this.bw * 0.37 + 3;
    xa = Math.max(xa, 6); xb = Math.min(xb, this.W - 4);
    if (xb - xa < tw) return false;
    const i0 = clamp(Math.floor(this.idx(xa)), 0, v.n - 1), i1 = clamp(Math.ceil(this.idx(xb)), 0, v.n - 1);
    for (const y of heights) {
      const t = y - 7, b = y + 7;
      if (t < (this.top || 0) || b > this.mainH - 3) continue;
      let from = xa;
      for (let i = i0; i <= i1 + 1; i++) {
        const end = i > i1;
        if (!end && (this.y(v.h[i]) > b || this.y(v.l[i]) < t)) continue;
        const to = end ? xb : Math.min(xb, this.x(i) - half);
        for (let k = 0; k < boxes.length && from + tw <= to; k++) { const q = boxes[k]; if (q[0] < from + tw && q[2] > from && q[1] < b && q[3] > t) { from = q[2] + 5; k = -1; } }
        if (from + tw <= to) {
          g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 3;
          g.strokeStyle = this.theme.bg; g.strokeText(text, from, y + 0.5); g.fillStyle = color; g.fillText(text, from, y + 0.5);
          boxes.push([from, t, from + tw, b]);
          return true;
        }
        if (!end) from = Math.max(from, this.x(i) + half);
      }
    }
    return false;
  }

  /** Puts the levels of the newest profile on the price axis, pushed apart so that they and the last price stay readable. */
  nameLevels(P) {
    const M = this.mainH, ly = clamp(this.y(this.bars.c[this.bars.n - 1]), 10, M - 10);
    const all = [[P.vah, 'VAH'], [P.poc, 'POC'], [P.val, 'VAL']].map(([p, s]) => ({ p, s, y: this.y(p) })).filter(t => t.y > 0 && t.y < M && (t.p !== P.poc || t.s === 'POC'));        // a value area of a single price needs one name
    let edge = ly - 19;
    const above = all.filter(t => t.y < ly || (t.y === ly && t.s === 'VAH'));
    for (const t of above.reverse()) { t.at = Math.min(t.y, edge); edge = t.at - 19; }
    edge = ly + 19;
    for (const t of all) if (!above.includes(t)) { t.at = Math.max(t.y, edge); edge = t.at + 19; }
    this.tags = all.filter(t => t.at > 8 && t.at < M - 8);
  }

  drawTags(g) {
    const T = this.theme, W = this.W;
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.lineWidth = 1;
    for (const t of this.tags) {
      const y = Math.round(t.at), c = t.s === 'POC' ? T.ink : T.mute;
      g.fillStyle = T.bg; g.strokeStyle = c;
      g.beginPath(); g.roundRect(W - 31.5, y - 8.5, this.axisW + 29, 17, 3); g.fill(); g.stroke();
      g.fillStyle = c; this.font(g, 11, 800); g.fillText(t.s, W - 26, y + 0.5);
      this.font(g, 12, 600); g.fillText(fmtPrice(t.p, this.sym.dec), W + 9, y + 0.5);
    }
  }

  drawVolume(g, i0, i1) {
    const b = this.bars, T = this.theme, h = this.mainH * 0.14;
    let max = 0;
    for (let i = i0; i <= i1; i++) if (b.v[i] > max) max = b.v[i];
    if (!max) return;
    const dpr = this.dpr;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 0.34;
    const base = Math.round(this.mainH * dpr), w = Math.max(1, Math.floor(this.bw * dpr * 0.72));
    if (this.bw * dpr >= 1.6) {
      for (const dir of [1, 0]) {
        g.fillStyle = dir ? T.up : T.down;
        for (let i = i0; i <= i1; i++) {
          if ((b.c[i] >= b.o[i] ? 1 : 0) !== dir) continue;
          const hh = Math.max(1, Math.round(b.v[i] / max * h * dpr));
          g.fillRect(Math.round(this.x(i) * dpr) - (w >> 1), base - hh, w, hh);
        }
      }
    } else {
      g.fillStyle = T.mute;
      let col = -1, m = 0;
      for (let i = i0; i <= i1 + 1; i++) {
        const c = i <= i1 ? Math.round(this.x(i) * dpr) : -2;
        if (c !== col) { if (m) { const hh = Math.round(m / max * h * dpr); g.fillRect(col, base - hh, 1, hh); } col = c; m = 0; }
        if (i <= i1 && b.v[i] > m) m = b.v[i];
      }
    }
    g.restore();
  }

  drawSeries(g, i0, i1) {
    const b = this.view, T = this.theme, dpr = this.dpr;
    if (this.o.type === 'line') {
      const step = Math.max(1, Math.floor(0.7 / this.bw));
      g.beginPath();
      for (let i = i0; i <= i1; i += step) { const x = this.x(i), y = this.y(b.c[i]); if (i === i0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.lineWidth = 2; g.lineJoin = 'round'; g.strokeStyle = T.ink; g.stroke();
      return;
    }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    const Y = p => Math.round(this.y(p) * dpr);
    const full = this.bw * dpr;
    if (full < 1.6) {
      // Several bars per pixel: one high-low stroke per column.
      let col = NaN, lo = 0, hi = 0, op = 0, cl = 0;
      const flush = () => { if (col === col) { g.fillStyle = cl >= op ? T.up : T.down; const y = Y(hi); g.fillRect(col, y, 1, Math.max(1, Y(lo) - y)); } };
      for (let i = i0; i <= i1; i++) {
        const c = Math.round(this.x(i) * dpr);
        if (c !== col) { flush(); col = c; lo = b.l[i]; hi = b.h[i]; op = b.o[i]; } else { if (b.l[i] < lo) lo = b.l[i]; if (b.h[i] > hi) hi = b.h[i]; }
        cl = b.c[i];
      }
      flush();
    } else {
      const wick = Math.max(1, Math.floor(dpr));
      let body = Math.max(wick, Math.floor(full * 0.74));
      if (body > full - 1 && body > wick) body = Math.max(wick, Math.floor(full) - 1);
      if ((body - wick) & 1) body = body > wick + 1 ? body - 1 : body + 1;
      const half = (body - wick) / 2, hw = wick >> 1;
      for (const dir of [1, 0]) {
        g.fillStyle = dir ? T.up : T.down;
        for (let i = i0; i <= i1; i++) {
          const o = b.o[i], c = b.c[i];
          if ((c >= o ? 1 : 0) !== dir) continue;
          const cx = Math.round(this.x(i) * dpr) - hw, yh = Y(b.h[i]), yl = Y(b.l[i]);
          g.fillRect(cx, yh, wick, Math.max(1, yl - yh));
          if (body > wick) { const yt = Y(Math.max(o, c)), yb = Y(Math.min(o, c)); g.fillRect(cx - half, yt, body, Math.max(wick, yb - yt)); }
        }
      }
    }
    g.restore();
  }

  drawLines(g, i0, i1) {
    const T = this.theme, step = Math.max(1, Math.floor(1 / this.bw)), ends = [];
    g.lineJoin = 'round'; g.lineCap = 'round';
    const line = (e, color, width) => {
      g.beginPath();
      let on = false, lx = 0, ly = 0;
      for (let i = i0; i <= i1; i = i < i1 && i + step > i1 ? i1 : i + step) {
        const v = e[i];
        if (v !== v) { on = false; continue; }
        lx = this.x(i); ly = this.y(v);
        if (on) g.lineTo(lx, ly); else { g.moveTo(lx, ly); on = true; }
      }
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
      return on ? [lx, ly] : null;
    };
    if (this.o.vwap && this.vwap) { g.setLineDash([5, 4]); const p = line(this.vwap, T.vwap, 1.6); g.setLineDash([]); if (p) ends.push({ x: p[0], y: p[1], c: T.vwap, s: this.sym.byTime ? 'TWAP' : 'VWAP' }); }
    for (const n of EMA_SET) {
      if (!this.o.ema[n]) continue;
      const p = line(this.ema[n], T['e' + n], n === 200 ? 2.2 : n === 100 ? 1.8 : 1.5);
      if (p) ends.push({ x: p[0], y: p[1], c: T['e' + n], s: '' + n });
    }
    // Name each average at its right end, nudged apart when they bunch up.
    this.font(g, 11, 800); g.textAlign = 'left'; g.textBaseline = 'middle';
    ends.sort((p, q) => p.y - q.y);
    let prev = -99;
    for (const e of ends) {
      const y = Math.max(e.y, prev + 12), w = g.measureText(e.s).width, x = Math.min(e.x + this.bw / 2 + 4, this.W - w - (this.tags.some(t => Math.abs(t.at - y) < 15) ? 36 : 3));
      prev = y;
      if (y < 4 || y > this.mainH - 4) continue;
      this.boxes.push([x - 2, y - 6, x + w + 2, y + 6]);
      g.lineWidth = 3; g.strokeStyle = T.bg; g.strokeText(e.s, x, y); g.fillStyle = e.c; g.fillText(e.s, x, y);
    }
  }

  drawLevels(g, snap, s1) {
    const T = this.theme;
    this.font(g, 11, 600); g.textBaseline = 'bottom'; g.textAlign = 'left';
    const used = [], now = this.y(this.bars.c[this.bars.n - 1]), top = this.top || 0;
    for (const l of this.levels) {
      const y = this.y(l.p); if (y < top || y > this.mainH - 2) continue;
      g.fillStyle = T.mute; g.globalAlpha = 0.6;
      for (let x = 0; x < this.W; x += 9) g.fillRect(x, snap(y), 5, s1);
      g.globalAlpha = 1;
      const at = y - 14 < top || (now < y && y - now < 16) ? y + 15 : y - 2;           // under its line when the legend or the price line would touch the words
      if (at > this.mainH - 2 || used.some(u => Math.abs(u - at) < 14)) continue;
      used.push(at);
      const s = l.label + '  ' + fmtPrice(l.p, this.sym.dec);
      g.lineWidth = 3; g.strokeStyle = T.bg; g.strokeText(s, 10, at); g.fillStyle = T.mute; g.fillText(s, 10, at);
      this.boxes.push([8, at - 14, 14 + g.measureText(s).width, at + 1]);
    }
  }

  /** Price at time t on one edge of the fan. Spread grows with the square root of time. */
  fan(t, key) {
    const P = this.proj, H = P.h, r = x => Math.sqrt(Math.max(0, x - P.t0));
    let t0 = P.t0, v0 = P.p0;
    for (const h of H) {
      if (t <= h.t) { const k = (r(t) - r(t0)) / (r(h.t) - r(t0)); return v0 + (h[key] - v0) * k; }
      t0 = h.t; v0 = h[key];
    }
    return v0;
  }

  drawProjection(g) {
    const P = this.proj, T = this.theme, H = P.h, i0 = this.indexOf(P.t0), i1 = this.indexOf(H[H.length - 1].t);
    const xs = [], stepI = Math.max(0.25, 5 / this.bw);
    for (let i = i0; i < i1; i += stepI) xs.push(i);
    xs.push(i1);
    const pts = k => xs.map(i => [this.x(i), this.y(this.fan(this.timeAt(i), k))]);
    const bull = pts('bull'), base = pts('base'), bear = pts('bear');
    const fill = (A, B, c) => { g.beginPath(); A.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); for (let k = B.length - 1; k >= 0; k--) g.lineTo(B[k][0], B[k][1]); g.closePath(); g.fillStyle = c; g.fill(); };
    g.globalAlpha = 0.13; fill(bull, base, T.up); fill(base, bear, T.down); g.globalAlpha = 1;
    const stroke = (A, c, w, dash) => { g.beginPath(); A.forEach((p, k) => (k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash); g.stroke(); g.setLineDash([]); };
    stroke(bull, T.up, 1.6, []); stroke(bear, T.down, 1.6, []); stroke(base, T.ink, 1.8, [6, 5]);
    g.textBaseline = 'middle';
    let px = -999;
    H.forEach((h, k) => {
      const x = this.x(this.indexOf(h.t)), end = k === H.length - 1;
      g.fillStyle = T.mute; g.globalAlpha = 0.5; g.fillRect(Math.round(x), 0, 1, this.mainH); g.globalAlpha = 1;
      const roomy = x - px > 76 || end;
      if (roomy) { this.font(g, 12, 700); g.textAlign = 'center'; g.fillStyle = T.ink; const s = h.label, tw = g.measureText(s).width; g.fillStyle = T.bg; g.fillRect(x - tw / 2 - 5, this.mainH - 26, tw + 10, 18); g.fillStyle = T.ink; g.fillText(s, x, this.mainH - 16); }
      let prev = -99;
      for (const [key, c] of [['bull', T.up], ['base', T.ink], ['bear', T.down]]) {
        const y = this.y(h[key]);
        g.beginPath(); g.arc(x, y, 4, 0, 7); g.fillStyle = c; g.fill(); g.lineWidth = 2; g.strokeStyle = T.bg; g.stroke();
        if (!roomy) continue;
        this.font(g, 12, 700); g.textAlign = 'left';
        const s = fmtPrice(h[key], this.sym.dec > 0 && h[key] >= 100 ? 0 : Math.min(this.sym.dec, 3)) + (this.sym.unit || '') + ' ' + fmtMove(this.sym, h[key], P.p0, Math.abs(h[key] / P.p0 - 1) < 0.1 ? 1 : 0);
        const yy = Math.max(y, prev + 15); prev = yy;
        const tw = g.measureText(s).width, tx = Math.min(x + 9, this.W - tw - 4);
        g.lineWidth = 4; g.strokeStyle = T.bg; g.strokeText(s, tx, yy); g.fillStyle = T.ink; g.fillText(s, tx, yy);
      }
      px = x;
    });
  }

  drawRsi(g, i0, i1, snap, s1) {
    const T = this.theme, y0 = this.mainH, h = this.rsiH, Y = v => y0 + 6 + (100 - v) / 100 * (h - 12);
    g.save(); g.beginPath(); g.rect(0, y0, this.W, h); g.clip();
    g.fillStyle = T.line2; g.fillRect(0, snap(y0), this.W, s1);
    g.fillStyle = T.vp; g.globalAlpha = 0.1; g.fillRect(0, Y(70), this.W, Y(30) - Y(70)); g.globalAlpha = 1;
    g.fillStyle = T.line2; for (const v of [30, 70]) g.fillRect(0, snap(Y(v)), this.W, s1);
    g.beginPath(); let on = false;
    const step = Math.max(1, Math.floor(1 / this.bw));
    for (let i = i0; i <= i1; i += step) { const v = this.rsi[i]; if (v !== v) continue; const x = this.x(i), y = Y(v); if (on) g.lineTo(x, y); else { g.moveTo(x, y); on = true; } }
    g.strokeStyle = T.e100; g.lineWidth = 1.6; g.stroke();
    g.restore();
    this.rsiY = Y;
    g.save(); g.fillStyle = T.bg; g.fillRect(this.W, y0, this.axisW, h);
    g.restore();
  }

  // -------------------------------------------------------------- drawing: overlay

  drawOver() {
    if (!this.cw) return;
    const g = this.q, T = this.theme, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.cw, this.ch);
    if (!this.bars) return;
    if (this.rsiH && this.rsiY) { this.font(g, 12); g.fillStyle = T.mute; g.textAlign = 'left'; g.textBaseline = 'middle'; for (const v of [30, 70]) g.fillText('' + v, this.W + 9, this.rsiY(v)); this.drawRsiName(g); }
    g.save();
    g.beginPath(); g.rect(0, 0, this.W, this.mainH); g.clip();
    this.words = [...this.boxes];
    for (const d of this.draws) this.drawOne(g, d, d === this.sel || d === this.hot);
    if (this.pending) this.drawOne(g, this.pending, true);
    if (this.measure) this.drawMeasure(g, this.measure);
    g.restore();
    for (const d of this.draws) if (d.type === 'hline') { const y = this.y(d.pts[0].p); if (y > 0 && y < this.mainH) this.tag(g, clamp(y, 10, this.mainH - 10), fmtPrice(d.pts[0].p, this.sym.dec), T[d.color] || T.draw, T.bg); }

    const dash = (x, y, w, h) => { g.fillStyle = T.mute; if (w > h) for (let k = 0; k < w; k += 7) g.fillRect(x + k, y, 4, 1); else for (let k = 0; k < h; k += 7) g.fillRect(x, y + k, 1, 4); };
    if (this.ghost !== null && !this.cross) { const x = this.x(Math.round(this.indexOf(this.ghost))); if (x > 0 && x < this.W) { g.globalAlpha = 0.6; dash(Math.round(x), 0, 1, this.H); g.globalAlpha = 1; } }
    const c = this.cross;
    if (!c) return;
    const i = clamp(Math.round(this.idx(c.x)), 0, this.times.length - 1), x = this.x(i);
    if (x >= 0 && x <= this.W) dash(Math.round(x), 0, 1, this.H);
    if (c.y < this.mainH) {
      dash(0, Math.round(c.y), this.W, 1);
      this.tag(g, clamp(c.y, 10, this.mainH - 10), fmtPrice(this.price(c.y), this.sym.dec), T.ink, T.bg);
      this.profileTip(g, c);
    } else if (this.rsiH) {
      dash(0, Math.round(c.y), this.W, 1);
    }
    if (x >= 0 && x <= this.W) {
      const s = this.when(this.times[i]) + (i >= this.bars.n ? '  (ahead)' : '');
      this.font(g, 12, 600);
      const w = g.measureText(s).width + 16, tx = clamp(x - w / 2, 0, this.W - w);
      g.fillStyle = T.ink; g.beginPath(); g.roundRect(tx, this.H + 3, w, 20, 3); g.fill();
      g.fillStyle = T.bg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, tx + w / 2, this.H + 13.5);
    }
  }

  /** Name of the lower pane and its value at the crosshair, or at the newest bar. */
  drawRsiName(g) {
    const T = this.theme, n = this.bars.n, v = this.rsi[this.cross ? clamp(Math.round(this.idx(this.cross.x)), 0, n - 1) : n - 1], y = this.mainH + 14;
    g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = T.bg;
    this.font(g, 12, 600); g.strokeText('RSI 14', 10, y); g.fillStyle = T.mute; g.fillText('RSI 14', 10, y);
    const x = 16 + g.measureText('RSI 14').width, s = v === v ? v.toFixed(1) : '–';
    this.font(g, 12, 700); g.strokeText(s, x, y); g.fillStyle = T.ink; g.fillText(s, x, y);
  }

  /** Volume traded, or time spent, at the hovered price, shown beside the profile. */
  profileTip(g, c) {
    const S = this.vpShown;
    if (!S || this.tool || this.sel || !(S.left ? c.x < S.w : c.x > this.W - S.w)) return;
    const P = S.P, r = P.row(this.price(c.y));
    if (r < 0 || r >= P.rows) return;
    const T = this.theme, tot = P.up[r] + P.dn[r];
    // The prices this row stands for: only those that can trade.
    const k = P.tick, ends = k ? [Math.ceil(P.edge[r] / k - 1e-6) * k, Math.floor(P.edge[r + 1] / k + 1e-6) * k] : [P.edge[r], P.edge[r + 1]];
    const at = [...new Set(ends.map(p => fmtPrice(p, this.sym.dec)))].join('–'), part = (tot / P.total * 100).toFixed(1) + '%';
    const s = this.sym.byTime ? `${part} of the time at ${at}` : `${this.sym.turn || ''}${fmtVol(tot)} traded at ${at}  (${part})`;
    this.font(g, 12, 600);
    const w = g.measureText(s).width + 16, x = S.left ? c.x + 12 : c.x - w - 12, y = clamp(c.y - 30, 4, this.mainH - 26);
    g.fillStyle = T.ink; g.beginPath(); g.roundRect(clamp(x, 4, this.W - w - 4), y, w, 22, 4); g.fill();
    g.fillStyle = T.bg; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(s, clamp(x, 4, this.W - w - 4) + 8, y + 11.5);
  }

  pt(p) { return [this.x(this.indexOf(p.t)), this.y(p.p)]; }

  drawOne(g, d, active) {
    const T = this.theme, col = T[d.color] || T.draw, A = this.pt(d.pts[0]), B = d.pts[1] ? this.pt(d.pts[1]) : A;
    const dec = this.sym.dec;
    g.strokeStyle = col; g.lineWidth = active ? 2.4 : 1.8; g.lineCap = 'round';
    const seg = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
    const text = (s, x, y, c = T.ink, al = 'left') => { this.font(g, 12, 600); g.textAlign = al; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = T.bg; g.strokeText(s, x, y); g.fillStyle = c; g.fillText(s, x, y); };
    if (d.type === 'line') seg(A[0], A[1], B[0], B[1]);
    else if (d.type === 'ray') {
      const dx = B[0] - A[0], dy = B[1] - A[1], k = dx > 0 ? (this.W - A[0]) / dx : dx < 0 ? -A[0] / dx : 1;
      seg(A[0], A[1], A[0] + dx * Math.max(1, k), A[1] + dy * Math.max(1, k));
    } else if (d.type === 'hline') seg(0, A[1], this.W, A[1]);          // its price stands on the axis
    else if (d.type === 'rect') {
      const x = Math.min(A[0], B[0]), y = Math.min(A[1], B[1]), w = Math.abs(B[0] - A[0]), h = Math.abs(B[1] - A[1]);
      g.globalAlpha = 0.14; g.fillStyle = col; g.fillRect(x, y, w, h); g.globalAlpha = 1; g.lineWidth = active ? 2 : 1.4; g.strokeRect(x, y, w, h);
    } else if (d.type === 'fib') {
      const x0 = Math.min(A[0], B[0]), x1 = Math.max(A[0], B[0], x0 + 120);
      g.lineWidth = 1; g.globalAlpha = 0.6; seg(A[0], A[1], B[0], B[1]); g.globalAlpha = 1;
      for (const f of FIB) {
        const p = d.pts[1].p + (d.pts[0].p - d.pts[1].p) * f, y = this.y(p);
        g.strokeStyle = col; g.lineWidth = f === 0.618 || f === 0.5 ? 2 : 1.2; seg(x0, y, x1, y);
        text(f + '  ' + fmtPrice(p, dec), x1 + 6, y);
      }
    } else if (d.type === 'vpr') {
      const i0 = clamp(Math.round(this.indexOf(Math.min(d.pts[0].t, d.pts[1].t))), 0, this.bars.n - 1), i1 = clamp(Math.round(this.indexOf(Math.max(d.pts[0].t, d.pts[1].t))), 0, this.bars.n - 1);
      const x0 = this.x(i0) - this.bw / 2, x1 = this.x(i1) + this.bw / 2;
      g.fillStyle = T.vp; g.globalAlpha = active ? 0.12 : 0.06; g.fillRect(x0, 0, x1 - x0, this.mainH); g.globalAlpha = 1;
      const P = this.profile(i0, i1, this.rows(i0, i1, 6.5));
      if (P) { const m = { P, x0, x1, more: 100 }; this.profileRows(g, P, x0, Math.max(40, (x1 - x0) * 0.6), 1); this.profileLines(g, m); this.profileWords(g, m, this.words); }
    } else if (d.type === 'pos') {
      const C = this.pt(d.pts[2]), x0 = Math.min(A[0], B[0]), x1 = Math.max(A[0], B[0], x0 + 60);
      const e = d.pts[0].p, tg = d.pts[1].p, st = d.pts[2].p;
      g.globalAlpha = 0.18; g.fillStyle = T.up; g.fillRect(x0, Math.min(A[1], B[1]), x1 - x0, Math.abs(B[1] - A[1]));
      g.fillStyle = T.down; g.fillRect(x0, Math.min(A[1], C[1]), x1 - x0, Math.abs(C[1] - A[1])); g.globalAlpha = 1;
      g.strokeStyle = T.ink; g.lineWidth = 1.4; seg(x0, A[1], x1, A[1]);
      const rr = Math.abs(tg - e) / Math.max(1e-9, Math.abs(e - st)), up = tg > e ? -1 : 1;
      text(`Target ${fmtPrice(tg, dec)}  ${fmtPct((tg - e) / Math.abs(e) * 100)}`, x0 + 6, B[1] + up * 11);
      text(`Entry ${fmtPrice(e, dec)}   Reward to risk ${rr.toFixed(2)}`, x0 + 6, A[1] + (up < 0 ? -10 : 10));
      text(`Stop ${fmtPrice(st, dec)}  ${fmtPct((st - e) / Math.abs(e) * 100)}`, x0 + 6, C[1] - up * 11);
    }
    if (active && d.type !== 'pending') for (const p of d.pts) {
      const [x, y] = this.pt(p), yy = d.type === 'vpr' ? this.mainH / 2 : y, xx = d.type === 'hline' ? this.W * 0.5 : x;
      g.beginPath(); g.arc(xx, yy, 5, 0, 7); g.fillStyle = T.bg; g.fill(); g.lineWidth = 2; g.strokeStyle = col; g.stroke();
    }
  }

  drawMeasure(g, m) {
    const T = this.theme, A = this.pt(m.a), B = this.pt(m.b), up = m.b.p >= m.a.p, c = up ? T.up : T.down;
    const x = Math.min(A[0], B[0]), y = Math.min(A[1], B[1]), w = Math.abs(B[0] - A[0]), h = Math.abs(B[1] - A[1]);
    g.globalAlpha = 0.16; g.fillStyle = c; g.fillRect(x, y, w, h); g.globalAlpha = 1;
    g.strokeStyle = c; g.lineWidth = 1.5; g.strokeRect(x, y, w, h);
    const bars = Math.round(this.indexOf(m.b.t)) - Math.round(this.indexOf(m.a.t));
    const s = `${up ? '+' : '−'}${fmtPrice(Math.abs(m.b.p - m.a.p), this.sym.dec)}   ${fmtMove(this.sym, m.b.p, m.a.p)}   ${Math.abs(bars)} bars`;
    this.font(g, 13, 700);
    const tw = g.measureText(s).width + 18, tx = clamp((A[0] + B[0]) / 2 - tw / 2, 4, this.W - tw - 4), ty = up ? Math.max(4, y - 32) : Math.min(this.mainH - 30, y + h + 8);
    g.fillStyle = c; g.beginPath(); g.roundRect(tx, ty, tw, 26, 4); g.fill();
    g.fillStyle = T.bg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, tx + tw / 2, ty + 13.5);
  }

  // -------------------------------------------------------------- drawings: editing

  snapPoint(x, y) {
    const i = clamp(Math.round(this.idx(x)), 0, this.times.length - 1);
    let p = this.price(clamp(y, 0, this.mainH));
    if (this.o.magnet && i < this.bars.n) {
      let best = 11;
      for (const k of ['o', 'h', 'l', 'c']) { const q = this.bars[k][i], d = Math.abs(this.y(q) - y); if (d < best) { best = d; p = q; } }
    }
    return { t: this.times[i], p };
  }

  hit(x, y) {
    const near = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, k = L ? clamp(((x - ax) * dx + (y - ay) * dy) / L, 0, 1) : 0; return Math.hypot(x - ax - dx * k, y - ay - dy * k); };
    const tol = this.coarse ? 16 : 7;
    for (let k = this.draws.length - 1; k >= 0; k--) {
      const d = this.draws[k], P = d.pts.map(p => this.pt(p));
      if (d === this.sel) for (let j = 0; j < P.length; j++) {
        const hx = d.type === 'hline' ? this.W * 0.5 : P[j][0], hy = d.type === 'vpr' ? this.mainH / 2 : P[j][1];
        if (Math.hypot(x - hx, y - hy) < tol + 4) return { d, h: j };
      }
      const [A, B = P[0]] = P;
      let on = false;
      if (d.type === 'line') on = near(A[0], A[1], B[0], B[1]) < tol;
      else if (d.type === 'ray') { const s = B[0] >= A[0] ? 1 : -1; on = near(A[0], A[1], A[0] + (B[0] - A[0]) * 50, A[1] + (B[1] - A[1]) * 50) < tol && (x - A[0]) * s > -tol; }
      else if (d.type === 'hline') on = Math.abs(y - A[1]) < tol;
      else if (d.type === 'rect' || d.type === 'pos') { const ys = P.map(p => p[1]), x0 = Math.min(A[0], B[0]), x1 = Math.max(A[0], B[0], d.type === 'pos' ? x0 + 60 : 0); on = x > x0 - tol && x < x1 + tol && y > Math.min(...ys) - tol && y < Math.max(...ys) + tol; }
      else if (d.type === 'fib') { const x0 = Math.min(A[0], B[0]), x1 = Math.max(A[0], B[0], x0 + 120); on = x > x0 - tol && x < x1 + tol && FIB.some(f => Math.abs(this.y(d.pts[1].p + (d.pts[0].p - d.pts[1].p) * f) - y) < tol); }
      else if (d.type === 'vpr') on = Math.min(Math.abs(x - A[0]), Math.abs(x - B[0])) < tol;
      if (on) return { d, h: -1 };
    }
    return null;
  }

  save() { this.hooks.onDraw?.(this.draws); }
  /** A drag whose object is gone: another symbol came in, or Escape or undo was pressed meanwhile. */
  lost(A) { return (A.k === 'edit' && !this.sel) || (A.k === 'draw' && !this.pending) || (A.k === 'measure' && !this.measure); }
  remember() { this.undoStack.push(JSON.stringify(this.draws)); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack = []; }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(JSON.stringify(this.draws)); this.draws = JSON.parse(this.undoStack.pop()); this.sel = null; this.hooks.onSelect?.(null); this.save(); this.touch(2); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(JSON.stringify(this.draws)); this.draws = JSON.parse(this.redoStack.pop()); this.sel = null; this.hooks.onSelect?.(null); this.save(); this.touch(2); }
  removeSelected() { if (!this.sel) return; this.remember(); this.draws = this.draws.filter(d => d !== this.sel); this.sel = null; this.hooks.onSelect?.(null); this.save(); this.touch(2); }
  clearDrawings() { if (!this.draws.length) return; this.remember(); this.draws = []; this.sel = null; this.hooks.onSelect?.(null); this.save(); this.touch(2); }
  recolor(c) { if (!this.sel) return; this.remember(); const i = this.draws.indexOf(this.sel); this.draws[i] = this.sel = { ...this.sel, color: c }; this.save(); this.touch(2); }

  // -------------------------------------------------------------- pointer, wheel, keys

  cursor(name) { this.over.style.cursor = name || (this.tool ? 'crosshair' : 'crosshair'); }
  region(x, y) { return x > this.W ? (y < this.H ? 'price' : 'corner') : y > this.H ? 'time' : 'plot'; }

  setCross(x, y) {
    this.cross = x === null ? null : { x, y };
    const i = this.cross ? clamp(Math.round(this.idx(x)), 0, this.bars.n - 1) : null;
    this.hooks.onHover?.(i, this.cross ? this.times[clamp(Math.round(this.idx(x)), 0, this.times.length - 1)] : null);
    this.touch(2);
  }

  bind() {
    const el = this.over;
    el.style.touchAction = 'none';
    const at = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

    el.addEventListener('wheel', e => {
      if (!this.bars) return;
      e.preventDefault();
      const [x, y] = at(e), unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 300 : 1;
      const dx = e.deltaX * unit, dy = e.deltaY * unit;
      if (this.region(x, y) === 'price') { this.scaleY(Math.exp(clamp(dy, -120, 120) * 0.0022), y); return; }
      if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) { this.panBy(-(Math.abs(dx) > Math.abs(dy) ? dx : dy)); return; }
      const z = this.zoom && Math.abs(this.zoom.x - x) < 6 ? this.zoom.x : x;
      this.zoomBy(Math.exp(-clamp(dy, -160, 160) * (e.ctrlKey ? 0.011 : 0.0021)), Math.min(z, this.W));
    }, { passive: false });

    // Safari reports a trackpad pinch through its own events. On a touch screen the pointers below do the work.
    let scale = 1;
    el.addEventListener('gesturestart', e => { e.preventDefault(); scale = 1; });
    el.addEventListener('gesturechange', e => {
      e.preventDefault();
      if (!this.bars || this.pointers.size || !(e.scale > 0)) return;
      const [x] = at(e);
      this.zoomBy(e.scale / scale, Math.min(this.zoom && Math.abs(this.zoom.x - x) < 6 ? this.zoom.x : x, this.W)); scale = e.scale;
    });
    el.addEventListener('gestureend', e => e.preventDefault());

    el.addEventListener('pointerdown', e => {
      if (!this.bars || (e.button && e.button !== 1)) return;
      this.host.focus({ preventScroll: true });
      this.coarse = e.pointerType !== 'mouse';
      const [x, y] = at(e);
      el.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, [x, y]);
      this.vel = 0; this.zoom = null; this.glide = null;
      clearTimeout(this.hold);
      if (this.pointers.size === 2) { this.startPinch(); return; }
      if (this.pointers.size > 2) return;
      const where = this.region(x, y);
      this.act = null;
      if (where === 'price') { this.act = { k: 'sy', y, a: this.a, b: this.b }; return; }
      if (where === 'time') { this.act = { k: 'sx', x, bw: this.bw }; return; }
      if (where !== 'plot') return;
      if (this.tool === 'measure' || (e.shiftKey && !this.tool)) { const a = this.snapPoint(x, y); this.measure = { a, b: a }; this.act = { k: 'measure' }; this.touch(2); return; }
      if (this.measure) { this.measure = null; this.touch(2); }
      if (this.tool) { this.startDrawing(x, y); return; }
      const h = this.hit(x, y);
      if (h) {
        if (this.sel !== h.d) { this.sel = h.d; this.hooks.onSelect?.(h.d); }
        this.act = { k: 'edit', h: h.h, x, y, orig: JSON.parse(JSON.stringify(h.d.pts)), snap: JSON.stringify(this.draws), i0: this.idx(x), moved: false };
        this.touch(2);
        return;
      }
      if (this.sel) { this.sel = null; this.hooks.onSelect?.(null); this.touch(2); }
      this.act = { k: 'pan', x, y, ri: this.ri, a: this.a, b: this.b, moved: false, trail: [[e.timeStamp, x]] };
      if (this.coarse) {
        if (this.cross) this.act.k = 'track', this.act.cx = this.cross.x, this.act.cy = this.cross.y;
        else this.hold = setTimeout(() => { if (this.act && !this.act.moved) { this.act.k = 'track'; this.act.cx = x; this.act.cy = y; this.setCross(x, y); } }, 240);
      } else this.cursor('grabbing');
    });

    el.addEventListener('pointermove', e => {
      if (!this.bars) return;
      const [x, y] = at(e);
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [x, y]);
      if (this.pinch && this.pointers.size === 2) { this.movePinch(); return; }
      const A = this.act;
      if (!A) {
        if (this.pending) { this.pending.pts[this.pending.pts.length > 2 ? 1 : this.pending.pts.length - 1] = this.snapPoint(x, y); this.fixPos(this.pending); }
        if (e.pointerType === 'mouse') this.hover(x, y);
        return;
      }
      if (this.lost(A)) { this.act = null; return; }
      if (A.k === 'pan') {
        const dx = x - A.x, dy = y - A.y;
        if (!A.moved && Math.hypot(dx, dy) < (this.coarse ? 7 : 3)) return;
        A.moved = true; clearTimeout(this.hold);
        this.ri = A.ri - dx / this.bw; this.limit();
        if (!this.auto) { const k = dy / this.mainH * (A.b - A.a); this.a = A.a + k; this.b = A.b + k; this.holdY(); }
        A.trail.push([e.timeStamp, x]); if (A.trail.length > 8) A.trail.shift();
        if (!this.coarse) this.setCross(x, y);
        this.touch(3);
      } else if (A.k === 'track') { if (Math.hypot(x - A.x, y - A.y) > 4) A.moved = true; this.setCross(clamp(A.cx + x - A.x, 0, this.W), clamp(A.cy + y - A.y, 0, this.mainH - 1)); }
      else if (A.k === 'sy') { this.a = A.a; this.b = A.b; this.scaleY(Math.exp((y - A.y) * 0.006), this.mainH / 2); }
      else if (A.k === 'sx') { const bw = clamp(A.bw * Math.exp((x - A.x) * -0.006), Math.min(1.5, this.W / (this.bars.n + 20)), 160), r = this.ri; this.bw = bw; this.ri = r; this.limit(); this.touch(3); }
      else if (A.k === 'measure') { this.measure.b = this.snapPoint(x, y); this.setCross(x, y); }
      else if (A.k === 'draw') { this.pending.pts[1] = this.snapPoint(x, y); this.fixPos(this.pending); A.moved = A.moved || Math.hypot(x - A.x, y - A.y) > 6; this.setCross(x, y); }
      else if (A.k === 'edit') {
        if (!A.moved && Math.hypot(x - A.x, y - A.y) < 3) return;
        A.moved = true;
        const d = this.sel;
        if (A.h >= 0) d.pts[A.h] = this.snapPoint(x, y);
        else {
          const di = Math.round(this.idx(x) - A.i0);
          d.pts = A.orig.map(p => ({ t: this.timeAt(Math.round(this.indexOf(p.t)) + di), p: this.price(this.y(p.p) + y - A.y) }));
        }
        this.setCross(x, y);
        this.hooks.onSelect?.(d);
      }
    });

    const end = e => {
      if (!this.pointers.has(e.pointerId)) return;
      const [x, y] = at(e);
      this.pointers.delete(e.pointerId);
      clearTimeout(this.hold);
      if (this.pinch) {
        this.pinch = null;
        const rest = [...this.pointers.values()][0];
        this.act = rest ? { k: 'pan', x: rest[0], y: rest[1], ri: this.ri, a: this.a, b: this.b, moved: true, trail: [] } : null;
        return;
      }
      const A = this.act; this.act = null;
      if (!A || this.lost(A)) return;
      if (A.k === 'pan') {
        this.cursor();
        const tr = A.trail, first = tr.find(p => e.timeStamp - p[0] < 90);
        if (A.moved && !this.still && first && e.timeStamp - first[0] > 8) { const v = (x - first[1]) / (e.timeStamp - first[0]); if (Math.abs(v) > 0.12) { this.vel = clamp(v, -6, 6); this.touch(3); } }
        if (!A.moved && this.coarse) this.setCross(null);
      } else if (A.k === 'track' && !A.moved && this.crossTap) { this.setCross(null); }
      else if (A.k === 'draw') { if (A.moved) this.finishDrawing(); }
      else if (A.k === 'edit' && A.moved) { this.undoStack.push(A.snap); this.redoStack = []; this.save(); }
      else if (A.k === 'measure' && this.tool) { this.hooks.onToolDone?.(); this.tool = null; }
      this.crossTap = A.k === 'track';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', () => { if (!this.act && !this.coarse && this.cross) this.setCross(null); });

    el.addEventListener('dblclick', e => {
      const [x, y] = at(e), where = this.region(x, y);
      if (this.pending) return;
      if (where === 'price') { this.auto = true; this.hooks.onAuto?.(true); this.touch(3); }
      else if (where === 'time' || (where === 'plot' && !this.hit(x, y))) { this.home(); this.hooks.onAuto?.(true); }
    });
    el.addEventListener('contextmenu', e => { if (this.pending) { e.preventDefault(); this.pending = null; this.touch(2); } });

    this.host.tabIndex = 0;
    this.host.addEventListener('keydown', e => {
      if (!this.bars) return;
      const k = e.key, step = e.shiftKey ? 10 : 1;
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
        e.preventDefault(); e.stopPropagation();
        const s = k === 'ArrowLeft' ? -step : step, from = this.cross ? Math.round(this.idx(this.cross.x)) : this.bars.n - 1 - s;
        const i = clamp(from + s, 0, this.bars.n - 1);
        if (this.x(i) < 20) this.ri -= (20 - this.x(i)) / this.bw; if (this.x(i) > this.W - 20) this.ri += (this.x(i) - this.W + 20) / this.bw;
        this.touch(3);
        this.setCross(this.x(i), clamp(this.y(this.bars.c[i]), 4, this.mainH - 4));
      } else if (k === '+' || k === '=') { this.zoomBy(1.25, this.cross ? this.cross.x : undefined); }
      else if (k === '-' || k === '_') { this.zoomBy(0.8, this.cross ? this.cross.x : undefined); }
      else if (k === 'Home') { this.home(); }
      else if (k === 'End') { this.latest(); }
      else if (k === 'Escape') { this.pending = null; this.measure = null; this.sel = null; this.hooks.onSelect?.(null); if (this.tool) { this.tool = null; this.hooks.onToolDone?.(); } this.setCross(null); }
      else if (k === 'Delete' || k === 'Backspace') { if (this.sel) { e.preventDefault(); this.removeSelected(); } }
    });
    this.cursor();
  }

  hover(x, y) {
    const where = this.region(x, y);
    if (where !== 'plot') { this.over.style.cursor = where === 'price' ? 'ns-resize' : where === 'time' ? 'ew-resize' : 'default'; if (this.cross) this.setCross(null); return; }
    const h = this.tool ? null : this.hit(x, y);
    if ((h ? h.d : null) !== (this.hot || null)) { this.hot = h ? h.d : null; this.touch(2); }
    this.cursor(h ? (h.h >= 0 ? 'grab' : 'pointer') : null);
    this.setCross(x, y);
  }

  awayFromLatest() { return this.bars ? this.x(this.bars.n - 1) > this.W + this.bw : false; }
  latest() { if (!this.bars) return; const span = this.W / this.bw, to = this.bars.n - 1 + this.air(span); this.fit(to - span, to); }

  /** Zoom the prices around a height: not finer than a few ticks, and not so wide that the candles turn into a line. */
  scaleY(f, y) {
    const r = this.range(), s = this.b - this.a, c = this.b - y / this.mainH * s;
    if (r) { const R = r.b - r.a; f = clamp(s * f, R / 400, this.o.log ? Math.min(R * 40, 60) : R * 40) / s; }
    this.a = c + (this.a - c) * f; this.b = c + (this.b - c) * f;
    this.holdY(r);
    if (this.auto) { this.auto = false; this.hooks.onAuto?.(false); }
    this.touch(3);
  }

  /** Prices can be pushed to the edge of the chart, but not out of reach. */
  holdY(r = this.range()) {
    if (!r) return;
    const m = (this.a + this.b) / 2, s = (this.b - this.a) / 2, k = clamp(m, r.a - s * 0.9, r.b + s * 0.9) - m;
    this.a += k; this.b += k;
  }

  startPinch() {
    const [p, q] = [...this.pointers.values()];
    this.act = null; if (this.pending) this.pending = null;
    const cx = (p[0] + q[0]) / 2;
    this.pinch = { d: Math.max(20, Math.hypot(p[0] - q[0], p[1] - q[1])), bw: this.bw, i: this.idx(cx) };
    this.setCross(null);
  }
  movePinch() {
    const [p, q] = [...this.pointers.values()], P = this.pinch, cx = (p[0] + q[0]) / 2, d = Math.max(20, Math.hypot(p[0] - q[0], p[1] - q[1]));
    this.bw = P.bw * d / P.d; this.limit();
    this.ri = P.i + (this.W - cx) / this.bw; this.limit();
    this.touch(3);
  }

  startDrawing(x, y) {
    const p = this.snapPoint(x, y);
    if (this.pending) { this.pending.pts[1] = p; this.fixPos(this.pending); this.finishDrawing(); return; }
    const d = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: this.tool, pts: [p, p] };
    if (this.tool === 'hline') { d.pts = [p]; this.pending = d; this.finishDrawing(); return; }
    if (this.tool === 'pos') { d.pts = [p, p, p]; }
    this.pending = d;
    this.act = { k: 'draw', x, y, moved: false };
    this.touch(2);
  }
  fixPos(d) { if (d.type === 'pos') { const e = d.pts[0].p, t = d.pts[1].p; d.pts[2] = { t: d.pts[0].t, p: e - (t - e) / 2 }; } }
  finishDrawing() {
    const d = this.pending; this.pending = null;
    if (!d) return;
    this.remember();
    this.draws = [...this.draws, d];
    this.sel = d;
    this.tool = null;
    this.save();
    this.hooks.onToolDone?.();
    this.hooks.onSelect?.(d);
    this.touch(2);
  }
}
