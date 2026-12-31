// What a session gets to read before it writes: the numbers, the old text with numbered parts, and the headlines since then.

import { BY_ID, SYMBOLS } from '../public/js/symbols.js';
import { fmtPrice, fmtMove } from '../public/js/chart.js';
import { dailyStats } from '../public/js/stats.js';
import { readMood, moodFacts } from '../public/js/mood.js';
import { sheet, nyClock } from './sheet.mjs';
import { happened, ny, nyAt } from './due.mjs';
import { about, matters } from './wire.mjs';

const time = x => (typeof x === 'number' ? x : Date.parse(x) || 0), dollars = (sym, v) => fmtPrice(v, sym.dec) + (sym.unit || '');
/** Headlines newer than a text. Those that can be worth an item come with their address. seen: those that stand further up already. */
const wire = (list, since, max, seen = new Set()) => {
  const all = (list || []).filter(n => n.t * 1000 > since), fresh = all.filter(n => !seen.has(n.h)).slice(0, max), above = all.filter(n => seen.has(n.h)).length;
  for (const n of fresh) seen.add(n.h);
  return [...fresh.map(n => `- ${nyClock(n.t * 1000).replace(' New York time', '')}, ${n.src}: ${n.h}${matters(n) ? ' ' + n.url : ''}`), above && `- and ${above} of those further up`].filter(Boolean);
};

const MAIN = ['ES', 'NQ', 'RTY', 'NVDA', 'VIX', 'US10Y', 'DXY', 'GC', 'CL', 'BTC'];
/** One line each for the markets that explain the others, so that nobody has to look them up. */
export function markets(Q, daily, skip) {
  return ['## The main markets', ...MAIN.filter(s => !skip.has(s) && Q[s] && daily.get(s)).map(s => {
    const sym = BY_ID.get(s), b = daily.get(s), st = dailyStats(b, Q[s].p), f = v => dollars(sym, v), m = (a, z) => fmtMove(sym, a, z, 1); let i = b.n - 1, lo = Infinity, hi = -Infinity; const month = new Date(b.t[i] * 1000).getUTCMonth();
    for (; i >= 0 && new Date(b.t[i] * 1000).getUTCMonth() === month; i--) { lo = Math.min(lo, b.l[i]); hi = Math.max(hi, b.h[i]); }
    return `- ${sym.name}: ${f(Q[s].p)}, ${m(Q[s].p, Q[s].pc)} on the day, ${m(st.last, st.last / (1 + st.ret['1 week'] / 100))} in a week. Averages: ${[20, 100, 200].map(k => `${k}-day ${f(st.ema[k])}`).join(', ')}. This month ${f(lo)} to ${f(hi)}.`;
  })].join('\n');
}

/** What has been decided and concerns many symbols, and what comes next for all of them. W: the weekly list, which is looked through before every trading day. */
export const stands = (W, now) => [
  `## What stands for all texts, from ${nyClock(time(W.at))}`, ...(W.facts || []).map(f => `- Since ${f.d}: ${f.t}`),
  `- Ahead: ${W.cal.filter(c => nyAt(c.t.slice(0, 10), +c.t.slice(11, 13) + +c.t.slice(14, 16) / 60) > now).map(c => `${c.t.slice(0, 10)} ${c.name}${c.exp ? ` (${c.exp})` : ''}`).join('; ')}.`,
  `- Themes of the week: ${W.themes.map(t => t.h).join('; ')}.`,
].join('\n');

