// Market sentiment: one score, what it is made of, what followed days like this, and the mood market by market.

import { ZONES, MEASURES, zone, daysOf, score, back, after } from './moodmath.js';
import { fmtPrice, fmtPct, fmtMove } from './chart.js';
import { niceStep } from './indicators.js';
import { BY_ID } from './symbols.js';
import { stamp, dateLabel, busyLine, warnLine } from './panel.js';
import { h, fill, icon, out, host } from './dom.js';
import { local, keep } from './store.js';

const NY = 'America/New_York', whole = v => String(Math.round(v)), word = v => ZONES[zone(v)][1], low = s => s[0].toLowerCase() + s.slice(1);
const date = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', ...o }), long = d => date(d, { weekday: 'long', day: 'numeric', month: 'long' });
const one = v => Math.abs(v).toFixed(1), side = (v, over, under) => (v >= 0 ? over : under);

/** The file, with everything the page works out from it. */
export function readMood(d) {
  const days = daysOf(d), S = score(d.raw), n = days.length - 1;
  return { ...d, days, S, n, v: S.all[n], next: after(S.all, d.spx) };
}

/** The measures in words. Each sentence holds the numbers behind it. */
const NAMES = { trend: 'Trend of the S&P 500', breadth: 'Shares above their 50-day average', highs: 'New highs against new lows', vix: 'Calm in options, from the VIX', curve: 'Calm now against later', credit: 'Risky company bonds', haven: 'Shares against government bonds', appetite: 'Volatile shares against calm ones' };
/** The same names inside a sentence. */
const SHORT = { trend: 'the trend of the S&P 500', breadth: 'shares above their average', highs: 'new highs against new lows', vix: 'calm in options', curve: 'calm now against later', credit: 'risky company bonds', haven: 'shares against government bonds', appetite: 'volatile shares against calm ones' };
const SAY = {
  trend: v => `The S&P 500 is ${one(v)}% ${side(v, 'above', 'below')} its average of the last 125 days.`,
  breadth: v => `${whole(v)}% of the 500 largest US companies are above their own average of 50 days.`,
  highs: (v, N) => `On an average day of the last five, ${N.hi.toFixed(1)}% of these companies closed at a 52-week high and ${N.lo.toFixed(1)}% at a 52-week low.`,
  vix: (v, N) => `Options price in swings of ${N.vix.toFixed(1)}% a year. That is ${whole(Math.abs(v))}% ${side(-v, 'more', 'less')} than the average of the last 50 days.`,
  curve: (v, N) => (v >= 0 ? `Options expect less movement over the next month (${N.vix.toFixed(1)}) than over three months (${N.vix3m.toFixed(1)}). In a panic it is the other way round.` : `Options expect more movement over the next month (${N.vix.toFixed(1)}) than over three months (${N.vix3m.toFixed(1)}). That happens in a panic.`),
  credit: v => `Measured against government bonds, high-yield bonds are ${one(v)}% ${side(v, 'above', 'below')} their average of 50 days.`,
  haven: v => `Measured against ten-year government bonds, the S&P 500 is ${one(v)}% ${side(v, 'above', 'below')} its average of 50 days.`,
  appetite: v => `Measured against the calmest shares in the S&P 500, the most volatile ones are ${one(v)}% ${side(v, 'above', 'below')} their average of 50 days.`,
};
/** What was measured, in a few words for the label in the chart. */
const from = what => v => `${fmtPct(v, 1)} from ${what}`, RAW = {
  trend: from('the 125-day average'), breadth: v => `${whole(v)}% of the companies`, highs: v => `Highs minus lows ${fmtPct(v, 1)}`, vix: v => `VIX ${whole(Math.abs(v))}% ${side(v, 'below', 'above')} its average`,
  curve: v => `VIX ${whole(Math.abs(v))}% ${side(v, 'below', 'above')} the 3-month one`, credit: from('the 50-day average'), haven: from('the 50-day average'), appetite: from('the 50-day average'),
};
const MARKET = { ES: 'US shares', NQ: 'US technology', RTY: 'US small companies', DAX: 'Germany', SBITOP: 'Slovenia', BTC: 'Bitcoin', GC: 'Gold', CL: 'Oil', HG: 'Copper', DXY: 'US dollar', US10Y: 'US government bonds' };
const PULL = ['Very weak', 'Weak', 'Balanced', 'Strong', 'Very strong'];
const GROUP = { ai: 'AI and chips on your list', mine: 'All US shares on your list' }, group = n => GROUP[n] || n[0] + n.slice(1).toLowerCase();
const days = n => n.toLocaleString('en-GB');

