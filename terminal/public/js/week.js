// This week: the calendar that sets the tone, then the 20 names worth watching and why.

import { fmtPct, fmtPrice } from './chart.js';
import { tzOffset } from './data.js';
import { BY_ID } from './symbols.js';
import { money, stamp } from './panel.js';
import { h, fill, icon, spark, out } from './dom.js';

const NY = 'America/New_York';
/** "2026-12-23T08:30" in New York to epoch milliseconds. */
export function nyTime(s) { const u = Date.parse(s + ':00Z') / 1000; return (u - tzOffset(NY, u)) * 1000; }
const day = ms => new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
const clock = (ms, tz) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz });
const BIAS = { up: ['up', 'Leaning up'], down: ['dn', 'Leaning down'], both: ['flat', 'Could go either way'] };

let calOpen = null;   // the reader’s choice for the calendar; until then it is open where it has its own column

/** x: { week, quotes, outside(s), ai, busy, message, open(s), refresh(), stop() } */
export function renderWeek(el, x) {
  const W = x.week;
  if (!W) { fill(el, h('p', { class: 'mute pad', text: W === null ? 'The weekly list could not be loaded.' : 'Loading the weekly list…' })); return; }
  const now = Date.now(), here = Intl.DateTimeFormat().resolvedOptions().timeZone === NY;
  let last = '';
  const next = W.cal.map(c => ({ name: c.name, t: nyTime(c.t) })).find(e => e.t > now), open = calOpen ?? matchMedia('(min-width: 1400px)').matches;
  fill(el, h('div', { class: 'week' },
    h('header', { class: 'w-head' },
      h('div', null, h('h1', { text: '20 to watch this week' }), h('p', { class: 'mute', text: `Written ${stamp(W.at)}` })),
      x.ai && (x.busy ? h('button', { class: 'btn', type: 'button', onclick: x.stop }, icon('close'), 'Stop') : h('button', { class: 'btn', type: 'button', id: 'refresh-week', onclick: x.refresh }, icon('refresh'), 'Update with Claude'))),
    x.busy && h('p', { class: 'busy', role: 'status', text: 'Claude is reading the news and rebuilding the list. You can go back to the charts in the meantime.' }),
    x.message && h('p', { class: 'warn', role: 'status', text: x.message }),
    h('p', { class: 'lead', text: W.intro }),
    h('nav', { class: 'w-jump', 'aria-label': 'Jump to a symbol' }, W.picks.map(p => {
      const [ic, word] = BIAS[p.bias] || BIAS.both;
      return h('button', { type: 'button', title: `${p.head} (${word.toLowerCase()})`, onclick: () => document.getElementById('pick-' + p.s)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, h('span', { class: 'bias ' + p.bias }, icon(ic)), p.s);
    })),
    h('details', { class: 'cal', open }, h('summary', { onclick: e => { calOpen = !e.currentTarget.parentElement.open; } }, h('h2', { text: 'What moves markets' }), icon('down'),
      next && h('span', { class: 'mute', text: `Next: ${next.name}, ${new Date(next.t).toLocaleDateString('en-GB', { weekday: 'short' })} ${clock(next.t)}` })), h('div', { class: 'cal-in' }, h('ol', null, W.cal.map(c => {
      const t = nyTime(c.t), d = day(t), head = d !== last; last = d;
      return [head && h('li', { class: 'cal-day' }, h('h3', { text: d })), h('li', { class: t < now ? 'past' : '' },
        h('div', { class: 'cal-t' }, h('b', { text: clock(t) }), !here && h('span', { class: 'mute', text: clock(t, NY) + ' NY' })),
        h('div', null, h('b', { text: c.name }), (c.exp || c.prev) && h('p', { class: 'mute', text: [c.exp && 'Expected ' + c.exp, c.prev && 'before ' + c.prev].filter(Boolean).join(', ') }), c.why && h('p', { text: c.why })))];
    })),
    W.themes?.length > 0 && [h('h2', { text: 'The bigger picture' }), W.themes.map(t => h('section', { class: 'theme' }, h('h3', { text: t.h }), h('p', { text: t.b }), t.src?.length > 0 && h('p', { class: 'mute srcs' }, t.src.map((s, i) => [i ? ', ' : '', out(s.url, s.t)]))))])),
    h('ol', { class: 'picks', id: 'week-picks' }, W.picks.map((p, i) => pick(p, i, x)))));
}

function pick(p, i, x) {
  const sym = BY_ID.get(p.s); if (!sym) return null;
  const q = x.quotes[p.s], [ic, word] = BIAS[p.bias] || BIAS.both, chg = q ? (q.p / q.pc - 1) * 100 : NaN, x2 = x.outside(p.s);
  return h('li', { class: 'pick', id: 'pick-' + p.s },
    h('div', { class: 'p-id' },
      h('span', { class: 'p-n', text: i + 1 }),
      h('button', { class: 'p-sym', type: 'button', title: `Open ${sym.name} on the chart`, onclick: () => x.open(p.s) }, h('b', { text: p.s }), h('span', { text: sym.name })),
      q && h('div', { class: 'p-now' }, price(sym, q, x2)),
      q && spark(q.spark, 120, 34, chg >= 0),
      h('span', { class: 'bias ' + p.bias }, icon(ic), word)),
    h('div', { class: 'p-text' },
      h('h2', { text: p.head }),
      h('h3', { text: 'Why it is here' }), h('p', { text: p.why }),
      h('h3', { text: 'What I expect' }), h('p', { text: p.expect }),
      p.src?.length > 0 && h('p', { class: 'mute srcs' }, 'Sources: ', p.src.map((s, k) => [k ? ', ' : '', out(s.url, s.t)]))),
    h('div', { class: 'p-lv' },
      p.above && p.below && q && h('div', { class: 'gauge' }, gauge(sym, p, x2?.p || q.p)),
      p.when && h('p', null, h('span', { class: 'mute', text: 'When ' }), p.when),
      p.swing && h('p', { title: 'About two thirds of the time a move stays within this range' }, h('span', { class: 'mute', text: 'Normal move ' }), p.swing),
      h('p', null, h('span', { class: 'mute', text: 'Confidence ' }), p.conf[0].toUpperCase() + p.conf.slice(1))));
}

const price = (sym, q, x2) => {
  const chg = (q.p / q.pc - 1) * 100;
  return [h('div', { class: 'p-px' }, h('b', { text: money(sym, q.p) }), h('span', { class: chg >= 0 ? 'up' : 'down', text: fmtPct(chg) })),
    x2 && h('p', { class: 'p-ext' }, h('span', { class: 'mute', text: x2.name + ' ' }), money(sym, x2.p) + ' ', h('span', { class: x2.c >= 0 ? 'up' : 'down', text: fmtPct(x2.c, 1) }))];
};

/** New prices for the open list, in place, so nothing the reader is doing is disturbed. */
export function tickWeek(el, x) {
  for (const p of x.week?.picks || []) {
    const li = el.querySelector('#pick-' + p.s), sym = BY_ID.get(p.s), q = x.quotes[p.s], now = li?.querySelector('.p-now'), g = li?.querySelector('.gauge'), x2 = x.outside(p.s);
    if (!now || !q) continue;
    fill(now, price(sym, q, x2));
    if (g) fill(g, gauge(sym, p, x2?.p || q.p));
  }
}

/** Where the price sits between the level that confirms the idea and the one that breaks it. */
function gauge(sym, p, px) {
  const lo = Math.min(p.below, px), hi = Math.max(p.above, px), pad = (hi - lo) * 0.06, at = v => ((v - lo + pad) / (hi - lo + 2 * pad) * 100).toFixed(1) + '%';
  const words = p.bias === 'up' ? ['Wrong below', 'Confirmed above'] : p.bias === 'down' ? ['Confirmed below', 'Wrong above'] : ['Weak below', 'Strong above'];
  const pct = v => fmtPct((v / px - 1) * 100, 1);
  return [
    h('div', { class: 'track plain', role: 'img', 'aria-label': `Price ${fmtPrice(px, sym.dec)}, between ${fmtPrice(p.below, sym.dec)} and ${fmtPrice(p.above, sym.dec)}` }, h('i', { class: 'end', style: { left: at(p.below) } }), h('i', { class: 'end', style: { left: at(p.above) } }), h('i', { class: 'now', style: { left: at(px) } })),
    h('div', { class: 'ends' }, h('span', null, h('small', { class: 'mute', text: words[0] }), h('b', { text: money(sym, p.below) }), h('small', { class: 'mute', text: pct(p.below) })), h('span', null, h('small', { class: 'mute', text: words[1] }), h('b', { text: money(sym, p.above) }), h('small', { class: 'mute', text: pct(p.above) })))];
}
