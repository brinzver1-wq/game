'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { day, plural } from '@/lib/format';
import type { SavedOutfitView, WardrobeView } from '@/server/services/library';
import type { TriedView } from '@/server/services/tryon';
import { Thumb } from '../tryon/outfit.tsx';
import { Button, Dialog, Field, IconButton, useToast } from '../ui.tsx';
import { useTryOn } from './products.tsx';

export function LookGrid({ items, small, version }: { items: SavedOutfitView[]; small?: boolean; version: number }) {
  const router = useRouter(), toast = useToast(), [busy, setBusy] = useState<string | null>(null), [edit, setEdit] = useState<SavedOutfitView | null>(null), [name, setName] = useState('');
  const open = async (id: string) => { setBusy(id); try { const r = await api<{ sessionId: string }>('POST', `/outfits/${id}/open`); router.push(`/try/${r.sessionId}`); } catch (e) { setBusy(null); toast(messageOf(e)); } };
  const act = async (f: () => Promise<unknown>, done: string) => { try { await f(); setEdit(null); toast(done); router.refresh(); } catch (e) { toast(messageOf(e)); } };
  return <><ul className={`looks ${small ? 'small-looks' : ''}`}>{items.map((o) => <li key={o.id}>
    <button type="button" className="look" onClick={() => open(o.id)} disabled={!!busy} aria-label={`Open ${o.name}`}>{o.hasThumb ? <img src={`/api/app/outfits/${o.id}/picture`} alt="" loading="lazy" /> : <span className="look-pieces">{o.items.slice(0, 4).map((i) => <Thumb key={i.productId} src={i.product.colours.find((c) => c.name === i.colour)?.image ?? i.product.image} hex={i.product.colours.find((c) => c.name === i.colour)?.hex ?? '#999'} size={64} />)}</span>}{busy === o.id && <span className="spin" />}</button>
    <div className="row between" style={{ alignItems: 'start', '--gap': '4px' }}><div><b>{o.name}</b><p className="small muted">{small ? day(o.createdAt) : o.items.map((i) => `${i.product.name}${i.size ? ` ${i.size}` : ''}`).join(', ')}</p>{!small && o.bodyVersion !== version && <p className="small muted">Saved before you changed your body. Open it to see it on you now.</p>}</div>{!small && <IconButton name="edit" label={`Rename or delete ${o.name}`} onClick={() => { setEdit(o); setName(o.name); }} />}</div>
  </li>)}</ul>
  <Dialog open={!!edit} onClose={() => setEdit(null)} title="Edit look">{edit && <form className="stack" onSubmit={(e) => { e.preventDefault(); void act(() => api('PATCH', `/outfits/${edit.id}`, { name }), 'Name changed'); }}><Field label="Name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /><div className="row between wrap"><Button kind="danger-line" icon="trash" onClick={() => act(() => api('DELETE', `/outfits/${edit.id}`), 'Look deleted')}>Delete look</Button><Button type="submit" disabled={!name.trim()}>Save name</Button></div></form>}</Dialog></>;
}
/** Everything someone tried on, latest first. Each one can be opened again as it was left, or taken out of the list. */
export function TriedOn({ first, more }: { first: TriedView[]; more: boolean }) {
  const [list, setList] = useState(first), [older, setOlder] = useState(more), [busy, setBusy] = useState(false), toast = useToast();
  const load = async () => { setBusy(true); try { const r = await api<{ items: TriedView[]; more: boolean }>('GET', `/tryons?before=${encodeURIComponent(list.at(-1)?.updatedAt ?? new Date().toISOString())}`); setList([...list, ...r.items]); setOlder(r.more); } catch (e) { toast(messageOf(e)); } finally { setBusy(false); } };
  const remove = async (r: TriedView) => { try { await api('DELETE', `/tryons/${r.id}`); setList((l) => l.filter((q) => q.id !== r.id)); toast(`${r.name} removed from the list`); } catch (e) { toast(messageOf(e)); } };
  return <><ul className="products">{list.map((r) => <li key={r.id}><Link href={`/try/${r.id}`}><span className="shot">{r.image ? <img src={r.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i style={{ '--c': r.hex }} />}</span><b>{r.name}</b><span className="small muted">{[r.store ?? 'Added by you', r.size && `size ${r.size}`, r.pieces > 1 && plural(r.pieces, 'piece')].filter(Boolean).join(', ')}</span></Link><div className="row between small"><span className="muted">{day(r.updatedAt)}</span><IconButton name="trash" size={20} label={`Remove ${r.name} from the list`} onClick={() => remove(r)} /></div></li>)}</ul>
  {older && <div><Button kind="line" busy={busy} onClick={load}>Show older</Button></div>}</>;
}
const SLOT: Record<WardrobeView['slot'], string> = { top: 'Tops', bottom: 'Trousers and skirts', dress: 'Dresses', outer: 'Jackets and coats', shoes: 'Shoes', accessory: 'Accessories' };
export function Wardrobe({ items }: { items: WardrobeView[] }) {
  const { busy, open } = useTryOn(), router = useRouter(), toast = useToast();
  const remove = async (w: WardrobeView) => { try { await api('DELETE', `/wardrobe/${w.id}`); toast(`${w.product.name} removed`); router.refresh(); } catch (e) { toast(messageOf(e)); } };
  return <div className="stack" style={{ '--gap': '34px' }}>{(Object.keys(SLOT) as WardrobeView['slot'][]).filter((s) => items.some((i) => i.slot === s)).map((s) => <section key={s} className="stack"><h2>{SLOT[s]}</h2><ul className="products">{items.filter((i) => i.slot === s).map((w) => { const c = w.product.colours.find((q) => q.name === w.colour); return <li key={w.id}><button type="button" disabled={!!busy} onClick={() => open({ productId: w.product.id, colour: w.colour, size: w.size })}><span className="shot">{c?.image ?? w.product.image ? <img src={(c?.image ?? w.product.image)!} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i style={{ '--c': c?.hex }} />}{busy === w.product.id && <span className="spin" />}</span><b>{w.product.name}</b><span className="small muted">{w.colour}{w.size && `, size ${w.size}`}</span></button><div className="row between small"><span className="link-hint muted">Tap to style it</span><IconButton name="trash" size={20} label={`Remove ${w.product.name} from your wardrobe`} onClick={() => remove(w)} /></div></li>; })}</ul></section>)}</div>;
}
export function EmptyWardrobe() { return <div className="empty"><p>Add what you already own. Outfits then use your own clothes whenever they go with the piece you try on.</p><div className="row wrap"><Link className="btn solid" href="/add?owned=1">Add something you own</Link><Link className="btn line" href="/discover">Find it in a shop</Link></div></div>; }
