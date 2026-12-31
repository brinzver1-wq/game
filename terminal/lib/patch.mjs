// Puts what a session has written into the old texts and checks the result. Only the parts that change have to be written:
//   a symbol  { bottom, points, next, "news+": [items], "news-": [numbers], proj: { m1, m6, y1, up, down, flip, src } }
//   week      { intro, cal, "cal+": [items], themes, picks: { "NVDA": { changed fields } }, order: [symbols], facts }
//   mood      { head, lead, drives, up, down, polls: [items; the same name replaces the old one], "polls-": [names] }
// Each function returns { text, bad, note }. A text with something in `bad` must not reach the page.

import { BY_ID } from '../public/js/symbols.js';
import { checkNote, checkWeek, checkMood, checkFacts, style } from './checks.mjs';
import { happened } from './due.mjs';

const is = (x, kind) => (kind === 'list' ? Array.isArray(x) : kind === 'text' ? typeof x === 'string' && x.trim() !== '' : !!x && typeof x === 'object' && !Array.isArray(x));
/** Unknown or wrongly built parts of what was written. */
function shape(w, form) {
  if (!is(w, 'object')) return ['not an object'];
  return Object.entries(w).flatMap(([k, v]) => (!(k in form) ? [`unknown part “${k}”; possible are ${Object.keys(form).join(', ')}`] : is(v, form[k]) ? [] : [`${k}: must be ${{ list: 'a list', text: 'a text', object: 'an object' }[form[k]]}`]));
}
/** Without spaces at the ends of texts: the page cuts them off too. */
const neat = x => (typeof x === 'string' ? x.trim() : Array.isArray(x) ? x.map(neat) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, neat(v)])) : x);
const older = (d, today, days) => Date.parse(today) - Date.parse(d) > days * 864e5, byDay = (a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0);

/** N: the notes so far. Events that have happened leave the list of what comes next. x: { px, st: daily statistics, now, today }. */
export function patchNote(sym, N, w, x) {
  w = neat(w);
  const bad = shape(w, { bottom: 'text', points: 'list', next: 'list', 'news+': 'list', 'news-': 'list', proj: 'object' }); if (bad.length) return { bad };
  if (!w.bottom) bad.push('bottom is missing: it says what matters now, so it is written every time');
  const { 'news+': more = [], 'news-': less = [], proj } = w, had = N.brief.news;
  for (const i of less) if (!(Number.isInteger(i) && had[i - 1])) bad.push(`news-: there is no item ${i}`);
  for (const n of more) if (had.some((o, i) => o.url === n?.url && !less.includes(i + 1))) bad.push(`news+: this page is already the source of an item: ${n?.url}`);
  let news = [...more, ...had.filter((_, i) => !less.includes(i + 1))].sort(byDay);
  // Room for eight. What is older than six weeks goes first, then the oldest.
  while (news.length > 5 && older(news.at(-1).d, x.today, 45)) news.pop();
  news = news.slice(0, 8);
  const brief = { ...N.brief, bottom: w.bottom, points: w.points || N.brief.points, news, next: (w.next || N.brief.next).filter(n => n?.d >= x.today && !(happened(n) <= x.now)), at: x.now };
  let P = N.proj;
  if (proj) {
    bad.push(...shape(proj, { m1: 'object', m6: 'object', y1: 'object', up: 'list', down: 'list', flip: 'text', src: 'list', how: 'text' }).map(t => 'proj: ' + t));
    for (const k of ['m1', 'm6', 'y1']) if (!proj[k]) bad.push(`proj: ${k} is missing. New projections start from the new price, so all three are written`);
    P = { ...P, ...proj, px: x.px, at: x.now };
  }
  const text = { ...N, brief, proj: P }, c = bad.length ? { bad: [], old: [], note: [] } : checkNote(sym, text, x.px, x.st, x.today);
  // An old projection may stand while the price moves on. What names a level or a date has to fit today.
  bad.push(...c.bad, ...c.old.filter(t => !t.startsWith('projection price')).map(t => (/support|resistance/.test(t) ? `points, levels: ${t}` : t)), ...style(w));
  return { text, bad, note: proj ? c.note : [] };
}

/** Q: prices by symbol. */
export function patchWeek(W, w, x) {
  w = neat(w);
  const bad = shape(w, { intro: 'text', cal: 'list', 'cal+': 'list', themes: 'list', picks: 'object', order: 'list', facts: 'list' }); if (bad.length) return { bad };
  const picks = new Map(W.picks.map(p => [p.s, p])), touched = Object.keys(w.picks || {});
  for (const s of touched) {
    if (!BY_ID.has(s)) { bad.push(`picks: unknown symbol ${s}`); continue; }
    bad.push(...shape(w.picks[s], Object.fromEntries(['bias', 'conf', 'when', 'head', 'why', 'expect', 'swing'].map(k => [k, 'text']).concat([['src', 'list']]))).filter(t => !/“(above|below|s)”/.test(t)).map(t => `${s}: ${t}`));
    picks.set(s, { ...picks.get(s), ...w.picks[s], s });
  }
  const order = w.order || W.picks.map(p => p.s); for (const s of order) if (!picks.has(s)) bad.push(`order: ${s} is not on the list and has no text`);
  if (!w.order && touched.some(s => !W.picks.some(p => p.s === s))) bad.push('a new symbol needs a place: write “order” with all 20');
  const cal = [...(w.cal || W.cal), ...(w['cal+'] || [])].filter(c => !older(String(c?.t).slice(0, 10), x.today, 3)).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  const text = { ...W, at: x.now, intro: w.intro || W.intro, cal, themes: w.themes || W.themes, picks: order.map(s => picks.get(s)).filter(Boolean) };
  if (!w.intro) bad.push('intro is missing: it says what drives the week as of now');
  // A fact that is new gets the time, so that the texts written before it can be found.
  if (w.facts) { bad.push(...checkFacts(w.facts, x.today)); text.facts = w.facts.map(f => ({ ...f, at: W.facts?.find(o => o.t === f?.t)?.at || x.now })); }
  if (!bad.length) { const c = checkWeek(text, x.Q); bad.push(...c.bad, ...c.old.map(t => `${t}. Write this entry again or take another symbol`)); }
  return { text, bad: [...bad, ...style(w)], note: [] };
}

export function patchMood(T, w, x) {
  w = neat(w);
  const bad = shape(w, { head: 'text', lead: 'text', drives: 'list', up: 'list', down: 'list', polls: 'list', 'polls-': 'list' }); if (bad.length) return { bad };
  for (const k of ['head', 'lead', 'drives', 'up', 'down']) if (!w[k]) bad.push(`${k} is missing`);
  const { polls: more = [], 'polls-': less = [], ...rest } = w, kept = T.polls.filter(p => !less.includes(p.name)), seen = new Set();
  for (const n of less) if (!T.polls.some(p => p.name === n)) bad.push(`polls-: there is no “${n}”`);
  let polls = kept.map(p => more.find(m => m?.name === p.name) || p); for (const p of polls) seen.add(p.name);
  polls.push(...more.filter(m => !seen.has(m?.name)));
  while (polls.length > 6 && polls.some(p => older(p.d, x.today, 45))) polls.splice(polls.findIndex(p => older(p.d, x.today, 45)), 1);
  const text = { ...T, ...rest, polls, at: x.now, score: x.score };
  if (!bad.length) { const c = checkMood(text, x.today); bad.push(...c.bad, ...c.old.filter(t => !t.startsWith('text from'))); }
  return { text, bad: [...bad, ...style(w)], note: [] };
}
