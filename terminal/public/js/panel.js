// The folder beside the chart: briefing, projections, numbers.

import { fmtPrice, fmtPct, fmtVol, fmtMove, fmtFull } from './chart.js';
import { dailyStats, trend, HORIZON } from './stats.js';
import { volumeProfile, niceStep } from './indicators.js';
import { h, fill, icon, out, host } from './dom.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dateLabel(d, year) { const [y, m, x] = d.split('-').map(Number); return `${x} ${MON[m - 1]}${year ? ' ' + y : ''}`; }
export function stamp(ms) { return new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
export function money(sym, p) { return fmtFull(sym, p, p >= 1000 ? 0 : sym.dec); }
/** An estimate is a round number, so it is shown without empty decimals. */
const est = (sym, p) => fmtFull(sym, p, Number.isInteger(p) || p >= 1000 ? 0 : Math.min(sym.dec, Math.max(2, String(p).split('.')[1]?.length || 0)));
const big = (sym, v) => { const a = Math.abs(v), [k, u] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : [1e6, 'M'], x = a / k; return `${v < 0 ? '−' : ''}${sym.cur}${x.toFixed(x < 10 ? 2 : x < 100 ? 1 : 0)}${u}`; };
/** Market value, price to earnings and the rest, from the filings and the current price. */
export function company(sym, f, px) {
  if (!f) return [];
  const cap = f.sh * px, month = d => `${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`, has = v => v !== undefined && v !== null, show = k => has(f[k]) && !(sym.omit || '').includes(k), year = `12 months to ${month(f.at)}`;
  return [
    f.sh && ['Market value', big(sym, cap)],
    has(f.ni) && ['Price to earnings', f.ni > 0 ? (cap / f.ni).toFixed(cap / f.ni < 100 ? 1 : 0) : 'No profit', f.ni > 0 ? year : ''],
    show('rev') && ['Sales', big(sym, f.rev), year],
    show('grow') && ['Sales growth, latest quarter', fmtPct(f.grow, 0), `year on year, ${month(f.growAt)}`],
    has(f.op) && ['Operating profit', big(sym, f.op), year],
    show('fcf') && ['Free cash flow', big(sym, f.fcf), year],
    show('cash') && ['Cash and short-term investments', big(sym, f.cash)],
    show('debt') && ['Debt and leases', big(sym, f.debt)],
  ].filter(Boolean);
}
const signed = x => h('span', { class: x > 0 ? 'up' : x < 0 ? 'down' : '' }, fmtPct(x, Math.abs(x) >= 100 ? 0 : 1));
/** The move between two prices, coloured; in basis points for a yield. */
const moved = (sym, now, before) => (sym.unit === '%' ? h('span', { class: now > before ? 'up' : now < before ? 'down' : '' }, fmtMove(sym, now, before)) : signed((now / before - 1) * 100));
/** The size of a move, without a direction. */
const size = (sym, x) => (sym.unit === '%' ? `${(x * 100).toFixed(x < 0.1 ? 1 : 0)} bp` : money(sym, x));
const IMPACT = { 1: ['up', 'Helps'], 0: ['flat', 'Mixed'], '-1': ['dn', 'Hurts'] };

export const TABS = [['brief', 'Briefing'], ['proj', 'Projections'], ['stats', 'Numbers']];

/** What came of it. A new message lights up for a moment, so a second try that ends the same way is still seen to have happened. */
export const warnLine = m => h('p', { class: 'warn' + (Date.now() - m.at < 800 ? ' new' : ''), role: 'status', text: m.text });

/** The line that says what Claude is doing, and for how long already. Given the line on screen, it only changes what is different. */
export function busyLine(J, el = h('p', { class: 'busy', data: { job: J.key } }, h('span', { role: 'status' }), h('span', { class: 'mute', 'aria-hidden': 'true' }))) {
  const s = Math.floor((Date.now() - J.t0) / 1000), t = J.note + (J.ask && !J.note.includes('Allow') ? ' If you are asked for access, choose “Allow”.' : ''), [note, clock] = el.children;
  if (note.textContent !== t) note.textContent = t;
  clock.textContent = ` ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return el;
}

export class Panel {
  constructor(el, hooks) {
    this.el = el; this.hooks = hooks; this.tab = 'brief'; this.asked = new Map(); this.typed = new Map(); this.how = false;
    this.tabs = h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([k, label]) => h('button', { type: 'button', role: 'tab', id: 'tab-' + k, 'aria-controls': 'panel-body', data: { k }, onclick: () => hooks.tab(k) }, label)));
    this.body = h('div', { class: 'panel-body', id: 'panel-body', role: 'tabpanel', tabindex: '0' });
    fill(el, this.tabs, this.body);
  }

  /** d: { sym, note, px, daily, five, bars, tf, facts, live, pick } */
  render(d, tab = this.tab) {
    const moved = !this.d || this.d.sym !== d.sym || tab !== this.tab;
    this.d = d; this.tab = tab;
    for (const b of this.tabs.children) { const on = b.dataset.k === tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    this.body.setAttribute('aria-labelledby', 'tab-' + tab);
    const a = document.activeElement, id = a !== this.body && this.body.contains(a) ? a.id : '', sel = id === 'ask-input' && [a.selectionStart, a.selectionEnd];
    fill(this.body, tab === 'brief' ? this.brief() : tab === 'proj' ? this.proj() : this.stats());
    if (moved) this.body.scrollTop = 0;
    else if (id) {     // a redraw must not take the keyboard away
      const n = document.getElementById(id) || document.getElementById(id.replace(/^(refresh|stop)-/, (_, w) => (w === 'stop' ? 'refresh-' : 'stop-'))) || this.body;
      n.focus({ preventScroll: true });
      if (sel && n.id === id) n.setSelectionRange(...sel);
    }
  }

  // ---------------------------------------------------------------- shared pieces

  head(title, at, kind) {
    const J = this.hooks.job(kind);
    return h('header', { class: 'sec-head' },
      h('div', null, h('h2', { text: title }), h('p', { class: 'mute', text: at ? `Written ${stamp(at)}` : '' })),
      this.hooks.ai() && !J && h('button', { class: 'btn', type: 'button', id: 'refresh-' + kind, onclick: () => this.hooks.refresh(kind) }, icon('refresh'), 'Update with Claude'),
      J && h('button', { class: 'btn', type: 'button', id: 'stop-' + kind, onclick: () => J.stop() }, icon('close'), 'Stop'));
  }
  status(kind) {
    const J = this.hooks.job(kind), m = this.hooks.message(kind);
    if (J) return busyLine(J);
    return m ? warnLine(m) : null;
  }

  // ---------------------------------------------------------------- briefing

  brief() {
    const { sym, note } = this.d, b = note?.brief;
    if (!b) return h('p', { class: 'mute pad', text: note === null ? `There is no briefing for ${sym.name} yet.` : 'Loading the briefing…' });
    const now = new Date(), today = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10), next = b.next.filter(n => n.d >= today);
    return [
      this.head(`${sym.name} briefing`, b.at, 'brief'), this.status('brief'),
      h('p', { class: 'lead', text: b.bottom }),
      note.disclose && h('p', { class: 'warn', text: note.disclose }),
      this.d.pick && h('section', { class: 'onlist' }, h('h3', null, h('button', { type: 'button', class: 'link', onclick: () => this.hooks.openWeek() }, `Number ${this.d.pick.n} on this week’s list`)), h('p', { text: this.d.pick.expect })),
      b.points.length > 0 && h('ul', { class: 'points' }, b.points.map(p => h('li', { text: p }))),
      next.length > 0 && h('section', null, h('h3', { text: 'Coming up' }), h('dl', { class: 'next' }, next.map(n => [h('dt', { text: dateLabel(n.d) }), h('dd', null, h('b', { text: n.e }), n.note && h('span', { text: ' ' + n.note }))]))),
      this.d.live?.length > 0 && h('section', null, h('h3', { text: 'Newest headlines' }), h('ul', { class: 'wire' }, this.d.live.map(n => h('li', null, out(n.url, n.h), h('span', { class: 'mute', text: ` ${n.src}, ${stamp(n.t * 1000)}` }))))),
      h('section', null, h('h3', { text: 'News that matters' }), h('ol', { class: 'news' }, b.news.map(n => {
        const [ic, word] = IMPACT[n.imp] || IMPACT[0];
        return h('li', null,
          h('div', { class: 'n-meta' }, h('time', { datetime: n.d, text: dateLabel(n.d) }), h('span', { class: 'imp i' + n.imp }, icon(ic), word)),
          h('p', { class: 'n-h', text: n.h }), h('p', { class: 'n-why', text: n.why }), out(n.url, n.src || host(n.url), 'n-src'));
      }))),
      this.hooks.asks() && this.askBox(sym),
    ];
  }

  askBox(sym) {
    const a = this.asked.get(sym.s);
    const input = h('input', { id: 'ask-input', name: 'ask', type: 'text', autocomplete: 'off', placeholder: `Why did ${sym.s} move today?`, maxlength: 300, value: this.typed.get(sym.s), oninput: e => this.typed.set(sym.s, e.target.value) });
    return h('section', { class: 'ask' }, h('h3', null, h('label', { for: 'ask-input', text: `Ask about ${sym.name}` })),
      h('form', { onsubmit: e => { e.preventDefault(); const q = input.value.trim(); if (q) { this.typed.delete(sym.s); this.hooks.ask(q); } } }, input, a?.stop ? h('button', { class: 'btn', type: 'button', onclick: () => a.stop() }, 'Stop') : h('button', { class: 'btn solid', type: 'submit' }, 'Ask')),
      !this.hooks.ai() && h('p', { class: 'mute', text: 'Claude answers from this page here. Web search is not available in this view.' }),
      a && h('div', { class: 'answer', 'aria-live': 'polite' }, h('p', { class: 'q', text: a.q }), this.answerEl = h('p', { text: a.text || 'Thinking…' }),
        a.sources?.length > 0 && h('p', { class: 'mute srcs' }, 'Sources: ', a.sources.map((s, i) => [i ? ', ' : '', out(s.url, host(s.url))]))));
  }

  // ---------------------------------------------------------------- projections

  proj() {
    const { sym, note, px } = this.d, P = note?.proj;
    if (!P) return h('p', { class: 'mute pad', text: note === null ? `There are no projections for ${sym.name} yet.` : 'Loading the projections…' });
    const H = Object.entries(HORIZON).map(([k, H]) => ({ k, ...H, ...P[k] }));
    const lo = Math.min(px, ...H.map(x => x.bear)), hi = Math.max(px, ...H.map(x => x.bull)), pad = (hi - lo) * 0.04;
    const at = v => ((v - lo + pad) / (hi - lo + 2 * pad) * 100).toFixed(2) + '%';
    const drift = P.px && Math.abs(px / P.px - 1) > 0.03, names = sym.cases || ['Bear', 'Base', 'Bull'];
    return [
      this.head('Where it could go', P.at, 'proj'), this.status('proj'),
      h('p', { class: 'mute', text: (Math.abs(px / P.px - 1) < 0.0005 ? `Measured from the price of ${money(sym, px)}.` : `Written with the price at ${money(sym, P.px)}. ${sym.unit === '%' ? 'Changes' : 'Percentages'} are from ${money(sym, px)}, the latest price.`) + ' Estimates, not promises.' }),
      drift && h('p', { class: 'warn', text: `The price has moved ${fmtMove(sym, px, P.px, 1)} since these were written, so read them with that in mind.` }),
      h('button', { class: 'btn', type: 'button', 'aria-pressed': this.hooks.projOn(), onclick: () => this.hooks.toggleProj() }, this.hooks.projOn() ? 'Hide on the chart' : 'Show on the chart'),
      H.map(x => h('section', { class: 'hz' },
        h('h3', null, x.label, h('span', { class: 'mute', text: ' to ' + dateLabel(new Date(P.at + x.cal * 864e5).toISOString().slice(0, 10), true) })),
        h('div', { class: 'track', role: 'img', 'aria-label': `${names[0]} ${est(sym, x.bear)}, ${names[1]} ${est(sym, x.base)}, ${names[2]} ${est(sym, x.bull)}, now ${money(sym, px)}` },
          h('i', { class: 'seg down', style: { left: at(x.bear), right: `calc(100% - ${at(x.base)})` } }), h('i', { class: 'seg up', style: { left: at(x.base), right: `calc(100% - ${at(x.bull)})` } }),
          h('i', { class: 'now', style: { left: at(px) } }), h('i', { class: 'dot', style: { left: at(x.base) } })),
        h('div', { class: 'cases' }, [['bear', x.bear, 0], ['base', x.base, 1], ['bull', x.bull, 2]].map(([n, v, i]) => h('div', { class: 'case ' + n }, h('span', { class: 'mute', text: names[i] }), h('b', { text: est(sym, v) }), moved(sym, v, px), h('span', { class: 'mute', text: `${x.p[i]}% chance` })))),
        h('p', { text: x.why }))),
      h('div', { class: 'two' }, [['What would push it up', P.up], ['What would push it down', P.down]].map(([t, a]) => a.length > 0 && h('section', null, h('h3', { text: t }), h('ul', { class: 'points' }, a.map(x => h('li', { text: x })))))),
      P.flip && h('section', null, h('h3', { text: 'What would change this view' }), h('p', { text: P.flip })),
      P.src?.length > 0 && h('p', { class: 'mute srcs' }, 'Sources: ', P.src.map((s, i) => [i ? ', ' : '', out(s.url, s.t)])),
      h('details', { open: this.how, ontoggle: e => { this.how = e.currentTarget.open; } }, h('summary', { id: 'how', text: 'How these numbers are built' }),
        h('p', { text: P.how || `${names[0]} and ${names[2].toLowerCase()} start from how much this price really moves: one standard deviation of its daily returns, averaged over the last 60 days and the last year, scaled to each horizon. About two outcomes in three land inside such a range if the future is as jumpy as the past. A dated event can widen one side, and the text says so when it does.` }),
        h('p', { text: `Base starts from ${sym.from || (sym.type === 'stock' ? 'the analyst consensus, cut back because price targets usually run ahead of prices' : 'the published forecasts of banks and agencies')}, then adjusted for the trend and the levels on the chart. The chances are judgement, not a formula.` })),
    ];
  }

  // ---------------------------------------------------------------- numbers

  stats() {
    const { sym, daily, px, bars, tf, five } = this.d;
    if (!daily) return h('p', { class: 'mute pad', text: 'Loading…' });
    const co = company(sym, this.d.facts, px);
    const s = dailyStats(daily, px), m = p => money(sym, p), pos = Math.max(0, Math.min(100, (px - s.lo) / (s.hi - s.lo) * 100));
    const part = x => (sym.unit === '%' ? '' : `${(x / px * 100).toFixed(1)}%`), row = (k, v, x) => h('tr', null, h('th', { scope: 'row', text: k }), h('td', null, v), h('td', null, x ?? ''));
    let P = null;
    if (five?.n) P = volumeProfile(five, 0, five.n - 1, niceStep((Math.max(...five.h) - Math.min(...five.l)) / 80), sym.byTime);
    const iso = t => new Date(t * 1000).toISOString().slice(0, 10), on = t => dateLabel(iso(t), iso(t).slice(0, 4) !== iso(daily.t[daily.n - 1]).slice(0, 4));      // the year only if it is not this one
    const when = t => { const d = new Date(t * 1000).toISOString(); return tf === 'Y' ? d.slice(0, 4) : tf === 'M' ? MON[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4) : dateLabel(d.slice(0, 10), tf === 'W'); };
    return [
      h('header', { class: 'sec-head' }, h('div', null, h('h2', { text: 'The numbers' }), h('p', { class: 'mute', text: trend(s) }))),
      h('section', null, h('h3', { text: 'Performance' }), h('div', { class: 'perf' }, Object.entries(s.ret).filter(([, v]) => v === v).map(([k, v]) => h('div', null, h('span', { class: 'mute', text: k }), moved(sym, px, px / (1 + v / 100)))))),
      h('section', null, h('h3', { text: s.n < 252 ? `Range since listing on ${dateLabel(new Date(daily.t[0] * 1000).toISOString().slice(0, 10), true)}` : '52-week range' }), h('div', { class: 'track plain', role: 'img', 'aria-label': `${pos.toFixed(0)}% of the way from low to high` }, h('i', { class: 'now', style: { left: pos + '%' } })),
        h('div', { class: 'ends' }, [[s.lo, s.loAt], [s.hi, s.hiAt]].map(([p, at]) => h('span', null, m(p), h('small', { class: 'mute', text: ' ' + on(at) }))))),
      co.length > 0 && h('section', null, h('h3', { text: 'The company' }), h('table', { class: 'nums' }, h('tbody', null, co.map(([k, v, x]) => h('tr', null, h('th', { scope: 'row' }, k, x && h('small', { class: 'mute', text: x })), h('td', { text: v })))))),
      h('section', null, h('h3', { text: 'Daily averages' }), h('table', { class: 'nums' }, h('tbody', null, [9, 20, 100, 200].map(k => (s.ema[k] === s.ema[k] ? row(`EMA ${k}`, m(s.ema[k]), h('span', null, moved(sym, px, s.ema[k]), h('span', { class: 'mute', text: ' from it' }))) : row(`EMA ${k}`, 'Too little history')))))),
      h('section', null, h('h3', { text: 'How much it moves' }), h('table', { class: 'nums' }, h('tbody', null,
        row('Average day (ATR 14)', size(sym, s.atr), part(s.atr)),
        row('Normal week, up or down', `±${size(sym, s.range(5)[1] - px)}`, part(s.range(5)[1] - px)),
        row('Normal month, up or down', `±${size(sym, s.range(21)[1] - px)}`, part(s.range(21)[1] - px)),
        row('Volatility, last 20 days', `${(s.v20 * 100).toFixed(0)}% a year`), row('Volatility, last 60 days', `${(s.v60 * 100).toFixed(0)}% a year`), row('RSI 14', s.rsi.toFixed(0), s.rsi > 70 ? 'stretched up' : s.rsi < 30 ? 'stretched down' : ''),
        s.avgVol > 0 && row('Volume, 20-day average', (sym.turn || '') + fmtVol(s.avgVol))))),
      P && h('section', null, h('h3', { text: `${sym.byTime ? 'Price' : 'Volume'} profile, last ${sym.isin ? 'year' : '60 days'}` }), h('table', { class: 'nums' }, h('tbody', null,
        row(sym.byTime ? 'Longest at (POC)' : 'Most traded price (POC)', m(P.poc), moved(sym, px, P.poc)), row('Value area high', m(P.vah), moved(sym, px, P.vah)), row('Value area low', m(P.val), moved(sym, px, P.val)))),
        h('p', { class: 'mute', text: sym.byTime ? 'Built from the time spent at each price, because the source has no reliable volume here. Seven tenths of the time was spent between the value area low and high.' : 'Seven tenths of the volume changed hands between the value area low and high.' })),
      bars && !['5m', '15m', '30m', '1h', '4h'].includes(tf) && h('section', null, h('h3', { text: 'Latest bars' }), h('div', { class: 'scroll' }, h('table', { class: 'bars', id: 'latest-bars' },
        h('thead', null, h('tr', null, ['Date', 'Open', 'High', 'Low', 'Close', 'Change'].map(t => h('th', { scope: 'col', text: t })))),
        h('tbody', null, Array.from({ length: Math.min(15, bars.n - 1) }, (_, k) => bars.n - 1 - k).map(i => h('tr', null, h('th', { scope: 'row', text: when(bars.t[i]) }), ['o', 'h', 'l', 'c'].map(f => h('td', { text: fmtPrice(bars[f][i], sym.dec) })), h('td', null, moved(sym, bars.c[i], bars.c[i - 1])))))))),
    ];
  }
}
