// The hourly update of the online page, run by a scheduled Claude session. REFRESH.md says how the steps follow each other.
//   node scripts/hourly.mjs start FILE ...    new prices, headlines and sentiment numbers as documents for the page's database, and the texts that are due
//   node scripts/hourly.mjs show SYMBOL ...   what is needed to write about a symbol, or about "week" or "mood"
//   node scripts/hourly.mjs texts             checks .fresh/write.json and turns it into documents
//   node scripts/hourly.mjs full 1, full 2    once a day: the calls for a new version of the page with complete files
// FILE: what the artifact tools have saved, in any order: the page's manifest.json, facts.json and mood.json, the five-minute bars of KRKG and SBITOP,
// and the listings of the collections "live" and "texts".

import { spawn, spawnSync } from 'node:child_process';
import { readFile, writeFile, mkdir, rm, readdir, stat, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SYMBOLS, BY_ID } from '../public/js/symbols.js';
import { parseBars, tradeDay } from '../public/js/data.js';
import { dailyStats } from '../public/js/stats.js';
import { ZONES, zone, tailOf, score as moodScore } from '../public/js/moodmath.js';
import { heap } from '../lib/feeds.mjs';
import { pick, about, matters } from '../lib/wire.mjs';
import { need, common, fullDue, lastClose, weekDue, moodDue, trades, ny } from '../lib/due.mjs';
import { noteTodo, weekTodo, moodTodo, markets, stands } from '../lib/todo.mjs';
import { patchNote, patchWeek, patchMood } from '../lib/patch.mjs';
import { nyClock } from '../lib/sheet.mjs';

