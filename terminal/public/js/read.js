// Reads the JSON object in an answer from Claude, whole or not. Words around it, a code fence, a search in the middle or a
// missing end do not matter: everything that arrived complete is kept, and what broke off half-way is left out.

const CUT = Symbol('cut');

/** One value, starting at i. Resolves { value, end, whole }. */
function valueAt(s, i) {
  const n = s.length;
  let whole = true;
  const cut = () => { whole = false; return CUT; }, gap = () => { while (i < n && /\s/.test(s[i])) i++; };
  const jump = chars => { while (i < n && !chars.includes(s[i])) i++; };      // over something that does not belong there

  function text() {
    let out = '';
    for (i++; i < n;) {
      const c = s[i];
      if (c === '\\') {
        const e = s[i + 1];
        if (e === undefined) return cut();
        if (e === 'u') { const x = s.slice(i + 2, i + 6); if (x.length < 4) { i = n; return cut(); } if (/^[\da-f]{4}$/i.test(x)) out += String.fromCharCode(parseInt(x, 16)); i += 6; } else { out += { n: '\n', t: ' ', r: '', b: '', f: '' }[e] ?? e; i += 2; }
        continue;
      }
      i++;
      if (c === '\n' || c === '\r') {                             // JSON has no bare line ends: here a search cut the text in two
        while (i < n && /\s/.test(s[i])) i++;
        const word = /[\p{L}\p{N}]$/u.test(out) && /[\p{L}\p{N}]/u.test(s[i]) && /[\r\n]/.test(s[i - 1]), link = /^(https:\S*|[\dT:-]+)$/.test(out);
        if (i < n && !word && !link) out = out.trimEnd() + ' ';
        continue;
      }
      if (c === '"') {
        let k = i; while (k < n && /\s/.test(s[k])) k++;
        if (k >= n || ',:}]'.includes(s[k])) return out;       // otherwise it is a quotation mark inside the text that was not escaped
      }
      out += c;
    }
    return cut();
  }
  function object() {
    const o = {};
    for (i++; ;) {
      gap();
      if (i >= n) { whole = false; return o; }
      if (s[i] === ',') { i++; continue; }
      if (s[i] === '}') { i++; return o; }
      if (s[i] === ']') { whole = false; return o; }            // the list around it ends, so this one was left open
      if (s[i] !== '"') { whole = false; jump('"}]'); continue; }
      const k = text(); if (k === CUT) return o;             // the names have no spaces, so one inside is from a cut
      gap(); if (s[i] !== ':') { whole = false; continue; }
      i++; const v = any(); if (v !== CUT) o[k.replace(/\s+/g, '')] = v;
    }
  }
  function array() {
    const a = [];
    for (i++; ;) {
      gap();
      if (i >= n) { whole = false; return a; }
      if (s[i] === ',') { i++; continue; }
      if (s[i] === ']') { i++; return a; }
      if (s[i] === '}') { whole = false; return a; }
      const from = i, v = any();
      if (v !== CUT) a.push(v); else if (i === from) { i++; jump('"{[]}'); }
    }
  }
  function any() {
    gap();
    if (i >= n) return cut();
    if (s[i] === '"') return text();
    if (s[i] === '{') return object();
    if (s[i] === '[') return array();
    const m = /^(?:true|false|null|[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)/.exec(s.slice(i, i + 40));
    if (!m) return cut();
    i += m[0].length; gap();
    if (i >= n) return cut();                                   // 27 may have been on its way to 27600
    if (!',}]'.includes(s[i])) { jump(',}]'); return cut(); }   // or the rest of it comes after a gap
    return m[0] === 'true' ? true : m[0] === 'false' ? false : m[0] === 'null' ? null : +m[0];
  }
  const value = any();
  return { value, end: i, whole };
}

/**
 * The object with the wanted field: { value, whole }, or null. An answer can hold several, because Claude sometimes starts over after
 * one more search. A complete one counts more than a cut one, a later one more than an earlier one, unless the later one has only just begun.
 */
export function read(text, field) {
  const has = v => !!v && typeof v === 'object' && !Array.isArray(v) && field in v;
  try { const v = JSON.parse(text); if (has(v)) return { value: v, whole: true }; } catch { /* more than the bare object, or less */ }
  let best = null, size = 0;
  const take = i => {
    const r = valueAt(text, i);
    if (has(r.value)) { const n = r.end - i; if (!best || (r.whole && !best.whole) || (r.whole === best.whole && (r.whole || n > size))) { best = { value: r.value, whole: r.whole }; size = n; } }
    return r;
  };
  try {
    for (let i = text.indexOf('{'), first; i >= 0;) {
      const key = /^\{\s*"([^"\\]{1,40})"\s*:/.exec(text.slice(i, i + 80))?.[1];
      if (key && key === first) { take(i); i = text.indexOf('{', i + 1); continue; }
      const r = take(i);
      if (key && has(r.value) && !first) {                     // from here on, look for a fresh start of the same object, also inside what was read
        first = key; const again = new RegExp('\\{\\s*"' + key.replace(/[^\w ]/g, '\\$&') + '"\\s*:', 'g'); again.lastIndex = i + 1;
        const m = again.exec(text); if (m) { i = m.index; continue; }
      }
      i = text.indexOf('{', Math.max(r.end, i + 1));
    }
  } catch { /* nested beyond reason */ }
  return best;
}
