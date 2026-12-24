'use client';
import type { MeasureKey } from '@bodyid/engine/body/measure';
import type { BodyInput, SolvedBody } from '@bodyid/engine/body/solve';
import { DEFAULT_LOOK, type AvatarLook } from '@bodyid/viewer/look-types';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { FIT_LABEL, length, MAIN, MEASURE, MORE, tall, weight, type Units } from '@/lib/measures';
import type { AppState } from '@/server/api/app';
import type { BodyView } from '@/server/services/profile';
import { Icon } from '../icons.tsx';
import { StageView, TurnButtons, useStage } from '../stage.tsx';
import { Button, Check, Field, Notice, Segmented, Slider } from '../ui.tsx';
import { Capture } from './capture.tsx';
import { LookFields, MeasureList, Num } from './fields.tsx';

const STEPS = ['Basics', 'Measure', 'Look', 'Check'] as const;
const BLOCKS = [{ value: 'female', label: 'Women’s' }, { value: 'male', label: 'Men’s' }, { value: 'neutral', label: 'Both' }] as const;
type Fit = BodyView['fitPreference'];

/** Creates or changes the one body a person has. The avatar follows every number while it is typed. */
export function Builder({ me, next }: { me: AppState; next: string }) {
  const old = me.body?.method === 'demo' ? null : me.body, [step, setStep] = useState(0), top = useRef<HTMLDivElement>(null);
  const [units, setUnits] = useState<Units>('metric'), [block, setBlock] = useState<BodyInput['block'] | null>(old?.input.block ?? null), [heightCm, setHeight] = useState<number | undefined>(old?.input.heightCm), [weightKg, setWeight] = useState<number | undefined>(old?.input.weightKg), [build, setBuild] = useState(old?.input.build ?? 0);
  const [given, setGiven] = useState<Partial<Record<MeasureKey, number>>>(old?.input.measurements ?? {}), [origin, setOrigin] = useState<Partial<Record<MeasureKey, string>>>({}), [avatar, setAvatar] = useState<AvatarLook>(old?.avatar ?? DEFAULT_LOOK), [fit, setFit] = useState<Fit>(old?.fitPreference ?? 'as-designed'), [usual, setUsual] = useState(old?.usualSizes ?? {});
  const [how, setHow] = useState<'tape' | 'camera'>('tape'), [active, setActive] = useState<MeasureKey | null>(null), [agree, setAgree] = useState(me.consents['body-data']), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [tried, setTried] = useState(false);
  const stage = useStage({ gestures: 'page', ruler: true, insets: { top: 22, bottom: 34 } }), { studio } = stage, [solved, setSolved] = useState<SolvedBody | null>(null);

  const input = useMemo<BodyInput>(() => ({ block: block ?? 'neutral', heightCm: heightCm ?? 170, ...(weightKg && { weightKg }), ...(build && { build }), ...(Object.keys(given).length && { measurements: given }) }), [block, heightCm, weightKg, build, given]);
  useEffect(() => {
    if (!studio) return; let hair: ReturnType<typeof setTimeout>; const f = requestAnimationFrame(() => { const r = studio.solver.solve(input); studio.setBody(r.shape, { hair: false }); setSolved(r); hair = setTimeout(() => studio.setBody(r.shape), 160); });
    return () => { cancelAnimationFrame(f); clearTimeout(hair); };
  }, [studio, input]);
  useEffect(() => { studio?.setAvatar(avatar); }, [studio, avatar]);
  useEffect(() => { studio?.tape(step === 1 && how === 'tape' ? active : null); }, [studio, step, how, active]);
  useEffect(() => { if (!studio) return; studio.reset(); if (step === 2) studio.portrait(); if (step === 3) studio.turn(-0.35); }, [studio, step]);

  const ready = block !== null && heightCm !== undefined, go = (n: number) => { if (n > 0 && !ready) { setTried(true); return; } setStep(n); setActive(n === 1 ? 'chest' : null); if (matchMedia('(max-width: 899px)').matches) window.scrollTo({ top: 0 }); top.current?.focus({ preventScroll: true }); };
  const save = async () => { setBusy(true); setError(null); try { await api('PUT', '/body', { input, method: Object.keys(origin).length ? 'photo-scan' : 'measurements', consent: agree || undefined, avatar, fitPreference: fit, usualSizes: usual }); location.assign(next); } catch (e) { setError(messageOf(e)); setBusy(false); } };
  const inches = heightCm ? Math.round(heightCm / 2.54) : undefined, count = Object.keys(given).length;

  return <div className="try build">
    <header className="try-top"><Link href={old ? '/body' : '/home'} className="btn icon float" aria-label="Close" title="Close"><Icon name="close" /></Link></header>
    <section className="try-stage" aria-label="Preview of your body"><StageView stage={stage} ready={!!solved} label="Your body so far"><TurnButtons studio={studio} zoom={false} /></StageView></section>
    <main id="main" className="try-panel"><div ref={top} tabIndex={-1} style={{ outline: 0 }} className="stack">
      <ol className="steps" aria-label="Steps">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined} className={i <= step ? 'on' : ''}>{s}</li>)}</ol>

      {step === 0 && <div className="stack" style={{ '--gap': '26px' }}>
        <h1 className="try-name">{old ? 'Change your body' : 'Your basics'}</h1>
        <div className="stack" style={{ '--gap': '8px' }}><p className="legend" id="block">Which clothes do you usually shop?</p><Segmented wide label="Which clothes do you usually shop?" value={(block ?? '') as BodyInput['block']} options={BLOCKS} onChange={setBlock} /><p className="hint">Sets the starting shape. You see products from all departments either way.</p>{tried && !block && <p className="error" role="alert">Please choose one.</p>}</div>
        <div className="stack" style={{ '--gap': '14px' }}><div className="row between"><p className="legend">Height and weight</p><Segmented label="Units" value={units} options={[{ value: 'metric', label: 'cm, kg' }, { value: 'imperial', label: 'ft, lb' }]} onChange={setUnits} /></div>
          <div className="pair">{units === 'metric' ? <Num label="Height" value={heightCm} min={135} max={215} unit="cm" onChange={setHeight} /> : <div className="pair tight"><Num label="Height" value={inches === undefined ? undefined : Math.floor(inches / 12)} min={4} max={7} unit="ft" onChange={(v) => v !== undefined && setHeight(Math.min(215, Math.max(135, (v * 12 + (inches ?? 0) % 12) * 2.54)))} /><Num label="Inches" value={inches === undefined ? undefined : inches % 12} min={0} max={11.9} unit="in" onChange={(v) => v !== undefined && setHeight(Math.min(215, Math.max(135, (Math.floor((inches ?? 66) / 12) * 12 + v) * 2.54)))} /></div>}
            <Num label="Weight (optional)" optional value={weightKg === undefined ? undefined : units === 'metric' ? weightKg : Math.round(weightKg * 2.20462)} min={units === 'metric' ? 35 : 78} max={units === 'metric' ? 230 : 507} unit={units === 'metric' ? 'kg' : 'lb'} onChange={(v) => setWeight(v === undefined ? undefined : units === 'metric' ? v : Math.round(v * 4.53592) / 10)} /></div>{tried && !heightCm && <p className="error" role="alert">Please enter your height.</p>}</div>
        <div><p className="legend">Build</p><Slider label="Build" value={build} min={-1} max={1} step={0.1} onChange={setBuild} ends={['Softer', 'More muscular']} text={build < -0.3 ? 'softer' : build > 0.3 ? 'more muscular' : 'average'} /></div>
        {!old && <p className="small muted">Only looking around? <Link className="link" href="/demo">Borrow a demo body</Link></p>}
      </div>}

      {step === 1 && <div className="stack" style={{ '--gap': '20px' }}>
        <div className="stack" style={{ '--gap': '8px' }}><h1 className="try-name">Your measurements</h1><p className="muted">Optional. Everything you leave empty is estimated from your height and weight, and marked as an estimate.</p></div>
        <Segmented wide label="How to measure" value={how} options={[{ value: 'tape', label: 'Tape measure' }, { value: 'camera', label: 'Camera' }]} onChange={setHow} />
        {how === 'camera' ? <Capture service={me.services.bodyScan} basics={input} consents={{ photos: me.consents['body-photos'], external: me.consents['external-ai'] }} onDone={() => setHow('tape')} onMeasured={(m, label) => { setGiven({ ...given, ...m }); setOrigin(Object.fromEntries(Object.keys(m).map((k) => [k, label]))); setHow('tape'); }} /> : <>
          <MeasureList keys={MAIN} given={given} solved={solved} active={active} setActive={setActive} units={units} origin={origin} onChange={(k, v) => { setGiven((g) => { const n = { ...g }; if (v === undefined) delete n[k]; else n[k] = v; return n; }); setOrigin((o) => { const n = { ...o }; delete n[k]; return n; }); }} />
          <details className="more"><summary>More measurements<Icon name="down" size={18} /></summary><MeasureList keys={MORE} given={given} solved={solved} active={active} setActive={setActive} units={units} origin={origin} onChange={(k, v) => setGiven((g) => { const n = { ...g }; if (v === undefined) delete n[k]; else n[k] = v; return n; })} /></details>
          {solved?.warnings.map((w) => <Notice key={w} kind="warn" icon="warn">{w}</Notice>)}</>}
      </div>}

      {step === 2 && <div className="stack" style={{ '--gap': '22px' }}><div className="stack" style={{ '--gap': '8px' }}><h1 className="try-name">Your look</h1><p className="muted">Only for the picture. It never affects size advice.</p></div><LookFields value={avatar} onChange={setAvatar} /></div>}

      {step === 3 && <div className="stack" style={{ '--gap': '26px' }}>
        <div className="stack" style={{ '--gap': '8px' }}><h1 className="try-name">Does this look like you?</h1><p className="muted">{count ? `Built from your height${weightKg ? ', weight' : ''} and ${count} ${count === 1 ? 'measurement' : 'measurements'}.` : `Built from your height${weightKg ? ' and weight' : ''} only, so sizes will be rough.`} It is a model of your proportions, not a scan.</p></div>
        <dl className="facts num"><div><dt>Height</dt><dd>{tall(input.heightCm, units)}</dd></div>{weightKg && <div><dt>Weight</dt><dd>{weight(weightKg, units)}</dd></div>}{MAIN.map((k) => { const m = solved?.measurements[k]; return m && <div key={k}><dt>{MEASURE[k].label}</dt><dd>{length(m.value, units)} {m.source === 'estimated' && <span className="tag">estimate</span>}</dd></div>; })}</dl>
        {solved?.warnings.map((w) => <Notice key={w} kind="warn" icon="warn">{w}</Notice>)}
        <div className="stack" style={{ '--gap': '8px' }}><p className="legend">How do you like your clothes to fit?</p><div className="chips wrap" role="group" aria-label="Fit preference">{(Object.keys(FIT_LABEL) as Fit[]).map((f) => <button key={f} type="button" className="chip" aria-pressed={fit === f} onClick={() => setFit(f)}>{FIT_LABEL[f]}</button>)}</div></div>
        <details className="more" open={!!(usual.top || usual.bottom || usual.shoes)}><summary>Sizes you usually buy (optional)<Icon name="down" size={18} /></summary><div className="triple"><Field label="Tops" maxLength={12} placeholder="M" value={usual.top ?? ''} onChange={(e) => setUsual({ ...usual, top: e.target.value || undefined })} /><Field label="Trousers" maxLength={12} placeholder="40" value={usual.bottom ?? ''} onChange={(e) => setUsual({ ...usual, bottom: e.target.value || undefined })} /><Field label="Shoes" maxLength={12} placeholder="39" value={usual.shoes ?? ''} onChange={(e) => setUsual({ ...usual, shoes: e.target.value || undefined })} /></div></details>
        {!me.consents['body-data'] && <Check checked={agree} onChange={setAgree}>BODY ID may store these measurements to build my body and compare it with size charts. I can change or delete them at any time. <Link className="link" href="/privacy" target="_blank">More about this</Link></Check>}
        {error && <Notice kind="bad" icon="warn">{error}</Notice>}
      </div>}
    </div></main>
    <footer className="try-bar">{step > 0 && <Button kind="line" icon="back" onClick={() => go(step - 1)}>Back</Button>}{step < 3 ? <Button onClick={() => go(step + 1)}>{step === 1 && !count ? 'Skip for now' : 'Continue'}</Button> : <Button busy={busy} disabled={!agree} onClick={save}>{old ? 'Save changes' : 'Save my body'}</Button>}</footer>
  </div>;
}
