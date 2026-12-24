'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { api, messageOf } from '@/lib/api';
import { day } from '@/lib/format';
import type { AppState } from '@/server/api/app';
import type { JobView } from '@/server/services/tryon';
import { Icon } from '../icons.tsx';
import { Button, Check, Notice } from '../ui.tsx';

/** Second mode: a flat picture made from a photo. Kept clearly apart from the measured 3D body. */
export function PhotoPanel({ me, setMe, job, busy, error, onCreate, onGone, canUse, next }: { me: AppState; setMe: (m: AppState) => void; job: JobView | null; busy: boolean; error: string | null; onCreate: () => void; onGone: () => void; canUse: boolean; next: string }) {
  const service = me.services.photoTryOn, photo = me.photos.find((p) => p.view === 'tryon'), file = useRef<HTMLInputElement>(null);
  const [keep, setKeep] = useState(me.consents['body-photos']), [send, setSend] = useState(me.consents['external-photo']), [working, setWorking] = useState(false), [failed, setFailed] = useState<string | null>(null);
  const run = async (f: () => Promise<void>) => { setWorking(true); setFailed(null); try { await f(); } catch (e) { setFailed(messageOf(e)); } finally { setWorking(false); } };
  const upload = (f: File) => run(async () => { if (!me.consents['body-photos']) await api('POST', '/consent', { kind: 'body-photos', granted: true }); const d = new FormData(); d.set('file', f); await api('PUT', '/photos/tryon', d); onGone(); setMe(await api<AppState>('GET', '/me')); });
  const create = () => run(async () => { if (service.external && !me.consents['external-photo']) setMe(await api<AppState>('POST', '/consent', { kind: 'external-photo', granted: true })); onCreate(); });
  return <div className="stack">
    <div className="stack" style={{ '--gap': '6px' }}><h2>On your photo</h2><p className="muted">A flat picture from one photo of you. It shows the style, not the size: only the 3D body is compared with the size chart.</p></div>
    {service.demo && <Notice kind="warn"><b>Demo: no AI service is connected.</b> You will get a watermarked placeholder that shows the steps, not a real try-on.</Notice>}
    {!canUse ? <Notice>Photo try-on works for tops, bottoms, dresses and jackets.</Notice> : me.user.guest ? <Notice icon="lock"><p>Photos need an account, so that only you can open and delete them.</p><Link className="btn solid sm" style={{ marginTop: 10 }} href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link></Notice> : <>
      {photo ? <div className="row" style={{ alignItems: 'start' }}><img className="photo-thumb" src={`/api/app/photos/tryon?${photo.expiresAt}`} alt="The photo you added" /><div className="stack" style={{ '--gap': '8px' }}><p className="small muted">Encrypted. Deleted automatically on {day(photo.expiresAt)}.</p><div className="row wrap" style={{ '--gap': '8px' }}><Button kind="line" small icon="upload" onClick={() => file.current?.click()} disabled={working}>Replace</Button><Button kind="line" small icon="trash" disabled={working} onClick={() => run(async () => { await api('DELETE', '/photos/tryon'); onGone(); setMe(await api<AppState>('GET', '/me')); })}>Delete</Button></div></div></div>
        : <div className="stack"><ul className="small stack" style={{ '--gap': '4px' }}><li>Upright photo, head to toe, facing the camera</li><li>Close-fitting clothes, arms slightly away from your body</li><li>Only you in the picture, and only if you are 18 or older</li></ul><Check checked={keep} onChange={setKeep}>BODY ID may store this photo, encrypted, for up to 30 days to create try-on pictures. I can delete it at any time.</Check><Button icon="photo" disabled={!keep} busy={working} onClick={() => file.current?.click()}>Add a photo</Button></div>}
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
      {photo && <>{service.external && <Check checked={send} onChange={setSend}>Send this photo and the product picture to {service.label} to create the picture. Nothing else about me is sent.</Check>}<Button busy={busy || working} disabled={service.external && !send} onClick={create}>{busy ? 'Creating your picture' : job ? 'Create it again' : service.demo ? 'Create demo picture' : 'Create picture'}</Button></>}
    </>}
    {(failed ?? error) && <Notice kind="bad" icon="warn">{failed ?? error}</Notice>}
  </div>;
}
export function PhotoResult({ job, busy }: { job: JobView | null; busy: boolean }) {
  if (busy) return <div className="photo-stage" role="status"><span className="spin" /><p>Creating your picture{job?.progress ? `, ${Math.round(job.progress * 100)} %` : ''}</p></div>;
  if (!job || job.status !== 'completed') return <div className="photo-stage"><Icon name="photo" size={44} /><p>Your picture will appear here.</p></div>;
  return <figure className="photo-stage done"><img src={`/api/app/jobs/${job.id}/result`} alt={job.demo ? 'Demo picture: your photo next to the product. No AI model was used.' : 'You wearing the product, made by AI'} />{!job.demo && <figcaption className="tag warn">AI-generated picture by {job.providerLabel}. Not a fit check.</figcaption>}</figure>;
}