/** The scale from fear to greed with a mark for today and a thin one for a week ago. */
const scale = (v, was, label) => h('span', { class: 'scale', role: 'img', 'aria-label': label }, ZONES.map((_, i) => h('i', { class: 'z z' + i })), was !== null && was === was && h('i', { class: 'was', style: { left: was + '%' } }), h('i', { class: 'at', style: { left: v + '%' } }));

let hist = null, shown = null;                     // the history chart outlives a redraw of the page

/** x: { data, text, ai, job, message, open(s), refresh() } */
export function renderMood(el, x) {
  const D = x.data, T = x.text, a = document.activeElement, id = el.contains(a) ? a.id : '';
  if (!D && !T) { fill(el, h('p', { class: 'mute pad', text: D === null ? 'The sentiment data could not be loaded.' : 'Loading the sentiment data…' })); return; }
  if (D && shown !== D) { shown = D; (hist ||= new History()).set(D); }
  fill(el, h('div', { class: 'mood' },
    h('header', { class: 'w-head' },
      h('div', null, h('h1', { text: 'Overall market sentiment' }), D && h('p', { class: 'mute', text: when(D) })),
      x.ai && (x.job ? h('button', { class: 'btn', type: 'button', id: 'stop-mood', onclick: () => x.job.stop() }, icon('close'), 'Stop') : h('button', { class: 'btn', type: 'button', id: 'refresh-mood', onclick: x.refresh }, icon('refresh'), 'Update with Claude'))),
    x.job ? busyLine(x.job) : x.message && warnLine(x.message),
    h('div', { class: 'm-top' }, D && now(D), T && words(T), T && turn(T)),
    D && [hist.el, parts(D), h('div', { class: 'm-two' }, following(D), markets(D, x)), surface(D)],
    T?.polls?.length > 0 && polls(T),
    D && how(D)));
  if (id) (document.getElementById(id) || document.getElementById(id.replace(/^(refresh|stop)-/, (_, w) => (w === 'stop' ? 'refresh-' : 'stop-'))))?.focus({ preventScroll: true });
}
/** The colours changed: the chart draws itself, so it has to be told. */
export const themeMood = () => hist?.paint();

const when = D => (D.open ? `US shares so far on ${long(D.days[D.n])}, ${new Date(D.t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: NY })} New York time` : `US shares at the close of ${long(D.days[D.n])}`);
const at = (D, o) => { const i = back(D.days, D.n, o); return { i, d: D.days[i], v: D.S.all[i] }; };

/** The numbers of this page as text, for Claude. */
export function moodFacts(D) {
  const G = g => `${group(g.name)} ${whole(g.a50[0])}% (${whole(g.a50[2])}%)`, w = back(D.days, D.n, { d: 7 }), z = zone(D.v), B = D.breadth;
  return `Score ${whole(D.v)} of 100, ${low(word(D.v))}. ${when(D).replace(/\d+ [A-Z][a-z]+/, d => `${d} ${D.days[D.n].slice(0, 4)}`)}. The day before ${whole(D.S.all[D.n - 1])}, a week ago ${whole(at(D, { d: 7 }).v)}, a month ago ${whole(at(D, { m: 1 }).v)}, a year ago ${whole(at(D, { y: 1 }).v)}.
Zones: 0 to 24 extreme fear, 25 to 44 fear, 45 to 54 neutral, 55 to 74 greed, 75 to 100 extreme greed.
The score is the average of these places among the last two years, 0 the most fearful day and 100 the greediest (a week ago in brackets):
${MEASURES.map(k => `- ${NAMES[k]}: ${whole(D.S.parts[k][D.n])} (${whole(D.S.parts[k][w])}). ${SAY[k](D.raw[k][D.n], D.now)}`).join('\n')}
The 500 largest US companies: ${whole(B.a200[0])}% above the 200-day average, a month ago ${whole(B.a200[2])}%. On the last day ${B.up} rose and ${B.down} fell.
Share above the 50-day average by group (a month ago): ${D.groups.map(G).join(', ')}.
Mood by market from prices alone, 0 very weak to 100 very strong (a week ago): ${D.markets.map(m => `${MARKET[m.s] || m.s} ${whole(m.v)} (${whole(m.w)})`).join(', ')}.
After days in this zone the S&P 500 was higher a month later in ${whole(D.next.zones[z].m1.up)}% of cases, after any day since ${D.days[D.S.from].slice(0, 4)} in ${whole(D.next.all.m1.up)}%.`;
}

