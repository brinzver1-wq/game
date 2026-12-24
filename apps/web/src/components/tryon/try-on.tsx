'use client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { money } from '@/lib/format';
import { colourOf, pictureOf, render } from '@/lib/render';
import type { AppState } from '@/server/api/app';
import type { JobView, SessionView } from '@/server/services/tryon';
import { calloutsFor } from '../fit.tsx';
import { Icon } from '../icons.tsx';
import { StageView, TurnButtons, useBody, useStage } from '../stage.tsx';
import { Button, Dialog, Field, Notice, Segmented, useToast } from '../ui.tsx';
import { Outfit, PieceControls, Thumb, type Slot } from './outfit.tsx';
import { PhotoPanel, PhotoResult } from './photo.tsx';
import { mainOf, useLook, useReturn, useTry, type Item } from './session.ts';
import { Picker, Styling } from './styling.tsx';

export function TryOn({ initial, me: first, owned }: { initial: SessionView; me: AppState & { body: NonNullable<AppState['body']> }; owned: string[] }) {
  const { s, change, edit } = useTry(initial), [me, setMe] = useState<AppState>(first), [mode, setMode] = useState<'3d' | 'photo'>('3d'), toast = useToast(), router = useRouter();
  const stage = useStage({ gestures: 'page', ruler: true, insets: { top: 96, bottom: 44 } }), { studio } = stage, body = first.body, ready = useBody(studio, body);
  const [alone, setAlone] = useState(false), only = alone && s.items.length > 1, { working, status, error, again } = useLook(studio, ready, s, { only }), shop = useReturn(s);
  const [map, setMap] = useState(false), [open, setOpen] = useState<string | null>(null), [slot, setSlot] = useState<Slot | null>(null), [saving, setSaving] = useState<string | null>(null), [mine, setMine] = useState(owned);
  const [photoJob, setPhotoJob] = useState<JobView | null>(null), [photoBusy, setPhotoBusy] = useState(false), [photoError, setPhotoError] = useState<string | null>(null);
  const main = mainOf(s), shown = only ? [main] : s.items, focus = shown.find((i) => i.productId === open) ?? main, p = main.product, hasBottom = s.items.some((i) => i.product.slot === 'bottom'), seen = shown.some((i) => i.product.wearable);

  useEffect(() => { studio?.fit(map); studio?.callouts(map ? calloutsFor(focus.report, focus.size) : []); }, [studio, map, focus]);

  const up = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const wear = async (picks: Item[]) => { setAlone(false); await change([main, ...picks]); up(); };

  const photo = async () => { const another = photoJob?.status === 'completed'; setPhotoBusy(true); setPhotoError(null); setPhotoJob(null); up(); try { setPhotoJob(await render(s.id, 'photo', setPhotoJob, new AbortController().signal, { again: another })); } catch (e) { setPhotoError(messageOf(e)); } finally { setPhotoBusy(false); } };
  const own = async () => { try { await api('POST', '/wardrobe', { productId: p.id, colour: main.colour, size: main.size }); setMine([...mine, `${p.id}|${main.colour}`]); toast('Added to your wardrobe', { label: 'Open wardrobe', href: '/wardrobe' }); } catch (e) { toast(messageOf(e)); } };
  const isMine = mine.includes(`${p.id}|${main.colour}`), extras = useMemo(() => shown.filter((i) => !i.product.wearable), [s.items, only]);

  return <div className={`try ${mode}`}>
    <header className="try-top"><Link href="/home" className="btn icon float" aria-label="BODY ID home" title="Home"><Icon name="home" /></Link><Segmented label="View" value={mode} options={[{ value: '3d', label: '3D body' }, { value: 'photo', label: 'Photo' }]} onChange={setMode} /><Link href={`/compare?a=${s.id}`} className="btn icon float" aria-label="Compare with another piece" title="Compare with another piece"><Icon name="compare" /></Link></header>
    <section className="try-stage" aria-label="Try-on">
      <StageView stage={stage} ready={ready} label={`Your body wearing ${shown.map((i) => i.product.name).join(', ')}`}>
        <TurnButtons studio={studio} />
        {focus.report && focus.report.basis !== 'none' && <button type="button" className="chip fit-toggle" aria-pressed={map} onClick={() => setMap(!map)}><Icon name="ruler" size={19} />Fit map</button>}
        {map ? <div className="legend-bar"><span>Tight</span><i /><span>Loose</span></div> : s.items.length > 1 && <button type="button" className="chip outfit-toggle" aria-pressed={!only} onClick={() => { setAlone(!alone); setOpen(null); }}><Icon name="hanger" size={19} />Full outfit</button>}
        <p className="stage-status" role="status">{error ? null : working && ready ? <span className="tag on"><span className="spin" style={{ width: 13, height: 13 }} />{status()}</span> : ready && seen ? <span className="small muted">3D estimate, not a photo</span> : null}</p>
        {extras.length > 0 && <div className="extras">{extras.map((i) => <Thumb key={i.productId} src={pictureOf(i)} hex={colourOf(i).hex} alt={`${i.product.name}, shown as a picture`} size={64} />)}</div>}
      </StageView>
      {mode === 'photo' && <PhotoResult job={photoJob} busy={photoBusy} />}
    </section>
    <main id="main" className="try-panel">
      {error && <Notice kind="bad" icon="warn"><p>{error}</p><Button small kind="line" style={{ marginTop: 8 }} onClick={again}>Try again</Button></Notice>}
      {!seen && <Notice>{p.categoryLabel}s cannot be put on the 3D body yet. You can still build an outfit around it; it is shown as a picture.</Notice>}
      {mode === 'photo' ? <PhotoPanel me={me} setMe={setMe} job={photoJob} busy={photoBusy} error={photoError} onCreate={photo} onGone={() => setPhotoJob(null)} canUse={p.wearable && p.slot !== 'shoes'} next={`/try/${s.id}`} /> : <>
        <section id="main-piece" className="stack" style={{ '--gap': '18px' }}>
          <div className="row" style={{ alignItems: 'start', '--gap': '14px' }}><Thumb src={pictureOf(main)} hex={colourOf(main).hex} size={68} /><div><p className="small muted">{p.brand}{s.store?.demo && <> <span className="tag">Demo shop</span></>}{p.manual && <> <span className="tag">Added by you</span></>}</p><h1 className="try-name">{p.name}</h1><p className="num strong">{money(p.price)}</p></div></div>
          <PieceControls item={main} canTuck={p.slot === 'top' && p.tuckable && hasBottom} onChange={(c) => edit(main.productId, c)} />
        </section>
        <section className="stack"><div className="stack" style={{ '--gap': '4px' }}><h2>Your outfit</h2>{s.items.some((i) => i.source === 'suggested') && <p className="small muted">We completed the look around your {p.categoryLabel.toLowerCase()}. Swap or remove anything.</p>}</div><Outfit items={s.items} shop={s.store?.id} open={open} setOpen={setOpen} onChange={edit} onRemove={(id) => change(s.items.filter((i) => i.productId !== id))} onPick={setSlot} /></section>
        <section className="stack"><h2>Style it</h2><Styling session={s} onWear={wear} /></section>
        <section className="stack" style={{ '--gap': '10px' }}><h2>More</h2><div className="row wrap" style={{ '--gap': '8px' }}><Button kind="line" small icon={isMine ? 'check' : 'hanger'} disabled={isMine} onClick={own}>{isMine ? 'In your wardrobe' : 'I own this'}</Button><Link className="btn line sm" href={s.store ? `/discover?store=${s.store.id}` : '/discover'}><Icon name="shop" size={20} />Try another product</Link><Link className="btn line sm" href={`/compare?a=${s.id}`}><Icon name="compare" size={20} />Compare</Link></div>
          <details className="more"><summary>What is real in this picture<Icon name="down" size={18} /></summary><ul className="stack small muted" style={{ '--gap': '8px' }}><li><b>Your body</b> is built from {Object.values(body.measurements).filter((m) => m.source === 'given').length || 'none'} of your own measurements; the rest is estimated from height and weight. It is not a scan of you.</li><li><b>The clothes</b> are cut from the {main.report?.basis === 'garment' ? 'garment measurements in the shop’s size chart' : 'sizes the shop publishes, with an assumed shape'}. Colour and pattern come from the shop. Fabric is simulated, so folds and details differ from the real item.</li><li><b>Size advice</b> is arithmetic on both sets of numbers. It is an estimate, never a guarantee.</li></ul></details></section>
      </>}
    </main>
    <footer className="try-bar"><Button kind="line" icon="looks" onClick={() => setSaving(`${p.name}${shown.length > 1 ? ' outfit' : ''}`)}>Save look</Button>{shop.label && <Button icon={s.viaShop ? 'back' : 'out'} busy={shop.leaving} onClick={shop.back}>{shop.label}</Button>}</footer>
    <Picker session={s} slot={slot} onClose={() => setSlot(null)} onPick={async (i) => { const kind = slot; setSlot(null); setOpen(null); setAlone(false); await change([...s.items.filter((q) => q.source === 'selected' || q.product.slot !== kind || kind === 'accessory'), i]); up(); }} />
    <SaveLook name={saving} onClose={() => setSaving(null)} shoot={() => (studio && ready ? studio.snapshot() : null)} sessionId={s.id} only={only} pieces={shown.length} onSaved={() => { toast('Saved to your looks', { label: 'Open looks', href: '/looks' }); router.prefetch('/looks'); }} />
  </div>;
}

function SaveLook({ name, onClose, shoot, sessionId, only, pieces, onSaved }: { name: string | null; onClose: () => void; shoot: () => string | null; sessionId: string; only: boolean; pieces: number; onSaved: () => void }) {
  const [title, setTitle] = useState(''), [thumb, setThumb] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  useEffect(() => { if (name === null) return; setTitle(name.slice(0, 60)); setThumb(shoot()); setError(null); }, [name]);
  return <Dialog open={name !== null} onClose={onClose} title="Save this look"><form className="save-look" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await api('POST', '/outfits', { sessionId, only, name: title, thumb }); onClose(); onSaved(); } catch (x) { setError(messageOf(x)); } finally { setBusy(false); } }}>
    {thumb && <img src={thumb} alt="Preview of your look" width="480" height="720" />}
    <div className="stack"><Field label="Name" value={title} maxLength={60} required onChange={(e) => setTitle(e.target.value)} hint={`${pieces} ${pieces === 1 ? 'piece' : 'pieces'} with sizes and colours. Only you can see it.`} error={error} /><Button type="submit" busy={busy} disabled={!title.trim()}>Save look</Button></div>
  </form></Dialog>;
}
