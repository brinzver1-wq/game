'use client';
import { OCCASIONS, STYLE_LABEL, STYLES, type Occasion, type Style } from '@bodyid/engine/style/stylist';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { money } from '@/lib/format';
import { colourOf, pictureOf } from '@/lib/render';
import type { WardrobeView } from '@/server/services/library';
import type { SuggestedOutfit } from '@/server/services/styling';
import type { SessionView } from '@/server/services/tryon';
import { Icon } from '../icons.tsx';
import { Button, Dialog, Notice, Switch } from '../ui.tsx';
import { SOURCE, Thumb, type Slot } from './outfit.tsx';

export type Pick = SuggestedOutfit['items'][number];
const OCCASION: Record<Occasion, string> = { everyday: 'Every day', work: 'Work', evening: 'Evening', active: 'Active' };
const same = (a: { productId: string; colour: string }[], b: { productId: string; colour: string }[]) => b.every((i) => a.some((q) => q.productId === i.productId && q.colour === i.colour));

/** Complete outfits around the chosen piece. Everything shown exists in a connected catalogue or in the person's wardrobe. */
export function Styling({ session, onWear }: { session: SessionView; onWear: (picks: Pick[]) => void }) {
  const [preset, setPreset] = useState<Style | null>(null), [occasion, setOccasion] = useState<Occasion | ''>(''), [all, setAll] = useState(false);
  const [list, setList] = useState<SuggestedOutfit[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), n = useRef(0);
  const main = session.items.find((i) => i.source === 'selected')!;
  const load = async (more: boolean) => {
    const me = ++n.current; setBusy(true); setError(null);
    try { const r = await api<{ outfits: SuggestedOutfit[] }>('POST', `/tryons/${session.id}/outfits`, { preset, occasion: occasion || null, scope: all || !session.store ? 'all' : 'store', more }); if (me === n.current) setList(r.outfits); } catch (e) { if (me === n.current) setError(messageOf(e)); } finally { if (me === n.current) setBusy(false); }
  };
  useEffect(() => { void load(false); }, [preset, occasion, all, session.id, main.colour]);
  return <div className="stack" style={{ '--gap': '16px' }}>
    <div className="chips" role="group" aria-label="Styling direction">{STYLES.map((s) => <button key={s} type="button" className="chip" aria-pressed={preset === s} onClick={() => setPreset(preset === s ? null : s)}>{STYLE_LABEL[s]}</button>)}</div>
    <div className="row wrap between" style={{ '--gap': '4px 20px' }}>
      <label className="row" style={{ '--gap': '10px' }}><span className="strong small">For</span><select className="input" style={{ minHeight: 44, width: 'auto', paddingBlock: 6 }} value={occasion} onChange={(e) => setOccasion(e.target.value as Occasion | '')}><option value="">Any occasion</option>{OCCASIONS.map((o) => <option key={o} value={o}>{OCCASION[o]}</option>)}</select></label>
      {session.store && <Switch checked={all} onChange={setAll}><span className="small strong">Include other shops</span></Switch>}
    </div>
    {error && <Notice kind="bad" icon="warn">{error}</Notice>}
    {!list ? <div className="ideas" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="idea wait" />)}</div> : list.length === 0 ? <p className="empty"><span>Nothing in {all || !session.store ? 'the connected shops or your wardrobe' : session.store.name} goes with this yet. {session.store && !all ? 'Try including other shops.' : <>You can add clothes you own to <Link className="link" href="/wardrobe">your wardrobe</Link>.</>}</span></p> : <ul className="ideas" aria-busy={busy || undefined}>{list.map((o, k) => { const worn = same(session.items, o.items); return <li key={o.id} className="idea">
      <div className="idea-pics">{o.items.map((i) => <Thumb key={i.productId} src={pictureOf(i)} hex={colourOf(i).hex} alt={`${i.product.name} in ${i.colour}`} size={76} />)}</div>
      <ul className="stack small" style={{ '--gap': '8px' }}>{o.items.map((i) => <li key={i.productId}><b>{i.product.name}</b>{i.source === 'owned' ? <> <span className={`tag ${SOURCE.owned.tag}`}>Yours</span></> : all && i.product.store ? <span className="muted">, {i.product.store.name}</span> : null}<br /><span className="muted">{i.reason}</span></li>)}</ul>
      <div className="row between"><span className="small muted num">{(() => { const sum = o.items.filter((i) => i.source !== 'owned' && i.product.price).reduce((s, i) => s + i.product.price!.amount, 0), cur = o.items.find((i) => i.product.price)?.product.price?.currency; return sum && cur ? `${money({ amount: sum, currency: cur })} for the suggested pieces` : ''; })()}</span><Button small kind={worn ? 'quiet' : 'solid'} disabled={worn} aria-label={`Wear idea ${k + 1}`} onClick={() => onWear(o.items)}>{worn ? <><Icon name="check" size={18} />Wearing it</> : 'Wear it'}</Button></div>
    </li>; })}</ul>}
    {!!list?.length && <Button kind="line" icon="swap" busy={busy} onClick={() => load(true)}>Show me something else</Button>}
    <p className="small muted">Suggestions follow fixed colour, season and formality rules and only use products from {session.store?.demo ? 'the demo shops’' : 'connected'} catalogues and your wardrobe.</p>
  </div>;
}