// ---------------------------------------------------------------- the score and the text

function now(D) {
  const week = at(D, { d: 7 }), year = at(D, { y: 1 }), from = Math.max(D.S.from, year.i); let lo = from, hi = from;
  for (let i = from; i <= D.n; i++) { if (D.S.all[i] < D.S.all[lo]) lo = i; if (D.S.all[i] > D.S.all[hi]) hi = i; }
  const d = Math.round(D.v) - Math.round(week.v), move = d === 0 ? 'The same as a week ago.' : `${d > 0 ? 'Up' : 'Down'} from ${whole(week.v)} a week ago.`;
  return h('section', { class: 'm-now', 'aria-label': 'Score' },
    h('p', { class: 'm-fig' }, h('b', { text: whole(D.v) }), h('span', null, h('strong', { text: word(D.v) }), h('span', { text: move }))),
    scale(D.v, week.v, `Score ${whole(D.v)} on a scale from 0, extreme fear, to 100, extreme greed. A week ago ${whole(week.v)}.`),
    h('p', { class: 'm-ends mute' }, h('span', { text: '0, extreme fear' }), h('span', { text: '100, extreme greed' })),
    h('table', { class: 'nums' }, h('tbody', null, [['Previous close', { i: D.n - 1, d: D.days[D.n - 1], v: D.S.all[D.n - 1] }], ['A week ago', week], ['A month ago', at(D, { m: 1 })], ['A year ago', year]].map(([l, p]) => h('tr', null, h('th', { scope: 'row' }, l + ' ', h('span', { class: 'mute', text: dateLabel(p.d, l === 'A year ago') })), h('td', { text: whole(p.v) }), h('td', null, dot(p.v), word(p.v)))))),
    h('p', { class: 'mute', text: `Range of the last 12 months: ${whole(D.S.all[lo])} on ${dateLabel(D.days[lo], true)} to ${whole(D.S.all[hi])} on ${dateLabel(D.days[hi], true)}.` }));
}
const dot = v => h('i', { class: 'm-dot z' + zone(v) });

const DIR = { 1: ['up', 'Lifts the mood'], 0: ['flat', 'Mixed'], '-1': ['dn', 'Weighs on it'] };
const list = (title, items) => items?.length > 0 && h('div', null, h('h3', { text: title }), h('ul', { class: 'points' }, items.map(t => h('li', { text: t }))));
function words(T) {
  return h('section', { class: 'm-words' },
    h('h2', { text: T.head }), h('p', { class: 'mute', text: `Written ${stamp(T.at)}` }), h('p', { class: 'lead', text: T.lead }),
    h('ul', { class: 'm-why' }, T.drives.map(d => { const [ic, w] = DIR[d.dir] || DIR[0]; return h('li', null, h('h3', null, h('span', { class: 'imp i' + d.dir, title: w }, icon(ic)), d.h), h('p', { text: d.b }), d.src?.length > 0 && h('p', { class: 'mute srcs' }, d.src.map((s, i) => [i ? ', ' : '', out(s.url, s.t)]))); })));
}
const turn = T => h('section', { class: 'm-turn', 'aria-label': 'What would change the mood' }, list('What would lift it', T.up), list('What would darken it', T.down));

// ---------------------------------------------------------------- history

const RANGES = { '3M': { m: 3 }, '1Y': { y: 1 }, '5Y': { y: 5 }, All: null }, SPAN = { '5Y': 'Each point is the average of a week, the last one is the newest value.', All: 'Each point is the average of a month, the last one is the newest value.' };

