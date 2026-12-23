# Trading terminal

Interactive charts for 87 instruments, each with a news briefing, price projections and key numbers, plus a list of 20 names to watch this week and a page on overall market sentiment. The list of instruments holds NQ, S&P 500, gold, NVIDIA, Krka and SBITOP (the index of the Ljubljana Stock Exchange), twelve more markets (Dow, Russell 2000, DAX, volatility, the 10-year yield, dollar, euro, oil, silver, copper, bitcoin, ether) and the most traded US stocks in groups: AI chips, storage, AI cloud and software, finance, health, consumer, industry and energy.

It has no dependencies and no build step.

## Run it with live prices

You need [Node.js](https://nodejs.org) 20 or newer.

```
cd terminal
npm start
```

Then open http://localhost:4600. Prices refresh every 10 seconds. On the very first start the intraday charts of Krka and SBITOP take up to a minute, because the server collects the trades that are missing.

| What | How fresh |
|---|---|
| US stocks | live, including pre-market and after hours |
| Futures (NQ, ES, gold, oil …), DAX, VIX | about 10 to 15 minutes behind |
| Bitcoin, ether, currencies | live, around the clock |
| Krka, SBITOP (Ljubljana) | every trade the exchange publishes, about 15 minutes behind; daily bars since 2018 |

If [Claude Code](https://claude.com/claude-code) is installed on the same computer, "Update with Claude" rewrites a briefing, the projections, the weekly list or the sentiment text from today's news. Updates are kept in your browser. Without it, everything else still works.

To open the terminal from another device in your home network, start it with `HOST=0.0.0.0 npm start` and use the address of your computer. Do this only in a network you trust.

## Commands

| Command | What it does |
|---|---|
| `npm start` | the live version |
| `npm run snapshot` | downloads fresh prices for all instruments and the sentiment numbers into `public/data`; add symbols to limit it: `npm run snapshot -- NVDA NQ` |
| `npm run check` | checks all data files and texts: missing files, wrong order of levels, odd price jumps, bad links |

`public` is also a complete page on its own. After `npm run snapshot` any web server can serve it, with the prices of that moment.

## The online page

The same terminal is online as a Claude artifact. A scheduled Claude session keeps it current, every hour of every day. `REFRESH.md` tells that session what to do, `scripts/hourly.mjs` does the work around the writing.

- **Every hour**: prices, candles and headlines of all instruments, the sentiment score, and up to four texts: those where most has happened since they were written. If nothing happens, the main symbols still get a new text about once a day, those on the weekly list after a day and a half, the others after two and a half days (`lib/due.mjs`). All of it goes into the page's database. Open pages take it over without loading again.
- **Before every US trading day** the weekly list is looked through, on Sunday it is written anew. The text on sentiment is renewed before the US open and after the close.
- **After every US trading day**, at night in New York, the page gets a new version with complete files. Readers who are not signed in to Claude see the prices and texts of that version.

Every text has to pass the checks in `lib/checks.mjs` before it goes online: links, dates, levels on the right side of the price, chances that add up to 100, nothing too long for the page.

## On the chart

- Drag to move, scroll or pinch to zoom, double-click to reset. Drag the price axis to stretch it.
- Type letters to find a symbol, `1` to `9` to change the timeframe, arrow keys to read single bars.
- `Shift` and drag measures a distance.
- The volume profile follows the visible bars. It can also show single sessions or a range you draw. Its levels (POC, VAH, VAL) stand on the price axis.
- Lines, rays, rectangles, Fibonacci levels and long or short positions stay with the symbol.

## How the numbers are made

- **Averages** are exponential (9, 20, 100, 200), calculated on the timeframe you are looking at.
- **15m and 30m** bars are built from 5-minute bars, **4h** from hourly bars, **weekly, monthly and yearly** from daily bars.
- **Volume profile** spreads the volume of finer bars over their price range. POC is the price with the most volume, the value area between VAL and VAH holds 70%. All three are prices that really trade; on a log scale the rows are equally large in percent. Indexes, currencies and crypto have no reliable intraday volume at the source, so their profile counts the time spent at each price and says so.
- **SBITOP inside the day**: the exchange shows the index minute by minute only for today. Older bars are worked out from every trade in the eleven shares of the index: price times number of shares, added up, divided by a figure that follows from the last official close. Each day is then matched to the official open, high, low and close. Volume is the turnover of these shares in euros. A year of such bars comes with the program (`lib/SBITOP-5m.csv`), later days are added by the server.
- **Prices are repaired where the source is wrong**: misprints outside the range of the day, doubled or added-up volume, days that mix two futures contracts. The rules are in `lib/feeds.mjs`. One limit stays: for silver and copper before July 2024 and for gold before 2020, the source’s daily bars follow a contract that hardly anyone trades. Closing prices are right there, but the daily ranges are too small. Crude oil below zero on 20 and 21 April 2020 is no mistake and stays in; a log scale cannot show that part.
- **Market sentiment** is one score from 0 (extreme fear) to 100 (extreme greed), the plain average of eight measures. Each measure is placed among its own last two years of trading days, using only what was known on that day:
  1. S&P 500 against its 125-day average
  2. share of the 500 largest US companies above their 50-day average
  3. new 52-week highs minus new lows among them, average of five days
  4. VIX against its 50-day average, turned round
  5. VIX against the three-month VIX, turned round
  6. high-yield against government bonds (HYG and IEI)
  7. S&P 500 against ten-year government bonds (SPY and IEF)
  8. the most volatile against the calmest shares of the S&P 500 (SPHB and SPLV); 6 to 8 with dividends, against the 50-day average

  The page also shows what the S&P 500 did after days in each zone. That says little about the future: the differences are small. Breadth in the past is counted with today's 500 companies (`lib/us500.json`, renewed with `node scripts/us500.mjs`), so old values look a little too friendly. The live version works the numbers out again every few minutes.
- **Projections**: bear and bull start from the volatility of the last 60 days and the last year. Base starts from the average analyst target, cut back, and adjusted for the trend and the levels. The chances are judgement. These are estimates, not advice.

## Where things are

| Path | Content |
|---|---|
| `server.mjs`, `lib/` | live server, price sources |
| `public/js/symbols.js` | the list of instruments; add new ones here |
| `public/js/chart.js` | the chart engine |
| `public/js/panel.js`, `week.js` | briefing, projections, numbers, weekly list |
| `public/js/mood.js`, `moodmath.js`, `lib/mood.mjs` | sentiment page, its score, its data |
| `public/js/ai.js` | what Claude is asked, and the checks on its answers |
| `scripts/hourly.mjs`, `REFRESH.md`, `WRITING.md` | the hourly update of the online page: the work, its steps, how texts are written |
| `lib/wire.mjs`, `due.mjs`, `sheet.mjs`, `todo.mjs`, `patch.mjs`, `checks.mjs` | for that update: which headlines count, which texts are due, what the writer gets to read, how the written parts are put in and checked |
| `public/js/read.js` | gets everything usable out of an answer, also one that broke off |
| `public/data/bars/` | price history as CSV; not stored in the repository, `npm run snapshot` downloads it |
| `public/data/mood.json` | the measures behind the sentiment score, day by day since 2005 |
| `public/data/notes/` | briefings, projections, the weekly list and the sentiment text as JSON |

Prices come from Yahoo Finance and the Ljubljana Stock Exchange, company figures from filings via Yahoo Finance. Every news item links to its source. The live headlines for Krka and SBITOP are the companies' own announcements at the exchange.

Yahoo’s intraday share volume has two known faults: now and then a bar holds the day’s running total instead of its own volume, and volume from before a stock split is counted in old shares. The terminal repairs both (`weigh` in `lib/feeds.mjs`), because they would distort the volume profile and VWAP.
