// Local live version: the same page as the published one, fed by Yahoo Finance and the Ljubljana exchange every few seconds.
// Run `npm start`, then open http://localhost:4600

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYMBOLS, BY_ID } from './public/js/symbols.js';
import { bars, toCsv, quotes, news, settle } from './lib/feeds.mjs';
import { mood } from './lib/mood.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const PORT = +process.env.PORT || 4600, HOST = process.env.HOST || '127.0.0.1';
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv' };

// ---- small cache, so several charts or tabs share one request
const cache = new Map();
function cached(key, ms, make) {
  const c = cache.get(key);
  if (c && Date.now() - c.at < ms) return c.p;
  const p = make();
  cache.set(key, { at: Date.now(), p });
  p.catch(() => { if (cache.get(key)?.p === p) c ? cache.set(key, c) : cache.delete(key); });
  return p;
}
let prices = {};                                 // the last answer of the quotes
const AGE = new Map([['5m', 6e4], ['1h', 3e5], ['1d', 9e5]]);
const series = (s, i, tail) => cached(`${s}|${i}|${tail}`, tail ? 5000 : AGE.get(i), async () => { const sym = BY_ID.get(s), r = await bars(s, i, tail); return toCsv(i === '1d' ? settle(sym, r, prices[s]) : r, sym.dec); });

/** Market sentiment. The stored file holds the past, and after that the last answer does. */
let past = null;
const feeling = () => cached('mood', 24e4, async () => JSON.stringify(past = await mood(past || await readFile(join(ROOT, 'data/mood.json'), 'utf8').then(JSON.parse).catch(() => null))));

// ---- Claude, through the Claude Code command line if it is installed here
const claude = spawnSync('claude', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;
function askClaude(prompt, res) {
  return new Promise((done, fail) => {
    const p = spawn('claude', ['-p', '--output-format', 'text', '--allowedTools', 'WebSearch'], { cwd: tmpdir(), shell: process.platform === 'win32' });
    let out = '', err = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('error', fail); p.on('close', c => (c === 0 ? done(out.trim()) : fail(new Error((err.trim() || out.trim()).split('\n')[0] || 'claude stopped'))));
    res.on('close', () => { if (p.exitCode === null) p.kill(); });     // the reader pressed Stop or left the page
    p.stdin.on('error', () => {});                                     // it stopped before it had read everything: 'close' above gives the reason
    p.stdin.end(prompt);
  });
}
async function body(req) { let s = ''; for await (const d of req) { s += d; if (s.length > 2e5) throw new Error('Too long'); } return s; }
/** Only this page may start Claude: other sites open in the browser must not be able to. */
const own = req => /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.[\d.]+|10\.[\d.]+|172\.(1[6-9]|2\d|3[01])\.[\d.]+)(:\d+)?$/.test(req.headers.host || '') && req.headers.origin === `http://${req.headers.host}`;

async function api(url, req, res) {
  const s = url.searchParams.get('s'), i = url.searchParams.get('i');
  switch (url.pathname) {
    case '/api/bars': {
      if (!BY_ID.has(s) || !AGE.has(i)) return [400, 'text/plain', 'Unknown series'];
      return [200, TYPE['.csv'], await series(s, i, url.searchParams.has('tail'))];
    }
    case '/api/quotes': return [200, TYPE['.json'], await cached('quotes', 5000, async () => JSON.stringify({ at: Date.now(), q: prices = await quotes(SYMBOLS.map(x => x.s)) }))];
    case '/api/mood': return [200, TYPE['.json'], await feeling()];
    case '/api/news': return BY_ID.has(s) ? [200, TYPE['.json'], await cached('news|' + s, 3e5, async () => JSON.stringify({ news: await news(s) }))] : [400, 'text/plain', 'Unknown symbol'];
    case '/api/claude': {
      if (req.method === 'GET') return [200, TYPE['.json'], JSON.stringify({ ready: claude })];
      if (!claude || !own(req)) return [403, 'text/plain', 'Not available'];
      const { prompt } = JSON.parse(await body(req));
      // An answer takes minutes. A space every few seconds keeps the line open, and spaces before JSON mean nothing.
      res.writeHead(200, { 'content-type': TYPE['.json'], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.write(' '); const beat = setInterval(() => res.write(' '), 5000);
      const r = await askClaude(String(prompt || ''), res).then(text => ({ text }), e => ({ error: e.message }));
      clearInterval(beat); res.end(JSON.stringify(r));
      return [];
    }
  }
  return [404, 'text/plain', 'Not found'];
}

const GONE = new Set(['ENOENT', 'EISDIR', 'ENOTDIR', 'ENAMETOOLONG']), ODD = new Set(['ERR_INVALID_URL', 'ERR_INVALID_ARG_VALUE']);
createServer(async (req, res) => {
  const send = (code, type, data) => { if (res.headersSent) return; res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(data); };
  try {                                                                  // no request, however broken, may stop the server
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return send(...await api(url, req, res));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'Not allowed');
    const file = normalize(join(ROOT, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (!file.startsWith(ROOT + sep)) return send(403, 'text/plain', 'No');
    send(200, TYPE[extname(file)] || 'application/octet-stream', await readFile(file));
  } catch (e) {
    if (GONE.has(e.code)) send(404, 'text/plain', 'Not found');
    else if (ODD.has(e.code) || e instanceof URIError || e instanceof SyntaxError) send(400, 'text/plain', 'This address or request makes no sense');
    else send(502, 'text/plain', String(e.message));
  }
}).on('error', e => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`Port ${PORT} is taken, most likely by a terminal that is still running. Close that one first (Ctrl+C in its window), or start this one on another port, for example: PORT=${PORT + 1} npm start`);
  process.exit(1);
}).listen(PORT, HOST, () => {
  for (const x of SYMBOLS) if (x.isin) series(x.s, '5m', false).catch(() => {});      // the first start collects a year of trades from Ljubljana, so begin now
  console.log(`Trading terminal: http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT}\nClaude updates: ${claude ? 'on, through Claude Code on this computer' : 'off (install Claude Code to turn them on)'}`);
});
