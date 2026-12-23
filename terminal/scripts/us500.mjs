// The 500 largest US companies with their sectors: node scripts/us500.mjs
// Writes lib/us500.json, the list behind the market breadth on the sentiment page. Once or twice a year is enough.

import { writeFile } from 'node:fs/promises';
import { yahoo } from '../lib/feeds.mjs';

const NAME = { 'Communication Services': 'Communication', 'Consumer Cyclical': 'Cars, shops, travel', 'Consumer Defensive': 'Everyday goods', 'Financial Services': 'Finance', Healthcare: 'Health', Industrials: 'Industry', 'Basic Materials': 'Materials' };
const num = x => +String(x).replace(/[$,%]/g, '') || 0;
const r = await fetch('https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; trading-terminal)', accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
if (!r.ok) throw new Error('The list of US shares does not answer: HTTP ' + r.status);
// One ordinary share per company: no funds, partnerships, preferred shares, notes or warrants. A few US companies come without a country.
const HOME = ['CBOE'], other = /preferred|depositary|\bnotes\b|zones|debenture|warrant|\bunits?\b|perpetual|\bfund\b|\betf\b|\d%|partner|\bL\.?P\.?\b/i;
const company = n => n.toLowerCase().replace(/\b(class [a-z]\b.*|common stock.*|ordinary share.*|capital stock.*|\(.*|new\b.*|series [a-z]\b.*)$/i, '').replace(/[^a-z0-9]+/g, ' ').trim();
const best = new Map();
for (const x of (await r.json()).data.rows) {
  if (!(x.country === 'United States' || HOME.includes(x.symbol)) || !num(x.marketCap) || other.test(x.name) || !/^[A-Z]+(\/[A-Z])?$/.test(x.symbol)) continue;
  const k = company(x.name), o = best.get(k); if (!o || num(x.volume) > num(o.volume)) best.set(k, x);
}
const top = [...best.values()].sort((a, b) => num(b.marketCap) - num(a.marketCap)).slice(0, 500).map(x => x.symbol.replace('/', '-')), queue = [...top], of = new Map();
await Promise.all(Array.from({ length: 8 }, async () => {
  while (queue.length) { const s = queue.shift(), q = (await yahoo(`/v1/finance/search?q=${encodeURIComponent(s)}&quotesCount=6&newsCount=0`)).quotes?.find(q => q.symbol === s); of.set(s, q?.sector || ''); }
}));
const lost = top.filter(s => !of.get(s)), sectors = {};
if (lost.length > 5) throw new Error('No sector for ' + lost.join(', '));
for (const s of top) if (of.get(s)) (sectors[NAME[of.get(s)] || of.get(s)] ||= []).push(s);
const out = Object.fromEntries(Object.entries(sectors).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [k, v.sort().join(' ')]));
await writeFile(new URL('../lib/us500.json', import.meta.url), JSON.stringify({ at: new Date().toISOString().slice(0, 10), sectors: out }, null, 1) + '\n');
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(20), v.split(' ').length);
if (lost.length) console.log('Without a sector, left out:', lost.join(' '));
