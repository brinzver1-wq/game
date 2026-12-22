// Tiny DOM helpers. Text always goes in as text, never as markup.

const NS = 'http://www.w3.org/2000/svg';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === 'data') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k); else el.append(k.nodeType ? k : String(k));
  }
}
export const fill = (el, ...kids) => { el.replaceChildren(); add(el, kids); return el; };
export const $ = (q, r = document) => r.querySelector(q);

/** Outside links open only if they are https. Anything else is shown as plain text. */
export function out(url, text, cls) {
  if (typeof url !== 'string' || !/^https:\/\//i.test(url)) return h('span', { class: cls, text });
  return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: cls, text });
}
export function host(url) { try { return new URL(url).hostname.replace(/^(www|finance|m)\./, ''); } catch { return ''; } }

const P = {
  search: 'M7 12.2A5.2 5.2 0 1 0 7 1.8a5.2 5.2 0 0 0 0 10.4ZM11 11l3.5 3.5',
  down: 'M3.5 6 8 10.5 12.5 6', close: 'M3.5 3.5l9 9M12.5 3.5l-9 9', list: 'M2 4h12M2 8h12M2 12h8',
  cursor: 'M3 2.5l3.6 11 1.9-4.9 4.9-1.9L3 2.5Z', line: 'M3 13 13 3', ray: 'M2.5 11.5 14 4.5M2.5 11.5h.01M8 8.2h.01',
  hline: 'M1.5 8h13', rect: 'M2.5 4h11v8h-11z', fib: 'M2 3h12M2 6.4h12M2 9.2h12M2 13h12', vpr: 'M3 2v12M3 4h4M3 7h9M3 10h6M3 13h3',
  pos: 'M2.5 2.5h11v5h-11zM2.5 7.5h11v6h-11zM8 5.8V3.8M7 4.6l1-1 1 1', measure: 'M3 3v10h10M6 10V6.5M9 10V4.5M12 10V8',
  magnet: 'M3.5 2.5v5.7a4.5 4.5 0 0 0 9 0V2.5M3.5 5.5h2.6M9.9 5.5h2.6M6.1 2.5v5.7a1.9 1.9 0 0 0 3.8 0V2.5', undo: 'M5.5 3 2.5 6l3 3M2.5 6h6.8a3.7 3.7 0 0 1 0 7.4H6', redo: 'M10.5 3l3 3-3 3M13.5 6H6.7a3.7 3.7 0 0 0 0 7.4H10',
  trash: 'M2.5 4.2h11M6 4V2.5h4V4M4 4.5l.7 9h6.6l.7-9M6.7 7v4M9.3 7v4', one: 'M2 3h12v10H2z', two: 'M2 3h12v10H2zM8 3v10', four: 'M2 3h12v10H2zM8 3v10M2 8h12',
  star: 'M8 1.9l1.9 3.9 4.2.6-3 3 .7 4.2L8 11.6l-3.8 2 .7-4.2-3-3 4.2-.6L8 1.9Z', latest: 'M3 3.5 7.5 8 3 12.5M8 3.5 12.5 8 8 12.5',
  up: 'M8 13V3.5M3.8 7.6 8 3.4l4.2 4.2', dn: 'M8 3v9.5M3.8 8.4 8 12.6l4.2-4.2', flat: 'M2.5 8h11', pencil: 'M10.8 2.6l2.6 2.6-8 8-3.2.6.6-3.2 8-8Z', go: 'M4 12 12 4M5.5 4H12v6.5', refresh: 'M13.5 8a5.5 5.5 0 1 1-1.7-4M13.6 1.9v3h-3',
};
export function icon(name) {
  const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', P[name]); s.append(p);
  return s;
}

/** Sparkline as one path, scaled to its box. */
export function spark(vals, w, ht, up) {
  const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', `0 0 ${w} ${ht}`); s.setAttribute('class', 'spark ' + (up ? 'up' : 'down')); s.setAttribute('aria-hidden', 'true'); s.setAttribute('preserveAspectRatio', 'none');
  const v = (vals || []).filter(x => x > 0);
  if (v.length > 1) {
    const lo = Math.min(...v), hi = Math.max(...v), k = hi > lo ? (ht - 4) / (hi - lo) : 0;
    p.setAttribute('d', v.map((x, i) => (i ? 'L' : 'M') + (i / (v.length - 1) * (w - 2) + 1).toFixed(1) + ' ' + (ht - 2 - (x - lo) * k).toFixed(1)).join(''));
  }
  s.append(p);
  return s;
}