/** x: { N, q, daily, five, facts, heads, at, need } */
export function noteTodo(sym, x) {
  const { N, need } = x, B = N.brief, P = N.proj, f = v => dollars(sym, v), at = time(B.at), heads = wire(x.heads, at, 6, x.seen);
  const cases = k => `${k}: ${f(P[k].bear)} / ${f(P[k].base)} / ${f(P[k].bull)}, chances ${P[k].p.join('/')}`;
  return [
    `## ${sym.s}, ${sym.name}`,
    need?.why?.length && `Why now: ${need.why.join(' | ')}`,
    sym.tell && `Know this: ${sym.tell}`,
    N.disclose && `The page shows this notice itself, so do not repeat it: ${N.disclose}`,
    '', '### Numbers', sheet(sym, x.q, x.daily, x.five, x.facts, x.at),
    '', `### Text so far, from ${nyClock(at)}`, `bottom: ${B.bottom}`, 'points:', ...B.points.map(p => `- ${p}`),
    'next:', ...B.next.map(n => `- ${n.d}: ${n.e}. ${n.note || ''}${happened(n) <= x.at ? ' [has happened]' : ''}`),
    'news (number, day, effect, headline):', ...B.news.map((n, i) => `${i + 1}. ${n.d} (${n.imp > 0 ? '+1' : n.imp}) ${n.h}`),
    '', `### Projections from ${nyClock(time(P.at))}, at a price of ${f(P.px)}${need?.proj ? `. WRITE NEW ONES: ${need.proj}` : '. Leave them, unless the news changes the outlook'}`,
    ...['m1', 'm6', 'y1'].map(k => cases(k) + (need?.proj || k === 'm1' ? `. ${P[k].why}` : '')),
    `up: ${P.up.join('; ')}`, `down: ${P.down.join('; ')}`, ...(need?.proj ? [`sources: ${P.src.map(s => `${s.t} ${s.url}`).join(' ; ')}`] : []), `flip: ${P.flip}`,
    '', '### Headlines since that text', ...(heads.length ? heads : ['- none']),
  ].filter(l => l !== undefined && l !== false && l !== 0 && l !== null).join('\n');
}

/** The next day with US trading and those after it. */
export function weekTodo(kind, x) {
  const { W, Q, heads, notes, trades, now } = x, at = time(W.at), out = [], px = s => Q[s]?.x ?? Q[s]?.p, on = new Set(W.picks.map(p => p.s));
  const days = []; for (let t = nyAt(ny(now).day, 12); days.length < 6; t += 864e5) { const d = ny(t).day; if (trades(d)) days.push(d); }
  out.push(`## The weekly list: ${kind === 'new' ? 'write a new one for the coming week' : 'look through it before the US market opens'}`, `Now: ${nyClock(now)}. Days with US trading: ${days.join(', ')}. Written ${nyClock(at)}.`, '', `intro: ${W.intro}`, '', 'cal (New York time):');
  out.push(...W.cal.map(c => { const t = nyAt(c.t.slice(0, 10), +c.t.slice(11, 13) + +c.t.slice(14, 16) / 60); return `- ${c.t}${t < now ? ' [past]' : ''} ${c.name}${c.exp ? `, exp ${c.exp}` : ''}${c.prev ? `, prev ${c.prev}` : ''}${c.why ? `. ${c.why}` : ''}`; }));
  out.push('', 'facts (since when, words):', ...(W.facts || []).map(f => `- ${f.d}: ${f.t} [${f.k.join(', ')}]`), ...(W.facts ? [] : ['- none yet, write them']));
  out.push('', 'themes:', ...W.themes.map(t => `- ${t.h}: ${t.b} (${t.src.map(s => `${s.t} ${s.url}`).join(' ; ')})`), '', 'picks (the 20 in order):');
  for (const p of W.picks) {
    const sym = BY_ID.get(p.s), v = px(p.s), f = z => dollars(sym, z), past = v > p.above ? ' ABOVE THE UPPER LEVEL' : v < p.below ? ' BELOW THE LOWER LEVEL' : '';
    const news = (heads[p.s] || []).filter(n => n.t * 1000 > at && about(sym, n) && matters(n)).slice(0, 2);
    out.push(`- ${p.s} ${p.bias}, ${p.conf}: now ${f(v)} (${fmtMove(sym, Q[p.s].p, Q[p.s].pc)} on the day), below ${f(p.below)}, above ${f(p.above)}${past}. when: ${p.when}. swing: ${p.swing}. head: ${p.head}. why: ${p.why} expect: ${p.expect}${news.map(n => ` NEWS ${n.src}: ${n.h} ${n.url}`).join('')}`);
  }
  // Others that could deserve a place: large moves for what they usually do, events of their own in the next days, news.
  const soon = days[Math.min(5, days.length - 1)], rest = SYMBOLS.filter(s => s.type === 'stock' && !s.isin && !on.has(s.s)).map(sym => {
    const st = x.stats(sym.s), move = Math.abs(Math.log(px(sym.s) / Q[sym.s].pc)) / (st.vol / Math.sqrt(252)), ev = (notes.get(sym.s)?.brief?.next || []).filter(n => n.d >= days[0] && n.d <= soon && !x.macro(n)), big = (heads[sym.s] || []).filter(n => n.t * 1000 > at && about(sym, n) && matters(n));
    return { sym, st, ev, big, score: move + ev.length * 1.5 + Math.min(2, big.length) * 0.5 };
  }).sort((a, b) => b.score - a.score);
  if (kind === 'new') out.push('', 'all other US shares on the page:', ...rest.map(r => `- ${Q[r.sym.s].line || r.sym.s}${r.ev.map(e => ` EVENT ${e.d} ${e.e}.`).join('')}${r.big.slice(0, 1).map(n => ` NEWS ${n.h}`).join('')}`));
  else out.push('', 'others that could deserve a place:', ...rest.slice(0, 10).map(r => `- ${Q[r.sym.s].line || r.sym.s} Today ${fmtMove(r.sym, px(r.sym.s), Q[r.sym.s].pc)}.${r.ev.map(e => ` EVENT ${e.d} ${e.e}.`).join('')}${r.big.slice(0, 2).map(n => ` NEWS ${n.h} ${n.url}`).join('')}`));
  return out.join('\n');
}

