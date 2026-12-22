// Ljubljana Stock Exchange, Krka's home market. It publishes daily prices from 2018 on, and every trade
// of a given day. Intraday bars are built here from those trades.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tzOffset } from '../public/js/data.js';

const DAILY = 'https://rest.ljse.si/web/Bvt9fe2peQ7pwpyYqODM/security-history/XLJU';     // the address behind the site's own CSV button
const TRADES = 'https://ljse.si/json/TradesFormatted';
const STORE = new URL('../public/data/bars/', import.meta.url);
const YEAR = 250;                                    // trading days of intraday history to keep
const wait = ms => new Promise(r => setTimeout(r, ms));

const today = sym => { const now = Date.now() / 1000; return new Date((now + tzOffset(sym.tz, now)) * 1000).toISOString().slice(0, 10); };
const dayOf = (sym, t) => new Date((t + tzOffset(sym.tz, t)) * 1000).toISOString().slice(0, 10);

async function history(sym, get, from) {
  const text = await (await get(`${DAILY}/${sym.isin}/${from}/${today(sym)}/csv?trading_model_id=CT&language=EN`)).text();
  const [head, ...rows] = text.trim().split('\n').map(l => l.trim().split(',').map(x => x.replace(/^"|"$/g, '')));
  const at = k => head.indexOf(k), [D, O, H, L, C, V] = ['date', 'open_price', 'high_price', 'low_price', 'last_price', 'volume'].map(at);
  return rows.filter(r => +r[C] > 0).map(r => { const c = +r[C], o = +r[O] || c; return [r[D], o, Math.max(+r[H] || c, o, c), Math.min(+r[L] || c, o, c), c, +r[V] || 0]; }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

const past = new Map();                              // finished days never change, so each is asked for once
function trades(sym, day, get) {
  if (past.has(day)) return past.get(day);
  const p = readDay(sym, day, get);
  if (day < today(sym)) { past.set(day, p); p.catch(() => past.delete(day)); }
  return p;
}
async function readDay(sym, day, get) {
  const j = await (await get(`${TRADES}?isin=${sym.isin}&dt=${day}&lng=en`)).json(), num = s => +String(s).replace(/,/g, '');
  const midnight = Date.parse(day + 'T00:00:00Z') / 1000, off = tzOffset(sym.tz, midnight + 43200);
  return (j.rows || []).filter(r => !/BLOCK/.test(r.flags)).map(r => { const [h, m, s] = r.execution_time.split(':').map(Number); return [midnight + h * 3600 + m * 60 + s - off, num(r.price), num(r.quantity)]; }).filter(r => r[1] > 0).sort((a, b) => a[0] - b[0]);
}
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
const known = async sym => (await readFile(new URL(`${sym.s}-5m.csv`, STORE), 'utf8').catch(() => '')).trim().split('\n').slice(1).filter(Boolean).map(l => l.split(',').map(Number));

/** Same rows as the other feed: [time, open, high, low, close, volume]. */
export async function ljseBars(sym, base, tail, get) {
  const now = today(sym);
  if (base === '1d') {
    const from = tail ? new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10) : '2018-01-01';
    const [d, live] = await Promise.all([history(sym, get, from), trades(sym, now, get).catch(() => [])]);
    if (live.length && d.at(-1)?.[0] !== now) d.push([now, ...build(live, 864000)[0].slice(1)]);
    return d;
  }
  if (tail) return build(await trades(sym, now, get), base === '1h' ? 3600 : 300);
  // Only days that are not on disk yet are asked for. The last stored day is asked again: it may have been cut short.
  const have = await known(sym), last = have.length ? dayOf(sym, have.at(-1)[0]) : '', old = have.filter(r => dayOf(sym, r[0]) < last);
  const days = (await history(sym, get, '2018-01-01')).slice(-YEAR).map(r => r[0]).filter(d => d >= last && d < now).concat(now), many = days.length > 3, got = new Map();
  await Promise.all(Array.from({ length: 4 }, async () => { while (days.length) { const d = days.shift(), n = past.has(d); got.set(d, build(await trades(sym, d, get), 300)); if (!n) await wait(80); } }));
  const rows = [...old, ...[...got.keys()].sort().flatMap(d => got.get(d))];
  if (many) await mkdir(STORE, { recursive: true }).then(() => writeFile(new URL(`${sym.s}-5m.csv`, STORE), 't,o,h,l,c,v\n' + rows.map(r => r.join(',')).join('\n') + '\n')).catch(() => {});     // a year of days takes a while: ask for them once
  return base === '1h' ? merge(rows, 3600) : rows;
}

export async function ljseQuote(sym, get) {
  const now = today(sym), [d, live] = await Promise.all([history(sym, get, new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10)), trades(sym, now, get).catch(() => [])]);
  const done = d.filter(r => r[0] < now), prev = done.at(-1);
  if (live.length) return { p: live.at(-1)[1], pc: prev[4], t: live.at(-1)[0], path: [prev[4], ...build(live, 300).map(b => b[4])] };
  return { p: prev[4], pc: done.at(-2)[4], t: Date.parse(prev[0] + 'T14:30:00Z') / 1000, path: done.map(r => r[4]) };
}
