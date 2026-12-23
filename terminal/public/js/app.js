// The shell: state, watchlist, toolbar, routing, live updates, AI jobs.

import { SYMBOLS, GROUPS, BY_ID } from './symbols.js';
import { TIMEFRAMES, TF_KEYS, LIVE, loadBase, loadBars, refreshBase, takeRows, cleanQuotes, onBars, tzOffset, tradeDay } from './data.js';
import { EMA_SET, cleanDraws, fmtPrice, fmtPct, fmtMove, fmtFull } from './chart.js';
import { Pane, TF_LABEL } from './panes.js';
import { Panel, TABS, stamp, company, busyLine } from './panel.js';
import { renderWeek, tickWeek } from './week.js';
import { renderMood, readMood, moodFacts, themeMood } from './mood.js';
import { ZONES, zone, extend } from './moodmath.js';
import { dailyStats, trend, weekLine, HORIZON } from './stats.js';
import { h, fill, icon, spark, $ } from './dom.js';
import { local, keep, load, save, connect, follow } from './store.js';
import * as AI from './ai.js';

// ---------------------------------------------------------------- state

const BASE = {
  view: 'chart', tab: 'brief', mob: 'chart', layout: 1, active: 0, tz: 'exchange', rail: false, shut: [],
  panes: [{ s: 'NQ', tf: 'D' }, { s: 'NVDA', tf: '1h' }, { s: 'ES', tf: '1h' }, { s: 'GC', tf: '1h' }],
  opts: { type: 'candles', log: false, ema: { 9: true, 20: true, 100: true, 200: true }, vol: true, vp: 'visible', vwap: false, rsi: false, levels: true, proj: false, magnet: true },
};
const MOB = [['chart', 'Chart'], ['brief', 'Briefing'], ['proj', 'Projections'], ['week', 'This week'], ['mood', 'Sentiment'], ['list', 'Symbols']];
const PAGES = { week: '#week', mood: '#sentiment' };                       // the views that take the place of the chart, and their address
/** The saved state of the page. What is unknown or damaged falls back to the default, so an old entry can never break the page. */
function mend(x) {
  const obj = v => (v && typeof v === 'object' ? v : {}), one = (v, all, d) => (all.includes(v) ? v : d), yes = (v, d) => (typeof v === 'boolean' ? v : d);
  x = obj(x); const o = obj(x.opts), D = BASE.opts;
  return {
    view: one(x.view, ['chart', ...Object.keys(PAGES)], BASE.view), tab: one(x.tab, TABS.map(t => t[0]), BASE.tab), mob: one(x.mob, MOB.map(m => m[0]), BASE.mob),
    layout: one(x.layout, [1, 2, 4], BASE.layout), active: one(x.active, [0, 1, 2, 3], BASE.active), tz: one(x.tz, ['exchange', 'local'], BASE.tz), rail: yes(x.rail, BASE.rail),
    shut: GROUPS.filter(g => Array.isArray(x.shut) && x.shut.includes(g)),
    panes: BASE.panes.map((d, i) => { const p = obj(obj(x.panes)[i]); return BY_ID.has(p.s) && TF_KEYS.includes(p.tf) ? { s: p.s, tf: p.tf } : { ...d }; }),
    opts: {
      ...Object.fromEntries(Object.entries(D).map(([k, d]) => [k, yes(o[k], d)])),
      type: one(o.type, ['candles', 'heikin', 'line'], D.type), vp: one(o.vp, ['visible', 'session', 'off'], D.vp), ema: Object.fromEntries(EMA_SET.map(n => [n, yes(obj(o.ema)[n], D.ema[n])])),
    },
  };
}
const S = mend(local('ui', {}));
const remember = () => keep('ui', S);

let quotes = {}, facts = {}, asOf = 0, cut = false, week, mood, moodText, moodAt = 0, panes = [];     // cut: the live feed does not answer, or has not yet ('slow')
const notes = new Map(), wires = new Map(), wiredAt = new Map(), jobs = new Map(), messages = new Map();
const narrow = matchMedia('(max-width: 859px)'), mid = matchMedia('(max-width: 1179px)');

/** How many charts this window has room for. */
const room = n => (narrow.matches ? 1 : mid.matches ? Math.min(n, 2) : n);
/** The chart in use. In a smaller window some charts are away, and then it is the last one still there. */
const at = () => Math.min(S.active, (panes.length || room(S.layout)) - 1);
const act = () => panes[at()], slot = () => S.panes[at()], cur = () => BY_ID.get(slot().s);
const local_tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const tzOf = sym => (S.tz === 'local' ? local_tz : sym.tz);

// ---------------------------------------------------------------- notes and quotes

async function getJson(url, ms) { const r = await fetch(url, ms ? { signal: AbortSignal.timeout(ms) } : undefined).catch(() => null); return r && r.ok ? r.json().catch(() => null) : null; }
const ms = x => (typeof x === 'number' ? x : Date.parse(x) || 0);
const newer = (a, b) => (a && (!b || ms(a.at) > ms(b.at)) ? a : b);

