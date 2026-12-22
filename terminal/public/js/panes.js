// One chart with its legend. The app owns one, two or four of these.

import { Chart, EMA_SET, fmtPrice, fmtVol, fmtMove } from './chart.js';
import { TIMEFRAMES, LIVE, loadBars, loadBase, tradeDay } from './data.js';
import { yearStart } from './stats.js';
import { h, icon } from './dom.js';

export const TF_LABEL = { '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '4h': '4h', D: 'D', W: 'W', M: 'M', Y: 'Y' };

/** Reference prices worth drawing, taken from daily bars. `today` is a day number: before the open, yesterday is the prior day. */
export function keyLevels(daily, tf, today = 0) {
  const n = daily.n; if (n < 12) return [];
  const out = [], hi = (a, z) => { let m = -Infinity; for (let i = Math.max(0, a); i <= z; i++) if (daily.h[i] > m) m = daily.h[i]; return m; };
  const lo = (a, z) => { let m = Infinity; for (let i = Math.max(0, a); i <= z; i++) if (daily.l[i] < m) m = daily.l[i]; return m; };
  if (TIMEFRAMES[tf].intraday) {
    const now = Math.max(today * 86400, daily.t[n - 1]), d = now > daily.t[n - 1] ? n - 1 : n - 2;
    out.push({ p: daily.h[d], label: 'Prior day high' }, { p: daily.l[d], label: 'Prior day low' });
    const wk = t => Math.floor((t / 86400 + 3) / 7), w = wk(now);
    let z = n - 1; while (z > 0 && wk(daily.t[z]) === w) z--;
    let a = z; while (a > 0 && wk(daily.t[a - 1]) === wk(daily.t[z])) a--;
    out.push({ p: hi(a, z), label: 'Prior week high' }, { p: lo(a, z), label: 'Prior week low' });
  } else if (tf === 'D' || tf === 'W') {
    const a = yearStart(daily), w = a ? '52-week' : 'Record'; out.push({ p: hi(a, n - 1), label: w + ' high' }, { p: lo(a, n - 1), label: w + ' low' });
  } else out.push({ p: hi(0, n - 1), label: 'Record high' });
  return out;
}

export class Pane {
  constructor(hooks, opts) {
    this.hooks = hooks;
    this.token = 0;
    this.c = {};
    const kv = (k, label) => h('span', { class: 'kv' }, label + ' ', this.c[k] = h('b'));
    this.nameEl = h('button', { class: 'lg-name', type: 'button', title: 'Change symbol', onclick: () => hooks.search(this) });
    this.stateEl = h('span', { class: 'lg-state', role: 'status' });
    this.emas = EMA_SET.map(n => {
      const v = h('b');
      this.c['e' + n] = v;
      return h('button', { class: 'lg-ema e' + n, type: 'button', title: `Show or hide the ${n}-period average`, onclick: () => hooks.toggleEma(n) }, h('span', { class: 'lbl', text: 'EMA ' }), `${n} `, v);
    });
    this.legend = h('div', { class: 'legend' },
      h('div', { class: 'lg-row' }, this.nameEl, this.c.chg = h('b', { class: 'chg' }), this.stateEl),
      h('div', { class: 'lg-row' }, kv('o', 'O'), kv('h', 'H'), kv('l', 'L'), kv('c', 'C'), kv('v', 'Vol'), this.dayEl = h('span', { class: 'kv-day', hidden: true }, kv('poc', 'POC'), kv('vah', 'VAH'), kv('val', 'VAL'))),
      h('div', { class: 'lg-row' }, this.emas, this.vwapEl = h('span', { class: 'lg-ema vwap', hidden: true }, this.vwapName = h('span'), ' ', this.c.vwap = h('b'))));
    this.stage = h('div', { class: 'stage', role: 'group' });
    this.jump = h('button', { class: 'jump', type: 'button', hidden: true, title: 'Go to the latest bar', onclick: () => this.chart.latest() }, icon('latest'));
    this.note = h('div', { class: 'pane-note', hidden: true });
    this.el = h('section', { class: 'pane' }, this.stage, this.legend, this.jump, this.note);
    this.el.addEventListener('pointerdown', () => hooks.activate(this), true);
    this.chart = new Chart(this.stage, {
      onHover: (i, t) => { this.at = i; this.queueLegend(); hooks.hover(this, t); },
      onDraw: d => hooks.draw(this.sym.s, d),
      onSelect: d => hooks.select(this, d),
      onToolDone: () => hooks.toolDone(),
      onView: () => { this.jump.hidden = !this.chart.awayFromLatest(); if (this.chart.byDay) this.queueLegend(); },
    });
    this.chart.setOptions(opts);
    // The legend floats over the plot, so the chart keeps its price scale clear of it.
    // How much of a price fits in it depends on the width of the pane.
    this.sizer = new ResizeObserver(() => { this.chart.setTop(this.legend.offsetHeight + 10); this.queueLegend(); });
    this.sizer.observe(this.legend); this.sizer.observe(this.el);
  }

  destroy() { this.token++; this.sizer.disconnect(); this.chart.destroy(); this.el.remove(); }

  async show(sym, tf) {
    const token = ++this.token, prev = this.sym, same = prev && prev.s === sym.s;
    this.sym = sym; this.tf = tf;
    this.nameEl.textContent = `${sym.s}  ${TIMEFRAMES[tf].name}`;
    this.el.classList.add('loading');
    const slow = setTimeout(() => { if (token === this.token) this.stateEl.textContent = 'Loading…'; }, 250);
    let bars = null;
    try { bars = await loadBars(sym, tf); } catch { /* handled below */ }
    clearTimeout(slow);
    if (token !== this.token) return;
    this.el.classList.remove('loading');
    this.stateEl.textContent = '';
    if (!bars || !bars.n) { this.fail(sym, tf); return; }
    this.note.hidden = true; this.stage.hidden = false; this.legend.classList.remove('bare');
    if (!same) { this.chart.setLevels([]); this.chart.setFine([]); this.chart.setDrawings(this.hooks.drawings(sym.s)); this.chart.setProjection(this.hooks.projection(sym.s)); }
    this.chart.setData(sym, tf, bars, this.hooks.tz(sym), same ? 'date' : 'zoom');
    this.at = null;
    this.paintLegend();
    this.stage.setAttribute('aria-label', `${sym.name}, ${TIMEFRAMES[tf].name} chart. Arrow keys read bar by bar, plus and minus zoom.`);
    this.enrich(sym, tf, token);
    this.hooks.shown(this);
  }

  /** Newer bars have arrived for this symbol, in the resolution `base`. */
  async update(base) {
    const { sym, tf, token } = this;
    if (!this.note.hidden) { if (TIMEFRAMES[tf].base === base) this.show(sym, tf); return; }        // the prices that were missing are here now
    if (TIMEFRAMES[tf].base === base) {
      const bars = await loadBars(sym, tf).catch(() => null);
      if (!bars || token !== this.token) return;
      this.chart.setData(sym, tf, bars, this.hooks.tz(sym), 'view');
      this.paintLegend();
    }
    this.enrich(sym, tf, token);
  }

  /** Finer bars sharpen the volume profile; daily bars give the reference levels. */
  async enrich(sym, tf, token) {
    const get = b => loadBase(sym, b).catch(() => null);
    const day = await get('1d');
    if (token !== this.token) return;
    if (day) this.chart.setLevels([...keyLevels(day, tf, tradeDay(sym, this.hooks.now())), ...this.hooks.levels(sym.s)]);
    const base = TIMEFRAMES[tf].base, fine = await Promise.all([get('5m'), base === '5m' ? null : get('1h')]);
    if (token === this.token) this.chart.setFine([...fine, base === '1d' ? day : null]);
  }

  fail(sym, tf) {
    const { intraday, name } = TIMEFRAMES[tf], kind = name.toLowerCase().replace(/^(\d+) (\w+?)s?$/, '$1-$2');     // "5 minutes" to "5-minute"
    this.stage.hidden = true; this.legend.classList.add('bare');
    this.note.hidden = false;
    this.note.replaceChildren(
      h('p', { text: LIVE ? `The ${kind} prices for ${sym.name} could not be loaded.` : `No ${kind} prices for ${sym.name} in this snapshot.` }),
      LIVE ? h('button', { class: 'btn', type: 'button', onclick: () => this.show(sym, tf) }, 'Try again') : intraday && h('button', { class: 'btn', type: 'button', onclick: () => this.hooks.timeframe('D') }, 'Show the daily chart'));
  }

  queueLegend() { if (!this.lg) this.lg = requestAnimationFrame(() => { this.lg = 0; this.paintLegend(); }); }

  paintLegend() {
    const C = this.chart, b = C.view; if (!b || !b.n) return;
    const i = this.at === null || this.at === undefined ? b.n - 1 : Math.min(this.at, b.n - 1), d = this.sym.dec, c = this.c;
    const prev = i ? C.bars.c[i - 1] : C.bars.o[i], chg = C.bars.c[i] - prev;
    const tight = this.el.clientWidth < 560, f = v => fmtPrice(v, tight && v >= 1000 ? 0 : d);
    for (const k of ['o', 'h', 'l', 'c']) c[k].textContent = f(b[k][i]);
    c.chg.textContent = `${chg > 0 ? '+' : ''}${fmtPrice(chg, d)} (${fmtMove(this.sym, prev + chg, prev)})`;
    c.chg.className = 'chg ' + (chg >= 0 ? 'up' : 'down');
    c.v.textContent = (this.sym.turn || '') + fmtVol(C.bars.v[i]); c.v.parentElement.hidden = !C.hasVol || (this.sym.byTime && !C.bars.v[i]);       // an empty figure of a source without reliable volume says nothing
    for (const n of EMA_SET) { const v = C.ema[n][i]; c['e' + n].textContent = v === v ? f(v) : '–'; }
    const P = C.dayProfile(i);         // the day under the crosshair, in line with its marks on the chart
    this.dayEl.hidden = !P;
    if (P) for (const k of ['poc', 'vah', 'val']) c[k].textContent = f(P[k]);
    const w = C.o.vwap && C.vwap; this.vwapEl.hidden = !w;
    if (w) { this.vwapName.textContent = this.sym.byTime ? 'TWAP' : 'VWAP'; c.vwap.textContent = w[i] === w[i] ? f(w[i]) : '–'; }
    this.emas.forEach((el, k) => { const on = !!C.o.ema[EMA_SET[k]]; el.classList.toggle('off', !on); el.setAttribute('aria-pressed', on); });
  }
}
