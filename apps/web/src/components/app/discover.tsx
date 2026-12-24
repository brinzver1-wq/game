'use client';
import Link from 'next/link';
import { useDeferredValue, useMemo, useState } from 'react';
import type { ProductCard } from '@/server/api/app';
import type { StoreView } from '@/server/services/library';
import { Icon } from '../icons.tsx';
import { ProductGrid } from './products.tsx';

export function Discover({ items, stores, first }: { items: ProductCard[]; stores: StoreView[]; first: string }) {
  const [store, setStore] = useState(first === 'mine' || stores.some((s) => s.id === first) ? first : 'all'), [cat, setCat] = useState<string | null>(null), [text, setText] = useState(''), q = useDeferredValue(text.trim().toLowerCase());
  const inStore = useMemo(() => items.filter((p) => (store === 'all' ? true : store === 'mine' ? p.manual : p.store?.id === store)), [items, store]), cats = useMemo(() => [...new Map(inStore.map((p) => [p.category, p.categoryLabel])).entries()], [inStore]), mine = items.some((p) => p.manual);
  const list = inStore.filter((p) => (!cat || p.category === cat) && (!q || `${p.name} ${p.brand} ${p.categoryLabel} ${p.colours.map((c) => c.name).join(' ')}`.toLowerCase().includes(q))), current = stores.find((s) => s.id === store);
  const pick = (id: string) => { setStore(id); setCat(null); };
  return <div className="stack" style={{ '--gap': '22px' }}>
    <div className="row between wrap" style={{ alignItems: 'end' }}><div className="stack" style={{ '--gap': '6px' }}><h1>Shops</h1><p className="muted">Pick anything and see it on your body.</p></div><Link className="btn line" href="/add"><Icon name="plus" size={20} />Add a product yourself</Link></div>
    {items.length > 0 && <><div className="shops" role="group" aria-label="Shop">{[{ id: 'all', name: 'All', tagline: `${items.length} products` }, ...stores, ...(mine ? [{ id: 'mine', name: 'Added by you', tagline: 'Only you see these' }] : [])].map((s) => <button key={s.id} type="button" aria-pressed={store === s.id} onClick={() => pick(s.id)} style={{ '--c': 'accent' in s ? s.accent : 'var(--ink)' }}><b>{s.name}</b><span className="small">{s.tagline}</span></button>)}</div>
    {current && <p className="row wrap small" style={{ '--gap': '6px 14px' }}>{current.demo && <span className="tag">Demo shop, not a real company</span>}<a className="link" href={current.website} target="_blank" rel="noopener">Open the {current.name} website</a><span className="muted">and press the BODY ID button on any product there.</span></p>}
    <div className="stack" style={{ '--gap': '12px', '--bleed': 'var(--gut)' }}><label className="search"><span className="sr">Search products</span><Icon name="search" size={20} /><input className="input" type="search" placeholder="Search by name or colour" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="chips" role="group" aria-label="Category">{cats.map(([id, label]) => <button key={id} type="button" className="chip" aria-pressed={cat === id} onClick={() => setCat(cat === id ? null : id)}>{label}</button>)}</div></div></>}
    {list.length ? <ProductGrid items={list} showStore={store === 'all'} /> : <div className="empty"><p>{items.length ? 'Nothing matches. Try fewer filters.' : 'No shop is connected yet. You can add a product from any shop yourself. Its size chart is enough.'}</p><Link className="btn line sm" href="/add">Add a product</Link></div>}
  </div>;
}
