/*! BODY ID try-on button. Integration guide: docs/03-retailer-integration.md
 *
 *  <script src="https://YOUR-BODY-ID-APP/widget.js" data-key="pk_..." async></script>
 *  <button data-body-id-tryon data-product-id="SKU-1" data-colour="Navy" data-size="M"></button>
 *
 *  Reads nothing from the page except the attributes above and sets no cookies.
 */
(function () {
  'use strict';
  var script = document.currentScript; if (!script || window.BodyID) return;
  var app = new URL(script.src).origin, key = script.getAttribute('data-key') || '', ready = {}, seen = {};
  var MARK = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="4.4" r="2.1"/><path d="M6.2 10.2c1.9-1.6 3.8-2.2 5.8-2.2s3.9.6 5.8 2.2M7.4 14c1.4-.9 2.9-1.3 4.6-1.3s3.2.4 4.6 1.3M8.2 17.8c1.1-.6 2.4-.9 3.8-.9s2.7.3 3.8.9M9 21.4c.9-.4 1.9-.6 3-.6s2.1.2 3 .6"/></svg>';
  var CSS = '[data-body-id-button]{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:0 20px;border:0;border-radius:10px;background:#16181a;color:#fff;font:600 15px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:0;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:background .15s}[data-body-id-button]:hover{background:#2b2e31}[data-body-id-button]:focus-visible{outline:3px solid #f2c200;outline-offset:2px}[data-body-id-button][aria-busy=true]{opacity:.65;cursor:progress}[data-body-id-note]{display:block;margin:8px 0 0;font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#a4260f}';

  function post(path, body) {
    return fetch(app + '/api/v1/widget/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer', body: JSON.stringify(body) }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.error ? j.error.message : 'Request failed'); e.code = j.error && j.error.code; throw e; } return j; });
    });
  }
  function track(type, productId) { if (navigator.sendBeacon) navigator.sendBeacon(app + '/api/v1/widget/events', JSON.stringify({ key: key, type: type, productId: productId })); }
  function here() { var u = new URL(location.href); u.searchParams.delete('bodyid'); return u.toString(); }
  function idOf(o) { return [o.productId, o.colour || '', o.size || ''].join('|'); }
  function fresh(r) { return r && Date.now() - r.at < 600000; }

  /** Asks for a one-time link. Links are prepared when a finger or pointer reaches the button, so the click itself can open the app. */
  function prepare(o) {
    var id = idOf(o); if (fresh(ready[id])) return ready[id].link;
    var link = post('sessions', { key: key, productId: o.productId, colour: o.colour || null, size: o.size || null, returnUrl: here() });
    ready[id] = { at: Date.now(), link: link, url: null };
    link.then(function (r) { if (ready[id]) ready[id].url = r.url; }, function () { delete ready[id]; });
    return link;
  }
  function go(url, tab) { var a = document.createElement('a'); a.href = url; if (tab) { a.target = '_blank'; a.rel = 'noopener'; } document.body.appendChild(a); a.click(); a.remove(); }

  /** Phones stay in the same tab, so the link can open the installed app. Computers keep the shop open and use a new tab. */
  function open(o) {
    if (!o || !o.productId) return Promise.reject(new Error('BodyID.open needs a productId'));
    var tab = !matchMedia('(pointer: coarse)').matches, known = ready[idOf(o)]; track('button_click', o.productId);
    if (fresh(known) && known.url) { delete ready[idOf(o)]; go(known.url, tab); return Promise.resolve(); }
    var w = tab ? window.open('', '_blank') : null; // must happen inside the click, otherwise browsers block it
    return prepare(o).then(function (r) { delete ready[idOf(o)]; if (w) { w.opener = null; w.location.replace(r.url); } else if (tab) location.assign(r.url); else go(r.url, false); }, function (e) { if (w) w.close(); throw e; });
  }

  function read(el) { return { productId: el.getAttribute('data-product-id'), colour: el.getAttribute('data-colour'), size: el.getAttribute('data-size') }; }
  function note(el, text) { var n = el.nextElementSibling; if (n && n.hasAttribute('data-body-id-note')) n.remove(); if (!text) return; n = document.createElement('span'); n.setAttribute('data-body-id-note', ''); n.setAttribute('role', 'status'); n.textContent = text; el.insertAdjacentElement('afterend', n); }
  function setUp(el) {
    if (el.__bodyid) return; el.__bodyid = true;
    // An empty button gets our look. A button with content keeps the shop's own.
    if (!el.textContent.trim() && !el.children.length) { el.setAttribute('data-body-id-button', ''); el.innerHTML = MARK + '<span></span>'; el.lastChild.textContent = el.getAttribute('data-label') || script.getAttribute('data-label') || 'Try it on with BODY ID'; }
    var warm = function () { var o = read(el); if (o.productId) prepare(o).catch(function () {}); };
    ['pointerenter', 'touchstart', 'focus'].forEach(function (t) { el.addEventListener(t, warm, { passive: true }); });
    el.addEventListener('click', function (ev) {
      ev.preventDefault(); note(el, ''); el.setAttribute('aria-busy', 'true');
      open(read(el)).catch(function (e) { console.warn('[BODY ID] ' + e.message); note(el, 'Try-on is not available right now. Please try again in a moment.'); el.dispatchEvent(new CustomEvent('bodyid:error', { bubbles: true, detail: { message: e.message, code: e.code || null } })); }).then(function () { el.removeAttribute('aria-busy'); });
    });
    if (window.IntersectionObserver) new IntersectionObserver(function (list, ob) { if (!list.some(function (x) { return x.isIntersecting; })) return; ob.disconnect(); var id = read(el).productId; if (id && !seen[id]) { seen[id] = 1; track('button_view', id); } }).observe(el);
  }
  function scan() { document.querySelectorAll('[data-body-id-tryon]').forEach(setUp); }

  /** Shoppers who come back bring the size and colour they settled on. The shop decides what to do with it. */
  function returned() {
    var u = new URL(location.href), token = u.searchParams.get('bodyid'); if (!token) return;
    u.searchParams.delete('bodyid'); history.replaceState(history.state, '', u.toString());
    post('returns', { key: key, token: token }).then(function (d) { document.dispatchEvent(new CustomEvent('bodyid:return', { detail: d })); }, function () {});
  }
  function start() { var s = document.createElement('style'); s.textContent = CSS; if (script.nonce) s.nonce = script.nonce; document.head.appendChild(s); scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }); returned(); }

  window.BodyID = { open: open, version: '1.0.0' };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
