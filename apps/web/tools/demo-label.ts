/**
 * Draws the watermark and the label of the demo photo mode once, as a transparent picture. The server only has to put it on
 * top, so the label is readable on every server, also on one without any fonts.
 *
 *   node apps/web/tools/demo-label.ts      (needs Playwright with Chromium)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const W = 900, H = 1200, require = createRequire(import.meta.url), { chromium } = require('playwright') as typeof import('playwright'), sharp = require('sharp') as typeof import('sharp').default;
const font = readFileSync(require.resolve('@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2')).toString('base64'), out = path.join(import.meta.dirname, '..', 'assets', 'demo-label.png');
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: W, height: H } });
await page.setContent(`<style>@font-face{font-family:A;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900}body{margin:0}text{font-family:A;font-weight:700;fill:#16181a}</style>
<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" style="display:block"><defs><pattern id="p" width="420" height="190" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)"><text x="0" y="90" font-size="44" fill-opacity=".15">DEMO · NO AI</text></pattern></defs>
<rect width="${W}" height="${H - 96}" fill="url(#p)"/><rect y="${H - 96}" width="${W}" height="96" fill="#f5c518"/><text x="32" y="${H - 37}" font-size="33">Demo picture. No AI model was used.</text></svg>`);
await page.evaluate(() => document.fonts.ready);
writeFileSync(out, await sharp(await page.screenshot({ omitBackground: true })).png({ palette: true, colours: 64, compressionLevel: 9 }).toBuffer());
await browser.close(); console.log(`written ${path.relative(process.cwd(), out)}`);