class History {
  constructor() {
    this.range = local('span') in RANGES ? local('span') : '1Y'; this.k = 'score'; this.on = -1;
    this.cv = h('canvas', { 'aria-hidden': 'true' }); this.tip = h('div', { class: 'm-tip', hidden: true }); this.note = h('p', { class: 'mute' });
    this.box = h('div', { class: 'm-plot', tabindex: '0', role: 'img' }, this.cv, this.tip);
    this.of = h('select', { id: 'm-of', 'aria-label': 'What the chart shows', onchange: () => { this.k = this.of.value; this.cut(); } }, h('option', { value: 'score', text: 'The score' }), MEASURES.map(k => h('option', { value: k, text: NAMES[k] })));
    this.seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Time span' }, Object.keys(RANGES).map(k => h('button', { type: 'button', id: 'span-' + k, data: { k }, onclick: () => { keep('span', this.range = k); this.cut(); } }, k)));
    this.el = h('section', { class: 'm-hist' }, h('header', { class: 'w-head' }, h('h2', { text: 'History' }), h('div', { class: 'm-pick' }, this.of, this.seg)), this.box, this.note);
    const to = e => { const r = this.box.getBoundingClientRect(); this.hover(Math.round((e.clientX - r.left - this.x(0)) / (this.x(1) - this.x(0)))); };
    this.box.addEventListener('pointermove', to); this.box.addEventListener('pointerdown', to);
    for (const k of ['pointerleave', 'pointercancel', 'blur']) this.box.addEventListener(k, e => { if (k !== 'pointerleave' || e.pointerType === 'mouse') this.hover(-1); });
    this.box.addEventListener('keydown', e => {
      const n = this.pts.length - 1, i = this.on < 0 ? n : this.on, go = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: n }[e.key];
      if (go !== undefined) { e.preventDefault(); this.hover(Math.max(0, Math.min(n, go))); } else if (e.key === 'Escape') this.hover(-1);
    });
    new ResizeObserver(() => this.paint()).observe(this.box);
  }
  set(D) { this.D = D; this.cut(); }
  /** Show one measure and bring the chart into view. */
  show(k) { this.of.value = this.k = k; this.cut(); this.el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); this.of.focus({ preventScroll: true }); }
  /** Cut out the time span. Over years a point stands for a week or a month: the mean of its values, and its last price. The
   *  newest point always shows the newest value, so that it fits the figure at the edge. */
  cut() {
    const { D, range, k } = this, line = k === 'score' ? D.S.all : D.S.parts[k], raw = D.raw[k], R = RANGES[range], P = []; let last = null, end = D.n;
    const key = range === '5Y' ? d => Math.floor((Date.parse(d) / 864e5 + 3) / 7) : range === 'All' ? d => d.slice(0, 7) : d => d;
    for (let i = R ? back(D.days, D.n, R) : 0; i <= D.n; i++) {
      if (line[i] !== line[i]) continue;
      end = i;
      const g = key(D.days[i]); if (g !== last) P.push({ s: 0, r: 0, n: 0 }); last = g;
      const p = P.at(-1); p.s += line[i]; p.r += raw ? raw[i] : 0; p.n++; p.v = p.s / p.n; p.w = p.r / p.n; p.p = D.spx[i]; p.d = D.days[i];
    }
    this.pts = P; this.now = line[end]; if (!P.length) return; if (SPAN[range]) Object.assign(P.at(-1), { v: line[end], w: raw ? raw[end] : 0 }); this.name = k === 'score' ? 'Score' : NAMES[k]; this.on = -1; this.tip.hidden = true;
    for (const b of this.seg.children) b.setAttribute('aria-current', b.dataset.k === range);
    this.note.textContent = `${k === 'score' ? '' : 'The place of this measure among its last two years, 0 to 100. '}${SPAN[range] ? SPAN[range] + ' ' : ''}Shaded behind the S&P 500: ${SPAN[range] ? 'times' : 'days'} of extreme fear in red, of extreme greed in green.`;
    const v = P.map(p => p.v); this.box.setAttribute('aria-label', `${this.name} from ${date(P[0].d, { day: 'numeric', month: 'long', year: 'numeric' })} to ${long(D.days[D.n])}: lowest ${whole(Math.min(...v))}, highest ${whole(Math.max(...v))}, now ${whole(this.now)}. Below it the S&P 500. Left and right arrow keys read single points.`);
    this.paint();
  }
  hover(i) {
    i = i < 0 ? -1 : Math.min(this.pts.length - 1, i); if (i === this.on) return;
    this.on = i; this.paint();
    if (i < 0) { this.tip.hidden = true; return; }
    const p = this.pts[i], b = this.pts[i - 1], one = !SPAN[this.range] || i === this.pts.length - 1, day = one ? date(p.d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : this.range === 'All' ? date(p.d, { month: 'long', year: 'numeric' }) : 'Week to ' + date(p.d, { day: 'numeric', month: 'short', year: 'numeric' });
    fill(this.tip, h('b', { text: day }), h('span', null, dot(p.v), `${this.k === 'score' ? 'Score' : 'Place'} ${whole(p.v)}, ${low(word(p.v))}`), this.k !== 'score' && h('span', { text: RAW[this.k](p.w) }), h('span', null, 'S&P 500 ' + fmtPrice(p.p, 0), b && ' ', b && h('span', { class: p.p >= b.p ? 'up' : 'down', text: fmtPct((p.p / b.p - 1) * 100, 1) })));
    this.tip.hidden = false;
    const w = this.tip.offsetWidth, x = this.x(i); this.tip.style.left = Math.max(0, x + 14 + w > this.W ? x - 14 - w : x + 14) + 'px';
  }
  x(i) { return 6 + i / Math.max(1, this.pts.length - 1) * (this.W - 12 - this.right); }
  paint() {
    const W = this.W = this.box.clientWidth, H = this.box.clientHeight, P = this.pts; if (!W || !H || !P?.length) return;
    const k = Math.max(1, devicePixelRatio || 1), cv = this.cv, g = cv.getContext('2d'), css = getComputedStyle(this.box), C = n => css.getPropertyValue('--' + n).trim();
    if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
    this.right = 46; g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, W, H); g.lineJoin = 'round'; g.textBaseline = 'middle';
    const font = (w = 600) => { g.font = `${w} 13px ${C('font')}`; }, x = i => this.x(i), R = W - this.right, foot = 26, gap = 32, A = [25, Math.round((H - foot - gap) * 0.62)], B = [A[1] + gap, H - foot];
    const y1 = v => A[1] - v / 100 * (A[1] - A[0]), wide = x(1) - x(0), tint = (c, a) => { g.globalAlpha = a; g.fillStyle = C(c); };
    // the zones, and behind the index the times when the score was at an extreme
    tint('up', 0.12); g.fillRect(0, y1(100), R, y1(75) - y1(100)); tint('down', 0.12); g.fillRect(0, y1(25), R, y1(0) - y1(25)); tint('mute', 0.1); g.fillRect(0, y1(55), R, y1(45) - y1(55));
    for (let i = 0, j; i < P.length; i = j) { const z = zone(P[i].v); for (j = i + 1; j < P.length && zone(P[j].v) === z;) j++; if (z && z < 4) continue; tint(z ? 'up' : 'down', 0.2); const a = Math.max(0, x(i) - wide / 2); g.fillRect(a, B[0], Math.min(R, x(j - 1) + wide / 2) - a, B[1] - B[0]); }
    g.globalAlpha = 1;
    // the index: years on a log scale, so that the same percentage has the same height everywhere
    const log = this.range === 'All' || this.range === '5Y', f = log ? Math.log : v => v; let lo = Infinity, hi = -Infinity; for (const p of P) { lo = Math.min(lo, p.p); hi = Math.max(hi, p.p); }
    const pad = (f(hi) - f(lo)) * 0.08 || 1, y2 = v => B[1] - (f(v) - f(lo) + pad) / (f(hi) - f(lo) + 2 * pad) * (B[1] - B[0]);
    const step = niceStep((hi - lo) / 4), ticks = []; if (log && hi / lo > 2.5) for (const t of [500, 700, 1000, 1500, 2000, 3000, 4000, 5000, 7000, 10000, 15000]) ticks.push(t); else for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
    font(); g.textAlign = 'left'; g.lineWidth = 1; g.strokeStyle = C('line2'); const end = P.at(-1), tag = y2(end.p);
    for (const v of [0, 100]) { g.beginPath(); g.moveTo(0, Math.round(y1(v)) + 0.5); g.lineTo(R, Math.round(y1(v)) + 0.5); g.stroke(); }
    g.fillStyle = C('mute'); for (const v of [0, 25, 50, 75, 100]) if (Math.abs(y1(v) - y1(end.v)) > 17) g.fillText(v, R + 8, y1(v));
    g.strokeStyle = C('line'); let used = Infinity; for (const t of ticks) { const y = y2(t); if (t < lo || t > hi || used - y < 20) continue; used = y; g.beginPath(); g.moveTo(0, Math.round(y) + 0.5); g.lineTo(R, Math.round(y) + 0.5); g.stroke(); if (Math.abs(y - tag) > 17) g.fillText(fmtPrice(t, 0), R + 8, y); }
    g.strokeStyle = C('line2'); g.beginPath(); g.moveTo(0, B[1] + 0.5); g.lineTo(R, B[1] + 0.5); g.stroke();
    // months, or years
    const years = log; let before = -99; g.textAlign = 'center';
    for (let i = 1; i < P.length; i++) { const d = P[i].d, o = P[i - 1].d, cut = years ? 4 : 7; if (d.slice(0, cut) === o.slice(0, cut)) continue; const t = years || d.slice(5, 7) === '01' ? d.slice(0, 4) : date(d, { month: 'short' }), w = g.measureText(t).width; if (x(i) - w / 2 < before + 14 || x(i) + w / 2 > R || x(i) - w / 2 < 0) continue; before = x(i) + w / 2; g.fillText(t, x(i), H - foot / 2 + 2); }
    const path = (y, c, w) => { g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(x(i), y(p)) : g.moveTo(x(i), y(p)))); g.strokeStyle = C(c); g.lineWidth = w; g.stroke(); };
    path(p => y2(p.p), 'mute', 1.75); path(p => y1(p.v), 'ink', 2);
    // names: those of the zones stand where the line is not in their way
    const label = (t, y, c = 'mute', w = 600) => { font(w); const W = g.measureText(t).width; let a = 0; if (c === 'mute') while (a < R - W && P.some((p, i) => x(i) > a - 6 && x(i) < a + W + 14 && Math.abs(y1(p.v) - y) < 13)) a += 10; g.textAlign = 'left'; g.fillStyle = C(c); g.fillText(t, (a < R - W ? a : 0) + 6, y); };
    label('Extreme greed', y1(100) + 13); label('Extreme fear', y1(0) - 12); label(this.name, 12, 'ink', 700); label('S&P 500', B[0] - 13, 'ink', 700);
    // today
    const chip = (t, y, bg, ink) => { font(800); const w = g.measureText(t).width + 10; if (bg) { g.fillStyle = C(bg); g.beginPath(); g.roundRect(R + 3, y - 10, w, 20, 3); g.fill(); } g.fillStyle = C(ink); g.textAlign = 'left'; g.fillText(t, R + 8, y + 0.5); };
    chip(whole(this.now), y1(end.v), 'accent', 'onaccent'); chip(fmtPrice(end.p, 0), tag, '', 'ink');
    const spot = (i, y, c) => { g.beginPath(); g.arc(x(i), y, 4.5, 0, 7); g.fillStyle = C(c); g.fill(); g.lineWidth = 2; g.strokeStyle = C('bg'); g.stroke(); };
    if (this.on >= 0) { const p = P[this.on], X = Math.round(x(this.on)) + 0.5; g.strokeStyle = C('mute'); g.lineWidth = 1; g.beginPath(); g.moveTo(X, A[0]); g.lineTo(X, B[1]); g.stroke(); spot(this.on, y1(p.v), 'ink'); spot(this.on, y2(p.p), 'ink'); } else spot(P.length - 1, y1(end.v), 'ink');
  }
}

