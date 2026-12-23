// Headlines: which of them are about a symbol, and which are worth reading. The source answers with whatever is new, and more than
// half of that comes from sites that write the same piece about every share every day.

/** How headlines call them, where that is not simply the name. */
const metal = m => `(?<![A-Z][a-z]+ )${m}(?! (?:IRA|&|Corp|Range|Mines?|Mining|Miners?|Resources|Project|Discover\\w+|ETFs?))`;      // the metal, not a mine called after it
const MARKET = 'Stock [Mm]arkets?|Wall St(?:reet)?|US (?:Equity Indexes|stocks)|Equities (?:Rise|Fall)|Stocks (?:close|fall|gain|jump|rally|rise|slide|surge|tumble)s?';
const NAMES = {
  NQ: `Nasdaq|(?:Tech|Chip|AI) [Ss]tocks|${MARKET}`, ES: `S&P 500|${MARKET}`, YM: `Dow|${MARKET}`, RTY: `Russell 2000|[Ss]mall[- ]?[Cc]aps?|${MARKET}`,
  GC: metal('Gold'), SI: metal('Silver'), HG: metal('[Cc]opper'), CL: '[Oo]il|[Cc]rude|OPEC\\+?|Hormuz', DAX: 'DAX|Germany?|STOXX|Europe(?:an)? (?:[Ss]hares|[Ss]tocks|[Ee]quities)', VIX: 'VIX|[Vv]olatility',
  US10Y: 'Treasur(?:y|ies)|yields|Fed|[Rr]ate [Hh]ikes?|[Ii]nflation|PCE|CPI', DXY: '[Dd]ollar(?! (?:General|Tree))|DXY|[Gg]reenback', EURUSD: 'EUR/USD|Euro|ECB', BTC: 'Bitcoin|Crypto', ETH: 'Ether(?:eum)?|Crypto',
  NVDA: 'N[Vv][Ii][Dd][Ii][Aa]|Jensen Huang', GOOGL: 'Google|Alphabet|Waymo', META: 'Meta|Facebook|Instagram|WhatsApp', AMZN: 'Amazon|AWS', TSM: 'TSMC|Taiwan Semiconductor', SMCI: 'Super ?[Mm]icro', ARM: 'Arm(?: Holdings)?', SKHY: 'SK [Hh]ynix', ORCL: 'Oracle(?! of)',
  ANT: 'Anthropic|Claude', SPCX: 'SpaceX|Starlink|Starship', BRKB: 'Berkshire|Buffett', JPM: 'JPMorgan|Dimon', BAC: 'Bank of America|BofA', GS: 'Goldman(?: Sachs)?', MSTR: 'MicroStrategy|Saylor', LLY: 'Lilly', JNJ: 'Johnson & Johnson|J&J', KO: 'Coca-Cola|Coke',
  PG: 'Procter|P&G', GEV: 'GE Vernova', GE: 'GE Aerospace|General Electric', XOM: 'Exxon(?:Mobil)?', DIS: 'Disney', KLAC: 'KLA', AMAT: 'Applied Materials', LRCX: 'Lam Research', TXN: 'Texas Instruments', WDC: 'Western Digital', PANW: 'Palo Alto', DELL: 'Dell',
};
const WORDS = new Set(['NOW', 'APP', 'CAT', 'COST', 'ARM', 'LITE', 'NBIS']);      // tickers that are words too
const known = new Map();
function pattern(sym) {
  if (!known.has(sym)) {
    const name = NAMES[sym.s] ?? (sym.short || sym.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    known.set(sym, new RegExp(`(?<![A-Za-z])(?:${name})(?![A-Za-z])|\\((?:[A-Za-z]+: ?)?${sym.y || sym.s}\\)${sym.type === 'stock' && sym.s.length > 2 && !WORDS.has(sym.s) ? `|\\b${sym.s}\\b` : ''}`));
  }
  return known.get(sym);
}
/** Is this headline about the symbol, and not only found under it? What a company in Ljubljana has announced itself always is. */
export const about = (sym, n) => !!sym.isin || pattern(sym).test(n.h);

const PULP = /motley|zacks|tikr|24\/7|gurufocus|insider monkey|simply wall|trefis|investorplace|stocktwits|marketbeat|barchart|tipranks|etf\.com|cryptoprowl/i;
/** Tables, market studies for sale and notices of small mines. */
const PAPER = /^BC-|\((TSX|CSE|OTC|ASX)|\b(market (forecast|size|report)|research report|profiling|cagr|assays?|drilling|g\/t|private placement|surface sampling)\b/i;
/** Advice, guesswork and questions instead of news. */
export const pulp = n => PULP.test(n.src) || PAPER.test(n.h) || /\?(\s|$)|\b(opinion|should you|best (stocks?|etfs?)|to buy|must-own|set to soar|stocks to watch|here[’']s (why|what|how)|could make you|millionaire|retire(e|es|ment)|cramer|why .* (stock|shares) (is|are|jumped|fell|popped))\b/i.test(n.h);
const BIG = /\b(earnings|results|quarter(ly)?|guidance|forecasts?|outlook|profits?|revenue|sales|beats?|misses|tops|raises?|cuts?|lowers?|slashes|upgrade[sd]?|downgrade[sd]?|acqui\w+|merger|takeover|lawsuit|sues?|sued|probe|scandal|investigat\w+|antitrust|fda|recalls?|approv\w+|rejects?|ceo|cfo|resign\w*|layoffs?|split|buyback|tariffs?|bans?|banned|bankrupt\w*|crash\w*|plung\w+|soar\w*|surg\w+|tumbl\w+|jumps?|sinks?|slides?|rall(y|ies)|record|hack\w*|breach|outage|inflation|pce|cpi|jobs|gdp|fed|hikes?)\b/i;
/** Speaks of something that has happened. */
export const matters = n => BIG.test(n.h) && !pulp(n);

/** One story often comes several times: corrected, brought up to date, or as a report on the market that is written again every hour. */
const same = n => {
  const h = n.h.replace(/^((correction|update|exclusive|breaking|\w+ digest):\s*)+/i, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), round = /^(us equity indexes|us equit|equities|sector update|stock market today|wall st)/.exec(h);
  return round ? `${round[0]} ${n.src} ${Math.floor(n.t / 43200)}` : h.slice(0, 70);
};
/** The headlines of the last ten days about a symbol out of a heap, newest first, each story once. Announcements in Ljubljana are rare, so they stay longer. */
export function pick(sym, heap, max = 8) {
  const seen = new Set(), since = Date.now() / 1000 - 864e3;
  return heap.filter(n => about(sym, n) && (sym.isin || (n.t > since && !pulp(n)))).sort((a, b) => b.t - a.t).filter(n => !seen.has(same(n)) && seen.add(same(n))).slice(0, max);
}
