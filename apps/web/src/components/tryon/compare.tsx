'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { day, money, plural } from '@/lib/format';
import { colourOf, pictureOf } from '@/lib/render';
import type { SavedOutfitView } from '@/server/services/library';
import type { ItemView } from '@/server/services/pieces';
import type { BodyView } from '@/server/services/profile';
import type { SessionView, TriedView } from '@/server/services/tryon';
import { easeText, SizeStrip, toneOf, wins, wordOf } from '../fit.tsx';
import { Icon } from '../icons.tsx';
import { StageView, TurnButtons, useBody, useStage } from '../stage.tsx';
import { Button, Dialog, Notice, useToast } from '../ui.tsx';
import { Thumb } from './outfit.tsx';
import { mainOf, useLook, useReturn, useTry } from './session.ts';

type Side = 0 | 1;
const WHERE = ['left', 'right'] as const;
const shopOf = (s: SessionView) => s.store?.name ?? (mainOf(s).product.manual ? 'Added by you' : mainOf(s).product.brand);
const zonesOf = (s: SessionView | null) => { const m = s && mainOf(s); return m?.report?.sizes.find((q) => q.label === m.size)?.zones ?? []; };
/** For "the same piece in another size": the second best size, or the one next to the size worn now. */
function otherSize({ report, size, product: { sizes } }: ItemView): string | null {
  const at = sizes.indexOf(size ?? ''); return [report?.recommended, report?.runnerUp, sizes[at + 1], sizes[at - 1]].find((q) => q && q !== size) ?? null;
}

/** Two try-ons on the same body, next to each other: two shops, two pieces, or two sizes of one piece. */
export function Compare({ body, initial, recent, looks }: { body: BodyView; initial: [SessionView, SessionView | null]; recent: TriedView[]; looks: SavedOutfitView[] }) {
  const stage = useStage({ gestures: 'page', ruler: true, pair: true, insets: { top: 112, bottom: 88 } }), { studio } = stage, ready = useBody(studio, body), toast = useToast();
  const left = useTry<SessionView | null>(initial[0]), right = useTry(initial[1]), sides = [left, right] as const, [alone, setAlone] = useState(false);
  const views = [useLook(studio, ready, left.s, { side: 0, only: alone }), useLook(studio, ready, right.s, { side: 1, only: alone })] as const, [map, setMap] = useState(false), [pick, setPick] = useState<Side | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { studio?.fit(map); }, [studio, map]);
  // The address always names the two try-ons on screen, so that reloading and going back show the same pair.
  useEffect(() => { window.history.replaceState(null, '', `/compare?a=${left.s!.id}${right.s ? `&b=${right.s.id}` : ''}`); }, [left.s?.id, right.s?.id]);
  const show = async (side: Side, id: () => Promise<string>) => { setBusy(true); try { sides[side].open(await api<SessionView>('GET', `/tryons/${await id()}`)); setPick(null); window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { toast(messageOf(e)); } finally { setBusy(false); } };

  const both = [left.s, right.s] as const, zones = [zonesOf(left.s), zonesOf(right.s)] as const, keys = [...new Map([...zones[0], ...zones[1]].map((z) => [z.key, z.label]))];
  const row = (label: string, cell: (s: SessionView, side: Side) => React.ReactNode) => <tbody key={label}><tr><th scope="rowgroup" colSpan={2}>{label}</th></tr><tr>{both.map((s, i) => <td key={i}>{s ? cell(s, i as Side) : null}</td>)}</tr></tbody>;
  return <div className="try versus">
    <header className="try-top"><Link href="/home" className="btn icon float" aria-label="BODY ID home" title="Home"><Icon name="home" /></Link></header>
    <section className="try-stage" aria-label="Both looks">
      <StageView stage={stage} ready={ready} label={both.map((s) => (s ? `Your body wearing ${(alone ? [mainOf(s)] : s.items).map((i) => i.product.name).join(', ')}` : 'Your body')).join(' next to ')}>
        <TurnButtons studio={studio} />
        <div className="versus-names">{both.map((s, i) => { const v = views[i], m = s && mainOf(s); return <p key={i} role="status">{m ? <><b>{m.product.name}</b><span className="small muted">{v.working && ready ? <><span className="spin" />{v.status(true)}</> : [shopOf(s), m.size && `size ${m.size}`].filter(Boolean).join(', ')}</span></> : <b>Nothing chosen yet</b>}</p>; })}</div>
        <div className="versus-map">{(zones[0].length > 0 || zones[1].length > 0) && <button type="button" className="chip" aria-pressed={map} onClick={() => setMap(!map)}><Icon name="ruler" size={19} />Fit map</button>}{!map && both.some((s) => s && s.items.length > 1) && <button type="button" className="chip" aria-pressed={!alone} onClick={() => setAlone(!alone)}><Icon name="hanger" size={19} />Full outfit</button>}{map && <div className="legend-bar"><span>Tight</span><i /><span>Loose</span></div>}</div>
      </StageView>
    </section>
    <main id="main" className="try-panel">
      <div className="stack" style={{ '--gap': '6px' }}><h1 className="try-name">Compare</h1><p className="small muted">Both on your body, in the size shown. 3D estimates, not photos.</p></div>
      {views.map((v, i) => v.error && <Notice key={i} kind="bad" icon="warn"><p>{mainOf(both[i]!).product.name}: {v.error}</p><Button small kind="line" style={{ marginTop: 8 }} onClick={v.again}>Try again</Button></Notice>)}
      <table className="versus-table">
        <thead><tr>{both.map((s, i) => <th key={i} scope="col">{s ? <Piece s={s} onChange={() => setPick(i as Side)} /> : <div className="versus-empty"><p className="small muted">Choose a second piece, from the same shop or another one.</p><Button small icon="plus" onClick={() => setPick(1)}>Choose</Button></div>}</th>)}</tr></thead>
        {row('Size', (s, i) => { const m = mainOf(s); return <SizeStrip report={m.report} sizes={m.product.sizes} value={m.size} label={`Size of ${m.product.name}, ${WHERE[i]}`} onChange={(size) => sides[i].edit(m.productId, { size })} />; })}
        {row('Best size for you', (s) => { const r = mainOf(s).report; return !r?.recommended || r.basis === 'none' ? <span className="small muted">No size advice</span> : <><b>{r.recommended}</b><span className="small muted">{wins(r) >= 10 ? 'Stays the best match even' : `Wins about ${wins(r)} times out of 10`} if your measurements are slightly off</span></>; })}
        {keys.map(([key, label]) => row(label, (_s, i) => { const z = zones[i].find((q) => q.key === key); return z ? <><b className={`verdict ${toneOf(z.verdict)}`}>{wordOf(z)}</b><span className="small">{easeText(z)}{z.assumed && <span className="muted"> (assumed)</span>}</span></> : <span className="small muted">Not compared</span>; }))}
        {both.some((s) => s && s.items.length > 1) && row('Worn with', (s) => { const more = s.items.filter((i) => i.source !== 'selected'); return more.length ? <span className="small">{more.map((i) => `${i.product.name}${i.size ? ` ${i.size}` : ''}`).join(', ')}</span> : <span className="small muted">Nothing else</span>; })}
        <tbody><tr>{both.map((s, i) => <td key={i}>{s && <Ways s={s} />}</td>)}</tr></tbody>
      </table>
      <p className="small muted">The numbers compare each shop’s size chart with your measurements. Two cuts can be right for you in different ways: a slim shirt is meant to have less room than an oversized one.</p>
    </main>
    <Dialog open={pick !== null} onClose={() => setPick(null)} title={`Piece on the ${WHERE[pick ?? 0]}`}>{pick !== null && <Choose side={pick} both={both} recent={recent} looks={looks} busy={busy} onPick={(id) => show(pick, id)} />}</Dialog>
  </div>;
}