const [what = '', ...args] = process.argv.slice(2), HOME = fileURLToPath(new URL('..', import.meta.url)), DATA = HOME + 'public/data/', FRESH = HOME + '.fresh/';
const SLUG = 'ccaacd63-b850-48a9-bbee-fa30e19e47ee', ROOM = 230e3, CALL = 900e3, BASES = ['5m', '1h', '1d'], HOME_MADE = ['KRKG', 'SBITOP'];
// Node uses the proxy of a cloud session only when it is told to.
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) process.exit(spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' } }).status ?? 1);

const read = f => readFile(f, 'utf8').catch(() => null), json = async f => { try { return JSON.parse(await read(f)); } catch { return null; } };
const put = (f, x) => writeFile(f, typeof x === 'string' ? x : JSON.stringify(x)), size = x => Buffer.byteLength(typeof x === 'string' ? x : JSON.stringify(x));
const time = x => (typeof x === 'number' ? x : Date.parse(x) || 0), say = (...t) => console.log(...t), pct = (a, b) => `${a >= b ? '+' : '−'}${Math.abs((a / b - 1) * 100).toFixed(1)}%`;
const outer = q => q?.x ?? q?.p, iso = t => new Date(t * 1000).toISOString().slice(0, 10), noteAt = N => Math.max(time(N?.brief?.at), time(N?.proj?.at));
const stop = t => { say(t); process.exit(1); };

// ---------------------------------------------------------------- what the page has

/** The saved files, told apart by what is in them. */
async function sort(files) {
  const got = { docs: new Map(), csv: {} };
  const take = o => { if (o?.id && o.version > 0) { const old = got.docs.get(o.id); if (!(old?.version > o.version)) got.docs.set(o.id, { version: o.version, data: o.data }); } else if (o?.at > 0 && o.q?.NVDA) got.man = o; else if (o?.NVDA?.at && o.NVDA.sh) got.facts = o; else if (o?.at > 0 && o.step?.length && o.raw) got.mood = o; };
  for (const f of files) {
    const t = await read(f); if (t === null) { say(`Not found: ${f}`); continue; }
    if (t.startsWith('t,o,h,l,c,v\n')) { const last = +t.trim().split('\n').at(-1).split(',')[4], s = /SBITOP|KRKG/.exec(f)?.[0] || (last > 1000 ? 'SBITOP' : 'KRKG'); got.csv[s] = t; continue; }
    try { take(JSON.parse(t)); } catch { for (const l of t.split('\n')) if (l[0] === '{') try { take(JSON.parse(l)); } catch { /* not a document */ } }
  }
  return got;
}
const KEYS = { live: /^(quotes|score|news|bars-\d+)$/, texts: /^(week|mood|[A-Z][A-Z0-9]*)$/ };
const place = id => (KEYS.live.test(id) ? 'live/' : KEYS.texts.test(id) ? 'texts/' : null);

// ---------------------------------------------------------------- the documents

/** The end of every series, from a little before the page's own files stop. b: { "NVDA|5m": rows }, spread over documents of a size the database takes. */
async function tails(published) {
  const all = [], missing = [];
  for (const sym of SYMBOLS) for (const base of BASES) {
    const k = `${sym.s}|${base}`, csv = await read(`${DATA}bars/${sym.s}-${base}.csv`), t = published[sym.s]?.t;
    if (!csv || !t) { missing.push(k); continue; }
    const rows = csv.trim().split('\n').slice(1), from = base === '1d' ? iso((tradeDay(sym, t) - 5) * 86400) : t - (base === '5m' ? 7200 : 10800);
    let i = rows.length; while (i > 0 && (base === '1d' ? rows[i - 1].slice(0, 10) >= from : +rows[i - 1].split(',', 1)[0] >= from)) i--;
    if (i < rows.length) all.push([k, rows.slice(i).join('\n')]);
  }
  return { all, missing };
}
function pack(list) {
  const out = [{}]; let n = 0;
  for (const [k, text] of list) { const s = size(k) + size(text) + text.split('\n').length + 8; if (n + s > ROOM && n) { out.push({}); n = 0; } out.at(-1)[k] = text; n += s; }
  return out;
}
/** Saves documents and prints the calls that store them. docs: [["live/quotes", object]]. */
async function calls(docs, versions, name) {
  const parts = [[]]; let n = 0;
  for (const [path, doc] of docs) {
    const file = `${FRESH}${path.replace('/', '-')}.json`, s = size(doc); await put(file, doc);
    if (n + s > CALL && n) { parts.push([]); n = 0; } n += s;
    parts.at(-1).push({ op: 'set', path, file_path: file, ...(versions[path] && { ifVersion: versions[path] }) });
  }
  parts.forEach((files, i) => say(`\n${name}${parts.length > 1 ? `, call ${i + 1} of ${parts.length}, one after the other` : ''}: db_write_files with\n${JSON.stringify({ slug: SLUG, shared_live: 'public', files })}`));
}
const run = (script, argv, ms) => new Promise(done => {
  const p = spawn(process.execPath, [HOME + 'scripts/' + script, ...argv], { cwd: HOME }), clock = setTimeout(() => p.kill(), ms); let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d; });
  p.on('close', code => { clearTimeout(clock); done({ code, out }); });
});
/** Newest headlines of every symbol. A story found under one symbol counts for all it is about. old: the headlines from the last update, which stay for four days. */
async function headlines(old) {
  const all = Object.values(old || {}).flat().filter(n => n.t * 1000 > Date.now() - 96 * 36e5), home = {}, queue = [...SYMBOLS], lost = [];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let s; (s = queue.shift());) { const l = await heap(s.s).catch(() => null); if (!l) lost.push(s.s); if (s.isin) home[s.s] = l || old?.[s.s] || []; else if (l) all.push(...l); } }));
  return { list: Object.fromEntries(SYMBOLS.map(s => [s.s, pick(s, home[s.s] || all)]).filter(x => x[1].length)), lost };
}

// ---------------------------------------------------------------- start