// ---------------------------------------------------------------- what the score is made of

function parts(D) {
  const week = back(D.days, D.n, { d: 7 }), rows = MEASURES.map(k => ({ k, v: D.S.parts[k][D.n], w: D.S.parts[k][week] })).filter(p => p.v === p.v), by = [...rows].sort((a, b) => b.v - a.v);
  const name = p => `${SHORT[p.k]} (${whole(p.v)})`;
  return h('section', { class: 'm-parts' }, h('h2', { text: 'What the score is made of' }),
    h('p', { class: 'm-lead', text: `Eight measures, each from 0 to 100 against the last two years. The score is their average. Highest now: ${name(by[0])} and ${name(by[1])}. Lowest: ${name(by.at(-1))} and ${name(by.at(-2))}. Choose one to see its history.` }),
    h('ul', null, rows.map(p => h('li', null, h('button', { type: 'button', id: 'part-' + p.k, title: 'Show its history in the chart', onclick: () => hist.show(p.k) }, h('span', { class: 'm-id' }, h('b', { text: NAMES[p.k] }), h('span', { text: SAY[p.k](D.raw[p.k][D.n], D.now) })), scale(p.v, p.w, `${whole(p.v)} of 100`), figure(p.v, word(p.v), ago(p.w)))))));
}
const ago = v => (v === v && v !== null ? `${whole(v)} a week ago` : '');
const figure = (v, w, was) => h('span', { class: 'm-val' }, h('b', { text: whole(v) }), h('span', null, w, h('small', { class: 'mute', text: was })));

