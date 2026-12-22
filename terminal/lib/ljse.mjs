// Ljubljana Stock Exchange, home of Krka and of SBITOP, the index of its most traded shares. It publishes daily values
// from 2018 on, and every trade of a given day. Bars inside the day are built here from those trades.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tzOffset } from '../public/js/data.js';

const REST = 'https://rest.ljse.si/web/Bvt9fe2peQ7pwpyYqODM/', SITE = 'https://ljse.si/json/';     // the addresses behind the site's own pages and CSV buttons
const STORE = new URL('../public/data/bars/', import.meta.url), HERE = new URL('./', import.meta.url);
const YEAR = 250;                                    // trading days of intraday history to keep
const wait = ms => new Promise(r => setTimeout(r, ms));

const clock = sym => { const now = Date.now() / 1000; return now + tzOffset(sym.tz, now); };
const today = sym => new Date(clock(sym) * 1000).toISOString().slice(0, 10);
const dayOf = (sym, t) => new Date((t + tzOffset(sym.tz, t)) * 1000).toISOString().slice(0, 10);
const ago = (day, n) => new Date(Date.parse(day) - n * 864e5).toISOString().slice(0, 10);
const num = s => +String(s).replace(/,/g, '');

const memo = new Map();
/** One request for everybody who asks the same thing within `ms`. An answer only a little older is still handed out while
 *  the next one is on its way, so the list of prices never waits for the slowest source. */
function share(key, ms, make) {
  const old = memo.get(key), age = old ? Date.now() - old.at : Infinity;
  if (age < ms) return old.p;
  const next = { at: Date.now(), p: make() }; memo.set(key, next);
  next.p.catch(() => { if (memo.get(key) === next) { if (old) memo.set(key, old); else memo.delete(key); } });
  return age < ms * 4 ? old.p : next.p;
}
/** How long an answer about today stays good: `ms` while there can be new trades (they come 15 minutes late), else ten minutes. */
function pace(sym, ms) {
  const c = clock(sym), s = c % 86400, d = new Date(c * 1000).getUTCDay();
  return d > 0 && d < 6 && s > sym.open - 600 && s < sym.close + 1800 ? ms : 600e3;
}
/** Work through a list, a few at a time. The answers come in the order of the list. */
async function each(list, n, work) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await work(list[k]); } }));
  return out;
}