function note(s) {
  if (!notes.has(s)) {
    notes.set(s, undefined);
    getJson(`data/notes/${s}.json`).then(n => {
      for (const k of ['brief', 'proj']) if (n?.[k]) n[k].at = ms(n[k].at);
      notes.set(s, n);
      applySaved(s);
      noteChanged(s);
    });
  }
  return notes.get(s);
}
/** Something saved earlier, put through the same check as a fresh answer. A damaged entry counts as missing. */
const CHECK = { draw: cleanDraws, brief: AI.cleanBrief, proj: v => AI.cleanProj(v, v.px), week: v => AI.cleanWeek(v, SYMBOLS.map(s => s.s + ' ').join('\n')), mood: AI.cleanMood };
function sound(id, v) {
  const kind = id.split('.')[0];
  try { const r = CHECK[kind](v); return kind === 'draw' ? r : ms(v.at) > 0 && ms(v.at) < Date.now() + 864e5 ? { ...r, at: ms(v.at) } : undefined; } catch { return undefined; }
}
const stored = id => { const v = load(id); return v ? sound(id, v) : undefined; };
/** Of the text in the page, the one from the hourly update and the reader's own, the newest counts. */
function applySaved(s) {
  const n = notes.get(s) || {}, pick = k => newer(stored(`${k}.${s}`), newer(sent.get(s)?.[k], n[k])), brief = pick('brief'), proj = pick('proj');
  if (brief || proj) notes.set(s, { ...n, brief, proj });
}
function noteChanged(s) {
  for (const p of panes) if (p.sym?.s === s) p.chart.setProjection(projection(s));
  if (cur().s === s) drawPanel();
}
function projection(s) {
  const P = note(s)?.proj; if (!P) return null;
  const t0 = Math.floor(P.at / 864e5) * 86400;
  return { t0, p0: P.px, h: Object.entries(HORIZON).map(([k, H]) => ({ t: t0 + H.cal * 86400, label: H.label, bear: P[k].bear, base: P[k].base, bull: P[k].bull })) };
}
const px = s => quotes[s]?.p;
/** The price before the open or after the close, when there is one. */
function outside(s) {
  const q = quotes[s], sym = BY_ID.get(s); if (!q?.x) return null;
  const now = asOf / 1000, pre = (now + tzOffset(sym.tz, now)) % 86400 < sym.open;
  return { p: q.x, c: (q.x / q.p - 1) * 100, name: pre ? 'Pre-market' : 'After hours', short: pre ? 'Pre' : 'After' };
}
const pickOf = s => { const i = week?.picks.findIndex(p => p.s === s) ?? -1; return i < 0 ? null : { ...week.picks[i], n: i + 1 }; };

// ---------------------------------------------------------------- page skeleton

const el = {};
function build() {
  const tab = (k, label, fn) => h('button', { type: 'button', data: { k }, onclick: fn }, label);
  el.price = h('b', { class: 'px' }); el.chg = h('span', { class: 'chg' }); el.when = h('span', { class: 'mute when' }); el.ext = h('span', { class: 'ext' });
  el.symBtn = h('button', { class: 'sym', type: 'button', id: 'symbol', title: 'Change symbol (just start typing)', onclick: () => openSearch() }, el.symS = h('b'), el.symN = h('span'), icon('down'));
  el.views = h('nav', { class: 'seg views', 'aria-label': 'View' }, tab('chart', 'Chart', () => setView('chart')), tab('week', 'This week', () => setView('week')), el.moodTab = tab('mood', 'Sentiment', () => setView('mood')));
  el.listBtn = h('button', { class: 'sq list-btn', type: 'button', title: 'Symbols', 'aria-label': 'Symbols', onclick: () => document.body.classList.toggle('list-open') }, icon('list'));
  el.top = h('header', { class: 'top' }, el.listBtn, el.symBtn, h('div', { class: 'quote' }, el.price, el.chg, el.ext, el.when), el.layouts = h('div', { class: 'layouts', role: 'group', 'aria-label': 'Charts on screen' }, [[1, 'one', 'One chart'], [2, 'two', 'Two charts'], [4, 'four', 'Four charts']].map(([n, ic, t]) => h('button', { type: 'button', class: 'sq', data: { n }, title: t, 'aria-label': t, onclick: () => setLayout(n) }, icon(ic)))), el.views);

  el.tfs = h('div', { class: 'tfs', role: 'group', 'aria-label': 'Timeframe' }, TF_KEYS.map((k, i) => h('button', { type: 'button', data: { k }, title: `${TIMEFRAMES[k].name} (key ${i + 1})`, onclick: () => setTf(k) }, TF_LABEL[k])));
  const drop = (id, label, make) => h('button', { type: 'button', id, class: 'drop', 'aria-haspopup': 'dialog', onclick: e => openMenu(e.currentTarget, label, make) }, label, icon('down'));
  el.projBtn = h('button', { type: 'button', id: 'proj-btn', title: 'Bear, base and bull paths for 1, 6 and 12 months', onclick: toggleProj }, 'Projection');
  el.drawBtn = h('button', { type: 'button', id: 'draw-btn', title: 'Drawing tools', onclick: () => { S.rail = !S.rail; remember(); paintBar(); } }, icon('pencil'), 'Draw');
  el.bar = h('div', { class: 'bar' }, el.tfs, h('div', { class: 'tools' }, drop('ema-btn', 'Averages', emaMenu), drop('vp-btn', 'Profile', vpMenu), el.projBtn, el.drawBtn, drop('more-btn', 'More', moreMenu)));

  const TOOLS = [['line', 'Trend line'], ['ray', 'Ray'], ['hline', 'Horizontal line'], ['rect', 'Box'], ['fib', 'Fibonacci retracement'], ['vpr', 'Volume profile of a range'], ['pos', 'Trade plan: entry, target, stop'], ['measure', 'Measure (or hold Shift and drag)']];
  const act1 = (ic, t, fn, id) => h('button', { type: 'button', class: 'sq', id, title: t, 'aria-label': t, onclick: fn }, icon(ic));
  el.rail = h('div', { class: 'rail', role: 'toolbar', 'aria-label': 'Drawing tools' }, act1('cursor', 'Select and move', () => pickTool(null), 'tool-none'), TOOLS.map(([k, t]) => act1(k, t, () => pickTool(k), 'tool-' + k)), h('hr'),
    el.magnet = act1('magnet', 'Snap to open, high, low, close', () => setOpt({ magnet: !S.opts.magnet }), 'magnet'), act1('undo', 'Undo (Ctrl Z)', () => act().chart.undo()), act1('redo', 'Redo (Ctrl Shift Z)', () => act().chart.redo()), act1('trash', 'Delete all drawings on this symbol', () => act().chart.clearDrawings()));
  el.sel = h('div', { class: 'sel', role: 'toolbar', 'aria-label': 'Selected drawing', hidden: true }, ['draw', 'e20', 'up', 'down', 'ink'].map(c => h('button', { type: 'button', class: 'sw', title: 'Colour', 'aria-label': 'Colour ' + c, style: { '--c': `var(--${c})` }, onclick: () => act().chart.recolor(c) })), h('button', { type: 'button', class: 'sq', title: 'Delete (Del)', 'aria-label': 'Delete drawing', onclick: () => act().chart.removeSelected() }, icon('trash')));
  el.charts = h('div', { class: 'charts' });
  el.stage = h('main', { class: 'center' }, el.bar, h('div', { class: 'work' }, el.rail, el.charts, el.sel));

  el.list = h('nav', { class: 'list', 'aria-label': 'Symbols' });
  el.scrim = h('div', { class: 'scrim', onclick: () => document.body.classList.remove('list-open') });
  el.side = h('aside', { class: 'side', 'aria-label': 'Briefing and projections' });
  el.week = h('main', { class: 'page weekview', tabindex: '-1' });
  el.mood = h('main', { class: 'page moodview', tabindex: '-1' });
  el.mob = h('nav', { class: 'mob', 'aria-label': 'Sections' }, MOB.map(([k, l]) => tab(k, k === 'week' ? [h('span', { class: 'lg', text: 'This ' }), 'week'] : l, () => setMob(k))));
  fill(document.body, el.top, h('div', { class: 'app' }, el.list, el.stage, el.side, el.week, el.mood, el.scrim), el.mob);
  buildList();
  buildSearch();
}