function following(D) {
  const z = zone(D.v), X = D.next, share = v => whole(v) + '%', Z = X.zones[z], cell = q => h('td', null, h('b', { class: q.avg >= 0 ? 'up' : 'down', text: fmtPct(q.avg, 1) }), h('small', { class: 'mute', text: `up in ${share(q.up)}` }));
  return h('section', { class: 'm-next' }, h('h2', { text: 'What followed days like this' }),
    h('p', { class: 'm-lead', text: `After days in today’s zone, ${low(ZONES[z][1])}, the S&P 500 was higher a month later in ${share(Z.m1.up)} of cases. After any day since ${D.days[D.S.from].slice(0, 4)} it was ${share(X.all.m1.up)}. The score says how the market feels, not where it goes.` }),
    h('div', { class: 'scroll' }, h('table', null, h('thead', null, h('tr', null, ['Zone', 'After a month', 'After three'].map(t => h('th', { scope: 'col', text: t })))), h('tbody', null,
      X.zones.map((q, i) => h('tr', { class: i === z ? 'on' : '' }, h('th', { scope: 'row' }, h('i', { class: 'm-dot z' + i }), ZONES[i][1], h('small', { class: 'mute', text: `${days(q.days)} days, ${q.spells} episodes` })), cell(q.m1), cell(q.m3))),
      h('tr', { class: 'sum' }, h('th', { scope: 'row' }, 'Any day', h('small', { class: 'mute', text: `${days(X.all.days)} days` })), cell(X.all.m1), cell(X.all.m3))))),
    h('p', { class: 'mute', text: `Average change of the S&P 500 without dividends, and how often it was up. Days that follow each other share most of the same month, so the number of episodes says more than the number of days. A new episode starts when a zone was not seen for a month. The worst month after extreme fear was ${fmtPct(X.zones[0].m1.worst, 0)}.` }));
}