function Piece({ s, onChange }: { s: SessionView; onChange: () => void }) {
  const m = mainOf(s), p = m.product;
  return <div className="versus-piece"><Thumb src={pictureOf(m)} hex={colourOf(m).hex} size={76} /><span className="small muted">{shopOf(s)}{s.store?.demo && <> <span className="tag">Demo shop</span></>}</span><b>{p.name}</b><span className="num">{money(p.price) ?? 'No price'}</span><button type="button" className="link small" onClick={onChange}>Change<span className="sr"> {p.name}</span></button></div>;
}
function Ways({ s }: { s: SessionView }) {
  const shop = useReturn(s);
  return <div className="stack" style={{ '--gap': '8px' }}>{shop.label && <Button small wide busy={shop.leaving} onClick={shop.back}>{shop.label}</Button>}<Link className="btn line sm wide" href={`/try/${s.id}`}>Style it<span className="sr"> {mainOf(s).product.name}</span></Link></div>;
}

function Choose({ side, both, recent, looks, busy, onPick }: { side: Side; both: readonly [SessionView | null, SessionView | null]; recent: TriedView[]; looks: SavedOutfitView[]; busy: boolean; onPick: (id: () => Promise<string>) => void }) {
  const other = both[1 - side], m = other && mainOf(other), size = m && otherSize(m), rest = recent.filter((r) => !both.some((s) => s?.id === r.id));
  return <div className="stack" style={{ '--gap': '26px' }}>
    {m && size && <Button kind="line" icon="ruler" busy={busy} onClick={() => onPick(async () => (await api<{ id: string }>('POST', '/tryons', { productId: m.productId, colour: m.colour, size, like: other.id })).id)}>{m.product.name} in {size}</Button>}
    {rest.length > 0 && <section><h3>Tried on</h3><ul className="picks">{rest.map((r) => <li key={r.id}><button type="button" disabled={busy} onClick={() => onPick(async () => r.id)}><Thumb src={r.image} hex={r.hex} size={56} /><span className="stack" style={{ '--gap': '2px' }}><b>{r.name}</b><span className="small muted">{[r.store ?? 'Added by you', r.size && `size ${r.size}`, r.pieces > 1 && plural(r.pieces, 'piece')].filter(Boolean).join(', ')}</span></span></button></li>)}</ul></section>}
    {looks.length > 0 && <section><h3>Saved looks</h3><ul className="picks">{looks.map((o) => <li key={o.id}><button type="button" disabled={busy} onClick={() => onPick(async () => (await api<{ sessionId: string }>('POST', `/outfits/${o.id}/open`)).sessionId)}><Thumb src={o.hasThumb ? `/api/app/outfits/${o.id}/picture` : null} hex="#c9cac4" size={56} /><span className="stack" style={{ '--gap': '2px' }}><b>{o.name}</b><span className="small muted">Saved {day(o.createdAt)}</span></span></button></li>)}</ul></section>}
    <Link className="btn line" href="/discover"><Icon name="shop" size={20} />Try another product first</Link>
  </div>;
}