/** How many days pass between two readings of a survey. */
const every = name => (/CNN|crypto/i.test(name) ? 1 : /Bank of America|borrowed/i.test(name) ? 30 : 7);
export function moodTodo(x) {
  const { T, M, W, heads, now, why } = x, due = p => (now - nyAt(p.d, 12)) / 864e5 >= every(p.name), m = readMood(M), at = time(T.at), seen = new Set();
  const news = ['ES', 'NQ', 'VIX', 'US10Y', 'DXY', 'BTC'].flatMap(s => heads[s] || []).filter(n => n.t * 1000 > at && !seen.has(n.h) && seen.add(n.h)).sort((a, b) => b.t - a.t);
  return [
    `## The text on sentiment${why ? ` (${why})` : ''}`, `Now: ${nyClock(now)}.`, '', '### Numbers that stand on the page', moodFacts(m),
    '', `### Text so far, from ${nyClock(at)}`, `head: ${T.head}`, `lead: ${T.lead}`, 'drives:', ...T.drives.map(d => `- (${d.dir}) ${d.h}: ${d.b} (${d.src.map(s => `${s.t} ${s.url}`).join(' ; ')})`), 'up:', ...T.up.map(t => `- ${t}`), 'down:', ...T.down.map(t => `- ${t}`),
    'polls (day, name, tone, reading), with note and source where a new reading may be out:', ...T.polls.map(p => `- ${p.d} ${p.name} (${p.tone}): ${p.val}${due(p) ? ` | ${p.note} | ${p.src} ${p.url}` : ''}`),
    '', '### Events', ...W.cal.filter(c => c.t.slice(0, 10) >= ny(now).day).slice(0, 6).map(c => `- ${c.t} ${c.name}${nyAt(c.t.slice(0, 10), +c.t.slice(11, 13) + +c.t.slice(14, 16) / 60) < now ? ' [has happened]' : ''}`), '', '### Headlines since that text', ...wire(news, at, 10, x.seen),
  ].join('\n');
}
export const statsOf = (daily, px) => dailyStats(daily, px);