function markets(D, x) {
  return h('section', { class: 'm-mkts' }, h('h2', { text: 'Mood by market' }),
    h('p', { class: 'm-lead', text: 'The same three price measures for every market, so they can be compared: distance from the average of half a year, change in a month and place in the 52-week range.' }),
    h('ul', null, D.markets.map(m => { const sym = BY_ID.get(m.s); return sym && h('li', null, h('button', { type: 'button', title: `Open ${sym.name} on the chart`, onclick: () => x.open(m.s) },
      h('span', { class: 'm-id' }, h('b', { text: MARKET[m.s] || sym.name }), h('small', { class: 'mute', text: `${m.s === 'US10Y' ? 'Yield' : m.s} ${fmtMove(sym, m.p, m.p0, 1)} in a month` })), scale(m.v, m.w, `${whole(m.v)} of 100`), figure(m.v, PULL[zone(m.v)], ago(m.w)))); })));
}

// ---------------------------------------------------------------- under the surface

let order = 'a50';
function surface(D) {
  const B = D.breadth, tile = (t, v, note) => h('div', null, h('span', { text: t }), h('b', { text: v }), h('small', { class: 'mute', text: note })), was = a => `${whole(a[1])}% a week ago, ${whole(a[2])}% a month ago`;
  const body = h('tbody'), col = [['a50', '50-day', 'Above '], ['a200', '200-day', 'Above '], ['r', 'Month'], ['d', D.open ? 'Today' : 'Day']], num = (g, k) => (Array.isArray(g[k]) ? g[k][0] : g[k]) ?? -999;
  const bar = a => h('td', null, h('span', { class: 'm-bar' }, h('i', { style: { width: a[0] + '%' } }), h('i', { class: 'was', style: { left: a[2] + '%' } })), h('b', { text: whole(a[0]) + '%' })), pct = v => h('td', { class: v > 0 ? 'up' : v < 0 ? 'down' : '', text: v === null ? '–' : fmtPct(v, 1) });
  const row = g => h('tr', { class: GROUP[g.name] ? 'own' : '' }, h('th', { scope: 'row' }, group(g.name), ' ', h('span', { class: 'mute', text: g.n })), bar(g.a50), bar(g.a200), pct(g.r), pct(g.d));
  const heads = col.map(([k, t, more]) => h('th', { scope: 'col' }, h('button', { type: 'button', id: 'by-' + k, onclick: () => { order = k; paint(); } }, h('span', null, more && h('span', { class: 'm-more', text: more }), t), icon('down'))));
  const paint = () => { heads.forEach((c, i) => (col[i][0] === order ? c.setAttribute('aria-sort', 'descending') : c.removeAttribute('aria-sort'))); fill(body, D.groups.filter(g => GROUP[g.name]).map(row), D.groups.filter(g => !GROUP[g.name]).sort((a, b) => num(b, order) - num(a, order)).map(row)); };
  paint();
  return h('section', { class: 'm-surf' }, h('h2', { text: 'Under the surface' }),
    h('p', { class: 'm-lead', text: `An index can rise on a few giants. These numbers count every one of the ${B.n} largest US companies the same.` }),
    h('div', { class: 'm-tiles' }, tile('Above the 20-day average', whole(B.a20[0]) + '%', was(B.a20)), tile('Above the 50-day average', whole(B.a50[0]) + '%', was(B.a50)), tile('Above the 200-day average', whole(B.a200[0]) + '%', was(B.a200)), tile(D.open ? 'Rising and falling today' : 'Rose and fell on the last day', `${B.up} : ${B.down}`, B.flat ? `${B.flat} unchanged` : 'None unchanged'), tile('At a 52-week high and low', `${B.hi} : ${B.lo}`, 'By closing price')),
    h('div', { class: 'scroll' }, h('table', { class: 'm-sect' }, h('thead', null, h('tr', null, h('th', { scope: 'col', text: 'Group' }), heads)), body)),
    h('p', { class: 'mute' }, 'The first two columns: how many shares of the group are above their average of 50 and of 200 days. ', h('span', { class: 'm-more', text: 'The thin mark is the value of a month ago. ' }), `Month and ${D.open ? 'today' : 'day'}: change of the middle share in the group. Half did better, half did worse.`));
}

