// Claude inside the page: refresh a briefing, redo projections, rebuild the weekly list, answer a question.
// Every call is started by a click. Nothing here runs on load.

import { LIVE } from './data.js';

let sample = null, web = false;

/** Resolves true when this view can ask Claude. Whether it can also search the web is a separate answer: see canSearch. */
export async function ready() {
  if (LIVE) {
    const r = await fetch('api/claude').then(x => x.json()).catch(() => null);
    if (r?.ready) { sample = viaServer; web = true; }
    return web;
  }
  try {
    sample = await window.claude?.use?.('sample');
    web = !!(sample && (await sample.limits()).webSearch);
  } catch { web = false; }
  return !!sample;
}
export const canSearch = () => web;
export const canAsk = () => !!sample;

/** The local version asks through Claude Code on the same computer. Same calls, same answers. */
async function viaServer(prompt, { signal } = {}) {
  const r = await fetch('api/claude', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt }), signal });
  if (!r.ok) throw new Error(await r.text());
  const { text } = await r.json();
  return { text, sources: [...new Set(text.match(/https:\/\/[^\s)\]"]+/g))].map(url => ({ url, title: url })) };
}
viaServer.json = async (prompt, o) => {
  const { text } = await viaServer(prompt + '\n\nAnswer with the JSON only.', o);
  try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { throw Object.assign(new Error('Not JSON'), { code: 'invalid_json' }); }
};

const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/New_York' });

const RULES = `Rules:
- Search the web first. Use only facts you found in search results for this answer, never from memory.
- Every news item needs the https URL of the page it came from. Leave out anything you cannot source.
- If two sources disagree on a number, say so in the item instead of picking one silently.
- Plain English, short sentences, exact numbers. No hype, no advice to buy or sell.
- Write prices with their currency sign and clock times with "New York".
- Write for a reader who sees only the finished page: never mention this request, the figures it gave you or your searches.
- If the company is Anthropic (ANT), stay strictly with published facts and analyst figures: Claude is made by Anthropic.`;

function facts(sym, f) {
  return `Instrument: ${sym.name} (${sym.s}${sym.s === 'KRKG' ? ', Krka d.d., Ljubljana Stock Exchange' : ''})${sym.tell ? '\n' + sym.tell : ''}
Today: ${today()}
${f}`;
}

const NEWS_FORMAT = `Return one JSON object:
{
 "bottom": "two sentences: what matters most right now and what it means for the price",
 "points": ["3 to 5 short points, each one fact plus why it matters"],
 "news": [{"d":"YYYY-MM-DD","h":"headline in your own words, with the key number","why":"one sentence on why it moves the price","imp":1 | 0 | -1,"src":"publisher","url":"https://..."}],
 "next": [{"d":"YYYY-MM-DD","e":"event","note":"what to look for, with the expected number if there is one"}]
}
news: 5 to 9 items, newest first, from the last six weeks. imp: 1 helps the price, -1 hurts it, 0 mixed.
next: 2 to 5 dated events still ahead.`;

const PROJ_FORMAT = `Return one JSON object:
{
 "m1": {"bear":number,"base":number,"bull":number,"p":[bear%,base%,bull%],"why":"3 to 5 sentences"},
 "m6": {same},
 "y1": {same},
 "up": ["3 things that would push the price up"],
 "down": ["3 things that would push it down"],
 "flip": "the one observable event or price level that would change this view",
 "src": [{"t":"page title","url":"https://..."}]
}
How to build the numbers:
- Bear and bull are where the price ends up if that case plays out. Keep them close to the one-standard-deviation range given above unless a dated event justifies more, and say so if it does.
- Base starts from the analyst consensus you find (for a market: published bank and agency forecasts), cut back for how such targets usually overshoot, and adjusted for the trend and levels given above.
- p adds up to 100. bear < base < bull.
- why must name the numbers it rests on: the consensus, the levels, the dated events.`;

async function json(prompt, { signal, onText, tier = 'default' } = {}) {
  return sample.json(prompt, { webSearch: true, cache: false, signal, onText, modelTier: tier });
}

export async function brief(sym, f, old, opt) {
  const r = await json(`${facts(sym, f)}

You keep the news folder for this instrument. Find what is new since the last briefing and write it again.
Last briefing, for context only (it may be out of date): ${JSON.stringify({ bottom: old?.bottom, news: old?.news?.slice(0, 5).map(n => n.d + ' ' + n.h) })}

${RULES}

${NEWS_FORMAT}`, opt);
  return cleanBrief(r);
}

export async function projections(sym, f, px, opt) {
  const r = await json(`${facts(sym, f)}

Write price projections for one month, six months and one year ahead.

${RULES}

${PROJ_FORMAT}`, opt);
  return cleanProj(r, px);
}

export async function week(list, opt) {
  const r = await json(`Today: ${today()}
You choose the 20 stocks most worth watching over the next five trading days, from this list only. Current prices, trend and normal weekly move are given.
${list}

Search first for: this week's economic calendar with consensus numbers, the main market news of the last two days, earnings and events for these companies this week.

${RULES}

Return one JSON object:
{
 "intro": "three sentences: what drives markets this week and how that shaped the list",
 "cal": [{"t":"YYYY-MM-DDTHH:MM in New York time","name":"event, at most 45 characters","exp":"the expected number and nothing else, at most 40 characters, or empty","prev":"the previous number and nothing else, at most 40 characters, or empty","why":"what each outcome would do, one or two sentences"}],
 "themes": [{"h":"short title","b":"2 to 3 sentences on one force behind this week’s prices","src":[{"t":"publisher","url":"https://..."}]}],
 "picks": [{"s":"symbol from the list","bias":"up"|"down"|"both","head":"one line","why":"why it is on the list: 2 to 3 sentences with the news and numbers behind it","expect":"exactly what you expect: direction, size in %, timing and levels","when":"the time that matters","swing":"normal move and until when, for example ±7% by Friday","above":number,"below":number,"conf":"high"|"medium"|"low","src":[{"t":"publisher","url":"https://..."}]}]
}
cal: 6 to 12 events of the next seven days, in order. themes: 3 or 4.
Exactly 20 picks, most important first. "above" is the price that confirms the idea to the upside, "below" the price that breaks it; both must sit within two normal weekly moves of the current price.`, { ...opt, tier: 'complex' });
  return cleanWeek(r, list);
}

const PAGE_RULES = `Rules:
- You cannot search the web here. Answer only from the figures and texts above. If they do not hold the answer, say so in one sentence.
- Plain English, short sentences, exact numbers. No hype, no advice to buy or sell.
- If the company is Anthropic (ANT), stay strictly with the published facts above: Claude is made by Anthropic.`;

export async function ask(sym, f, note, q, opt = {}) {
  const { signal, onText } = opt, search = web;
  try {
    const r = await sample(`${facts(sym, f)}

What the page already says about it:
${JSON.stringify(note).slice(0, 16000)}

The reader asks: ${q}

${search ? RULES : PAGE_RULES}
Answer in at most 150 words of plain text, no headings, no markdown. Start with the answer.`, { ...(search && { webSearch: true }), cache: false, signal, onText });
    return { text: r.text, sources: (r.sources || []).filter(s => /^https:\/\//.test(s.url)).slice(0, 6) };
  } catch (e) {
    if (!search || e?.code !== 'web_search_unavailable') throw e;
    web = false;                      // searching was refused: the page's own texts can still answer
    return ask(sym, f, note, q, opt);
  }
}

/** What to tell the reader when a call fails. A failed update adds that the saved text is still there. */
export function explain(e, kept = ' The saved version stays as it is.') {
  switch (e?.code) {
    case 'cancelled': case 'aborted': return '';
    case 'not_granted': return 'Claude was not given permission to answer here.' + kept;
    case 'web_search_unavailable': return 'Claude may not search the web in this view.' + kept;
    case 'rate_limited': return 'You have reached your usage limit for now. Try again later.' + kept;
    case 'invalid_json': case 'bad_answer': return 'Claude’s answer came back incomplete. Try once more.' + kept;
    default: return e?.name === 'AbortError' ? '' : 'That did not work. Try again in a minute.' + kept;
  }
}

// ---------------------------------------------------------------- checking answers

/** Text up to a length. A longer one ends at a whole word. */
const str = (x, max = 900) => { const s = typeof x === 'string' ? x.trim() : ''; return s.length <= max ? s : s.slice(0, max).replace(/[\s,;:(]+\S*$/, '') + '…'; };
const day = x => (/^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : '');
const url = x => (typeof x === 'string' && /^https:\/\/[^\s]+$/.test(x) ? x : '');
const list = (x, f, max) => (Array.isArray(x) ? x.map(f).filter(Boolean).slice(0, max) : []);
const sources = (x, max) => list(x, s => (url(s?.url) ? { t: str(s.t, 100) || 'Source', url: url(s.url) } : null), max);
const bad = () => Object.assign(new Error('Unusable answer'), { code: 'bad_answer' });

export function cleanBrief(r) {
  const news = list(r?.news, n => (str(n?.h) && url(n.url) && day(n.d) ? { d: day(n.d), h: str(n.h, 300), why: str(n.why, 500), imp: Math.sign(+n.imp || 0), src: str(n.src, 60), url: url(n.url) } : null), 12);
  if (!str(r?.bottom) || news.length < 2) throw bad();
  news.sort((a, b) => (a.d < b.d ? 1 : -1));
  return {
    bottom: str(r.bottom), points: list(r.points, p => str(p, 400), 6), news,
    next: list(r.next, n => (day(n?.d) && str(n.e) ? { d: day(n.d), e: str(n.e, 160), note: str(n.note, 400) } : null), 6).sort((a, b) => (a.d < b.d ? -1 : 1)),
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
    src: sources(r.src, 8),
  };
}

export function cleanWeek(r, known) {
  const seen = new Set();
  const picks = list(r?.picks, p => {
    const s = str(p?.s, 8).toUpperCase();
    if (seen.has(s) || !new RegExp('^' + s.replace(/\W/g, '') + ' ', 'm').test(known) || !str(p.why) || !str(p.expect)) return null;
    seen.add(s);
    return {
      s, bias: ['up', 'down'].includes(p.bias) ? p.bias : 'both', head: str(p.head, 160), why: str(p.why), expect: str(p.expect), when: str(p.when, 160), swing: str(p.swing, 60),
      above: +p.above > 0 ? +p.above : null, below: +p.below > 0 ? +p.below : null, conf: ['high', 'medium', 'low'].includes(p.conf) ? p.conf : 'medium',
      src: sources(p.src, 4),
    };
  }, 20);
  if (picks.length < 12) throw bad();
  return {
    intro: str(r.intro, 900), picks,
    cal: list(r.cal, c => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(c?.t) && str(c.name) ? { t: c.t.slice(0, 16), name: str(c.name, 120), exp: str(c.exp, 80), prev: str(c.prev, 80), why: str(c.why, 400) } : null), 14).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0)),
    themes: list(r.themes, t => (str(t?.h) && str(t.b) ? { h: str(t.h, 90), b: str(t.b, 700), src: sources(t.src, 3) } : null), 5),
  };
}
