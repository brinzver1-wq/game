// The instruments. Shared by the page, the local server and the snapshot script.
// y: Yahoo ticker. isin: traded in Ljubljana and read from that exchange. f: Yahoo ticker for filings only.
// tz/open/close: exchange clock, seconds after local midnight. adr: shares behind one listed certificate.
// omit: company figures that say nothing for this kind of business. common: profit after preferred dividends, as banks report it.
// byTime: no reliable intraday volume at the source, so the profile counts time spent at a price. dry: no daily volume either. unit: written after the number.
// turn: volume is money and not a number of shares, written with this currency sign.
// cases: names for the three projections where bear and bull would mislead. from: what the base case starts from, if that is unusual.
// tell: what Claude has to know. ask: words for the headline search.

const NY = { tz: 'America/New_York', open: 34200, close: 57600, dec: 2, cur: '$', type: 'stock' };
const FUT = { tz: 'America/New_York', dec: 2, cur: '', type: 'future' };
const COIN = { tz: 'UTC', open: 0, close: 86400, dec: 2, cur: '$', type: 'crypto', kind: 'Crypto', group: 'Markets', turn: '$', byTime: true };
const INDEX = { dec: 2, cur: '', type: 'index', kind: 'Index', group: 'Markets', byTime: true };
const mkt = (s, y, name, short, more) => ({ ...FUT, s, y, name, short, group: 'Markets', ...more });
const us = (s, name, group, more) => ({ ...NY, s, y: s, name, group, ...more });

export const GROUPS = ['Core', 'Markets', 'Megacap', 'AI chips', 'Storage, optics, analog', 'AI cloud and software', 'Finance', 'Health', 'Consumer', 'Industry and energy', 'On the calendar'];

