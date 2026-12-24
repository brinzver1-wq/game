import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileFrom, pageFor, whereTo } from './links.ts';

const APP = 'https://app.example.com', T = 'a1B2c3D4e5F6g7H8i9J0k_L-', page = `${APP}/t/${T}`;

test('one-time links from shops open their page', () => {
  assert.equal(pageFor(page, APP), page); assert.equal(pageFor(`${page}/`, APP), page); assert.equal(pageFor(`${page}?utm_source=mail#x`, APP), page);
  assert.equal(pageFor(`bodyid://t/${T}`, APP), page); assert.equal(pageFor(`bodyid:///t/${T}`, APP), page);
});
test('Expo Go links only work while testing', () => { const l = `exp://192.168.1.20:8081/--/t/${T}`; assert.equal(pageFor(l, APP), null); assert.equal(pageFor(l, APP, true), page); });
test('nothing else can steer the app', () => {
  for (const l of [null, '', APP, `${APP}/settings`, `${APP}/t/short`, `${APP}/t/${T}/../../settings`, `${APP}.evil.com/t/${T}`, `https://evil.com/t/${T}`, `https://evil.com/?${page}`, `bodyid://settings`, `bodyid://t/../settings`, `bodyid://t/${T}/x`, `javascript:alert(1)//t/${T}`]) assert.equal(pageFor(l, APP), null, String(l));
});
test('own pages stay inside, shops open in the browser, the rest is refused', () => {
  for (const u of [APP, `${APP}/home`, page, 'about:blank']) assert.equal(whereTo(u, APP), 'here', u);
  for (const u of ['https://shop.example.com/p/1?bodyid=x', `${APP}.evil.com/home`, 'http://192.168.1.20:4001/', 'mailto:help@example.com']) assert.equal(whereTo(u, APP), 'browser', u);
  for (const u of ['javascript:alert(1)', 'file:///etc/passwd', 'intent://x#Intent;end', 'data:text/html,x', 'https:///x', '']) assert.equal(whereTo(u, APP), 'nowhere', u);
});
test('only the two known downloads are accepted from a page', () => {
  assert.deepEqual(fileFrom(JSON.stringify({ type: 'file', name: 'body-id-export.json', base64: 'e30=' })), { name: 'body-id-export.json', mime: 'application/json', base64: 'e30=' });
  assert.equal(fileFrom(JSON.stringify({ type: 'file', name: 'body-id-avatar.glb', base64: 'AA==' }))?.mime, 'model/gltf-binary');
  for (const m of ['', 'null', '[]', '{}', '{"type":"file"}', JSON.stringify({ type: 'file', name: '../x.json', base64: '' }), JSON.stringify({ type: 'file', name: 'x.apk', base64: '' }), JSON.stringify({ type: 'file', name: 'x.json', base64: 1 })]) assert.equal(fileFrom(m), null, m);
});
