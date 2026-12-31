// Which texts the hourly update should write again. A text gets points for its age, for how far the price has moved since, for news
// that names it, for events that have happened and for levels the price has passed. With one point it is due. Age alone makes a text
// due after about a day for the main symbols, a day and a half for the weekly list and two and a half days for the others.

import { tzOffset } from '../public/js/data.js';
import { crossed, pierced } from './checks.mjs';
import { about, matters } from './wire.mjs';

const NY = 'America/New_York';
/** Days without US trading apart from weekends. */
const CLOSED = new Set(`2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24
2028-01-17 2028-02-21 2028-04-14 2028-05-29 2028-06-19 2028-07-04 2028-09-04 2028-11-23 2028-12-25`.split(/\s+/));
/** The clock in New York: day, hour with its fraction, weekday from 0 for Sunday. */
export function ny(ms) {
  const d = new Date(ms + tzOffset(NY, ms / 1000) * 1000);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours() + d.getUTCMinutes() / 60, wd: d.getUTCDay() };
}
export const trades = (day, wd = new Date(day + 'T12:00:00Z').getUTCDay()) => wd % 6 !== 0 && !CLOSED.has(day);
/** A clock time in New York as epoch milliseconds. */
export const nyAt = (day, hour) => { const t = Date.parse(day + 'T00:00:00Z') / 1000 + hour * 3600; return (t - tzOffset(NY, t)) * 1000; };

/** Hours between two moments. While the US exchanges are closed for the day, news is thin, so such an hour counts for a quarter. */
export function age(from, to, always = false) {
  let h = 0;
  for (let t = from; t < to; t += 36e5) { const step = Math.min(1, (to - t) / 36e5), n = ny(t); h += step * (always || trades(n.day, n.wd) ? 1 : 0.25); }
  return h;
}

// ---------------------------------------------------------------- one symbol

const own = e => /results|earnings|deliver|locked shares|sales for|preliminary/i.test(e);
/** Events of the whole market: listed by several symbols in the same words, and not each company’s own results. */
export function common(notes) {
  const n = new Map(), key = x => `${x.d} ${x.e.toLowerCase().slice(0, 18)}`;
  for (const N of notes) for (const x of N?.brief?.next || []) n.set(key(x), (n.get(key(x)) || 0) + 1);
  return x => !own(x.e) && n.get(key(x)) > 2;
}
/** When an event has happened: at the time it names, else for results after the US close, for the rest around noon in New York. */
export function happened(x) { const m = /(\d{1,2}):(\d\d)/.exec(x.e); return nyAt(x.d, m ? +m[1] + m[2] / 60 : own(x.e) ? 16.4 : 11); }

/** What was decided after a text was written, although the text speaks of it: it may still wait for it. */
export const overtaken = (facts, at, parts) => { const t = parts.filter(Boolean).join('\n').toLowerCase(); return (facts || []).filter(f => f.at > at && f.k.some(k => t.includes(k.toLowerCase()))); };

const PACE = { core: 22, pick: 30, rest: 60 };                                                 // hours that count as one point
const WIDE = new Set(['NQ', 'ES', 'YM', 'RTY', 'GC', 'US10Y', 'DXY', 'EURUSD', 'VIX']);      // these live from the data of the whole economy
/**
 * N: the notes. x: { now, px, then: the price when the briefing was written, vol: a year’s volatility, heads: headlines, macro: from common(), pick: on the weekly list, facts: what has been decided,
 *   since: { hi, lo, record, low }: its range after the briefing was written, and if that set a record or the lowest price in a year }.
 * Returns { score, why, proj }: points, the reasons in words, and what speaks for new projections.
 */
