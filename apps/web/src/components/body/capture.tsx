'use client';
import type { BodyInput } from '@bodyid/engine/body/solve';
import type { MeasureKey } from '@bodyid/engine/body/measure';
import { useEffect, useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import type { Units } from '@/lib/measures';
import { Icon } from '../icons.tsx';
import { Button, Check, Notice, Segmented } from '../ui.tsx';
import { Num, WeightNum } from './fields.tsx';

type View = 'front' | 'right';
const VIEWS: Record<View, { title: string; text: string }> = { front: { title: 'From the front', text: 'Face the camera, arms slightly away from your body.' }, right: { title: 'From the side', text: 'Stay where you are and turn, so your right side faces the camera. Arms hanging down.' } };
const beep = (ctx: AudioContext | null, high: boolean) => { if (!ctx) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = high ? 1100 : 660; g.gain.setValueAtTime(0.12, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (high ? 0.5 : 0.14)); o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.6); };

/**
 * Guided two-photo capture. With a scan service the photos are uploaded, measured and deleted. Without one this is a
 * rehearsal: nothing leaves the device and nothing is measured, and the screen says so.
 */
export function Capture({ service, basics, units, onWeight, consents, onDone, onMeasured }: { service: { id: string; label: string } | null; basics: BodyInput; units: Units; onWeight: (kg: number | undefined) => void; consents: { photos: boolean; external: boolean }; onDone: () => void; onMeasured: (m: Partial<Record<MeasureKey, number>>, label: string) => void }) {
  const [shots, setShots] = useState<Partial<Record<View, { blob: Blob; url: string }>>>({}), [view, setView] = useState<View | null>(null), [count, setCount] = useState<number | null>(null), [error, setError] = useState<string | null>(null), [agree, setAgree] = useState(consents.photos && consents.external), [phase, setPhase] = useState<'capture' | 'sending' | 'measuring' | 'rehearsed'>('capture');
  // The scan service needs these three. The app never fills them in by itself.
  const [age, setAge] = useState<number | undefined>(), [askWeight] = useState(!basics.weightKg), [scanAs, setScanAs] = useState<'female' | 'male' | ''>(basics.block === 'neutral' ? '' : basics.block), complete = age !== undefined && !!basics.weightKg && scanAs !== '';
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), audio = useRef<AudioContext | null>(null), timer = useRef<ReturnType<typeof setInterval>>(undefined), file = useRef<HTMLInputElement>(null), wanted = useRef<View>('front');
  const stop = () => { clearInterval(timer.current); setCount(null); stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
  useEffect(() => () => { stop(); void audio.current?.close(); }, []);
  const keep = (v: View, blob: Blob) => setShots((s) => { if (s[v]) URL.revokeObjectURL(s[v].url); return { ...s, [v]: { blob, url: URL.createObjectURL(blob) } }; });
  const open = async (v: View) => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) { setError('This browser cannot use the camera here. Choose photos from your device instead.'); return; }
    try { stream.current ??= await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1920 } } }); audio.current ??= new AudioContext(); setView(v); } catch { setError('The camera could not be opened. Allow camera access in your browser, or choose photos from your device.'); }
  };
  const attach = (v: HTMLVideoElement | null) => { video.current = v; if (v && v.srcObject !== stream.current) { v.srcObject = stream.current; v.play().catch(() => {}); } };
  const shoot = (v: View) => {
    let left = 8; setCount(left); clearInterval(timer.current);
    timer.current = setInterval(() => {
      left--; setCount(left); beep(audio.current, left === 0); if (left > 0) return; clearInterval(timer.current); setCount(null);
      const el = video.current; if (!el?.videoWidth) { stop(); setView(null); setError('The camera sent no picture. Try again, or choose photos from your device.'); return; } const c = document.createElement('canvas'); c.width = el.videoWidth; c.height = el.videoHeight; c.getContext('2d')!.drawImage(el, 0, 0); c.toBlob((b) => { if (!b) return; keep(v, b); if (v === 'front' && !shots.right) { setView('right'); shoot('right'); } else { stop(); setView(null); } }, 'image/jpeg', 0.92);
    }, 1000);
  };
  const send = async () => {
    if (!service) { setPhase('rehearsed'); return; }
    setError(null); setPhase('sending');
    try {
      await api('POST', '/consent', { kind: 'body-photos', granted: true }); await api('POST', '/consent', { kind: 'external-scan', granted: true });
      for (const v of ['front', 'right'] as const) { const d = new FormData(); d.set('file', shots[v]!.blob, `${v}.jpg`); await api('PUT', `/photos/${v}`, d); }
      setPhase('measuring'); const r = await api<{ measurements: Partial<Record<MeasureKey, number>> }>('POST', '/body/measure', { ...basics, age, scanAs }); onMeasured(r.measurements, `From your photos, ${service.label}`);
    } catch (e) { setPhase('capture'); setError(messageOf(e)); }
  };
  if (phase === 'rehearsed') return <div className="stack"><Notice kind="warn"><b>Demo: your photos were not measured.</b> No body scan service is connected to this installation, so the pictures never left this device and are gone now. Use a tape measure instead.</Notice><Button onClick={onDone}>Enter measurements</Button></div>;
  if (phase !== 'capture') return <div className="stack" role="status"><p className="row"><span className="spin" />{phase === 'sending' ? 'Sending your two photos, encrypted' : `${service?.label} is measuring`}</p><p className="small muted">The photos are deleted from BODY ID as soon as the result is here.</p></div>;
  if (view) return <dialog ref={(d) => { if (d && !d.open) d.showModal(); }} className="camera" aria-label={`Photo ${VIEWS[view].title.toLowerCase()}`} onCancel={(e) => { e.preventDefault(); stop(); setView(null); }}><video ref={attach} muted playsInline aria-label="Camera picture" /><img className="camera-guide" src={`/img/pose-${view}.webp`} alt="" /><div className="camera-text"><b>{VIEWS[view].title}</b><span>{count === null || view === 'right' ? VIEWS[view].text : 'Step back until you fill the outline. The side photo follows by itself.'}</span></div>{count !== null && <p className="camera-count" aria-live="assertive">{count}</p>}<div className="camera-bar"><Button kind="line" onClick={() => { stop(); setView(null); }}>Cancel</Button><Button icon="photo" disabled={count !== null} onClick={() => shoot(view)}>Start 8 second timer</Button></div></dialog>;
  const both = shots.front && shots.right;
  return <div className="stack">
    {!service && <Notice kind="warn"><b>Demo: no body scan service is connected.</b> You can walk through the guided capture, but nothing will be measured. The pictures stay on this device.</Notice>}
    {service && <div className="stack" style={{ '--gap': '14px' }}>
      <div className="pair"><Num label="Your age" value={age} min={18} max={110} unit="years" onChange={(v) => setAge(v === undefined ? undefined : Math.round(v))} />{askWeight && <WeightNum label="Weight" value={basics.weightKg} units={units} onChange={onWeight} />}</div>
      {basics.block === 'neutral' && <div className="stack" style={{ '--gap': '8px' }}><p className="legend">Body type for the scan</p><Segmented wide label="Body type for the scan" value={scanAs as 'female' | 'male'} options={[{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }]} onChange={setScanAs} /></div>}
      <p className="hint">{service.label} needs this to measure you. Your age is not stored.</p></div>}
    <ul className="small stack" style={{ '--gap': '5px' }}><li>Close-fitting clothes, hair away from your neck, no shoes</li><li>Even light and a plain background</li><li>Put the phone upright at hip height and step back about two metres</li></ul>
    <ul className="shots">{(Object.keys(VIEWS) as View[]).map((v) => <li key={v}><div>{shots[v] ? <img src={shots[v].url} alt={`Your photo ${VIEWS[v].title.toLowerCase()}`} /> : <img className="pose" src={`/img/pose-${v}.webp`} alt="" />}</div><b className="small">{VIEWS[v].title}</b><div className="row wrap" style={{ '--gap': '6px' }}><Button small kind="line" icon="photo" onClick={() => open(v)}>{shots[v] ? 'Again' : 'Camera'}</Button><Button small kind="quiet" onClick={() => { wanted.current = v; file.current?.click(); }}>Choose file</Button></div></li>)}</ul>
    <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) keep(wanted.current, f); }} />
    {error && <Notice kind="bad" icon="warn">{error}</Notice>}
    {service && both && <Check checked={agree} onChange={setAgree}>Send these two photos with my height, weight, age and body type to {service.label} to measure my body. BODY ID deletes them right after.</Check>}
    <Button disabled={!both || (!!service && (!agree || !complete))} onClick={send} icon={both ? undefined : 'lock'}>{service ? 'Measure my body' : 'Finish the rehearsal'}</Button>
    <p className="small muted">A photo scan is an estimate too. Check the result with a tape where it matters, and never treat it as a medical measurement.</p>
  </div>;
}
