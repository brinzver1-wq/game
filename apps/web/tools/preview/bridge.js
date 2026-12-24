/* Loaded before the BODY ID script in the shops of the preview. The script itself is the real one: its calls are answered by the
   page around the shop instead of by a server, and its link opens the BODY ID tab instead of a new browser tab. */
(function () {
  var host = window.parent.preview, shop = document.currentScript.getAttribute('data-shop'), address = document.currentScript.getAttribute('data-address'), here = new URL('.', location.href).href;
  if (!host) return;
  var ask = function (url, body) { return host.widget(new URL(url).pathname, body.split(here).join(address + '/'), shop).then(function (r) { return new Response(r.body, { status: r.status }); }); };
  var link = /\/t\/[\w-]+$/, go = function (url) { host.openApp(url.match(link)[0]); };
  window.fetch = function (url, o) { return ask(url, o.body); };
  navigator.sendBeacon = function (url, body) { ask(url, body); return true; };
  window.open = function () { return { opener: null, close: function () {}, location: { replace: go } }; };
  document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href]'); if (a && link.test(a.href)) { e.preventDefault(); go(a.href); } });
})();