async function start(files) {
  const t0 = Date.now(), got = await sort(files); if (!got.man) stop('The page’s data/manifest.json is not among the files. Read it with read_file and start again.');
  const before = await json(FRESH + 'state.json'), versions = {};
  for (const [id, d] of got.docs) if (place(id)) versions[place(id) + id] = d.version;
  // Asked again within minutes, because a call was refused: only the versions are new.
  if (before && before.base === got.man.at && t0 - before.at < 12 * 6e4) { Object.assign(before.versions, versions); await put(FRESH + 'state.json', before); say('The prices from a moment ago are used again, with the new versions of the documents.'); return report(before); }
  await rm(FRESH, { recursive: true, force: true }); await mkdir(FRESH + 'texts', { recursive: true }); await mkdir(DATA + 'bars', { recursive: true });

  const doc = id => got.docs.get(id)?.data, base = got.man.at, published = got.man.q, live = doc('quotes'), full = args.includes('--full') || fullDue(base, t0);
  await put(DATA + 'manifest.json', { at: base, q: { ...published, ...(live?.at > base ? live.q : {}) } });
  if (got.facts) await put(DATA + 'facts.json', got.facts);
  if (got.mood?.at > ((await json(DATA + 'mood.json'))?.at || 0)) await put(DATA + 'mood.json', got.mood);      // the past of the sentiment score, at most a day old
  for (const s of HOME_MADE) if (got.csv[s]) await put(`${DATA}bars/${s}-5m.csv`, got.csv[s]);
  // Newer texts from the database take the place of those in the repository.
  for (const s of SYMBOLS) { const v = doc(s.s)?.v, f = `${DATA}notes/${s.s}.json`, N = v && await json(f); if (!v) continue; const x = { ...N }; for (const k of ['brief', 'proj']) if (time(v[k]?.at) > time(N?.[k]?.at)) x[k] = v[k]; await put(f, x); }
  for (const k of ['week', 'mood']) { const d = doc(k), f = `${DATA}notes/${k}.json`; if (d?.v && d.at > time((await json(f))?.at)) await put(f, { ...d.v, at: d.at }); }

  const was = await json(DATA + 'mood.json'), [snap, wires] = await Promise.all([run('snapshot.mjs', full ? [] : ['--quick'], 27e4), headlines(doc('news')?.n)]);
  const lines = snap.out.split('\n'), i = lines.indexOf('Missing:'); let missing = i < 0 ? [] : lines.slice(i + 1).filter(Boolean);
  // A series that did not come gets a second chance.
  const again = [...new Set(missing.map(l => l.split(' ')[0]).filter(s => BY_ID.has(s)))];
  if (again.length && again.length < 30) { const r = await run('snapshot.mjs', ['--quick', ...again], 9e4), l = r.out.split('\n'), j = l.indexOf('Missing:'); missing = missing.filter(m => !BY_ID.has(m.split(' ')[0])).concat(j < 0 ? [] : l.slice(j + 1).filter(Boolean)); }
  const man = await json(DATA + 'manifest.json'), fresh = SYMBOLS.filter(s => man?.q?.[s.s]?.t > (live?.q?.[s.s]?.t || published[s.s]?.t || 0)).length;
  if (!(man?.at > base) || snap.code === null) stop(`No new prices: the source did not answer in time. Write nothing this time. The page keeps its last prices and says from when they are.\n${lines.slice(-6).join('\n')}`);

  const { all, missing: none } = await tails(published), oldRows = Object.assign({}, ...[...got.docs].filter(([id, d]) => /^bars-/.test(id) && d.data?.base === base).map(([, d]) => d.data.b));
  for (const k of none) if (oldRows[k]) all.push([k, oldRows[k]]);
  const M = await json(DATA + 'mood.json'), mood = M && M.at > (was?.at || 0) ? M : null, bars = pack(all), docs = [['live/quotes', { at: man.at, base, q: man.q, runs: [...(live?.runs || []), Math.round(t0 / 6e4)].slice(-240) }]];      // runs: the minutes of the last ten days’ updates, so that a gap can be found later
  if (mood) docs.push(['live/score', { at: man.at, base, m: tailOf(mood, 40) }]);
  docs.push(['live/news', { at: man.at, base, n: wires.list }], ...bars.map((b, n) => [`live/bars-${n}`, { at: man.at, base, b }]));
  for (const id of got.docs.keys()) if (/^bars-/.test(id) && +id.slice(5) >= bars.length) docs.push(['live/' + id, { at: man.at, base, b: {} }]);      // left over from before the last new version

  // A share that was split: its stored bars count in other units until the next new version.
  const split = SYMBOLS.filter(s => { const q = published[s.s], d = all.find(x => x[0] === s.s + '|1d')?.[1].split('\n').findLast(l => l.slice(0, 10) < iso(tradeDay(s, q.t) * 86400)); return d && Math.abs(+d.split(',')[4] / q.pc - 1) > 0.08; }).map(s => s.s);
  const state = { at: man.at, t0, base, published, versions, full: full || split.length > 0, split, missing: [...new Set([...missing, ...none.map(k => k.replace('|', ' '))])], lost: wires.lost, fresh, docs: docs.map(d => d[0]), last: live?.at || base, secs: Math.round((Date.now() - t0) / 1000) };
  for (const [path, d] of docs) await put(`${FRESH}${path.replace('/', '-')}.json`, d);
  await put(FRESH + 'heads.json', wires.list); await choose(state); await put(FRESH + 'state.json', state);
  return report(state);
}

