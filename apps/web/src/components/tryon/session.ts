'use client';
/** What the try-on screen and the comparison share: changing a try-on, wearing it in 3D, and going back to the shop. */
import type { Studio } from '@bodyid/viewer/studio';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { render, resultFile, wornItems } from '@/lib/render';
import type { ItemView } from '@/server/services/pieces';
import type { JobView, SessionView } from '@/server/services/tryon';
import { useToast } from '../ui.tsx';

export type Item = Pick<ItemView, 'productId' | 'colour' | 'size' | 'source' | 'tucked'>;
const strip = (i: Item): Item => ({ productId: i.productId, colour: i.colour, size: i.size, source: i.source, ...(i.tucked === undefined ? {} : { tucked: i.tucked }) });
export const mainOf = (s: SessionView) => s.items.find((i) => i.source === 'selected')!;

export function useTry<T extends SessionView | null>(initial: T) {
  const [s, set] = useState<T>(initial), order = useRef(0), toast = useToast();
  const change = async (items: Item[]) => {
    if (!s) return; const turn = ++order.current, before = s;
    // Show a new size or colour at once; the server answers with the checked version.
    set({ ...s, items: s.items.flatMap((i) => { const n = items.find((q) => q.productId === i.productId); return n ? [{ ...i, ...n }] : []; }) });
    try { const r = await api<SessionView>('PATCH', `/tryons/${s.id}`, { items: items.map(strip) }); if (turn === order.current) set(r as T); } catch (e) { if (turn === order.current) { set(before); toast(messageOf(e)); } }
  };
  const edit = (productId: string, c: Partial<Item>) => change((s?.items ?? []).map((i) => (i.productId === productId ? { ...i, ...c } : i)));
  return { s, change, edit, open: (next: T) => { order.current++; set(next); } };
}

interface Got { key: string; items: ItemView[]; file: ArrayBuffer; /** Nothing else is coming. */ last: boolean }
/** Every change of piece, size or colour ends up here: the server drapes the clothes, then the body on this side wears them.
 *  `only` shows the chosen piece without the rest of the outfit. */
export function useLook(studio: Studio | null, ready: boolean, s: SessionView | null, { side = 0, only = false }: { side?: 0 | 1; only?: boolean } = {}) {
  const [job, setJob] = useState<JobView | null>(null), [got, setGot] = useState<Got | null>(null), [worn, setWorn] = useState(''), [error, setError] = useState<string | null>(null), [turn, setTurn] = useState(0), seen = useRef('');
  const items = !s ? [] : only ? [mainOf(s)] : s.items, key = s ? JSON.stringify([s.id, items.map(strip)]) : '', any = items.some((i) => i.product.wearable);
  // The server starts at once, while the 3D view may still be loading.
  useEffect(() => {
    setError(null); setJob(null); if (!s || !any) return;
    const stop = new AbortController(), off = () => stop.signal.aborted, main = mainOf(s);
    // The first time, the chosen piece appears as soon as it is ready. The rest of the outfit takes a few seconds longer.
    let early = seen.current !== s.id && main.product.wearable && main.product.slot !== 'shoes' && items.some((i) => i !== main && i.product.wearable && i.product.slot !== 'shoes');
    const make = async (part: boolean, asked?: () => void) => resultFile((await render(s.id, '3d', (j) => { asked?.(); if (!off() && part === (only || early)) setJob(j); }, stop.signal, { only: part })).id);
    (async () => {
      if (early) await new Promise<void>((asked) => { make(true, asked).then((file) => { if (early && !off()) { early = false; setGot({ key, items: [main], file, last: false }); } }, () => { early = false; }).finally(asked); });
      try { const file = await make(only); if (off()) return; early = false; seen.current = s.id; setGot({ key, items, file, last: true }); } catch (e) { if (!off()) setError(messageOf(e)); }
    })();
    return () => stop.abort();
  }, [key, turn]);
  useEffect(() => {
    if (!studio || !ready) return; if (!any) { studio.wear(null, { side }); return; }
    if (error) { studio.busy(false, side); return; } if (got?.key !== key) { studio.busy(true, side); return; }
    let live = true;
    // The viewer changes the numbers in place, so it gets a copy.
    studio.loadLook(got.file.slice(0), wornItems(got.items)).then((clothes) => { if (!live) return clothes.dispose(); studio.wear(clothes, { side }); if (got.last) setWorn(key); else studio.busy(true, side); }, (e) => { if (live) setError(messageOf(e)); });
    return () => { live = false; };
  }, [studio, ready, got, key, any, error]);
  const working = any && !error && worn !== key;
  const percent = job?.status === 'processing' ? `, ${Math.round((job.progress ?? 0) * 100)} %` : '';
  /** What to say during a wait. */
  const status = (short = false) => (!working ? null : got?.key === key ? `Adding the rest${short ? '' : ' of the outfit'}${percent}` : !percent ? 'Preparing' : `Draping ${short ? '' : 'size '}${s ? mainOf(s).size ?? '' : ''}${short ? '' : ' on your body'}${percent}`);
  return { working, status, error, again: () => setTurn((n) => n + 1) };
}

/** The way back to the shop, which receives the chosen size and colour and nothing else. */
export function useReturn(s: SessionView) {
  const [leaving, set] = useState(false), toast = useToast(), { product, size } = mainOf(s);
  const label = s.store ? s.viaShop ? `Back to ${s.store.name}${size ? ` with ${size}` : ''}` : `Open at ${s.store.name}` : product.url ? 'Open product page' : null;
  const back = async () => { set(true); try { const { url } = await api<{ url: string | null }>('POST', `/tryons/${s.id}/return`); if (!url) return set(false); location.assign(url);
    // The phone app opens the shop outside and stays on this page, and browsers may bring the page back as it was left.
    setTimeout(() => set(false), 2500); } catch (e) { set(false); toast(messageOf(e)); } };
  return { label, leaving, back };
}
