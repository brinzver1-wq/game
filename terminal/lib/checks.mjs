// Checks for the texts: briefings with projections, the weekly list and the text on sentiment. scripts/check.mjs looks at all of
// them, the hourly update at those it has just written. Each check returns { bad, old, note }: what is wrong, what time has
// overtaken, and what is unusual enough to need a reason in the text.

import { BY_ID, SYMBOLS } from '../public/js/symbols.js';
import { HORIZON } from '../public/js/stats.js';
import * as AI from '../public/js/ai.js';

const https = u => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/?\S*$/i.test(u || ''), isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));

/** Every string in a text except the links, with the way to it. */
function* prose(x, at = '') {
  if (typeof x === 'string') yield [at, x]; else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (k !== 'url' && k !== 'at') yield* prose(v, at ? `${at}.${k}` : k);
}
/** What the check of the page would cut off or change. The hourly texts go through that check, so nothing may be lost there. */
function* lost(a, b, at = '') {
  if (a && typeof a === 'object') { for (const k of Object.keys(a)) if (k !== 'at' && k !== 'score') yield* lost(a[k], b?.[k], at ? `${at}.${k}` : k); } else if (a !== b) yield `${at}: the page shows ${b === undefined ? 'nothing of it' : `“${String(b).slice(-40)}”`}. It is too long, one too many or of the wrong kind`;
}
const through = (bad, clean, x) => { let c = null; try { c = clean(); } catch { bad.push('the page would refuse this text: something it needs is missing or has the wrong form'); return; } bad.push(...lost(x, c)); };
/** House style, for texts that were just written. */
export function style(x) {
  const bad = [];
  for (const [at, t] of prose(x)) {
    if (/\w'\w|\s'|"/.test(t)) bad.push(`${at}: straight quotation marks. Write ’ and “ ”`);
    if (/—|…|\.\.\./.test(t)) bad.push(`${at}: no long dashes and no dots for something left out`);
    if (/!/.test(t)) bad.push(`${at}: no exclamation marks`);
    if (/\b(NaN|undefined|null|TODO|lorem|placeholder)\b/i.test(t)) bad.push(`${at}: unfinished text`);
    if (/\*\*|^#|\]\(|<\/?[a-z]+>/m.test(t)) bad.push(`${at}: plain text only, no markup`);
  }
  return bad;
}

/** The prices named in "Levels: support at … Resistance at …", without what stands in brackets. */
export function levelsOf(points) {
  const t = points?.find(p => /^Levels\b/.test(p)) || '', [low, high = ''] = t.replace(/\([^)]*\)/g, '').split(/Resistance/i);
  const nums = x => [...x.matchAll(/(?<![\d.,])(\d[\d,]*(?:\.\d+)?)(?![\d]*(?: (?:January|February|March|April|May|June|July|August|September|October|November|December|days?)\b))/g)].map(m => +m[1].replace(/,/g, '')).filter(v => v > 0);
  return { low: nums(low), high: nums(high) };
}
/** Levels that the price has gone through since they were written. Only prices of a sensible size count. */
export function crossed(points, px) {
  const near = v => v > px / 3 && v < px * 3, L = levelsOf(points);
  return [...L.low.filter(v => near(v) && v > px * 1.0005).map(v => `support ${v} is above the price`), ...L.high.filter(v => near(v) && v < px * 0.9995).map(v => `resistance ${v} is below the price`)];
}
/** Levels that were broken after the text was written, although the price is back now. hi, lo: its range since then. */
export function pierced(points, px, hi, lo) {
  const near = v => v > px / 3 && v < px * 3, L = levelsOf(points);
  return [...L.low.filter(v => near(v) && v <= px * 1.0005 && v > lo * 1.002).map(v => `support ${v} was broken, the price went down to ${lo}`), ...L.high.filter(v => near(v) && v >= px * 0.9995 && v < hi * 0.998).map(v => `resistance ${v} was broken, the price went up to ${hi}`)];
}

/** px: the price now. st: its daily statistics. today: the day of the prices. */
export function checkNote(sym, N, px, st, today) {
  const bad = [], old = [], note = [], B = N?.brief, P = N?.proj;
  if (!B?.bottom || !(B.points?.length >= 3)) bad.push('briefing is thin');
  if (!(B?.news?.length >= 4)) bad.push(`only ${B?.news?.length || 0} news items`);
  const seen = new Set();
  for (const n of B?.news || []) {
    if (!https(n.url)) bad.push(`bad link: ${n.h}`);
    if (!isDay(n.d) || n.d > today) bad.push(`bad date ${n.d}: ${n.h}`);
    if (![1, 0, -1].includes(n.imp) || !n.why || !n.src) bad.push(`incomplete: ${n.h}`);
    if (seen.has(n.h)) bad.push(`twice: ${n.h}`); seen.add(n.h);
  }
  for (const n of B?.next || []) if (!isDay(n.d)) bad.push(`bad date ${n.d}: ${n.e}`); else if (n.d < today) old.push(`"coming up" is in the past: ${n.d} ${n.e}`);
  if (B) { through(bad, () => AI.cleanBrief(B), B); old.push(...crossed(B.points, px)); }
  if (!P) { bad.push('no projections'); return { bad, old, note }; }
  if (Math.abs(P.px / px - 1) > 0.03) old.push(`projection price ${P.px} against ${px} now`);
  let prev = 0;
  for (const [k, H] of Object.entries(HORIZON)) {
    const x = P[k]; if (!x) { bad.push(`no ${k}`); continue; }
    if (!(x.bear < x.base && x.base < x.bull)) bad.push(`${k}: cases out of order`);
    if (x.p?.reduce((a, c) => a + c, 0) !== 100) bad.push(`${k}: chances add to ${x.p?.reduce((a, c) => a + c, 0)}`);
    if (!(x.why?.length > 120)) bad.push(`${k}: explanation too short`);
    const w = x.bull - x.bear; if (w <= prev) bad.push(`${k}: range is not wider than the one before`); prev = w;
    const [lo, hi] = st.range(H.days), r = v => Math.log(v / px) / (st.vol * Math.sqrt(H.days / 252));
    if (r(x.bear) < -1.6 || r(x.bear) > -0.4 || r(x.bull) > 1.9 || r(x.bull) < 0.4) note.push(`${k}: bear ${r(x.bear).toFixed(2)}σ, bull ${r(x.bull).toFixed(2)}σ (1σ is ${lo.toFixed(Math.min(sym.dec, 3))} to ${hi.toFixed(Math.min(sym.dec, 3))})`);
  }
  if (!P.src?.length || P.src.some(x => !https(x.url))) bad.push('projections: source missing or bad link');
  through(bad, () => AI.cleanProj(P, P.px), P);
  return { bad, old, note };
}

/** What has been decided and concerns many symbols. The page doesn't show it: the texts are written from it. */
export function checkFacts(list, today = '9999') {
  if (!Array.isArray(list) || list.length < 4 || list.length > 12) return ['facts: 4 to 12 entries'];
  return list.flatMap((f, i) => [
    !(/^\d{4}-\d{2}-\d{2}$/.test(f?.d) && f.d <= today) && `facts ${i + 1}: d is the day it was decided, such as 2026-12-23, and not a day ahead`,
    !(typeof f?.t === 'string' && f.t.length > 19 && f.t.length < 241) && `facts ${i + 1}: t is one sentence of at most 200 characters`,
    !(Array.isArray(f?.k) && f.k.length && f.k.every(w => typeof w === 'string' && w.trim().length > 3)) && `facts ${i + 1}: k is a list of words by which an old text gives itself away, 4 letters or more each`,
  ].filter(Boolean));
}
/** Q: the prices by symbol. */
export function checkWeek(week, Q) {
  const { facts, ...W } = week || {};
  const bad = [], old = [], note = [];
  if (W?.picks?.length !== 20) bad.push(`${W?.picks?.length || 0} picks instead of 20`);
  if (!W?.intro) bad.push('no introduction');
  if (new Set(W?.picks?.map(p => p.s)).size !== W?.picks?.length) bad.push('a symbol appears twice');
  for (const p of W?.picks || []) {
    const px = Q[p.s]?.p;
    if (!BY_ID.has(p.s)) { bad.push(`unknown ${p.s}`); continue; }
    if (!(p.below < p.above)) bad.push(`${p.s}: levels ${p.below} and ${p.above}`);
    else if (!(p.below < px && px < p.above)) old.push(`${p.s}: price ${px} is not between ${p.below} and ${p.above}`);
    if (!p.head || !p.why || !p.expect || !p.when || !p.swing || !p.src?.length) bad.push(`${p.s}: incomplete`);
    if (!['up', 'down', 'both'].includes(p.bias) || !['high', 'medium', 'low'].includes(p.conf)) bad.push(`${p.s}: direction “${p.bias}”, confidence “${p.conf}”`);
    for (const x of p.src || []) if (!https(x.url)) bad.push(`${p.s}: bad link`);
  }
  for (const c of W?.cal || []) if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(c.t) || !c.name) bad.push(`calendar: ${c.t} ${c.name}`);
  if (week) through(bad, () => AI.cleanWeek(W, SYMBOLS.map(s => s.s + ' ').join('\n')), W);
  if (facts) bad.push(...checkFacts(facts));
  return { bad, old, note };
}

export function checkMood(T, today) {
  const bad = [], old = [], note = [];
  if (new Date(T.at).toISOString().slice(0, 10) !== today) old.push(`text from ${new Date(T.at).toISOString().slice(0, 10)}`);
  if (!(T.drives?.length >= 3) || T.drives.some(d => ![1, 0, -1].includes(d.dir) || !d.src?.length || d.src.some(x => !https(x.url)))) bad.push('a reason without direction or source');
  if (!T.up?.length || !T.down?.length || !(T.polls?.length >= 6)) bad.push('text is thin');
  for (const p of T.polls || []) {
    if (!isDay(p.d) || p.d > today || !https(p.url) || !p.src || !p.val || !p.note || !['fear', 'neutral', 'greed'].includes(p.tone)) bad.push(`survey incomplete: ${p.name} ${p.d}`);
    else if (Date.parse(today) - Date.parse(p.d) > 45 * 864e5) old.push(`survey older than 45 days: ${p.name} ${p.d}`);
  }
  through(bad, () => AI.cleanMood(T), T);
  return { bad, old, note };
}