const TONE = { fear: [1, 'Fear'], neutral: [2, 'Neutral'], greed: [3, 'Greed'] };
const polls = T => h('section', { class: 'm-polls' }, h('h2', { text: 'What others measure' }), h('p', { class: 'm-lead', text: 'Surveys, positions and other indicators, as published. Each has its own date.' }),
  h('ul', null, T.polls.map(p => { const [z, w] = TONE[p.tone] || TONE.neutral; return h('li', null, h('div', { class: 'm-poll' }, h('h3', { text: p.name }), h('span', { class: 'm-tone' }, h('i', { class: 'm-dot z' + z }), w)), h('p', { class: 'm-read', text: p.val }), h('p', { text: p.note }), h('p', { class: 'mute srcs' }, dateLabel(p.d, true) + ', ', out(p.url, p.src || host(p.url)))); })));

const how = D => h('details', { class: 'm-how' }, h('summary', { text: 'How this is calculated' }),
  h('p', { text: 'For each of the eight measures the page looks at the last two years of trading days and asks how many of them were lower. That gives a place between 0 and 100: 0 is the most fearful day of the two years, 100 the greediest. The score is the plain average of these places. It uses only what was known on the day, so the history was not improved afterwards.' }),
  h('p', { text: 'Zones: 0 to 24 extreme fear, 25 to 44 fear, 45 to 54 neutral, 55 to 74 greed, 75 and above extreme greed. CNN’s Fear & Greed Index has the same zones but partly other ingredients, among them put and call options, which have no free daily series. So the two can differ.' }),
  h('p', { text: 'The numbers come from closing prices at Yahoo Finance. High-yield bonds are the fund HYG against IEI, government bonds are IEF, the most volatile shares are SPHB and the calmest SPLV, all with dividends. Before mid-2012 the last of these measures is missing.' }),
  h('p', { text: `Known weakness: the 500 companies are the largest on ${date(D.breadth.list || D.days[D.n], { day: 'numeric', month: 'long', year: 'numeric' })}, and breadth in the past is counted with the same ones. Those that failed on the way are missing, so old values look somewhat too friendly.` }));