// ---------------------------------------------------------------- watchlist

const rows = new Map(), folds = new Map();
function buildList() {
  fill(el.list, GROUPS.map(g => h('section', null, h('h2', null, foldBtn(g)), SYMBOLS.filter(s => s.group === g).map(s => {
    const r = { p: h('b'), c: h('span'), k: h('span', { class: 'k' }) };
    r.el = h('button', { type: 'button', class: 'row', data: { s: s.s }, onclick: () => openSymbol(s.s), onpointerenter: () => prefetch(s) }, h('span', { class: 'id' }, h('b', { text: s.s }), h('span', { text: s.short || s.name })), r.k, h('span', { class: 'v' }, r.p, r.c));
    rows.set(s.s, r);
    return r.el;
  }))), el.fresh = h('p', { class: 'mute fresh' }));
  for (const g of S.shut) fold(g, true);
}
function foldBtn(g) {
  const b = h('button', { type: 'button', 'aria-expanded': 'true', onclick: () => fold(g, b.getAttribute('aria-expanded') === 'true') }, icon('down'), g);
  folds.set(g, b);
  return b;
}
/** Close or open one group of the list. */
function fold(g, shut) {
  const b = folds.get(g); if (!b) return;
  b.setAttribute('aria-expanded', !shut); b.closest('section').classList.toggle('shut', shut);
  S.shut = [...S.shut.filter(x => x !== g), ...(shut ? [g] : [])]; remember();
}
function prefetch(sym) { if (!LIVE) loadBars(sym, act()?.tf || 'D').catch(() => {}); note(sym.s); }
function paintList() {
  for (const [s, r] of rows) {
    const q = quotes[s], sym = BY_ID.get(s);
    if (q) {
      const c = q.p - q.pc, t = fmtPrice(q.p, sym.dec) + (sym.unit || ''), m = fmtMove(sym, q.p, q.pc);
      if (r.p.textContent !== t || r.c.textContent !== m) { r.p.textContent = t; r.c.textContent = m; r.c.className = c >= 0 ? 'up' : 'down'; }        // on a new day the move changes, even at the same price
      const x = outside(s), key = x ? x.p : q.spark;
      if (r.sp !== key) { r.sp = key; fill(r.k, x ? [h('small', { class: 'mute', text: x.short }), h('span', { class: x.c >= 0 ? 'up' : 'down', text: fmtPct(x.c) })] : spark(q.spark, 46, 22, c >= 0)); r.k.classList.toggle('ext', !!x); }
    } else r.p.textContent = '–';
    const on = s === cur().s;
    r.el.classList.toggle('on', on); r.el.setAttribute('aria-current', on);
  }
  el.fresh.textContent = !asOf ? '' : !LIVE ? `Prices as of ${stamp(asOf)}.${hourly() ? ' New ones come every hour.' : linked ? '' : ' They do not move while the page is open.'}` : cut ? `${cut === 'slow' ? 'Waiting for live prices.' : 'The price feed does not answer.'} Prices as of ${stamp(asOf)}.` : `Live. Updated ${new Date(asOf).toLocaleTimeString('en-GB')}.`;
}

function paintTop() {
  const sym = cur(), q = quotes[sym.s];
  el.symS.textContent = sym.s; el.symN.textContent = sym.name;
  if (q) {
    const d = q.p - q.pc;
    el.price.textContent = money2(sym, q.p);
    el.chg.textContent = `${d > 0 ? '+' : ''}${fmtPrice(d, sym.dec)} (${fmtMove(sym, q.p, q.pc)})`;
    el.chg.className = 'chg ' + (d >= 0 ? 'up' : 'down');
    // Yahoo passes futures on about ten minutes late, and a closed market has an old last price.
    el.when.textContent = LIVE && !cut && asOf - q.t * 1000 < 180000 ? 'Live' : 'at ' + stamp(q.t * 1000);
  } else { el.price.textContent = '–'; el.chg.textContent = ''; el.when.textContent = ''; }
  const x = outside(sym.s);
  fill(el.ext, x && [h('span', { class: 'mute', text: x.name + ' ' }), h('b', { text: fmtPrice(x.p, sym.dec) }), ' ', h('span', { class: x.c >= 0 ? 'up' : 'down', text: fmtPct(x.c) })]);
  document.title = q && LIVE ? `${sym.s} ${fmtPrice(q.p, sym.dec)}` : 'Trading terminal';
}
const money2 = (sym, p) => fmtFull(sym, p);

// ---------------------------------------------------------------- toolbar

