'use client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { money } from '@/lib/format';
import { colourOf, pictureOf, render, resultFile, wornItems } from '@/lib/render';
import type { AppState } from '@/server/api/app';
import type { ItemView, JobView, SessionView } from '@/server/services/tryon';
import { calloutsFor } from '../fit.tsx';
import { Icon, Wordmark } from '../icons.tsx';
import { StageView, TurnButtons, useBody, useStage } from '../stage.tsx';
import { Button, Dialog, Field, IconButton, Notice, Segmented, useToast } from '../ui.tsx';
import { Outfit, PieceControls, Thumb, type Change, type Slot } from './outfit.tsx';
import { PhotoPanel, PhotoResult } from './photo.tsx';
import { Picker, Styling } from './styling.tsx';

type Item = Pick<ItemView, 'productId' | 'colour' | 'size' | 'source' | 'tucked'>;
const strip = (i: Item): Item => ({ productId: i.productId, colour: i.colour, size: i.size, source: i.source, ...(i.tucked === undefined ? {} : { tucked: i.tucked }) });

export function TryOn({ initial, me: first, owned }: { initial: SessionView; me: AppState & { body: NonNullable<AppState['body']> }; owned: string[] }) {
  const [s, setS] = useState(initial), [me, setMe] = useState<AppState>(first), [mode, setMode] = useState<'3d' | 'photo'>('3d'), toast = useToast(), router = useRouter();
  const stage = useStage({ gestures: 'page', ruler: true, insets: { top: 96, bottom: 44 } }), { studio } = stage, body = first.body, ready = useBody(studio, body);
  const [job, setJob] = useState<JobView | null>(null), [working, setWorking] = useState(true), [error, setError] = useState<string | null>(null), [retry, setRetry] = useState(0);
  const [map, setMap] = useState(false), [open, setOpen] = useState<string | null>(null), [slot, setSlot] = useState<Slot | null>(null), [saving, setSaving] = useState<string | null>(null), [mine, setMine] = useState(owned), [leaving, setLeaving] = useState(false);
  const [photoJob, setPhotoJob] = useState<JobView | null>(null), [photoBusy, setPhotoBusy] = useState(false), [photoError, setPhotoError] = useState<string | null>(null), order = useRef(0);
  const main = s.items.find((i) => i.source === 'selected')!, focus = s.items.find((i) => i.productId === open) ?? main, p = main.product, hasBottom = s.items.some((i) => i.product.slot === 'bottom'), seen = s.items.some((i) => i.product.wearable);

  // ---- 3D: every change of piece, size or colour ends up here
  const look = JSON.stringify(s.items.map(strip));
  useEffect(() => {
    if (!studio || !ready) return; const stop = new AbortController();
    if (!seen) { studio.wear(null); setWorking(false); return; }
    setWorking(true); setError(null); setJob(null); studio.busy(true);
    (async () => {
      try {
        const done = await render(s.id, '3d', (j) => { if (!stop.signal.aborted) setJob(j); }, stop.signal), clothes = await studio.loadLook(await resultFile(done.id), wornItems(s.items));
        if (stop.signal.aborted) { clothes.dispose(); return; } studio.wear(clothes); setWorking(false);
      } catch (e) { if (stop.signal.aborted) return; studio.busy(false); setWorking(false); setError(messageOf(e)); }
    })();
    return () => stop.abort();
  }, [studio, ready, look, retry]);
  useEffect(() => { studio?.fit(map); studio?.callouts(map ? calloutsFor(focus.report, focus.size) : []); }, [studio, map, focus]);

  // ---- outfit
  const change = async (items: Item[]) => {
    const me = ++order.current, before = s;
    // Show a new size or colour at once; the server answers with the checked version.
    setS({ ...s, items: s.items.flatMap((i) => { const n = items.find((q) => q.productId === i.productId); return n ? [{ ...i, ...n }] : []; }) });
    try { const r = await api<SessionView>('PATCH', `/tryons/${s.id}`, { items: items.map(strip) }); if (me === order.current) setS(r); } catch (e) { if (me === order.current) { setS(before); toast(messageOf(e)); } }
  };
  const edit = (id: string, c: Change) => change(s.items.map((i) => (i.productId === id ? { ...i, ...c } : i)));
  const up = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const wear = async (picks: Item[]) => { await change([main, ...picks]); up(); };

  const photo = async () => { const again = photoJob?.status === 'completed'; setPhotoBusy(true); setPhotoError(null); setPhotoJob(null); up(); try { setPhotoJob(await render(s.id, 'photo', setPhotoJob, new AbortController().signal, again)); } catch (e) { setPhotoError(messageOf(e)); } finally { setPhotoBusy(false); } };
  const back = async () => { setLeaving(true); try { const { url } = await api<{ url: string | null }>('POST', `/tryons/${s.id}/return`); if (!url) return setLeaving(false); location.assign(url);
    // The phone app opens the shop outside and stays on this page, and browsers may bring the page back as it was left.
    setTimeout(() => setLeaving(false), 2500); } catch (e) { setLeaving(false); toast(messageOf(e)); } };
  const own = async () => { try { await api('POST', '/wardrobe', { productId: p.id, colour: main.colour, size: main.size }); setMine([...mine, `${p.id}|${main.colour}`]); toast('Added to your wardrobe', { label: 'Open wardrobe', href: '/wardrobe' }); } catch (e) { toast(messageOf(e)); } };
  const backLabel = s.store ? s.viaShop ? `Back to ${s.store.name}${main.size ? ` with ${main.size}` : ''}` : `Open at ${s.store.name}` : p.url ? 'Open product page' : null, isMine = mine.includes(`${p.id}|${main.colour}`), extras = useMemo(() => s.items.filter((i) => !i.product.wearable), [s.items]);

  return <div className={`try ${mode}`}>
    <header className="try-top"><Link href="/home" className="btn icon float" aria-label="BODY ID home" title="Home"><Icon name="home" /></Link><Segmented label="View" value={mode} options={[{ value: '3d', label: '3D body' }, { value: 'photo', label: 'Photo' }]} onChange={setMode} /></header>
    <section className="try-stage" aria-label="Try-on">
      <StageView stage={stage} ready={ready} label={`Your body wearing ${s.items.map((i) => i.product.name).join(', ')}`}>
        <TurnButtons studio={studio} />
        {focus.report && focus.report.basis !== 'none' && <button type="button" className="chip fit-toggle" aria-pressed={map} onClick={() => setMap(!map)}><Icon name="ruler" size={19} />Fit map</button>}
        {map && <div className="legend-bar"><span>Tight</span><i /><span>Loose</span></div>}
        <p className="stage-status" role="status">{error ? null : working && ready ? <span className="tag on"><span className="spin" style={{ width: 13, height: 13 }} />{job?.status === 'processing' ? `Draping size ${main.size ?? ''} on your body, ${Math.round((job.progress ?? 0) * 100)} %` : 'Preparing'}</span> : ready && seen ? <span className="small muted">3D estimate, not a photo</span> : null}</p>
        {extras.length > 0 && <div className="extras">{extras.map((i) => <Thumb key={i.productId} src={pictureOf(i)} hex={colourOf(i).hex} alt={`${i.product.name}, shown as a picture`} size={64} />)}</div>}
      </StageView>
      {mode === 'photo' && <PhotoResult job={photoJob} busy={photoBusy} />}
    </section>
    <main id="main" className="try-panel">
      {error && <Notice kind="bad" icon="warn"><p>{error}</p><Button small kind="line" style={{ marginTop: 8 }} onClick={() => setRetry(retry + 1)}>Try again</Button></Notice>}
      {!seen && <Notice>{p.categoryLabel}s cannot be put on the 3D body yet. You can still build an outfit around it; it is shown as a picture.</Notice>}
      {mode === 'photo' ? <PhotoPanel me={me} setMe={setMe} job={photoJob} busy={photoBusy} error={photoError} onCreate={photo} onGone={() => setPhotoJob(null)} canUse={p.wearable && p.slot !== 'shoes'} next={`/try/${s.id}`} /> : <>
        <section id="main-piece" className="stack" style={{ '--gap': '18px' }}>
          <div className="row" style={{ alignItems: 'start', '--gap': '14px' }}><Thumb src={pictureOf(main)} hex={colourOf(main).hex} size={68} /><div><p className="small muted">{p.brand}{s.store?.demo && <> <span className="tag">Demo shop</span></>}{p.manual && <> <span className="tag">Added by you</span></>}</p><h1 className="try-name">{p.name}</h1><p className="num strong">{money(p.price)}</p></div></div>
          <PieceControls item={main} canTuck={p.slot === 'top' && p.tuckable && hasBottom} onChange={(c) => edit(main.productId, c)} />
        </section>
        <section className="stack"><h2>Your outfit</h2><Outfit items={s.items} open={open} setOpen={setOpen} onChange={edit} onRemove={(id) => change(s.items.filter((i) => i.productId !== id))} onPick={setSlot} /></section>
        <section className="stack"><h2>Style it</h2><Styling session={s} onWear={wear} /></section>
        <section className="stack" style={{ '--gap': '10px' }}><h2>More</h2><div className="row wrap" style={{ '--gap': '8px' }}><Button kind="line" small icon={isMine ? 'check' : 'hanger'} disabled={isMine} onClick={own}>{isMine ? 'In your wardrobe' : 'I own this'}</Button><Link className="btn line sm" href={s.store ? `/discover?store=${s.store.id}` : '/discover'}><Icon name="shop" size={20} />Try something else</Link></div>
          <details className="more"><summary>What is real in this picture<Icon name="down" size={18} /></summary><ul className="stack small muted" style={{ '--gap': '8px' }}><li><b>Your body</b> is built from {Object.values(body.measurements).filter((m) => m.source === 'given').length || 'none'} of your own measurements; the rest is estimated from height and weight. It is not a scan of you.</li><li><b>The clothes</b> are cut from the {main.report?.basis === 'garment' ? 'garment measurements in the shop’s size chart' : 'sizes the shop publishes, with an assumed shape'}. Colour and pattern come from the shop. Fabric is simulated, so folds and details differ from the real item.</li><li><b>Size advice</b> is arithmetic on both sets of numbers. It is an estimate, never a guarantee.</li></ul></details></section>
      </>}
    </main>
    <footer className="try-bar"><Button kind="line" icon="looks" onClick={() => setSaving(`${p.name}${s.items.length > 1 ? ' outfit' : ''}`)}>Save look</Button>{backLabel && <Button icon={s.viaShop ? 'back' : 'out'} busy={leaving} onClick={back}>{backLabel}</Button>}</footer>
    <Picker session={s} slot={slot} onClose={() => setSlot(null)} onPick={async (i) => { const kind = slot; setSlot(null); setOpen(null); await change([...s.items.filter((q) => q.source === 'selected' || q.product.slot !== kind || kind === 'accessory'), i]); up(); }} />
    <SaveLook name={saving} onClose={() => setSaving(null)} shoot={() => (studio && ready ? studio.snapshot() : null)} sessionId={s.id} pieces={s.items.length} onSaved={() => { toast('Saved to your looks', { label: 'Open looks', href: '/looks' }); router.prefetch('/looks'); }} />
  </div>;
}

function SaveLook({ name, onClose, shoot, sessionId, pieces, onSaved }: { name: string | null; onClose: () => void; shoot: () => string | null; sessionId: string; pieces: number; onSaved: () => void }) {
  const [title, setTitle] = useState(''), [thumb, setThumb] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  useEffect(() => { if (name === null) return; setTitle(name.slice(0, 60)); setThumb(shoot()); setError(null); }, [name]);
  return <Dialog open={name !== null} onClose={onClose} title="Save this look"><form className="save-look" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await api('POST', '/outfits', { sessionId, name: title, thumb }); onClose(); onSaved(); } catch (x) { setError(messageOf(x)); } finally { setBusy(false); } }}>
    {thumb && <img src={thumb} alt="Preview of your look" width="480" height="720" />}
    <div className="stack"><Field label="Name" value={title} maxLength={60} required onChange={(e) => setTitle(e.target.value)} hint={`${pieces} ${pieces === 1 ? 'piece' : 'pieces'} with sizes and colours. Only you can see it.`} error={error} /><Button type="submit" busy={busy} disabled={!title.trim()}>Save look</Button></div>
  </form></Dialog>;
}
