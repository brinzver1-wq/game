'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { money } from '@/lib/format';
import type { ProductCard } from '@/server/api/app';
import { useToast } from '../ui.tsx';

/** Opens a product on the person's body. */
export function useTryOn() {
  const [busy, setBusy] = useState<string | null>(null), router = useRouter(), toast = useToast();
  return { busy, open: async (p: { productId: string; colour?: string | null; size?: string | null }) => { setBusy(p.productId); try { const s = await api<{ id: string }>('POST', '/tryons', p); router.push(`/try/${s.id}`); } catch (e) { setBusy(null); toast(messageOf(e)); } } };
}
export function ProductGrid({ items, showStore }: { items: ProductCard[]; showStore?: boolean }) {
  const { busy, open } = useTryOn();
  return <ul className="products">{items.map((p) => { const c = p.colours[0], src = c?.image ?? p.image; return <li key={p.id}><button type="button" onClick={() => open({ productId: p.id })} disabled={!!busy} aria-busy={busy === p.id || undefined}>
    <span className="shot">{src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i style={{ '--c': c?.hex }} />}{busy === p.id && <span className="spin" />}{p.best && <span className="tag tape best-tag">{p.best} fits best</span>}</span>
    <b>{p.name}</b><span className="small muted row between" style={{ '--gap': '8px' }}><span>{showStore ? p.store?.name ?? 'Added by you' : p.categoryLabel}</span><span className="num">{money(p.price)}</span></span></button></li>; })}</ul>;
}