export function need(sym, N, x) {
  const B = N?.brief, P = N?.proj; if (!B || !P) return { score: 9, why: ['no text yet'], proj: 'none yet' };
  const at = Date.parse(B.at) || +B.at, pAt = Date.parse(P.at) || +P.at, why = [], day = x.vol / Math.sqrt(252), hours = age(at, x.now, sym.type === 'crypto');
  let score = hours / (sym.group === 'Core' ? PACE.core : x.pick ? PACE.pick : PACE.rest);
  const drift = x.then > 0 && x.px > 0 ? Math.log(x.px / x.then) / day : 0;
  if (Math.abs(drift) > 0.4) { score += Math.min(1.5, (Math.abs(drift) - 0.4) * 0.5); if (Math.abs(drift) > 0.7) why.push(`price ${drift > 0 ? '+' : '−'}${Math.abs((x.px / x.then - 1) * 100).toFixed(1)}% since the text, ${Math.abs(drift).toFixed(1)} times a normal day`); }
  const fresh = (x.heads || []).filter(n => n.t * 1000 > at && about(sym, n)), big = fresh.filter(matters);
  score += Math.min(0.3, fresh.length * 0.06) + (big.length ? 0.35 : 0); if (big.length) why.push(`${big.length} new headline${big.length > 1 ? 's' : ''} that may matter`);
  const past = (B.next || []).filter(n => { const t = happened(n); return t <= x.now && t > at; }), mine = past.filter(n => !x.macro(n)), all = past.filter(n => x.macro(n));
  if (mine.length) { score += 1.2; why.push(`happened: ${mine.map(n => n.e).join('; ')}`); }
  if (all.length) { score += WIDE.has(sym.s) ? 0.9 : 0.2; if (WIDE.has(sym.s)) why.push(`happened: ${all.map(n => n.e).join('; ')}`); }
  const S = x.since, gone = [...crossed(B.points, x.px), ...(S ? pierced(B.points, x.px, S.hi, S.lo) : [])]; score += Math.min(3, gone.length) * 0.15; if (gone.length) why.push(gone.join(', '));
  if (S?.record || S?.low) { score += 0.6; why.push(S.record ? `a new record since the text: ${S.hi}` : `the lowest price in a year since the text: ${S.lo}`); }
  const late = overtaken(x.facts, at, [B.bottom, ...B.points, ...(B.next || []).map(n => `${n.e} ${n.note || ''}`), ...(B.news || []).map(n => n.h)]), open = overtaken(x.facts, pAt, [...['m1', 'm6', 'y1'].map(k => P[k].why), ...P.up, ...P.down, P.flip]);
  if (late.length) { score += 0.6; why.push(`decided since the text: ${late.map(f => f.t).join(' ')}`); }
  if (hours > 20) why.push(`${Math.round((x.now - at) / 36e5)} hours old`);
  const month = x.vol * Math.sqrt(21 / 252), move = Math.log(x.px / P.px), old = (x.now - pAt) / 864e5;
  const proj = mine.some(n => own(n.e) && happened(n) > pAt) ? 'results are out' : x.px <= P.m1.bear || x.px >= P.m1.bull ? 'the price has left the one-month range' : Math.abs(move) > month * 0.5 ? `the price has moved ${((x.px / P.px - 1) * 100).toFixed(1)}%` : open.length ? `they still wait for something that has been decided: ${open.map(f => f.t).join(' ')}` : old > 10 ? `${Math.round(old)} days old` : '';
  return { score: score + (open.length ? 0.7 : proj ? 0.2 : 0), why, proj };
}

// ---------------------------------------------------------------- the whole page

/** When the US exchanges closed for the last time. */
export function lastClose(now) { for (let t = now; ; t -= 864e5) { const d = ny(t).day, c = nyAt(d, 16); if (trades(d) && c <= now) return c; } }
/** Is a new version of the page with complete files due? Once after every US trading day, in the quiet hours of New York, or at any hour if that failed. */
export const fullDue = (base, now) => { const c = lastClose(now), h = ny(now).hour; return base < c && (h >= 22 || h < 2 || now - c > 12 * 36e5); };
/** The weekly list: new on Sunday, looked through before every US trading day. Returns 'new', 'check' or ''. */
export function weekDue(at, now) {
  const n = ny(now);
  if (n.wd === 0 && n.hour >= 11 && at < nyAt(n.day, 11)) return 'new';
  if (now - at > 5 * 864e5) return 'new';
  return trades(n.day, n.wd) && n.hour >= 7 && at < nyAt(n.day, 5) ? 'check' : '';
}
/** The text on sentiment: before the open and after the close of every trading day, or when the score has moved. */
export function moodDue(at, was, score, now, zone) {
  const n = ny(now);
  if (trades(n.day, n.wd)) for (const h of [7.5, 16.5]) if (n.hour >= h && at < nyAt(n.day, h)) return h > 12 ? 'the US market has closed' : 'before the US open';
  if (now - at > 4 * 864e5) return 'four days old';
  if (was >= 0 && score >= 0 && (Math.abs(score - was) >= 8 || (zone(score) !== zone(was) && Math.abs(score - was) >= 3))) return `the score went from ${Math.round(was)} to ${Math.round(score)}`;
  return '';
}