/** Swap or add one piece: suggestions first, then the wardrobe. */
export function Picker({ session, slot, onClose, onPick }: { session: SessionView; slot: Slot | null; onClose: () => void; onPick: (p: { productId: string; colour: string; size: string | null; source: 'suggested' | 'owned' }) => void }) {
  const [list, setList] = useState<Pick[] | null>(null), [mine, setMine] = useState<WardrobeView[]>([]), [all, setAll] = useState(false), [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!slot) return; let live = true; setList(null); setError(null);
    Promise.all([api<{ outfits: SuggestedOutfit[] }>('POST', `/tryons/${session.id}/outfits`, { slot, scope: all || !session.store ? 'all' : 'store', more: false }), api<{ items: WardrobeView[] }>('GET', '/wardrobe')]).then(([o, w]) => { if (!live) return; setMine(w.items.filter((i) => i.slot === slot)); setList(o.outfits.flatMap((x) => x.items).filter((i) => i.source !== 'owned')); }, (e) => live && setError(messageOf(e)));
    return () => { live = false; };
  }, [slot, all, session.id]);
  const worn = (id: string, colour: string) => session.items.some((i) => i.productId === id && i.colour === colour);
  const NAME: Record<Slot, string> = { outer: 'jacket or coat', dress: 'dress', top: 'top', bottom: 'trousers or skirt', shoes: 'shoes', accessory: 'accessory' };
  return <Dialog open={!!slot} onClose={onClose} title={slot ? `Choose ${slot === 'shoes' || slot === 'bottom' ? '' : slot === 'outer' ? 'a ' : slot === 'accessory' ? 'an ' : 'a '}${NAME[slot]}` : ''}>
    <div className="stack">
      {session.store && <Switch checked={all} onChange={setAll}><span className="small strong">Include other shops</span></Switch>}
      {error && <Notice kind="bad" icon="warn">{error}</Notice>}
      {mine.length > 0 && <section className="stack" style={{ '--gap': '8px' }}><h3>From your wardrobe</h3><ul className="picks">{mine.map((w) => <li key={w.id}><button type="button" disabled={worn(w.product.id, w.colour)} onClick={() => onPick({ productId: w.product.id, colour: w.colour, size: w.size, source: 'owned' })}><Thumb src={w.product.colours.find((c) => c.name === w.colour)?.image ?? w.product.image} hex={w.product.colours.find((c) => c.name === w.colour)?.hex ?? '#999'} size={56} /><span><b>{w.product.name}</b><br /><span className="small muted">{w.colour}{w.size && `, size ${w.size}`}</span></span></button></li>)}</ul></section>}
      <section className="stack" style={{ '--gap': '8px' }}>{mine.length > 0 && <h3>Suggested</h3>}{!list && !error ? <p className="row muted" role="status"><span className="spin" />Looking through the catalogue</p> : list?.length ? <ul className="picks">{list.map((i) => <li key={`${i.productId}${i.colour}`}><button type="button" disabled={worn(i.productId, i.colour)} onClick={() => onPick({ productId: i.productId, colour: i.colour, size: i.size, source: 'suggested' })}><Thumb src={pictureOf(i)} hex={colourOf(i).hex} size={56} /><span><b>{i.product.name}</b> <span className="small muted num">{money(i.product.price)}</span><br /><span className="small muted">{worn(i.productId, i.colour) ? 'You are wearing it' : i.reason}</span></span></button></li>)}</ul> : !error && <p className="muted">Nothing suitable here. {session.store && !all ? 'Try including other shops.' : <>You can add clothes you own to <Link className="link" href="/wardrobe">your wardrobe</Link>.</>}</p>}</section>
    </div>
  </Dialog>;
}
