// What the page remembers: at once in this browser, and in the artifact's private storage when signed in.

const PRE = 'terminal.';
const mem = new Map();
export function local(k, d) {
  if (mem.has(k)) return mem.get(k);
  try { const s = localStorage.getItem(PRE + k); if (s !== null) { const v = JSON.parse(s); mem.set(k, v); return v; } } catch { /* blocked or damaged: use the default */ }
  return d;
}
export function keep(k, v) {
  mem.set(k, v);
  try { localStorage.setItem(PRE + k, JSON.stringify(v)); } catch { /* full or blocked: it lasts for this visit */ }
}

let col = null;                                  // private collection, once storage has answered in full
const unsent = new Set([].concat(local('unsent', [])).filter(k => typeof k === 'string'));     // saved here but not confirmed there
const busy = new Set();

export const load = k => local(k)?.v;
export function save(k, v) {
  keep(k, { at: Date.now(), v });
  unsent.add(k); keep('unsent', [...unsent]);
  push(k);
}

/** Connect to private storage. `onDoc(id, value)` runs for each document newer than this browser's copy. */
export async function connect(onDoc) {
  try {
    const [db, user] = await Promise.all([window.claude?.use?.('db'), window.claude?.use?.('user')]);
    const id = db && user && await user.id();
    if (!id) return;
    const c = db.collection('data/users/' + id);
    c.onSnapshot(snap => {
      for (const d of snap.docs) {
        const v = d.data(), mine = local(d.id);
        if (v?.at && !(mine?.at >= v.at)) { keep(d.id, { at: v.at, v: v.v }); onDoc(d.id, v.v); }
      }
      if (!snap.metadata.fromCache && !col) { col = c; for (const k of [...unsent]) push(k); }
    }, () => { col = null; });
  } catch { /* the page works without it */ }
}

/**
 * What the hourly update has written since the page was saved, now and whenever more arrives: `on(kind, id, data)` for each document,
 * `ready()` once the storage has answered. Only for readers who are signed in. Headlines have no copy in the page, so they may be a day older.
 */
export async function follow(since, on, ready) {
  try {
    const db = await window.claude?.use?.('db'); if (!db) return;
    for (const [kind, from] of [['live', since - 26 * 36e5], ['texts', since]]) {
      db.collection(kind).where('at', '>', from).onSnapshot(snap => {
        for (const c of snap.docChanges()) if (c.type !== 'removed') on(kind, c.doc.id, c.doc.data());
        if (kind === 'live' && !snap.metadata.fromCache) ready();
      }, () => { /* the page keeps what it has */ });
    }
  } catch { /* the page works without it */ }
}

async function push(k) {
  if (!col || busy.has(k)) return;
  busy.add(k);
  let sent = 0;
  try {
    for (let doc = local(k); doc && doc.at > sent; doc = local(k)) {
      await col.doc(k).set(JSON.parse(JSON.stringify(doc)));
      sent = doc.at;
      await new Promise(r => setTimeout(r, 400));
    }
    unsent.delete(k); keep('unsent', [...unsent]);
  } catch { /* still marked unsent, so the next visit tries again */ }
  busy.delete(k);
}