/** Daily rows, oldest first. The last field is the number of shares, for the index the turnover in euros. */
const history = (sym, get, from) => share(`history ${sym.isin} ${from}`, 60e3, async () => {
  const index = sym.type === 'index', k = index ? 'value' : 'price';
  const text = await (await get(`${REST}${index ? 'index' : 'security'}-history/XLJU/${sym.isin}/${from}/${today(sym)}/csv?${index ? '' : 'trading_model_id=CT&'}language=EN`)).text();
  const [head, ...rows] = text.trim().split('\n').map(l => l.trim().split(',').map(x => x.replace(/^"|"$/g, '')));
  const [D, O, H, L, C, V] = ['date', `open_${k}`, `high_${k}`, `low_${k}`, `last_${k}`, index ? 'turnover' : 'volume'].map(k => head.indexOf(k));
  return rows.filter(r => +r[C] > 0).map(r => { const c = +r[C], o = +r[O] || c; return [r[D], o, Math.max(+r[H] || c, o, c), Math.min(+r[L] || c, o, c), c, +r[V] || 0]; }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
});

/** Everything that happened on a day: [time, price, shares], for the index [time, value, euros]. A finished day never changes, so it is asked for once. */
function trades(sym, day, get, fresh = 15e3) {
  const past = day < today(sym);
  return share(`trades ${sym.isin} ${day}${past ? '' : ' so far'}`, past ? Infinity : pace(sym, fresh), () => (sym.type === 'index' ? indexDay : readDay)(sym, day, get));
}
/** Turns "09:14:54" on a day in Ljubljana into epoch seconds. */
function timer(sym, day) {
  const midnight = Date.parse(day + 'T00:00:00Z') / 1000, off = tzOffset(sym.tz, midnight + 43200);
  return hms => { const [h, m, s] = hms.split(':').map(Number); return midnight + h * 3600 + m * 60 + s - off; };
}
async function readDay(sym, day, get) {
  const j = await (await get(`${SITE}TradesFormatted?isin=${sym.isin}&dt=${day}&lng=en`)).json(), at = timer(sym, day);
  return (j.rows || []).filter(r => !/BLOCK|CANC/.test(r.flags)).map(r => [at(r.execution_time), num(r.price), num(r.quantity)]).filter(r => r[1] > 0).sort((a, b) => a[0] - b[0]);
}

// ---------------------------------------------------------------- the index

/** The shares in the index: how many of each count, and the last price. The exchange changes them four times a year. */
const members = (sym, get) => share('members ' + sym.isin, 6e5, async () => (await (await get(`${SITE}IndexComposition?isin=${sym.isin}&lng=en`)).json()).rows
  .map(r => ({ isin: r.isin, name: String(r.name || r.symbol || '').replace(/\p{L}{4,}/gu, w => w[0] + w.slice(1).toLowerCase()), n: num(r.quantity) * num(r.free_float_factor) * num(r.weighting_factor), last: num(r.last_price) })));
/** What every share stood at when a day ended, whether it traded or not. */
const closes = (day, get) => share('closes ' + day, Infinity, async () => new Map((await (await get(`${REST}price-list/XLJU/${day}/json?language=EN`)).json()).securities.map(r => [r.isin, num(r.close_price)])));
/** The index once a minute, only for today. */
async function minutes(sym, day, get) {
  const at = timer(sym, day), j = await (await get(`${SITE}WebHomeData`)).json(), moves = j.indices?.find(x => x.isin === sym.isin)?.moves || [];
  return moves.filter(m => m.x.startsWith(day)).map(m => [at(m.x.slice(11)), num(m.y), 0]);
}

/** SBITOP is a sum: price times number of shares for all its members, divided by one figure that follows from any official
 *  close. So its value after every single trade can be worked out, also for days when the exchange shows only the close.
 *  start: the members' closes before the day. before: the index at that moment. day: its official row, once the day is over. */
export function indexPath(basket, start, lists, before, day) {
  // The list of members counts today's shares. Prices from before a share split are brought to the same unit.
  const unit = (p, ref) => { const r = p / ref; return r > 1.8 ? p / Math.round(r) : r < 0.55 ? p * Math.round(1 / r) : p; };
  const px = basket.map((m, i) => unit(start.get(m.isin) || lists[i][0]?.[1] || m.last, m.last));
  const all = lists.flatMap((l, i) => l.map(([t, p, n]) => [t, i, unit(p, basket[i].last), p * n])).sort((a, b) => a[0] - b[0]);
  let sum = basket.reduce((s, m, i) => s + m.n * px[i], 0); const k = before / sum;
  const out = all.map(([t, i, p, eur]) => { sum += basket[i].n * (p - px[i]); px[i] = p; return [t, sum, eur]; });
  const drift = day ? day[4] / sum - k : 0;                                 // zero, unless the members have changed since
  out.forEach((x, i) => { x[1] = +(x[1] * (k + drift * (i + 1) / out.length)).toFixed(2); });
  if (day && out.length) {
    // Trades of the same second may have been counted in another order. The official open, high, low and close are the last word.
    const [, o, h, l, c] = day;
    out[0][1] = o; out.at(-1)[1] = c;
    for (const x of out) x[1] = Math.min(h, Math.max(l, x[1]));
    for (const [v, s] of [[h, 1], [l, -1]]) if (out.length > 2 && !out.some(x => x[1] === v)) out.slice(1, -1).reduce((a, x) => (s * x[1] > s * a[1] ? x : a))[1] = v;
  }
  return out;
}
async function indexDay(sym, day, get) {
  const past = day < today(sym), over = past || clock(sym) % 86400 > sym.close + 1800;
  const work = async () => {
    const own = await history(sym, get, past ? '2018-01-01' : ago(day, 20)), before = own.findLast(r => r[0] < day);
    const [basket, start] = await Promise.all([members(sym, get), closes(before[0], get)]);
    const lists = await each(basket, 4, m => trades({ ...sym, type: 'stock', isin: m.isin }, day, get, 60e3));
    return indexPath(basket, start, lists, before[4], over && own.find(r => r[0] === day));
  };
  if (past) return work();
  // Today there is a second opinion. If the two disagree, the exchange's own numbers count. They lack only the turnover.
  const [own, mine] = await Promise.all([share(`minutes ${day}`, pace(sym, 60e3), () => minutes(sym, day, get)).catch(() => []), work().catch(() => [])]);
  const end = own.at(-1), same = end && mine.findLast(r => r[0] < end[0] + 60);
  return end && !(Math.abs(same?.[1] / end[1] - 1) < 0.005) ? own : mine;
}

// ---------------------------------------------------------------- announcements

const text = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&(quot|apos|lt|gt|nbsp|amp);/g, (_, k) => ({ quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', amp: '&' })[k]).replace(/\s+/g, ' ').trim();
/** What one company has announced through the exchange, newest first. A notice that comes back every week is listed once. */
const notices = (sym, isin, name, get) => share('notices ' + isin, 9e5, async () => {
  const page = await (await get(`https://ljse.si/en/papir-311/310?isin=${isin}&tab=stock_news`)).text(), out = [];
  for (const [, m, d, y, time, url, title] of page.matchAll(/<li>(\d\d)\/(\d\d)\/(\d{4}) (\d\d:\d\d)<\/li><li[^>]*><a href='(https:[^']+)'[^>]*>([^<]+)<\/a>/g)) {
    const h = text(title); if (!out.some(n => n.h === h)) out.push({ h, src: name, url: text(url), t: timer(sym, `${y}-${m}-${d}`)(time + ':00') });
  }
  return out;
});
/** Headlines for a share are its own announcements, for the index those of all members, without the purely formal ones. */
export async function ljseNews(sym, get) {
  if (sym.type !== 'index') return (await notices(sym, sym.isin, sym.name, get)).slice(0, 8);
  const all = await each(await members(sym, get), 4, m => notices(sym, m.isin, m.name, get).catch(() => []));
  return all.flat().filter(n => !/treasury shares|financial calendar|governance policy|conference call/i.test(n.h)).sort((a, b) => b.t - a.t).slice(0, 10);
}

// ---------------------------------------------------------------- bars and quotes

function build(list, sec) {
  const out = [];
  for (const [t, p, q] of list) {
    const k = Math.floor(t / sec) * sec, b = out[out.length - 1];
    if (b && b[0] === k) { b[2] = Math.max(b[2], p); b[3] = Math.min(b[3], p); b[4] = p; b[5] += q; } else out.push([k, p, p, p, p, q]);
  }
  return out;
}
function merge(rows, sec) {
  const out = [];
  for (const r of rows) {
    const k = Math.floor(r[0] / sec) * sec, b = out[out.length - 1];
    if (b && b[0] === k) { b[2] = Math.max(b[2], r[2]); b[3] = Math.min(b[3], r[3]); b[4] = r[4]; b[5] += r[5]; } else out.push([k, ...r.slice(1)]);
  }
  return out;
}
/** Five-minute bars already on disk: from the last start, or the year of the index that comes with the program (it would take 2,500 requests to collect). */
async function known(sym) {
  const read = dir => readFile(new URL(`${sym.s}-5m.csv`, dir), 'utf8').catch(() => '');
  return (await read(STORE) || await read(HERE)).trim().split('\n').slice(1).filter(Boolean).map(l => l.split(',').map(Number));
}

/** Same rows as the other feed: [time, open, high, low, close, volume]. */
export async function ljseBars(sym, base, tail, get) {
  const now = today(sym);
  if (base === '1d') {
    const [done, live] = await Promise.all([history(sym, get, tail ? ago(now, 20) : '2018-01-01'), trades(sym, now, get).catch(() => [])]), d = done.map(r => [...r]);
    if (live.length && d.at(-1)?.[0] !== now) d.push([now, ...build(live, 864000)[0].slice(1)]);
    return d;
  }
  if (tail) return build(await trades(sym, now, get), base === '1h' ? 3600 : 300);
  // Only days that are not on disk yet are asked for. The last stored day is asked again: it may have been cut short.
  const have = await known(sym), last = have.length ? dayOf(sym, have.at(-1)[0]) : '', old = have.filter(r => dayOf(sym, r[0]) < last);
  const days = (await history(sym, get, '2018-01-01')).slice(-YEAR).map(r => r[0]).filter(d => d >= last && d < now).concat(now), many = days.length > 3;
  const got = await each(days, sym.type === 'index' ? 1 : 4, async d => { const l = await trades(sym, d, get); if (many) await wait(80); return build(l, 300); });
  const rows = [...old, ...got.flat()];
  if (many) await mkdir(STORE, { recursive: true }).then(() => writeFile(new URL(`${sym.s}-5m.csv`, STORE), 't,o,h,l,c,v\n' + rows.map(r => r.map(x => +x.toFixed(2)).join(',')).join('\n') + '\n')).catch(() => {});     // a year of days takes a while: ask for them once
  return base === '1h' ? merge(rows, 3600) : rows;
}

export async function ljseQuote(sym, get) {
  const now = today(sym), [d, live] = await Promise.all([history(sym, get, ago(now, 20)), trades(sym, now, get).catch(() => [])]);
  const done = d.filter(r => r[0] < now), prev = done.at(-1);
  if (live.length) return { p: live.at(-1)[1], pc: prev[4], t: live.at(-1)[0], path: [prev[4], ...build(live, 300).map(b => b[4])] };
  return { p: prev[4], pc: done.at(-2)[4], t: Date.parse(prev[0] + 'T14:30:00Z') / 1000, path: done.map(r => r[4]) };
}