function paintBar() {
  const p = slot();
  for (const b of el.tfs.children) { const on = b.dataset.k === p.tf; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  for (const b of el.layouts.children) { const on = +b.dataset.n === panes.length; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  for (const b of el.views.children) b.setAttribute('aria-current', b.dataset.k === S.view);
  for (const b of el.mob.children) b.setAttribute('aria-current', b.dataset.k === S.mob);
  el.projBtn.classList.toggle('on', S.opts.proj); el.projBtn.setAttribute('aria-pressed', S.opts.proj);
  el.drawBtn.classList.toggle('on', S.rail); el.drawBtn.setAttribute('aria-pressed', S.rail);
  el.magnet.classList.toggle('on', S.opts.magnet); el.magnet.setAttribute('aria-pressed', S.opts.magnet);
  document.body.classList.toggle('rail-open', S.rail);
  document.body.dataset.view = S.view; document.body.dataset.mob = S.mob;
}
function pickTool(k) {
  for (const p of panes) p.chart.setTool(k);
  for (const b of el.rail.querySelectorAll('[id^=tool-]')) b.classList.toggle('on', b.id === 'tool-' + (k || 'none'));
}
function setOpt(o) { Object.assign(S.opts, o); for (const p of panes) p.chart.setOptions(S.opts); for (const p of panes) p.paintLegend(); remember(); paintBar(); }

let menuEl = null;
function openMenu(btn, label, make) {
  menuEl?.remove();
  const m = menuEl = h('div', { class: 'menu', popover: 'auto', role: 'dialog', 'aria-label': label }, make());
  document.body.append(m);
  m.addEventListener('toggle', e => { if (e.newState === 'closed') { m.remove(); btn.setAttribute('aria-expanded', 'false'); btn.focus({ preventScroll: true }); } });
  m.showPopover();
  btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect(), w = m.offsetWidth;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  m.style.top = r.bottom + 6 + 'px';
  m.style.maxHeight = innerHeight - r.bottom - 16 + 'px';
}
const check = (id, label, on, fn, cls) => h('label', { class: 'opt', for: id }, h('input', { type: 'checkbox', id, checked: on, onchange: e => fn(e.target.checked) }), cls && h('i', { class: 'line ' + cls }), h('span', { text: label }));
const radio = (name, items, val, fn) => items.map(([v, label, note]) => h('label', { class: 'opt', for: `${name}-${v}` }, h('input', { type: 'radio', name, id: `${name}-${v}`, value: v, checked: v === val, onchange: () => fn(v) }), h('span', null, label, note && h('small', { class: 'mute', text: note }))));
const emaMenu = () => EMA_SET.map(n => check('ema-' + n, `EMA ${n}`, S.opts.ema[n], v => setOpt({ ema: { ...S.opts.ema, [n]: v } }), 'e' + n));
const vpMenu = () => [radio('vp', [['visible', 'What is on screen', 'Recalculated as you pan and zoom'], ['session', 'Each trading day', 'On 5m to 1h charts'], ['off', 'Off']], S.opts.vp, v => setOpt({ vp: v })),
  h('p', { class: 'mute menu-note', text: 'POC is the price with the most volume. 70% of the volume lies between VAL and VAH.' })];
const moreMenu = () => [
  h('h3', { text: 'Bars' }), radio('type', [['candles', 'Candles'], ['heikin', 'Heikin Ashi'], ['line', 'Line']], S.opts.type, v => setOpt({ type: v })),
  h('h3', { text: 'Show' }), check('o-vol', 'Volume', S.opts.vol, v => setOpt({ vol: v })), check('o-lev', 'Key levels', S.opts.levels, v => setOpt({ levels: v })), check('o-vwap', 'VWAP (intraday)', S.opts.vwap, v => setOpt({ vwap: v }), 'vwap'), check('o-rsi', 'RSI 14', S.opts.rsi, v => setOpt({ rsi: v })), check('o-log', 'Log scale', S.opts.log, v => setOpt({ log: v })),
  h('h3', { text: 'Clock' }), radio('tz', [['exchange', 'Exchange time'], ['local', 'My time']], S.tz, v => { S.tz = v; remember(); for (const p of panes) if (p.sym) p.chart.setTimezone(tzOf(p.sym)); }),
  h('h3', { text: 'Keys' }), h('dl', { class: 'keys' }, [['Letters', 'find a symbol'], ['1 to 9', 'timeframe'], ['Up, down', 'next symbol'], ['Left, right', 'read bars'], ['Plus, minus', 'zoom'], ['Home', 'reset view'], ['Shift drag', 'measure']].map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
];

// ---------------------------------------------------------------- panes

const hooks = {
  activate: p => { const i = panes.indexOf(p); if (i !== S.active) { S.active = i; remember(); paintActive(); } },
  search: p => { hooks.activate(p); openSearch(); },
  toggleEma: n => setOpt({ ema: { ...S.opts.ema, [n]: !S.opts.ema[n] } }),
  hover: (p, t) => { for (const q of panes) if (q !== p && q.chart.ghost !== t) { q.chart.ghost = t; q.chart.touch(2); } },
  draw: (s, d) => { save('draw.' + s, d); for (const q of panes) if (q.sym?.s === s && q.chart.draws !== d) q.chart.setDrawings(d); },
  drawings: s => stored('draw.' + s) || [],
  projection,
  levels: s => { const p = pickOf(s); return p?.above && p.below ? [{ p: p.above, label: 'This week, above' }, { p: p.below, label: 'This week, below' }] : []; },
  tz: tzOf,
  now: () => (LIVE ? Date.now() : asOf) / 1000,
  timeframe: k => setTf(k),
  select: (p, d) => { el.sel.hidden = !d; },
  toolDone: () => pickTool(null),
  shown: p => { if (p === act()) drawPanel(); if (LIVE) refreshBase(p.sym, TIMEFRAMES[p.tf].base); },
};

function setLayout(n, quiet) {
  n = room(n);
  while (panes.length > n) panes.pop().destroy();
  while (panes.length < n) {
    const p = new Pane(hooks, S.opts), i = panes.length;
    panes.push(p); el.charts.append(p.el);
    p.show(BY_ID.get(S.panes[i].s), S.panes[i].tf);
  }
  el.charts.dataset.n = n;
  if (!quiet) { S.layout = n; if (S.active >= n) S.active = 0; remember(); }
  paintActive();
}
function paintActive() {
  panes.forEach((p, i) => p.el.classList.toggle('active', panes.length > 1 && i === at()));
  paintBar(); paintTop(); paintList(); drawPanel(); route(); reveal();
}
/** Bring the open symbol into view in the list. */
const reveal = (block = 'nearest') => rows.get(cur().s)?.el.scrollIntoView({ block });

function openSymbol(s) {
  const sym = BY_ID.get(s); if (!sym) return;
  const P = slot();
  P.s = s; remember();
  document.body.classList.remove('list-open');
  if (S.view !== 'chart') { S.view = 'chart'; S.mob = 'chart'; }
  if (S.mob === 'list') S.mob = 'chart';
  el.sel.hidden = true;
  act().show(sym, P.tf);
  paintActive();
  fold(sym.group, false);
  reveal();
}
function setTf(k) {
  const P = slot(); P.tf = k; remember();
  if (S.opts.proj && !['D', 'W', 'M'].includes(k)) setOpt({ proj: false });
  act().show(BY_ID.get(P.s), k);
  paintBar();
}
function toggleProj() {
  const on = !S.opts.proj;
  setOpt({ proj: on });
  if (on && !['D', 'W', 'M'].includes(slot().tf)) { slot().tf = 'D'; remember(); act().show(cur(), 'D'); paintBar(); }
  for (const p of panes) p.chart.home();
  if (on && narrow.matches) setMob('chart');
  drawPanel();
}

// ---------------------------------------------------------------- views and routing

function setView(v) { S.view = v; S.mob = v in PAGES ? v : 'chart'; remember(); paintBar(); route(); drawPage(); }
/** Draw the page that stands in for the chart, if one is open. */
function drawPage() { if (S.view === 'week') drawWeek(); else if (S.view === 'mood') { drawMood(); loadMood(); } }
function setMob(k) {
  document.body.classList.remove('list-open');
  if (k in PAGES) return setView(k);
  S.view = 'chart'; S.mob = k; remember();
  if (k === 'brief' || k === 'proj') S.tab = k;
  paintBar(); drawPanel(); route();
  if (k === 'list') reveal('center');
}
let routed = '';
function route() {
  const want = PAGES[S.view] || '#' + cur().s;
  if (want === location.hash) return;
  routed = want;
  try { history.replaceState(null, '', want); } catch { /* not allowed in this frame */ }
}
function fromHash() {
  const k = decodeURIComponent(location.hash.slice(1));
  if (k === routed.slice(1) && routed) return false;
  const page = Object.keys(PAGES).find(p => PAGES[p] === '#' + k.toLowerCase());
  if (page) { S.view = S.mob = page; return true; }
  if (BY_ID.has(k.toUpperCase())) { S.view = 'chart'; S.mob = 'chart'; slot().s = k.toUpperCase(); return true; }
  return false;
}

// ---------------------------------------------------------------- panel and week

let panel;
const jobKey = kind => `${cur().s}|${kind}`;
function makePanel() {
  panel = new Panel(el.side, {
    tab: k => { S.tab = k; if (narrow.matches && (k === 'brief' || k === 'proj')) S.mob = k; remember(); paintBar(); drawPanel(); },
    ai: () => AI.canSearch(), asks: () => AI.canAsk(),
    job: kind => jobs.get(jobKey(kind)),
    message: kind => messageOf(jobKey(kind)),
    refresh: refreshNote, ask: askClaude,
    projOn: () => S.opts.proj, toggleProj,
    openWeek: () => setView('week'),
  });
}
/** The reader has text selected in the panel or on the page: do not redraw it now. */
const reading = (where = el.side) => { const s = document.getSelection(); return !!s && !s.isCollapsed && where.contains(s.anchorNode); };
/** Live headlines, asked for again after five minutes. */
function wire(sym) {
  if (!LIVE || Date.now() - (wiredAt.get(sym.s) || 0) < 3e5) return;
  wiredAt.set(sym.s, Date.now());
  getJson('api/news?s=' + sym.s).then(r => {
    if (!r?.news?.length || wires.get(sym.s)?.[0]?.url === r.news[0].url) return;
    wires.set(sym.s, r.news);
    if (cur() === sym && S.tab === 'brief' && !reading()) drawPanel();
  });
}
let panelSeq = 0;
async function drawPanel() {
  const seq = ++panelSeq, sym = cur(), p = act();
  const d = { sym, note: note(sym.s), px: px(sym.s), facts: facts[sym.s], daily: null, live: wires.get(sym.s), pick: pickOf(sym.s) };
  wire(sym);
  if (S.tab === 'stats') {
    [d.daily, d.five] = await Promise.all([loadBase(sym, '1d').catch(() => null), loadBase(sym, '5m').catch(() => null)]);
    d.tf = p?.tf; d.bars = p?.sym === sym ? p.chart.bars : null;
    if (seq !== panelSeq) return;
    d.px = d.px || d.daily?.c[d.daily.n - 1];
  }
  if (!d.px) { const b = await loadBase(sym, '1d').catch(() => null); if (seq !== panelSeq) return; d.px = b ? b.c[b.n - 1] : note(sym.s)?.proj?.px; }
  panel.render(d, S.tab);
}

function drawWeek() {
  renderWeek(el.week, {
    week, quotes, outside, ai: AI.canSearch(), job: jobs.get('week'), message: messageOf('week'),
    open: openSymbol, refresh: refreshWeek,
  });
}
function setWeek(w) {
  if (!w) return;
  w.at = ms(w.at);
  if (!week || w.at > week.at) { week = w; if (S.view === 'week' && !reading(el.week)) drawWeek(); }
}

// ---------------------------------------------------------------- sentiment

function drawMood() {
  renderMood(el.mood, { data: mood, text: moodText, ai: AI.canSearch(), job: jobs.get('mood'), message: messageOf('mood'), open: openSymbol, refresh: refreshMood });
}
/** The stored numbers at once, and in live mode fresh ones every few minutes. They are worked out from 500 companies, which takes some seconds. */
let moodBusy = false, moodTail = null;             // moodTail: the last weeks of the numbers, from the hourly update
function takeMood(d) {
  try { const m = readMood(moodTail?.at > d.at ? extend(d, moodTail) : d); if (!(m.v >= 0) || mood?.at > m.at) return; mood = m; } catch { return; }
  paintMoodTab(); if (S.view === 'mood' && !reading(el.mood)) drawMood();
}
async function loadMood() {
  if (moodBusy || (moodAt && !LIVE) || Date.now() - moodAt < (S.view === 'mood' ? 3e5 : 9e5)) return;
  if (S.view !== 'mood' && !el.moodTab.offsetParent) return;            // on a phone nobody sees the number in the tab
  moodBusy = true;
  if (!mood) { const d = await getJson('data/mood.json'); if (d) takeMood(d); else if (!LIVE) { mood = null; if (S.view === 'mood') drawMood(); } }
  if (LIVE) { const d = await getJson('api/mood', 90000); if (d) takeMood(d); else if (!mood) { mood = null; if (S.view === 'mood') drawMood(); } }
  moodAt = Date.now(); moodBusy = false;
}
function paintMoodTab() {
  fill(el.moodTab, 'Sentiment', h('span', { class: 'm-tab', text: Math.round(mood.v) })); el.moodTab.title = `Score ${Math.round(mood.v)} of 100: ${ZONES[zone(mood.v)][1].toLowerCase()}`;
}
function setMoodText(t) {
  if (!t) return;
  t.at = ms(t.at);
  if (!moodText || t.at > moodText.at) { moodText = t; if (S.view === 'mood' && !reading(el.mood)) drawMood(); }
}

// ---------------------------------------------------------------- the hourly update of the online page

let saved = 0, linked = false;                     // when the prices in the page were saved; whether updates can reach this reader
const sent = new Map();                            // texts from the update, by symbol
/** New prices really do arrive: the last ones are not older than two missed updates. */
const hourly = () => linked && Date.now() - asOf < 2.5 * 36e5;
/** One document of the update. Prices and bars continue what one version of the page has stored. If that version is newer than this one, they wait: the page loads it by itself in a moment. */
function takeUpdate(kind, id, d) {
  const at = ms(d?.at); if (!(at > 0 && at < Date.now() + 864e5)) return;
  if (kind === 'texts') {
    if (id === 'week') setWeek(sound(id, { ...d.v, at }));
    else if (id === 'mood') setMoodText(sound(id, { ...d.v, at }));
    else if (BY_ID.has(id)) {
      sent.set(id, { brief: sound('brief', d.v?.brief || {}), proj: sound('proj', d.v?.proj || {}) });
      if (notes.get(id) !== undefined) { applySaved(id); for (const p of panes) if (p.sym?.s === id) p.chart.setProjection(projection(id)); }
    }
  } else if (id === 'news') {
    if (at >= newsAt) { newsAt = at; for (const [s, list] of Object.entries(d.n || {})) if (BY_ID.has(s)) wires.set(s, AI.cleanWire(list)); }
  } else if (!(d.base <= saved) || at <= saved) return;
  else if (id === 'quotes') { const q = cleanQuotes(d.q); if (at > asOf && Object.keys(q).length) takeQuotes({ at, q }); }
  else if (id === 'score') { if (!(moodTail?.at >= at)) { moodTail = { ...d.m, at }; if (mood) takeMood(mood); } }
  else takeRows(at, d.b);
  clearTimeout(settle); settle = setTimeout(settled, 80);
}
let settle = 0, newsAt = 0;
/** The documents of an update arrive together, so what stands beside the charts is drawn once, and not while the reader marks text in it. */
function settled() {
  if (S.view === 'week') tickWeek(el.week, { week, quotes, outside });
  if (reading()) settle = setTimeout(settled, 5000); else drawPanel();
}

// ---------------------------------------------------------------- Claude

async function factText(sym) {
  const b = await loadBase(sym, '1d'), s = dailyStats(b, px(sym.s)), f = x => fmtPrice(x, sym.dec), r = k => { const [a, z] = s.range(HORIZON[k].days); return `${f(a)} to ${f(z)}`; };
  const x = outside(sym.s), co = company(sym, facts[sym.s], s.last);
  return `Last price: ${money2(sym, s.last)} (${nyStamp()})${x ? `. ${x.name}: ${f(x.p)} (${fmtPct(x.c)})` : ''}
Performance: ${Object.entries(s.ret).filter(([, v]) => v === v).map(([k, v]) => `${k} ${fmtMove(sym, s.last, s.last / (1 + v / 100), 1)}`).join(', ')}
52-week range: ${f(s.lo)} to ${f(s.hi)}
Daily averages: ${[9, 20, 100, 200].map(k => `EMA${k} ${f(s.ema[k])}`).join(', ')}. ${trend(s)}
Realised volatility: ${(s.vol * 100).toFixed(0)}% a year. One-standard-deviation range: ${r('m1')} in one month, ${r('m6')} in six months, ${r('y1')} in a year.${co.length ? `\nFrom the filings: ${co.map(c => `${c[0]} ${c[1]}${c[2] ? ` (${c[2]})` : ''}`).join(', ')}.` : ''}`;
}
/** When the prices were saved, in New York time, for Claude. */
const nyStamp = () => new Date(asOf || Date.now()).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' }) + ' New York time';
/** A good result is said for two minutes, a problem until the next try. */
const messageOf = key => { const m = messages.get(key); return m && !(m.ok && Date.now() - m.at > 120000) ? m : null; };
const UPDATED = key => 'Updated with today’s news.' + (LIVE ? '' : ` The ${key === 'mood' ? 'numbers' : 'prices'} on this page are ${hourly() ? '' : 'still '}from ${stamp(asOf)}${hourly() ? '. New ones come every hour.' : ': they change only when the page itself gets a new version.'}`);

/** One update by Claude. `work(signal, say)` resolves to a problem to report, or to nothing when all went well. */
async function run(key, first, work, paint) {
  if (jobs.has(key)) return;
  const ctl = new AbortController(), J = { key, t0: Date.now(), note: first, stop: () => ctl.abort() };
  jobs.set(key, J); messages.delete(key); paint();
  let m, ok = false;
  try { m = await work(ctl.signal, t => { J.note = t; showJobs(); }); ok = !m; } catch (e) { m = AI.explain(e); }
  if (ok || m) messages.set(key, { text: m || UPDATED(key), ok, at: Date.now() });
  jobs.delete(key); paint();
}
/** What Claude is doing and for how long, written into the lines on screen. Nothing else is drawn again, so nobody is disturbed. */
function showJobs() {
  for (const p of document.querySelectorAll('.busy')) { const J = jobs.get(p.dataset.job); if (J) busyLine(J, p); }
}
setInterval(() => { for (const J of jobs.values()) J.ask = !AI.met() && Date.now() - J.t0 > 6000; if (jobs.size) showJobs(); }, 1000);

function refreshNote(kind) {
  const sym = cur();
  return run(`${sym.s}|${kind}`, 'Claude is searching the web. This takes a minute or two, and you can keep using the chart.', async (signal, say) => {
    const f = await factText(sym), last = px(sym.s) || (await loadBase(sym, '1d')).c.at(-1);
    const { r, whole } = await (kind === 'brief' ? AI.brief(sym, f, note(sym.s)?.brief, { signal, say }) : AI.projections(sym, f, last, { signal, say }));
    r.at = Date.now();
    save(`${kind}.${sym.s}`, r);
    applySaved(sym.s); noteChanged(sym.s);
    return whole ? '' : 'Claude’s answer broke off before the end, so this is shorter than usual. Press the button again for a full one.';
  }, () => { if (cur() === sym) drawPanel(); });
}
function refreshWeek() {
  return run('week', 'Claude is starting.', async (signal, say) => {
    const lines = await Promise.all(SYMBOLS.filter(s => s.type === 'stock').map(async sym => {
      if (quotes[sym.s]?.line) return quotes[sym.s].line;                  // worked out when the prices were saved
      const b = await loadBase(sym, '1d').catch(() => null);
      return b && weekLine(sym, b, px(sym.s));
    }));
    // A list that broke off half-way is kept for some hours, and the next click goes on from there.
    const d = local('draft'), old = d && Date.now() - d.at < 6 * 36e5 ? d.v : null;
    const { r, left, cut } = await AI.week([`Prices saved ${nyStamp()}.`, ...lines.filter(Boolean)].join('\n'), old, { signal, say, keep: v => keep('draft', { at: Date.now(), v }) });
    if (!left) keep('draft', null);
    if (r) { r.at = Date.now(); save('week', r); setWeek(r); }
    return !left ? '' : `${AI.explain(cut, '') || 'Claude left some stocks out.'} ${r ? `The new list is here, but ${left} of the 20 stocks are missing.` : 'The old list stays for now.'} What Claude has written is kept: press “Update with Claude” to finish the list.`;
  }, () => { if (S.view === 'week') drawWeek(); });
}
function refreshMood() {
  return run('mood', 'Claude is searching the web. This takes a minute or two, and you can go back to the charts in the meantime.', async (signal, say) => {
    const { r, whole } = await AI.mood(mood ? moodFacts(mood) : 'The numbers of this page are not available.', moodText, { signal, say });
    r.at = Date.now(); save('mood', r); setMoodText(r);
    return whole ? '' : 'Claude’s answer broke off before the end, so this is shorter than usual. Press the button again for a full one.';
  }, () => { if (S.view === 'mood') drawMood(); });
}
async function askClaude(q) {
  const sym = cur(), ctl = new AbortController(), a = { q, text: '', stop: () => ctl.abort() };
  let begun = false;
  const show = t => { a.text = t; if (panel.answerEl?.isConnected && cur() === sym) panel.answerEl.textContent = t; };
  panel.asked.set(sym.s, a); drawPanel();
  try {
    const f = await factText(sym), n = note(sym.s);
    const r = await AI.ask(sym, f, { briefing: n?.brief && { bottom: n.brief.bottom, points: n.brief.points, news: n.brief.news.map(x => [x.d, x.h, x.why]), next: n.brief.next }, projections: n?.proj, thisWeek: pickOf(sym.s) }, q, { signal: ctl.signal, say: show, onText: t => { begun = true; show(t); } });
    a.text = r.text; a.sources = r.sources;
  } catch (e) { a.text = [begun && a.text, AI.explain(e, '')].filter(Boolean).join('\n\n') || 'Stopped.'; }
  a.stop = null;
  if (cur() === sym) drawPanel();
}

// ---------------------------------------------------------------- search

let dlg, find, hits;
function buildSearch() {
  find = h('input', { type: 'text', id: 'find', name: 'find', placeholder: 'Symbol or company', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Symbol or company', oninput: () => paintHits() });
  hits = h('div', { class: 'hits' });
  dlg = h('dialog', { class: 'search', 'aria-label': 'Find a symbol', onclick: e => { if (e.target === dlg) dlg.close(); } }, h('form', { method: 'dialog', onsubmit: e => { e.preventDefault(); hits.querySelector('button.on, button')?.click(); } }, icon('search'), find, h('button', { type: 'button', class: 'sq', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close'))), hits);
  find.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...hits.children], i = all.findIndex(b => b.classList.contains('on')), j = Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    all[i]?.classList.remove('on'); all[j]?.classList.add('on'); all[j]?.scrollIntoView({ block: 'nearest' });
  });
  document.body.append(dlg);
}
function openSearch(first = '') { find.value = first; paintHits(); if (!dlg.open) dlg.showModal(); find.focus(); }
function paintHits() {
  const q = find.value.trim().toLowerCase(), words = q.split(/\s+/), flat = words.join('');      // "sbi top" finds SBITOP, "blue chip slovenia" too
  const score = s => { const id = s.s.toLowerCase(), nm = s.name.toLowerCase(), all = `${nm} ${s.also || ''}`.split(' '); return !q ? 1 : id === flat ? 5 : id.startsWith(flat) ? 4 : nm.startsWith(q) ? 3 : words.every(w => all.some(x => x.startsWith(w))) ? 2 : nm.includes(q) || id.includes(flat) || s.group.toLowerCase().split(' ').includes(q) ? 1 : 0; };
  const found = SYMBOLS.map(s => [score(s), s]).filter(x => x[0]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  fill(hits, found.length ? found.map((s, i) => { const qq = quotes[s.s]; return h('button', { type: 'button', class: i ? '' : 'on', onclick: () => { dlg.close(); openSymbol(s.s); } }, h('b', { text: s.s }), h('span', { text: s.name }), qq && h('span', { class: 'r' }, fmtPrice(qq.p, s.dec) + (s.unit || '') + ' ', h('span', { class: qq.p >= qq.pc ? 'up' : 'down', text: fmtMove(s, qq.p, qq.pc) }))); }) : h('p', { class: 'mute pad', text: `No symbol here matches “${find.value.trim()}”.` }));
}

function keys(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || dlg.open || document.querySelector('.menu')) return;
  if (S.view === 'chart' && /^[1-9]$/.test(e.key)) { setTf(TF_KEYS[+e.key - 1]); return; }
  if (e.key === '/' || /^[a-z]$/i.test(e.key)) { e.preventDefault(); openSearch(e.key === '/' ? '' : e.key.toUpperCase()); return; }
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && S.view === 'chart' && !e.target.closest('.side, .menu')) {
    e.preventDefault();
    const list = SYMBOLS.filter(s => s === cur() || !S.shut.includes(s.group)), i = list.indexOf(cur()) + (e.key === 'ArrowDown' ? 1 : -1);
    if (list[i]) openSymbol(list[i].s);
  }
}

// ---------------------------------------------------------------- start

const STORED = 'data/manifest.json'; let topped = false;
async function loadQuotes() {
  const r = await getJson(LIVE ? 'api/quotes' : STORED, LIVE ? 15000 : 0);
  cut = LIVE && !r;
  if (r) takeQuotes(r); else if (cut && !asOf) await oldQuotes(); else { paintList(); paintTop(); }
  if (r && LIVE && !topped && SYMBOLS.some(s => !quotes[s.s])) {          // one source is still silent: its symbols get their stored prices
    topped = true;
    const old = await getJson(STORED); if (old) { quotes = { ...old.q, ...quotes }; paintList(); paintTop(); }
  }
}
/** The live feed is silent from the start: show the stored prices. */
async function oldQuotes(slow) { const r = await getJson(STORED); if (!asOf) { cut = slow || true; if (r) takeQuotes(r); } }
function takeQuotes(r) {
  for (const [s, q] of Object.entries(r.q)) if (quotes[s]?.t > q.t) { q.p = quotes[s].p; q.t = quotes[s].t; }
  quotes = { ...quotes, ...r.q }; asOf = ms(r.at); paintList(); paintTop();        // a symbol missing from this answer keeps its last price
}
/** Quotes and bars are separate requests, and the bars are asked for last. Their price wins, so header, list and chart agree. */
async function freshen(s, base) {
  const sym = BY_ID.get(s), b = await loadBase(sym, base).catch(() => null), q = quotes[s], i = b ? b.n - 1 : -1;
  if (i < 0 || !q || b.c[i] === q.p) return;
  if (sym.type === 'stock' && (q.t + tzOffset(sym.tz, q.t)) % 86400 >= sym.close && b.t[i] < q.t) return;     // the official close stands
  if (base === '1d' ? b.t[i] / 86400 !== tradeDay(sym, q.t) : b.t[i] + TIMEFRAMES[base].sec <= q.t) return;   // an older bar
  q.p = b.c[i]; if (base !== '1d') q.t = Math.max(q.t, b.t[i]);
  paintList(); if (cur().s === s) paintTop();
}
let minute = 0, asking = false;
async function poll() {
  if (document.hidden || asking) return;                                // one question at a time, also when the source is slow
  asking = true;
  try { await loadQuotes(); } finally { asking = false; }
  if (S.view === 'week') tickWeek(el.week, { week, quotes, outside });
  else if (S.view === 'mood') { /* its numbers come every few minutes: loadMood */ }
  else if (S.tab === 'brief') wire(cur());
  else if (!reading()) drawPanel();
  loadMood(); pull();
}
function pull() {
  // The bars on screen every time. Once a minute also the finer ones behind the volume profile and the daily ones behind the levels.
  const all = Date.now() - minute > 60000, seen = new Set(); if (all) minute = Date.now();
  for (const p of panes) if (p.sym) for (const base of new Set([TIMEFRAMES[p.tf].base, ...(all ? ['5m', '1h', '1d'] : [])])) {
    const k = p.sym.s + base; if (!seen.has(k)) { seen.add(k); refreshBase(p.sym, base); }
  }
}

function start(kept) {
  build(); makePanel();
  fromHash();
  setLayout(S.layout, true);
  paintBar(); reveal('center');
  const levels = () => { for (const p of panes) if (p.sym) p.enrich(p.sym, p.tf, p.token); };
  loadQuotes().then(() => {
    drawPanel(); levels(); if (S.view === 'week') drawWeek();
    if (LIVE) pull(); else follow(saved = asOf, takeUpdate, () => { linked = true; paintList(); });
  });
  setTimeout(loadMood, S.view === 'mood' ? 0 : 1500);                   // the chart goes first
  getJson('data/facts.json').then(f => { if (f) { facts = f; if (S.tab === 'stats') drawPanel(); } });
  drawPage();
  setWeek(stored('week')); setMoodText(stored('mood'));
  getJson('data/notes/mood.json').then(setMoodText);
  getJson('data/notes/week.json').then(w => { if (w) setWeek(w); else if (!week) week = null; if (S.view === 'week') drawWeek(); drawPanel(); levels(); });
  onBars((s, base) => { freshen(s, base); for (const p of panes) if (p.sym?.s === s) p.update(base); });
  if (!LIVE) setInterval(paintList, 6e5);                                // what the foot of the list says about the next prices depends on the time
  if (LIVE) { setTimeout(() => { if (!asOf) oldQuotes('slow'); }, 4000); setInterval(poll, 10000); document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); }); }

  addEventListener('hashchange', () => { if (fromHash()) { routed = location.hash; remember(); const P = slot(); act().show(BY_ID.get(P.s), P.tf); paintActive(); drawPage(); } });
  addEventListener('keydown', keys);
  const theme = () => requestAnimationFrame(() => { for (const p of panes) p.chart.setTheme(); themeMood(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
  new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
  document.fonts?.ready.then(theme);
  const fit = () => { setLayout(S.layout, true); };
  narrow.addEventListener('change', fit); mid.addEventListener('change', fit);

  // A newly published version reloads every open page: a half-typed question comes back.
  for (const [s, q] of kept?.typed || []) panel.typed.set(s, q);
  window.claude?.hot?.snapshot?.(() => ({ typed: [...panel.typed] }));

  AI.ready().then(ok => { if (ok) { drawPanel(); drawPage(); } });
  connect((id, v) => {
    const [kind, s] = id.split('.');
    if (kind === 'week') setWeek(sound(id, v));
    else if (kind === 'mood') setMoodText(sound(id, v));
    else if (kind === 'draw') { for (const p of panes) if (p.sym?.s === s) p.chart.setDrawings(sound(id, v)); }
    else if (kind === 'brief' || kind === 'proj') { if (notes.has(s)) { applySaved(s); noteChanged(s); } }
  });
}
let started = false;
const boot = kept => { if (!started) { started = true; start(kept); } };
if (window.claude?.hot?.ready) { window.claude.hot.ready(boot); setTimeout(boot, 1500); } else boot(window.claude?.hot?.data);
