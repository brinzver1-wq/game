// Claude inside the page: refresh a briefing, redo projections, rebuild the weekly list, answer a question.
// Every call is started by a click. Nothing here runs on load, and a failed call is never sent again by itself.

import { LIVE } from './data.js';
import { read } from './read.js';

let sample = null, searches = 0, heard = false;      // searches: how many one answer may use. heard: Claude has answered on this visit.

/** Resolves true when this view can ask Claude. Whether it can also search the web is a separate answer: see canSearch. */
export async function ready() {
  if (LIVE) {
    const r = await fetch('api/claude').then(x => x.json()).catch(() => null);
    if (r?.ready) { sample = viaServer; searches = 10; heard = true; }      // nobody asks for access here
    return !!sample;
  }
  try {
    sample = await window.claude?.use?.('sample');
    const w = sample && (await sample.limits()).webSearch;
    searches = w ? w.maxSearches || 5 : 0;
  } catch { searches = 0; }
  return !!sample;
}
export const canSearch = () => searches > 0;
export const canAsk = () => !!sample;
export const met = () => heard;

/** The local version asks through Claude Code on the same computer. Same call, same answer. */
async function viaServer(prompt, { signal } = {}) {
  const r = await fetch('api/claude', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt }), signal });
  const { text, error = 'No answer' } = await r.json().catch(e => { if (signal?.aborted) throw e; return {}; });
  if (!text) throw Object.assign(new Error(error), /log ?in|api key|authenticat/i.test(error) ? { code: 'signed_out' } : /limit/i.test(error) ? { code: 'rate_limited', reason: 'usage_limit' } : { code: 'upstream_error' });
  return { text, sources: [...new Set(text.match(/https:\/\/[^\s)\]"]+/g))].map(url => ({ url, title: url })) };
}

/** The viewer runs two questions at a time and turns some away when more arrive, so the page keeps its own queue. */
let running = 0;
const queue = [];
async function inTurn(signal, work) {
  if (running < 2) running++;
  else await new Promise((go, no) => {
    queue.push(go);
    signal?.addEventListener('abort', () => { const i = queue.indexOf(go); if (i >= 0) { queue.splice(i, 1); no(fail('cancelled')); } }, { once: true });
  });
  try { return await work(); } finally { const next = queue.shift(); if (next) next(); else running--; }
}

const fail = (code, m = code) => Object.assign(new Error(m), { code }), bad = () => fail('bad_answer');
const pause = (ms, signal) => new Promise((go, no) => { const t = setTimeout(go, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(fail('cancelled')); }, { once: true }); });

/**
 * Every question goes through here. The first one makes the viewer ask the reader for access. If the reader closes that question,
 * the viewer refuses for half a minute without a word, so the next click waits for the moment when it can appear again.
 */
let askAgain = 0;
const call = (prompt, { say, onText, ...opt }) => inTurn(opt.signal, async () => {
  const rest = askAgain - Date.now();
  if (rest > 0) { say?.('The question about access was closed. It can appear again in half a minute: then choose “Allow”.'); await pause(rest, opt.signal); say?.('Claude starts as soon as you choose “Allow”.'); }
  try {
    const a = await sample(prompt, { cache: false, ...opt, onText: x => { heard = true; onText?.(x.text); } });
    heard = true; return a;
  } catch (e) {
    if (opt.signal?.aborted) throw fail('cancelled');
    if (e?.code !== 'upstream_error' || !/access isn.t confirmed/i.test(e.message)) throw e;
    askAgain = Date.now() + 31000; throw fail('closed');
  }
});

/**
 * One question with web search. Resolves { r, whole }: the checked object from the answer, and whether all of it arrived.
 * An answer that broke off still counts if the check finds enough in it. If not, the reason it broke off is the error.
 */
async function get(prompt, field, check, { signal, say, onText } = {}) {
  let a, cut = null;
  try { a = await call(prompt, { webSearch: true, modelTier: 'default', signal, say, onText }); } catch (e) {
    if (signal?.aborted || !e?.text) throw e;
    a = { text: e.text, truncated: true }; cut = e;
  }
  const got = read(a.text, field), whole = !!got?.whole && !a.truncated;
  try { if (!got) throw bad(); return { r: check(got.value, whole), whole, cut }; } catch (e) { throw cut || e; }
}

const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/New_York' });

const rules = () => `Rules:
- Search the web first, at most ${searches} times. Use only facts you found in search results for this answer, never from memory.
- Every news item needs the https URL of the page it came from. Leave out anything you cannot source.
- If two sources disagree on a number, say so in the item instead of picking one silently.
- The prices given above carry the time they were saved. If you find a newer one, use it and say from when it is.
- Plain English, short sentences, exact numbers. No hype, no advice to buy or sell.
- Write prices with their currency sign and clock times with "New York".
- Write for a reader who sees only the finished page: never mention this request, the figures it gave you or your searches.
- If the company is Anthropic (ANT), stay strictly with published facts and analyst figures: Claude is made by Anthropic.`;

const ONE = 'Finish all searching before you start to write. Then write one JSON object and nothing else: no words before or after it, no code fence.';

function facts(sym, f) {
  return `Instrument: ${sym.name} (${sym.s}${sym.s === 'KRKG' ? ', Krka d.d., Ljubljana Stock Exchange' : ''})${sym.tell ? '\n' + sym.tell : ''}
Today: ${today()}
${f}`;
}

/** Tells how far the writing is. Before the object begins, Claude is still searching. */
const follow = (say, re, what) => t => {
  if (!t.includes('{')) return;
  const n = (t.match(re) || []).length;
  say?.(n ? `Claude is writing. ${n} ${what}${n > 1 ? 's' : ''} so far.` : 'Claude is writing.');
};

export async function brief(sym, f, old, { signal, say } = {}) {
  const { r, whole } = await get(`${facts(sym, f)}

You keep the news folder for this instrument. Find what is new since the last briefing and write it again.
Last briefing, for context only (it may be out of date): ${JSON.stringify({ bottom: old?.bottom, news: old?.news?.slice(0, 5).map(n => n.d + ' ' + n.h) })}

${rules()}

${ONE}
{
 "bottom": "two sentences: what matters most right now and what it means for the price",
 "points": ["3 or 4 short points, each one fact plus why it matters"],
 "next": [{"d":"YYYY-MM-DD","e":"event","note":"what to look for, with the expected number if there is one"}],
 "news": [{"d":"YYYY-MM-DD","h":"headline in your own words, with the key number","why":"one sentence on why it moves the price","imp":1 | 0 | -1,"src":"publisher","url":"https://..."}]
}
next: 2 to 4 dated events still ahead.
news: the 5 to 7 items that matter most from the last six weeks, newest first. imp: 1 helps the price, -1 hurts it, 0 mixed.
Keep the whole object under 4,000 characters.`, 'bottom', (x, all) => { const b = cleanBrief(x); if (!all && b.news.length < 3) throw bad(); return b; }, { signal, say, onText: follow(say, /"h"\s*:/g, 'news item') });
  return { r, whole };
}

export async function projections(sym, f, px, { signal, say } = {}) {
  const { r, whole } = await get(`${facts(sym, f)}

Write price projections for one month, six months and one year ahead.

${rules()}

${ONE}
{
 "px": the latest price you rely on, as a number,
 "m1": {"bear":number,"base":number,"bull":number,"p":[bear%,base%,bull%],"why":"2 to 4 sentences"},
 "m6": {same},
 "y1": {same},
 "src": [{"t":"page title","url":"https://..."}],
 "flip": "the one observable event or price level that would change this view",
 "up": ["3 things that would push the price up"],
 "down": ["3 things that would push it down"]
}
How to build the numbers:
- Bear and bull are where the price ends up if that case plays out. Keep them close to the one-standard-deviation range given above unless a dated event justifies more, and say so if it does.
- Base starts from the analyst consensus you find (for a market: published bank and agency forecasts), cut back for how such targets usually overshoot, and adjusted for the trend and levels given above.
- p adds up to 100. bear < base < bull.
- why must name the numbers it rests on: the consensus, the levels, the dated events.
Keep the whole object under 4,000 characters.`, 'm1', x => cleanProj(x, +x.px > px * 0.6 && +x.px < px * 1.6 ? +x.px : px), { signal, say, onText: follow(say, /"why"\s*:/g, 'horizon') });
  return { r, whole };
}

// The weekly list is too long for one answer. First Claude chooses the 20 stocks, then it explains them five at a time. After every
// step `keep` gets the list as it stands, so a broken connection costs one step and not the whole list.

const planPrompt = known => `Today: ${today()}
You choose the 20 stocks most worth watching over the next five trading days, from this list only. The last saved price, trend and normal weekly move are given.
${known}

Search first for: this week's economic calendar with consensus numbers, the main market news of the last two days, earnings and events for these companies this week.

${rules()}

${ONE}
{
 "intro": "three sentences: what drives markets this week and how that shaped the list",
 "cal": [{"t":"YYYY-MM-DDTHH:MM in New York time","name":"event, at most 45 characters","exp":"the expected number and nothing else, at most 40 characters, or empty","prev":"the previous number and nothing else, at most 40 characters, or empty","why":"what each outcome would do, one sentence"}],
 "picks": [{"s":"symbol from the list","bias":"up"|"down"|"both","head":"why it is on the list, in one line of at most 60 characters","above":number,"below":number,"conf":"high"|"medium"|"low","when":"the time that matters, at most 60 characters","swing":"normal move and until when, for example ±7% by Friday"}],
 "themes": [{"h":"short title","b":"2 or 3 sentences on one force behind this week’s prices","src":[{"t":"publisher","url":"https://..."}]}]
}
cal: 6 to 10 events of the next seven days, in order. themes: 3.
Exactly 20 picks, most important first. "above" is the price that confirms the idea to the upside, "below" the price that breaks it; both must sit within two normal weekly moves of the current price.
The full reasons are written in the next step, so leave them out here.`;

const whyPrompt = (w, five, known) => `Today: ${today()}
You keep a list of 20 stocks to watch over the next five trading days. What drives the list: ${w.intro}
Explain these ${five.length}. For each one: the last saved price and trend, then what you chose. ${known.split('\n')[0]}
${five.map(p => `${new RegExp('^' + p.s + ' .*', 'm').exec(known)?.[0] || p.s}
  Direction: ${p.bias}. Headline: ${p.head}. Above: ${p.above ?? 'none'}. Below: ${p.below ?? 'none'}. When: ${p.when || 'this week'}. Normal move: ${p.swing}.`).join('\n')}

Search for the newest news on each of them first.

${rules()}

${ONE}
{
 "picks": [{"s":"symbol","why":"why it is on the list: 2 or 3 sentences with the news and numbers behind it","expect":"exactly what you expect: direction, size in %, timing and levels, in 2 or 3 sentences","bias":"up"|"down"|"both","above":number,"below":number,"src":[{"t":"publisher","url":"https://..."}]}]
}
All ${five.length} symbols, in this order. Repeat direction and levels as given, unless the news you find calls for a correction. The text must fit them.
Keep the whole object under 4,500 characters.`;

/** Troubles with one group only. Anything else would hit the next group too, so the rest waits for the next click. */
const LOCAL = ['bad_answer', 'refused', 'empty_completion'];

/**
 * Resolves { r, left, cut }: the list with every stock that has its reasons (null if fewer than 12 have), how many are still
 * without, and what went wrong if something did. `draft` is a list from an earlier click that was not finished.
 */
export async function week(known, draft, { signal, say, keep } = {}) {
  let w = null, cut = null;
  try { w = draft && cleanWeek(draft, known, false); } catch { /* damaged: start over */ }
  if (!w) {
    say('Step 1 of 2: Claude is reading the news and the calendar. The whole list takes three to five minutes, and you can go back to the charts in the meantime.');
    ({ r: w } = await get(planPrompt(known), 'picks', x => cleanWeek(x, known, false), { signal, say, onText: t => { const n = (t.match(/"head"\s*:/g) || []).length; if (n) say(`Step 1 of 2: Claude is choosing the stocks. ${n} of 20 so far.`); } }));
    keep(w);
  }
  const open = () => w.picks.filter(p => !p.why), all = w.picks.length;
  const tell = () => say(`Step 2 of 2: Claude is explaining each choice. ${all - open().length} of ${all} done.`);
  const todo = open(), fives = Array.from({ length: Math.ceil(todo.length / 5) }, (_, i) => todo.slice(i * 5, i * 5 + 5));
  const worker = async () => {
    for (let five; (five = fives.shift());) {
      let e = null;
      try {
        const got = await get(whyPrompt(w, five, known), 'picks', x => list(x.picks, p => p, 10), { signal });
        for (const x of got.r) { const i = w.picks.findIndex(p => p.s === str(x.s, 8).toUpperCase()); if (i >= 0) w.picks[i] = cleanPick({ ...w.picks[i], ...x }, known, true) || w.picks[i]; }
        e = got.cut;
      } catch (x) { if (signal?.aborted) throw x; e = x; }
      if (e) { cut ||= e; if (!LOCAL.includes(e.code)) fives.length = 0; }
      keep(w); tell();
    }
  };
  tell();
  await Promise.all([worker(), worker()]);
  const done = w.picks.filter(p => p.why);
  return { r: done.length < 12 ? null : { ...w, picks: done }, left: open().length, cut };
}

/** The text of the sentiment page: what drives the mood, what would change it, and what surveys and other indicators say. */
export async function mood(f, old, { signal, say } = {}) {
  const { r, whole } = await get(`Today: ${today()}
You write the page on overall market sentiment. These numbers are already on it, worked out from prices:
${f}
Last text, for context only (it may be out of date): ${JSON.stringify({ head: old?.head, lead: old?.lead, polls: old?.polls?.map(p => `${p.d} ${p.name}: ${p.val}`) })}

Search for the newest readings of: CNN Fear & Greed Index, AAII investor survey, NAAIM exposure index, Cboe put/call ratio, BofA global fund manager survey, fund flows, crypto fear and greed index. Then search for what moved the mood in the last days.

${rules()}

${ONE}
{
 "head": "the mood in one line of at most 60 characters",
 "lead": "3 sentences: how the market feels now, what changed, and where the different signs disagree",
 "drives": [{"h":"short title","b":"2 sentences: the fact with its number, and why it matters for the mood","dir":1 | 0 | -1,"src":[{"t":"publisher","url":"https://..."}]}],
 "up": ["2 or 3 dated events or levels that would lift the mood"],
 "down": ["2 or 3 that would darken it"],
 "polls": [{"name":"name of the survey or indicator","d":"YYYY-MM-DD","val":"the reading and the one before it, at most 70 characters","tone":"fear" | "neutral" | "greed","note":"what it measures and what this reading says, 1 or 2 sentences","src":"publisher","url":"https://..."}]
}
drives: 3 or 4, most important first. dir: 1 lifts the mood, -1 weighs on it, 0 mixed.
polls: 6 to 8, each with the date of the reading itself. Leave out a reading older than six weeks.
The score on the page is worked out differently from the CNN index. If the two differ, say so in the note instead of correcting one.
Keep the whole object under 5,500 characters.`, 'head', (x, all) => { const m = cleanMood(x); if (!all && m.polls.length < 3) throw bad(); return m; }, { signal, say, onText: follow(say, /"name"\s*:/g, 'indicator') });
  return { r, whole };
}

const PAGE_RULES = `Rules:
- You cannot search the web here. Answer only from the figures and texts above. If they do not hold the answer, say so in one sentence.
- Plain English, short sentences, exact numbers. No hype, no advice to buy or sell.
- If the company is Anthropic (ANT), stay strictly with the published facts above: Claude is made by Anthropic.`;

export async function ask(sym, f, note, q, opt = {}) {
  const { signal, say, onText } = opt, search = canSearch();
  try {
    const r = await call(`${facts(sym, f)}

What the page already says about it:
${JSON.stringify(note).slice(0, 16000)}

The reader asks: ${q}

${search ? rules() : PAGE_RULES}
Answer in at most 150 words of plain text, no headings, no markdown. Start with the answer.`, { ...(search && { webSearch: true }), signal, say, onText });
    return { text: r.text, sources: (r.sources || []).filter(s => /^https:\/\//.test(s.url)).slice(0, 6) };
  } catch (e) {
    if (!search || e?.code !== 'web_search_unavailable') throw e;
    searches = 0;                     // searching was refused: the page's own texts can still answer
    return ask(sym, f, note, q, opt);
  }
}

const WHY = {
  closed: 'The question about access was closed, so Claude could not start. Press the button again and choose “Allow”.',
  not_granted: 'Claude has no access on this page. Switch it on at the top under ⋯, More, Permissions (“Use Claude in this artifact”), or load the page again. Then press the button.',
  session_expired: 'Sign in to Claude first, then press the button again.',
  signed_out: 'Claude Code is not signed in on this computer. Type “claude” in a terminal, sign in, and press the button again.',
  sampling_disabled: 'Claude cannot be used on pages with this account.',
  web_search_unavailable: 'Claude’s access on this page does not cover web search. Switch it off and on again at the top under ⋯, More, Permissions. Then press the button.',
  usage_limit: 'You have reached your Claude usage limit. Try again after it resets.',
  rate_limited: 'Those were too many questions at once. Wait a minute and press the button again.',
  refused: 'Claude did not want to answer this one.',
  bad_answer: 'Claude answered, but not in a form this page can use.',
  empty_completion: 'Claude sent no text this time.',
  upstream_error: 'The connection to Claude broke off before enough had arrived.',
};
const AGAIN = ['bad_answer', 'empty_completion', 'upstream_error'];      // nothing stands in the way of another try
/** What to tell the reader when a call fails. A failed update adds that the saved text is still there. */
export function explain(e, kept = ' The saved version stays as it is.') {
  const code = e?.code;
  if (['cancelled', 'aborted'].includes(code) || e?.name === 'AbortError') return '';
  return (WHY[e?.reason] || WHY[code] || `That did not work${code ? ` (${code})` : ''}. Try again in a minute.`) + kept + (kept && AGAIN.includes(code) ? ' Press the button again.' : '');
}

// ---------------------------------------------------------------- checking answers

/** Text up to a length. A longer one ends at a whole word. */
const str = (x, max = 900) => { const s = typeof x === 'string' ? x.trim() : ''; return s.length <= max ? s : s.slice(0, max).replace(/[\s,;:(]+\S*$/, '') + '…'; };
const day = x => (/^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : '');
const url = x => (typeof x === 'string' && /^https:\/\/[^\s]+$/.test(x) ? x : '');
const list = (x, f, max) => (Array.isArray(x) ? x.map(f).filter(Boolean).slice(0, max) : []);
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sources = (x, max) => list(x, s => (url(s?.url) ? { t: str(s.t, 100) || 'Source', url: url(s.url) } : null), max);
/** Headlines with their link and time. */
export const cleanWire = x => list(x, n => (str(n?.h) && url(n.url) && n.t > 0 ? { h: str(n.h, 240), src: str(n.src, 60), url: url(n.url), t: +n.t } : null), 10);

export function cleanBrief(r) {
  const news = list(r?.news, n => (str(n?.h) && url(n.url) && day(n.d) ? { d: day(n.d), h: str(n.h, 300), why: str(n.why, 500), imp: Math.sign(+n.imp || 0), src: str(n.src, 60), url: url(n.url) } : null), 12);
  if (!str(r?.bottom) || news.length < 2) throw bad();
  news.sort((a, b) => order(b.d, a.d));                                      // items of the same day stay as they were put
  return {
    bottom: str(r.bottom), points: list(r.points, p => str(p, 400), 7), news,
    next: list(r.next, n => (day(n?.d) && str(n.e) ? { d: day(n.d), e: str(n.e, 160), note: str(n.note, 400) } : null), 7).sort((a, b) => order(a.d, b.d)),
  };
}

export function cleanProj(r, px) {
  if (!(px > 0)) throw bad();
  const one = x => {
    const [a, b, c] = [+x?.bear, +x?.base, +x?.bull];
    const p = list(x?.p, v => +v, 3), sum = p.reduce((s, v) => s + v, 0);
    if (!(a > 0 && a < b && b < c) || p.length !== 3 || !(sum > 0) || !str(x.why)) throw bad();
    if (a < px * 0.15 || c > px * 6) throw bad();     // off by a factor: wrong unit or wrong share count
    return { bear: a, base: b, bull: c, p: p.map(v => Math.round(v / sum * 100)), why: str(x.why, 1600) };
  };
  return {
    px, m1: one(r?.m1), m6: one(r?.m6), y1: one(r?.y1),
    up: list(r.up, x => str(x, 300), 5), down: list(r.down, x => str(x, 300), 5), flip: str(r.flip, 500),
    src: sources(r.src, 16), ...(str(r.how) && { how: str(r.how) }),
  };
}

export function cleanMood(r) {
  const drives = list(r?.drives, d => (str(d?.h) && str(d.b) ? { h: str(d.h, 90), b: str(d.b, 700), dir: Math.sign(+d.dir || 0), src: sources(d.src, 3) } : null), 5);
  if (!str(r?.head) || !str(r.lead) || drives.length < 2) throw bad();
  return {
    head: str(r.head, 110), lead: str(r.lead, 900), drives, up: list(r.up, x => str(x, 300), 4), down: list(r.down, x => str(x, 300), 4),
    polls: list(r.polls, p => (str(p?.name) && day(p.d) && str(p.val) && url(p.url) ? { name: str(p.name, 80), d: day(p.d), val: str(p.val, 140), tone: ['fear', 'greed'].includes(p.tone) ? p.tone : 'neutral', note: str(p.note, 500), src: str(p.src, 60), url: url(p.url) } : null), 10),
  };
}

/** One stock of the weekly list, or null. `known` holds a line per stock, with its price if there is one. `full`: with its reasons. */
function cleanPick(p, known, full) {
  const s = str(p?.s, 8).toUpperCase().replace(/\W/g, ''), line = s && new RegExp('^' + s + ' .*', 'm').exec(known)?.[0];
  if (!line || (full ? !str(p.why) || !str(p.expect) : !str(p.head))) return null;
  const px = +/: ([\d.]+),/.exec(line)?.[1], level = v => (+v > 0 && !(Math.abs(+v / px - 1) > 0.6) ? +v : null);     // off by more than that is a slip
  const above = level(p.above), below = level(p.below), ok = above === null || below === null || below < above;
  return {
    s, bias: ['up', 'down'].includes(p.bias) ? p.bias : 'both', head: str(p.head, 160), why: str(p.why), expect: str(p.expect), when: str(p.when, 160), swing: str(p.swing, 60),
    above: ok ? above : null, below: ok ? below : null, conf: ['high', 'medium', 'low'].includes(p.conf) ? p.conf : 'medium', src: sources(p.src, 4),
  };
}
export function cleanWeek(r, known, full = true) {
  const seen = new Set();
  const picks = list(r?.picks, p => { const c = cleanPick(p, known, full); if (!c || seen.has(c.s)) return null; seen.add(c.s); return c; }, 20);
  if (picks.length < 12) throw bad();
  return {
    intro: str(r.intro, 900), picks,
    cal: list(r.cal, c => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(c?.t) && str(c.name) ? { t: c.t.slice(0, 16), name: str(c.name, 120), exp: str(c.exp, 80), prev: str(c.prev, 80), why: str(c.why, 400) } : null), 18).sort((a, b) => order(a.t, b.t)),
    themes: list(r.themes, t => (str(t?.h) && str(t.b) ? { h: str(t.h, 90), b: str(t.b, 900), src: sources(t.src, 4) } : null), 7),
  };
}
