'use client';
import type { MeasureKey } from '@bodyid/engine/body/measure';
import type { SolvedBody } from '@bodyid/engine/body/solve';
import { HAIR_COLOURS, HAIR_LABEL, HAIR_STYLES, SKIN_TONES, type AvatarLook } from '@bodyid/viewer/look-types';
import { useEffect, useId, useRef, useState } from 'react';
import { EYES, fromUnit, HAIR_NAMES, length, MEASURE, SKIN_NAMES, toUnit, type Units } from '@/lib/measures';
import { Icon } from '../icons.tsx';
import { Swatches } from '../ui.tsx';

/** A number that may be empty. Reports only valid values and explains the others once the person leaves the field. */
export function Num({ label, hideLabel, value, onChange, unit, min, max, placeholder, onFocus, optional, describe }: { label: string; hideLabel?: boolean; value: number | undefined; onChange: (v: number | undefined) => void; unit: string; min: number; max: number; placeholder?: string; onFocus?: () => void; optional?: boolean; describe?: string }) {
  const show = (v: number | undefined) => (v === undefined ? '' : String(Math.round(v * 100) / 100)), [text, setText] = useState(show(value)), [touched, setTouched] = useState(false), own = useRef(value), id = useId(), box = useRef<HTMLInputElement>(null), change = (t: string) => { setText(t); const v = Number(t.replace(',', '.')), ok = t.trim() !== '' && Number.isFinite(v) && v >= min && v <= max; own.current = ok ? v : undefined; if (ok || t.trim() === '') onChange(ok ? v : undefined); };
  // Keeps what someone typed before the page was ready.
  useEffect(() => { if (box.current && box.current.value !== text) change(box.current.value); }, []);
  useEffect(() => { if (value !== own.current) { own.current = value; setText(show(value)); } }, [value]);
  const n = Number(text.replace(',', '.')), empty = text.trim() === '', bad = empty ? !optional : !Number.isFinite(n) || n < min || n > max;
  return <div className="field"><label htmlFor={id} className={hideLabel ? 'sr' : ''}>{label}</label><span className="unit"><input ref={box} id={id} className="input" inputMode="decimal" autoComplete="off" value={text} placeholder={placeholder} aria-invalid={(touched && bad) || undefined} aria-describedby={[touched && bad ? `${id}e` : '', describe ?? ''].join(' ').trim() || undefined} onFocus={onFocus} onBlur={() => setTouched(true)}
    onChange={(e) => change(e.target.value)} /><span>{unit}</span></span>
    {touched && bad && <span className="error" id={`${id}e`} role="alert">{empty ? 'Please fill this in.' : `Between ${min} and ${max} ${unit}`}</span>}</div>;
}

export function WeightNum({ label, value, onChange, units, optional }: { label: string; value: number | undefined; onChange: (kg: number | undefined) => void; units: Units; optional?: boolean }) {
  const metric = units === 'metric';
  return <Num label={label} optional={optional} value={value === undefined ? undefined : metric ? value : Math.round(value * 2.20462)} min={metric ? 35 : 78} max={metric ? 230 : 507} unit={metric ? 'kg' : 'lb'} onChange={(v) => onChange(v === undefined ? undefined : metric ? v : Math.round(v * 4.53592) / 10)} />;
}

/** One line per measurement. The active one is shown with a tape on the avatar. */
export function MeasureList({ keys, given, solved, active, setActive, onChange, units, origin }: { keys: MeasureKey[]; given: Partial<Record<MeasureKey, number>>; solved: SolvedBody | null; active: MeasureKey | null; setActive: (k: MeasureKey) => void; onChange: (k: MeasureKey, v: number | undefined) => void; units: Units; origin?: Partial<Record<MeasureKey, string>> }) {
  return <ul className="measures">{keys.map((k) => { const m = MEASURE[k], est = solved?.measurements[k], own = given[k] !== undefined, [lo, hi] = m.range.map((v) => Math.round(toUnit(v, units))), id = `how-${k}`; return <li key={k} className={active === k ? 'on' : ''} onClick={() => setActive(k)}>
    <div><b>{m.label}</b><span className="small muted num">{own ? origin?.[k] ?? 'Measured by you' : est ? `About ${length(units === 'metric' ? Math.round(est.value) : est.value, units)}, give or take ${length(est.plusMinus, units)}` : 'Not entered'}</span></div>
    <Num label={m.label} hideLabel optional value={own ? toUnit(given[k]!, units) : undefined} placeholder={est ? String(Math.round(toUnit(est.value, units))) : ''} unit={units === 'metric' ? 'cm' : 'in'} min={lo} max={hi} describe={id} onFocus={() => setActive(k)} onChange={(v) => onChange(k, v === undefined ? undefined : fromUnit(v, units))} />
    <p id={id} className="small how" hidden={active !== k}><Icon name="ruler" size={18} />{m.how}</p>
  </li>; })}</ul>;
}

const named = (hex: readonly string[], names: string[]) => hex.map((h, i) => ({ name: names[i], hex: h }));
const nameOf = (list: { name: string; hex: string }[], hex: string) => list.find((c) => c.hex === hex)?.name ?? '';
export function LookFields({ value, onChange }: { value: AvatarLook; onChange: (v: AvatarLook) => void }) {
  const skin = named(SKIN_TONES, SKIN_NAMES), hair = named(HAIR_COLOURS, HAIR_NAMES), hexOf = (l: { name: string; hex: string }[], n: string) => l.find((c) => c.name === n)!.hex;
  return <div className="stack" style={{ '--gap': '22px' }}>
    <div><p className="legend">Skin</p><Swatches label="Skin tone" value={nameOf(skin, value.skin)} colours={skin} onChange={(n) => onChange({ ...value, skin: hexOf(skin, n) })} /></div>
    <div className="stack" style={{ '--gap': '8px' }}><p className="legend">Hair</p><div className="chips wrap" role="group" aria-label="Hair style">{HAIR_STYLES.map((h) => <button key={h} type="button" className="chip" aria-pressed={value.hairStyle === h} onClick={() => onChange({ ...value, hairStyle: h })}>{HAIR_LABEL[h]}</button>)}</div>{value.hairStyle !== 'shaved' && <Swatches label="Hair colour" value={nameOf(hair, value.hair)} colours={hair} onChange={(n) => onChange({ ...value, hair: hexOf(hair, n) })} />}</div>
    <div><p className="legend">Eyes</p><Swatches label="Eye colour" value={nameOf(EYES, value.eyes)} colours={EYES} onChange={(n) => onChange({ ...value, eyes: hexOf(EYES, n) })} /></div>
  </div>;
}
