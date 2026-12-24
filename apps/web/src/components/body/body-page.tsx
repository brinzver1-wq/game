'use client';
import { MEASURES, type MeasureKey } from '@bodyid/engine/body/measure';
import type { AvatarLook } from '@bodyid/viewer/look-types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { day } from '@/lib/format';
import { FIT_LABEL, length, MEASURE, tall, weight, type Units } from '@/lib/measures';
import type { BodyView } from '@/server/services/profile';
import { Icon } from '../icons.tsx';
import { StageView, TurnButtons, useBody, useStage } from '../stage.tsx';
import { Download } from '../app/download.tsx';
import { Button, Dialog, Field, Segmented, useToast } from '../ui.tsx';
import { LookFields } from './fields.tsx';

const SOURCE: Record<BodyView['method'], string> = { measurements: 'Built from the numbers you entered', 'photo-scan': 'Built from a photo scan', demo: 'Demo body, not a real person' };
export function BodyPage({ body, guest }: { body: BodyView; guest: boolean }) {
  const stage = useStage({ gestures: 'page', ruler: true, insets: { top: 26, bottom: 30 } }), { studio } = stage, ready = useBody(studio, body), toast = useToast(), router = useRouter();
  const [units, setUnits] = useState<Units>('metric'), [spot, setSpot] = useState<MeasureKey | null>(null), [avatar, setAvatar] = useState<AvatarLook>(body.avatar), [fit, setFit] = useState(body.fitPreference), [usual, setUsual] = useState(body.usualSizes), [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined), own = body.method !== 'demo';
  useEffect(() => { studio?.tape(spot); if (studio && !spot) studio.reset(); }, [studio, spot]);
  const patch = async (v: object, note: string) => { try { await api('PATCH', '/body', v); toast(note); router.refresh(); } catch (e) { toast(messageOf(e)); } };
  const restyle = (l: AvatarLook) => { setAvatar(l); studio?.setAvatar(l); clearTimeout(timer.current); timer.current = setTimeout(() => void patch({ avatar: l }, 'Look saved'), 900); };
  const remove = async () => { setBusy(true); try { await api('DELETE', '/body'); location.assign(guest ? '/demo' : '/body/new'); } catch (e) { setBusy(false); toast(messageOf(e)); } };
  return <div className="home">
    <div className="home-stage"><StageView stage={stage} ready={ready} label="Your body"><TurnButtons studio={studio} zoom={false} /></StageView></div>
    <div className="stack" style={{ '--gap': '38px' }}>
      <div className="stack" style={{ '--gap': '14px' }}><div className="stack" style={{ '--gap': '4px' }}><h1>{own ? 'Your body' : 'Demo body'}</h1><p className="muted">{SOURCE[body.method]}, {day(body.approvedAt)}. {own && 'The same body is used in every shop.'}</p></div>
        <div className="row wrap" style={{ '--gap': '8px' }}>{guest ? <><Link className="btn solid" href="/signup?next=/body/new">Create your own</Link><Link className="btn line" href="/demo">Choose another demo body</Link></> : <Link className="btn solid" href="/body/new"><Icon name="edit" size={20} />{own ? 'Change measurements' : 'Create your own'}</Link>}</div></div>
      <section className="stack"><div className="row between wrap"><h2>Measurements</h2><Segmented label="Units" value={units} options={[{ value: 'metric', label: 'cm' }, { value: 'imperial', label: 'inches' }]} onChange={setUnits} /></div>
        <ul className="spots num"><li><span><b>Height</b></span><span>{tall(body.input.heightCm, units)}</span><i /></li><li><span><b>Weight</b></span><span>{weight(body.weightKg, units)}</span><span className="small muted">{!body.input.weightKg ? 'estimate' : own ? 'yours' : ''}</span></li>
          {MEASURES.map((k) => { const m = body.measurements[k]; return <li key={k} className={spot === k ? 'on' : ''}><button type="button" aria-pressed={spot === k} onClick={() => setSpot(spot === k ? null : k)}><b>{MEASURE[k].label}</b><Icon name="ruler" size={18} /></button><span>{length(m.source === 'given' ? m.value : Math.round(m.value), units)}</span><span className="small muted">{m.source === 'given' ? 'yours' : `estimate ± ${Math.round(m.plusMinus)}`}</span></li>; })}</ul>
        <p className="small muted">Tap a name to see where it is measured. Estimates come from your height and weight and can be off by the amount shown. Neither is a medical measurement.</p></section>
      <section className="stack"><h2>How you like your clothes to fit</h2><div className="chips wrap" role="group" aria-label="Fit preference">{(Object.keys(FIT_LABEL) as (typeof fit)[]).map((f) => <button key={f} type="button" className="chip" aria-pressed={fit === f} onClick={() => { setFit(f); void patch({ fitPreference: f }, 'Size advice now follows this'); }}>{FIT_LABEL[f]}</button>)}</div>
        <div className="triple">{([['top', 'Tops'], ['bottom', 'Trousers'], ['shoes', 'Shoes']] as const).map(([k, l]) => <Field key={k} label={l} maxLength={12} value={usual[k] ?? ''} onChange={(e) => setUsual({ ...usual, [k]: e.target.value || undefined })} onBlur={() => { if ((usual[k] ?? '') !== (body.usualSizes[k] ?? '')) void patch({ usualSizes: usual }, 'Usual sizes saved'); }} />)}</div><p className="small muted">Sizes you usually buy. Shoes start with the size you enter here.</p></section>
      <section className="stack"><h2>Look</h2><LookFields value={avatar} onChange={restyle} /></section>
      <section className="stack"><h2>Your data</h2><p className="muted">Take your avatar with you as a standard 3D file (GLB), or remove your body completely.</p><div className="row wrap" style={{ '--gap': '8px' }}><Download href="/api/app/body/avatar.glb" name="body-id-avatar.glb">Download avatar</Download><Button kind="danger-line" icon="trash" onClick={() => setAsk(true)}>Delete body</Button></div></section>
    </div>
    <Dialog open={ask} onClose={() => setAsk(false)} title="Delete your body?"><div className="stack"><p>This removes your measurements, photos and every finished try-on picture. Saved looks stay as lists of products. It cannot be undone.</p><div className="row wrap"><Button kind="danger" busy={busy} onClick={remove}>Delete body</Button><Button kind="line" onClick={() => setAsk(false)}>Keep it</Button></div></div></Dialog>
  </div>;
}
