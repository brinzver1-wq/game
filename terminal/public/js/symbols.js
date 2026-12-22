// The instruments. Shared by the page, the local server and the snapshot script.
// y: Yahoo ticker. isin: traded in Ljubljana and read from that exchange. f: Yahoo ticker for filings only.
// tz/open/close: exchange clock, seconds after local midnight. adr: shares behind one listed certificate.

const NY = { tz: 'America/New_York', open: 34200, close: 57600, dec: 2, cur: '$', type: 'stock' };
const FUT = { tz: 'America/New_York', dec: 2, cur: '', type: 'future' };
const us = (s, name, group, more) => ({ ...NY, s, y: s, name, group, ...more });

export const GROUPS = ['Core', 'Megacap', 'AI chips', 'AI cloud and software', 'On the calendar'];

export const SYMBOLS = [
  { ...FUT, s: 'NQ', y: 'NQ=F', name: 'Nasdaq 100 futures', short: 'Nasdaq 100', group: 'Core', kind: 'Index', also: 'nasdaq ndx qqq nq100' },
  { ...FUT, s: 'ES', y: 'ES=F', name: 'S&P 500 futures', short: 'S&P 500', group: 'Core', kind: 'Index', also: 'spx spy s&p sp500 us500' },
  { ...FUT, s: 'GC', y: 'GC=F', name: 'Gold futures', short: 'Gold', group: 'Core', kind: 'Commodity', dec: 1, cur: '$', also: 'xau xauusd gold' },
  us('NVDA', 'NVIDIA', 'Core'),
  { ...NY, s: 'KRKG', isin: 'SI0031102120', f: 'KRK.WA', name: 'Krka', group: 'Core', tz: 'Europe/Ljubljana', open: 32400, close: 55800, cur: '€', also: 'krka ljubljana pharma ljse' },

  us('AAPL', 'Apple', 'Megacap'),
  us('MSFT', 'Microsoft', 'Megacap'),
  us('GOOGL', 'Alphabet', 'Megacap', { also: 'google goog gemini' }),
  us('AMZN', 'Amazon', 'Megacap', { also: 'aws' }),
  us('META', 'Meta Platforms', 'Megacap', { short: 'Meta', also: 'facebook instagram' }),
  us('TSLA', 'Tesla', 'Megacap'),
  us('NFLX', 'Netflix', 'Megacap'),

  us('AVGO', 'Broadcom', 'AI chips'),
  us('AMD', 'AMD', 'AI chips', { also: 'advanced micro devices' }),
  us('TSM', 'TSMC', 'AI chips', { adr: 5, also: 'taiwan semiconductor' }),
  us('MU', 'Micron', 'AI chips'),
  us('SMCI', 'Super Micro Computer', 'AI chips', { short: 'Supermicro', also: 'supermicro' }),
  us('MRVL', 'Marvell', 'AI chips'),
  us('ARM', 'Arm Holdings', 'AI chips'),
  us('INTC', 'Intel', 'AI chips'),
  us('QCOM', 'Qualcomm', 'AI chips'),
  us('ASML', 'ASML', 'AI chips'),
  us('AMAT', 'Applied Materials', 'AI chips', { short: 'Applied Mat.' }),
  us('LRCX', 'Lam Research', 'AI chips'),
  us('SNDK', 'SanDisk', 'AI chips'),

  us('ORCL', 'Oracle', 'AI cloud and software'),
  us('PLTR', 'Palantir', 'AI cloud and software'),
  us('CRWV', 'CoreWeave', 'AI cloud and software'),
  us('NBIS', 'Nebius', 'AI cloud and software'),
  us('DELL', 'Dell Technologies', 'AI cloud and software', { short: 'Dell' }),
  us('VRT', 'Vertiv', 'AI cloud and software'),
  us('ANT', 'Anthropic', 'AI cloud and software', { also: 'claude' }),
  us('SPCX', 'SpaceX', 'AI cloud and software', { also: 'starlink xai' }),

  us('PAYX', 'Paychex', 'On the calendar'),
  us('KBH', 'KB Home', 'On the calendar'),
  us('DIS', 'Walt Disney', 'On the calendar'),
];

export const BY_ID = new Map(SYMBOLS.map(s => [s.s, s]));