// ---------------------------------------------------------------- which texts

const cache = new Map();
/** Everything the texts need, once per run. */
async function world() {
  if (cache.has('w')) return cache.get('w');
  const man = await json(DATA + 'manifest.json'), heads = await json(FRESH + 'heads.json') || {}, notes = new Map(), daily = new Map(), five = new Map(), facts = await json(DATA + 'facts.json') || {};
  for (const s of SYMBOLS) {
    notes.set(s.s, await json(`${DATA}notes/${s.s}.json`));
    for (const [m, b] of [[daily, '1d'], [five, '5m']]) { const t = await read(`${DATA}bars/${s.s}-${b}.csv`); if (t) m.set(s.s, parseBars(t)); }
  }
  const w = { Q: man.q, at: man.at, heads, notes, daily, five, facts, W: await json(DATA + 'notes/week.json'), T: await json(DATA + 'notes/mood.json'), M: await json(DATA + 'mood.json'), macro: common([...notes.values()]), now: Date.now() };
  cache.set('w', w); return w;
}
/** The price at a moment, from the five-minute bars. */
function priceAt(b, at) { if (!b?.n) return NaN; let i = b.n - 1; while (i > 0 && b.t[i] * 1000 > at) i--; return b.c[i]; }
/** The range of the price since a moment, and if that set a record or the lowest price in a year. */
function since(f, d, at) {
  let hi = -Infinity, lo = Infinity, top = -Infinity, floor = Infinity; const old = at / 1000;
  for (let i = 0; i < d.n && d.t[i] + 86400 <= old; i++) { top = Math.max(top, d.h[i]); if (d.t[i] > old - 366 * 86400) floor = Math.min(floor, d.l[i]); }
  for (let i = 0; i < (f?.n || 0); i++) if (f.t[i] >= old) { hi = Math.max(hi, f.h[i]); lo = Math.min(lo, f.l[i]); } else { top = Math.max(top, f.h[i]); floor = Math.min(floor, f.l[i]); }
  return hi > 0 && top > 0 ? { hi, lo, record: hi > top, low: lo < floor } : null;
}
const statsFor = (w, s) => dailyStats(w.daily.get(s), w.Q[s].p);
function needOf(w, sym) {
  const N = w.notes.get(sym.s), q = w.Q[sym.s]; if (!q || !w.daily.get(sym.s)) return null;
  return need(sym, N, { now: w.now, px: outer(q), then: priceAt(w.five.get(sym.s), time(N?.brief?.at)), since: since(w.five.get(sym.s), w.daily.get(sym.s), time(N?.brief?.at)), vol: statsFor(w, sym.s).vol, heads: w.heads[sym.s], macro: w.macro, pick: w.W?.picks.some(p => p.s === sym.s), facts: w.W?.facts });
}
async function choose(state) {
  const w = await world(), list = SYMBOLS.map(sym => ({ s: sym.s, ...needOf(w, sym) })).filter(x => x.score >= 0).sort((a, b) => b.score - a.score);
  const S = w.M ? moodScore(w.M.raw).all.at(-1) : NaN, week = weekDue(time(w.W?.at), w.now), mood = moodDue(time(w.T?.at), w.T?.score, S, w.now, zone);
  let room = state.full ? 0 : 4; state.score = +S.toFixed(1); state.todo = [];
  if (room && week) { state.todo.push({ s: 'week', kind: week, why: [week === 'new' ? 'a new week begins' : 'the US market opens soon'] }); room = 0; }
  if (room && mood) { state.todo.push({ s: 'mood', why: [mood] }); room -= 2; }
  for (const x of list) if (room > 0 && x.score >= 1) { state.todo.push({ s: x.s, why: x.why, proj: x.proj, score: +x.score.toFixed(2) }); room--; }
  state.due = list.filter(x => x.score >= 1).length; const on = new Set(state.todo.map(x => x.s));
  state.next = list.filter(x => !on.has(x.s)).slice(0, 6).map(x => ({ s: x.s, score: +x.score.toFixed(2), why: x.why }));
  // How to write, the main markets, then everything about each text. A headline stands there once.
  const guide = (await read(HOME + 'WRITING.md')).split(/\n(?=## )/), names = new Set(state.todo.map(x => x.s)), part = t => guide.find(g => g.startsWith('## ' + t)).trim(), parts = [part('For every text')], heard = new Set();
  if ([...names].some(s => BY_ID.has(s))) parts.push(part('A symbol'));
  if (names.has('mood')) parts.push(part('The text on sentiment'));
  if (names.has('week')) parts.push(part('The weekly list'));
  parts.push(markets(w.Q, w.daily, names)); if (w.W && !names.has('week')) parts.push(stands(w.W, w.now)); for (const x of state.todo) parts.push(await block(x.s, x, heard));
  await put(FRESH + 'todo.md', state.todo.length ? parts.join('\n\n\n') + '\n' : 'Nothing to write.\n');
  // Fresh headlines of the last hours that may matter, whatever symbol they are about. Those that stand with a text already are left out.
  const seen = new Set(heard); state.wire = Object.entries(w.heads).flatMap(([s, l]) => l.filter(n => n.t * 1000 > w.now - 2.5 * 36e5 && BY_ID.has(s) && about(BY_ID.get(s), n) && matters(n)).map(n => ({ s, ...n }))).sort((a, b) => b.t - a.t).filter(n => !seen.has(n.h) && seen.add(n.h)).slice(0, 10).map(n => `${n.s}: ${n.h} (${n.src}, ${nyClock(n.t * 1000).slice(-19, -14)})`);
}
async function block(s, x = {}, seen = new Set()) {
  const w = await world();
  if (s === 'week') return weekTodo(x.kind || 'check', { W: w.W, Q: w.Q, heads: w.heads, notes: w.notes, trades, macro: w.macro, now: w.now, stats: s => statsFor(w, s) });
  if (s === 'mood') return moodTodo({ T: w.T, M: w.M, W: w.W, heads: w.heads, now: w.now, why: x.why?.[0], seen });
  const sym = BY_ID.get(s); return noteTodo(sym, { N: w.notes.get(s), q: w.Q[s], daily: w.daily.get(s), five: w.five.get(s), facts: w.facts[s], heads: w.heads[s], at: w.at, seen, need: x.why ? x : needOf(w, sym) });
}
async function report(st) {
  const w = await world(), q = s => { const x = w.Q[s]; return `${s} ${pct(x.p, x.pc)}`; };
  say(`${nyClock(st.at)} (${new Date(st.at).toISOString().slice(0, 16)}Z). ${st.fresh} of ${SYMBOLS.length} prices are newer than on the page. ${['ES', 'NQ', 'NVDA', 'GC', 'BTC', 'KRKG'].map(q).join(', ')}. Sentiment ${st.score}, ${ZONES[zone(st.score)][1].toLowerCase()}. ${st.secs} seconds. Last update: ${((st.at - st.last) / 36e5).toFixed(1)} hours ago.`);
  if (st.missing.length) say(`Missing this time: ${st.missing.slice(0, 8).join('; ')}${st.missing.length > 8 ? ` and ${st.missing.length - 8} more` : ''}. The page keeps what it had there.`);
  await calls(await Promise.all(st.docs.map(async p => [p, await json(`${FRESH}${p.replace('/', '-')}.json`)])), st.versions, 'SAVE THE PRICES');
  if (st.full) return say(`\nTHIS RUN BRINGS A NEW VERSION OF THE PAGE${st.split?.length ? ` (split: ${st.split.join(', ')})` : ''}. After saving the prices run "full 1" and "full 2" as REFRESH.md says. No texts this time.`);
  if (!st.todo.length) say('\nNO TEXT IS DUE. After saving the prices the run is finished.');
  if (st.wire.length) say(`\nFresh headlines of all symbols:\n${st.wire.map(t => '- ' + t).join('\n')}`);
  if (!st.todo.length) return;
  say(`\nNext in line: ${st.next.map(x => `${x.s} ${x.score}`).join(', ')}. If a headline above matters more than one of the texts to write, take that symbol instead: node scripts/hourly.mjs show SYMBOL`);
  // A long answer would be cut off, so a long list of work is read as a file.
  const todo = await read(FRESH + 'todo.md'), long = todo.length > 24.6e3;
  say(`\nTEXTS TO WRITE: ${st.todo.map(x => `${x.s} (${x.why.join(', ') || 'its age'}${x.proj ? `; new projections: ${x.proj}` : ''})`).join(' | ')}. ${st.due} are due, these come first.${long ? ` Read ${FRESH}todo.md from beginning to end: it says how, and everything about them.` : '\n\n' + todo}`);
}

// ---------------------------------------------------------------- texts

async function texts() {
  const st = await json(FRESH + 'state.json'), W = await json(FRESH + 'write.json'); if (!st) stop('Run "start" first.');
  if (!W) { let why = ''; try { JSON.parse(await read(FRESH + 'write.json')); } catch (e) { why = e.message; } stop(`${FRESH}write.json is missing or no valid JSON. ${why}`); }
  const w = await world(), now = Date.now(), today = ny(now).day, docs = [], wrong = [];
  // Every try starts from the text as it was before this run, so an entry that is sent twice is not added twice.
  const first = async (s, text) => { const f = `${FRESH}texts/${s}.json`, old = await json(f); if (!old) await put(f, text); return old || text; };
  for (const [s, part] of Object.entries(W)) {
    let r, doc;
    if (s === 'week') { r = patchWeek(await first(s, w.W), part, { Q: Object.fromEntries(Object.entries(w.Q).map(([k, q]) => [k, { ...q, p: outer(q) }])), now, today }); if (!r.bad.length) { const { at, ...v } = r.text; doc = { at, v }; await put(DATA + 'notes/week.json', r.text); } } else if (s === 'mood') { r = patchMood(await first(s, w.T), part, { now, today, score: st.score }); if (!r.bad.length) { const { at, ...v } = r.text; doc = { at, v }; await put(DATA + 'notes/mood.json', r.text); } } else if (BY_ID.has(s)) {
      const sym = BY_ID.get(s), px = outer(w.Q[s]); r = patchNote(sym, await first(s, w.notes.get(s)), part, { px, st: dailyStats(w.daily.get(s), px), now, today });
      if (!r.bad.length) { const b = r.text; doc = { at: now, v: { brief: b.brief, proj: { ...b.proj, at: time(b.proj.at) } } }; await put(`${DATA}notes/${s}.json`, b); }
    } else r = { bad: ['unknown symbol'] };
    if (r.bad.length) wrong.push(`${s}:\n${[...new Set(r.bad)].map(t => '  - ' + t).join('\n')}`); else docs.push(['texts/' + s, doc]);
    if (r.note?.length) say(`${s}, fine if the text names the reason: ${r.note.join('; ')}`);
  }
  if (docs.length) await calls(docs, st.versions, 'SAVE THE TEXTS');
  if (wrong.length) { say(`\nNOT ACCEPTED. Correct these, write only them into write.json and run "texts" again:\n${wrong.join('\n')}`); process.exitCode = 1; }
}

// ---------------------------------------------------------------- a new version

async function full(part) {
  const st = await json(FRESH + 'state.json'); if (!st) stop('Run "start" first.');
  const c = await run('check.mjs', ['--data'], 12e4), list = c.out.split('\n'), i = list.indexOf('Problems:'), bad = i < 0 ? (c.code ? list.slice(-3) : []) : list.slice(i + 1).filter(Boolean), late = Date.now() - lastClose(Date.now()) > 8 * 36e5;
  const lost = []; for (const s of SYMBOLS) for (const b of BASES) if (!await stat(`${DATA}bars/${s.s}-${b}.csv`).catch(() => null)) lost.push(`${s.s} ${b}`);
  if ((bad.length || lost.length) && !(late && bad.length + lost.length < 12)) stop(`No new version this time, the next run tries again. The prices of this hour still count.\n${[...lost.map(l => `  no file: ${l}`), ...bad].slice(0, 12).join('\n')}`);
  // Short names keep the call short: the files are copied to a folder next to the repository.
  const dir = fileURLToPath(new URL('../../../p/', import.meta.url)), files = []; await mkdir(dir, { recursive: true });
  for (const s of SYMBOLS) for (const b of BASES) { const f = `${DATA}bars/${s.s}-${b}.csv`, x = await stat(f).catch(() => null); if (x) files.push([`data/bars/${s.s}-${b}.csv`, f, x.size]); }
  const first = []; let n = 0; while (files.length && first.length < 250 && n + files[0][2] < 58 * 2 ** 20) { n += files[0][2]; first.push(files.shift()); }
  const rest = [...files]; for (const f of (await readdir(DATA + 'notes')).filter(f => f.endsWith('.json'))) rest.push([`data/notes/${f}`, `${DATA}notes/${f}`]);
  for (const f of ['facts.json', 'mood.json', 'manifest.json']) rest.push([`data/${f}`, DATA + f]);
  const mine = part === 2 ? rest : first; for (const f of mine) { const to = f[0].replace(/^data\/(bars|notes)\//, (_, k) => (k === 'notes' ? 'n-' : '')).replace('data/', ''); await copyFile(f[1], dir + to); f[3] = dir + to; }
  say(`Call ${part} of 2: publish_files with slug ${SLUG}, artifact_title "Trading terminal", shared_live "public", ${part === 2 ? 'base_version from the answer to call 1' : 'base_version from get_artifact'}, and these ${mine.length} files:\n${JSON.stringify(mine.map(f => ({ as: f[0], path: f[3] })))}`);
}

// ----------------------------------------------------------------

if (what === 'start') await start(args.filter(a => !a.startsWith('--')));
else if (what === 'show') { const st = await json(FRESH + 'state.json'); for (const a of args) { const s = BY_ID.has(a.toUpperCase()) ? a.toUpperCase() : a.toLowerCase(); if (!BY_ID.has(s) && !['week', 'mood'].includes(s)) { say(`Unknown: ${a}`); continue; } say(await block(s, st?.todo?.find(x => x.s === s)) + '\n'); } }
else if (what === 'texts') await texts();
else if (what === 'full') await full(+args[0] === 2 ? 2 : 1);
else stop('Say what to do: start FILE ..., show SYMBOL ..., texts, full 1 or full 2. See REFRESH.md.');
