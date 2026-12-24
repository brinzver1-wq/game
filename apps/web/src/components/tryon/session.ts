'use client';
/** What the try-on screen and the comparison share: changing a try-on, wearing it in 3D, and going back to the shop. */
import type { Studio } from '@bodyid/viewer/studio';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { render, resultFile, wornItems } from '@/lib/render';
import type { ItemView, JobView, SessionView } from '@/server/services/tryon';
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

/** Every change of piece, size or colour ends up here: the server drapes the clothes, then the body on this side wears them. */
export function useLook(studio: Studio | null, ready: boolean, s: SessionView | null, side: 0 | 1 = 0) {
  const [job, setJob] = useState<JobView | null>(null), [working, setWorking] = useState(true), [error, setError] = useState<string | null>(null), [turn, setTurn] = useState(0), look = s && JSON.stringify([s.id, s.items.map(strip)]);
  useEffect(() => {
    if (!studio || !ready) return; const stop = new AbortController(); setError(null); setJob(null);
    if (!s?.items.some((i) => i.product.wearable)) { studio.wear(null, { side }); setWorking(false); return; }
    setWorking(true); studio.busy(true, side);
    (async () => {
      try {
        const done = await render(s.id, '3d', (j) => { if (!stop.signal.aborted) setJob(j); }, stop.signal), clothes = await studio.loadLook(await resultFile(done.id), wornItems(s.items));
        if (stop.signal.aborted) { clothes.dispose(); return; } studio.wear(clothes, { side }); setWorking(false);
      } catch (e) { if (stop.signal.aborted) return; studio.busy(false, side); setWorking(false); setError(messageOf(e)); }
    })();
    return () => stop.abort();
  }, [studio, ready, look, turn]);
  return { job, working, error, again: () => setTurn((n) => n + 1) };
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