export const SYMBOLS = [
  { ...FUT, s: 'NQ', y: 'NQ=F', name: 'Nasdaq 100 futures', short: 'Nasdaq 100', group: 'Core', kind: 'Index', also: 'nasdaq ndx qqq nq100' },
  { ...FUT, s: 'ES', y: 'ES=F', name: 'S&P 500 futures', short: 'S&P 500', group: 'Core', kind: 'Index', also: 'spx spy s&p sp500 us500' },
  { ...FUT, s: 'GC', y: 'GC=F', name: 'Gold futures', short: 'Gold', group: 'Core', kind: 'Commodity', dec: 1, cur: '$', also: 'xau xauusd gold' },
  us('NVDA', 'NVIDIA', 'Core'),
  { ...NY, s: 'KRKG', isin: 'SI0031102120', f: 'KRK.WA', name: 'Krka', group: 'Core', tz: 'Europe/Ljubljana', open: 32400, close: 55800, cur: '€', also: 'krka ljubljana pharma ljse' },
  { ...INDEX, s: 'SBITOP', isin: 'SI0026109882', name: 'Slovenian blue chips', short: 'Slovenia', group: 'Core', tz: 'Europe/Ljubljana', open: 32400, close: 55800, byTime: false, turn: '€', from: 'the average analyst targets for its largest shares, weighted as in the index', also: 'slovenia slovenija ljubljana ljse sbi top blue chip index', tell: 'SBITOP is the blue-chip index of the Ljubljana Stock Exchange: eleven Slovenian shares, weighted by the value that trades freely. Krka is about 30%, NLB 20% and Petrol 19%, then Luka Koper, Sava, Triglav, Salus, Telekom Slovenije, Cinkarna Celje, Vzajemna and Equinox. Prices are index points, not euros, and dividends are not included. Volume is the turnover of these shares in euros. Hardly anyone publishes a forecast for the index, so build the base case from the analyst targets for its largest shares, weighted as in the index. Most news about it is in Slovenian, so search in Slovenian too.' },

  mkt('YM', 'YM=F', 'Dow Jones futures', 'Dow Jones', { kind: 'Index', dec: 0, also: 'djia dji dia us30 dow' }),
  mkt('RTY', 'RTY=F', 'Russell 2000 futures', 'Russell 2000', { kind: 'Index', dec: 1, also: 'iwm rut us2000 small caps' }),
  { ...INDEX, s: 'DAX', y: '^GDAXI', name: 'DAX 40', short: 'Germany 40', tz: 'Europe/Berlin', open: 32400, close: 63000, dec: 0, also: 'ger40 de40 germany gdaxi', ask: '^GDAXI' },
  { ...INDEX, s: 'VIX', dry: true, y: '^VIX', name: 'VIX volatility index', short: 'Volatility', tz: 'America/New_York', open: 10800, close: 58500, cases: ['Low', 'Base', 'High'], also: 'fear cboe volatility', ask: 'VIX', tell: 'The VIX is the yearly swing, in percent, that S&P 500 options price in for the next 30 days. It cannot be bought directly. "bear" means a lower VIX (calm), "bull" a higher one (stress).' },
  { ...INDEX, s: 'US10Y', dry: true, y: '^TNX', name: 'US 10-year Treasury yield', short: '10-year yield', tz: 'America/New_York', open: 30000, close: 54000, dec: 3, unit: '%', kind: 'Yield', cases: ['Low', 'Base', 'High'], also: 'tnx bonds rates treasury yield ten year zn', ask: '^TNX', tell: 'All prices here are the yield in percent. "bear" means a lower yield, "bull" a higher one. Give changes in basis points.' },
  mkt('DXY', 'DX-Y.NYB', 'US Dollar Index', 'Dollar index', { kind: 'Currency', byTime: true, dry: true, also: 'usd dollar dx usdx', ask: 'dollar index' }),
  { ...FUT, s: 'EURUSD', y: 'EURUSD=X', name: 'Euro / US dollar', short: 'Euro / dollar', group: 'Markets', kind: 'Currency', type: 'currency', tz: 'Europe/London', open: 0, close: 86400, dec: 4, byTime: true, dry: true, also: 'eur usd euro forex fx', ask: 'EURUSD' },
  mkt('CL', 'CL=F', 'WTI crude oil futures', 'Crude oil', { kind: 'Commodity', below: true, cur: '$', also: 'wti usoil oil crude', ask: 'CL=F' }),
  mkt('SI', 'SI=F', 'Silver futures', 'Silver', { kind: 'Commodity', dec: 3, cur: '$', also: 'xag xagusd slv', ask: 'SI=F' }),
  mkt('HG', 'HG=F', 'Copper futures', 'Copper', { kind: 'Commodity', dec: 4, cur: '$', also: 'copper', ask: 'HG=F' }),
  { ...COIN, s: 'BTC', y: 'BTC-USD', name: 'Bitcoin', dec: 0, also: 'btcusd btcusdt xbt crypto' },
  { ...COIN, s: 'ETH', y: 'ETH-USD', name: 'Ether', short: 'Ethereum', also: 'ethusd ethusdt ethereum crypto', ask: 'Ethereum' },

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
  us('SKHY', 'SK hynix', 'AI chips', { f: '000660.KS', adr: 0.1, also: 'hynix hbm korea memory' }),
  us('KLAC', 'KLA', 'AI chips', { also: 'kla tencor' }),

  us('STX', 'Seagate', 'Storage, optics, analog', { also: 'hard drives hdd' }),
  us('WDC', 'Western Digital', 'Storage, optics, analog', { short: 'Western Dig.', also: 'wd hard drives hdd' }),
  us('LITE', 'Lumentum', 'Storage, optics, analog', { also: 'optical lasers' }),
  us('COHR', 'Coherent', 'Storage, optics, analog', { also: 'optical lasers' }),
  us('TXN', 'Texas Instruments', 'Storage, optics, analog', { short: 'Texas Instr.', also: 'ti analog' }),
  us('ADI', 'Analog Devices', 'Storage, optics, analog'),

  us('ORCL', 'Oracle', 'AI cloud and software'),
  us('PLTR', 'Palantir', 'AI cloud and software'),
  us('CRWV', 'CoreWeave', 'AI cloud and software'),
  us('NBIS', 'Nebius', 'AI cloud and software'),
  us('DELL', 'Dell Technologies', 'AI cloud and software', { short: 'Dell' }),
  us('VRT', 'Vertiv', 'AI cloud and software'),
  us('ANT', 'Anthropic', 'AI cloud and software', { also: 'claude' }),
  us('SPCX', 'SpaceX', 'AI cloud and software', { also: 'starlink xai' }),
  us('CSCO', 'Cisco', 'AI cloud and software', { also: 'networking' }),
  us('CRM', 'Salesforce', 'AI cloud and software', { also: 'slack agentforce' }),
  us('NOW', 'ServiceNow', 'AI cloud and software'),
  us('PANW', 'Palo Alto Networks', 'AI cloud and software', { short: 'Palo Alto', also: 'cybersecurity' }),
  us('CRWD', 'CrowdStrike', 'AI cloud and software', { also: 'cybersecurity' }),
  us('APP', 'AppLovin', 'AI cloud and software', { also: 'advertising' }),

  us('BRKB', 'Berkshire Hathaway', 'Finance', { y: 'BRK-B', adr: 1 / 1500, short: 'Berkshire', also: 'brk.b brk-b brk buffett' }),
  us('JPM', 'JPMorgan Chase', 'Finance', { common: true, short: 'JPMorgan', omit: 'fcf cash debt', also: 'jp morgan bank' }),
  us('BAC', 'Bank of America', 'Finance', { common: true, short: 'Bank of Am.', omit: 'fcf cash debt', also: 'bofa' }),
  us('GS', 'Goldman Sachs', 'Finance', { common: true, short: 'Goldman', omit: 'fcf cash debt' }),
  us('V', 'Visa', 'Finance', { omit: 'rev grow' }),
  us('MA', 'Mastercard', 'Finance'),
  us('HOOD', 'Robinhood', 'Finance', { omit: 'fcf cash debt', also: 'broker' }),
  us('MSTR', 'Strategy', 'Finance', { omit: 'fcf', also: 'microstrategy bitcoin saylor' }),

  us('LLY', 'Eli Lilly', 'Health', { also: 'zepbound mounjaro' }),
  us('UNH', 'UnitedHealth', 'Health', { also: 'united health insurance' }),
  us('JNJ', 'Johnson & Johnson', 'Health', { short: 'J&J', also: 'j&j' }),
  us('ABBV', 'AbbVie', 'Health', { also: 'botox skyrizi' }),
  us('MRNA', 'Moderna', 'Health', { also: 'vaccine mrna' }),

  us('WMT', 'Walmart', 'Consumer'),
  us('COST', 'Costco', 'Consumer'),
  us('HD', 'Home Depot', 'Consumer'),
  us('KO', 'Coca-Cola', 'Consumer', { also: 'coke cocacola' }),
  us('PG', 'Procter & Gamble', 'Consumer', { short: 'P&G', also: 'p&g' }),

  us('GEV', 'GE Vernova', 'Industry and energy', { also: 'turbines power' }),
  us('BE', 'Bloom Energy', 'Industry and energy', { also: 'fuel cells power' }),
  us('CAT', 'Caterpillar', 'Industry and energy'),
  us('GE', 'GE Aerospace', 'Industry and energy', { also: 'general electric engines' }),
  us('XOM', 'Exxon Mobil', 'Industry and energy', { also: 'oil exxon' }),
  us('CVX', 'Chevron', 'Industry and energy', { also: 'oil' }),

  us('PAYX', 'Paychex', 'On the calendar'),
  us('KBH', 'KB Home', 'On the calendar'),
  us('DIS', 'Walt Disney', 'On the calendar'),
];

export const BY_ID = new Map(SYMBOLS.map(s => [s.s, s]));
