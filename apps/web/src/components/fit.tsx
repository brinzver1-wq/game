'use client';
import type { FitReport, Verdict, Zone } from '@bodyid/engine';
import type { Callout } from '@bodyid/viewer/studio';
import { cm } from '@/lib/format';
import { rove } from './ui.tsx';

type Tone = 'tight' | 'good' | 'loose';
export const toneOf = (v: Verdict): Tone => (v === 'too-tight' || v === 'snug' ? 'tight' : v === 'good' ? 'good' : 'loose');
const WORD: Record<Verdict, string> = { 'too-tight': 'Too tight', snug: 'Snug', good: 'As designed', roomy: 'Roomy', 'too-loose': 'Too loose' };
const LONG: Record<Verdict, string> = { 'too-tight': 'Short', snug: 'Slightly short', good: 'As designed', roomy: 'Slightly long', 'too-loose': 'Long' };
const WIDE: Record<Verdict, string> = { 'too-tight': 'Narrow', snug: 'Slightly narrow', good: 'As designed', roomy: 'Slightly wide', 'too-loose': 'Wide' };
const LENGTHS = new Set(['sleeve', 'inseam', 'shoulder']);
/** Lengths and widths need other words than room around the body. */
export const wordOf = (z: Zone) => (z.key === 'shoulder' ? WIDE : LENGTHS.has(z.key) ? LONG : WORD)[z.verdict];

/** One short word for a size, seen from the person's body. */
export function sizeWord(r: FitReport | null, label: string): { text: string; best: boolean } {
  if (!r || r.basis === 'none' || !r.recommended) return { text: '', best: false };
  const at = r.sizes.findIndex((s) => s.label === label), best = r.sizes.findIndex((s) => s.label === r.recommended), s = r.sizes[at]; if (!s) return { text: '', best: false };
  if (at === best) return { text: s.wearable || r.basis === 'body-chart' ? 'Best fit' : 'Closest', best: true };
  if (r.basis === 'body-chart') return { text: at < best ? 'Smaller' : 'Larger', best: false };
  const z = s.zones.filter((q) => !LENGTHS.has(q.key)).map((q) => q.verdict);
  if (!s.wearable || z.includes('too-tight')) return { text: 'Too tight', best: false };
  if (at < best) return { text: z.includes('snug') ? 'Snug' : 'Closer', best: false };
  return { text: z.includes('too-loose') ? 'Too loose' : z.includes('roomy') ? 'Roomy' : 'Looser', best: false };
}
export function SizeStrip({ report, sizes, value, onChange, label = 'Size' }: { report: FitReport | null; sizes: string[]; value: string | null; onChange: (s: string) => void; label?: string }) {
  return <div className="sizes" role="radiogroup" aria-label={label} onKeyDown={rove}>{sizes.map((s) => { const w = sizeWord(report, s), on = s === value; return <button key={s} type="button" role="radio" aria-checked={on} tabIndex={on || (!value && s === sizes[0]) ? 0 : -1} className={w.best ? 'best' : ''} onClick={() => onChange(s)}><b>{s}</b>{w.text && <span>{w.text}</span>}</button>; })}</div>;
}

/** Ease of one zone on a scale: grey band = what this cut is designed for, mark = you in this size, line = uncertainty. */
function ZoneScale({ z }: { z: Zone }) {
  const pad = Math.max(6, (z.target[1] - z.target[0]) * 0.7), lo = Math.min(z.target[0] - pad, z.ease - z.plusMinus - 1), hi = Math.max(z.target[1] + pad, z.ease + z.plusMinus + 1), at = (v: number) => `${(((v - lo) / (hi - lo)) * 100).toFixed(1)}%`;
  return <span className={`scale ${toneOf(z.verdict)}`} aria-hidden="true"><i className="band" style={{ left: at(z.target[0]), right: `calc(100% - ${at(z.target[1])})` }} /><i className="spread" style={{ left: at(z.ease - z.plusMinus), right: `calc(100% - ${at(z.ease + z.plusMinus)})` }} /><i className="mark" style={{ left: at(z.ease) }} /></span>;
}
export function FitZones({ report, size }: { report: FitReport; size: string | null }) {
  const s = report.sizes.find((q) => q.label === size); if (!s?.zones.length) return null;
  return <ul className="zones">{s.zones.map((z) => <li key={z.key}><div className="row between"><b>{z.label}</b><span className={`verdict ${toneOf(z.verdict)}`}>{wordOf(z)}</span></div><ZoneScale z={z} /><p className="small muted">{z.note} You {cm(z.body)}, garment {cm(z.garment)} cm{z.assumed ? ' (assumed, not in the shop’s chart)' : ''}.</p></li>)}</ul>;
}
/** How often out of 10 the best size stays the best when the measurements are slightly off. */
export const wins = (r: FitReport) => Math.max(1, Math.min(10, Math.round(r.confidence * 10)));
/** What we would tell a friend: the size, how sure we are, and what to take otherwise. */
export function FitSummary({ report, size, name }: { report: FitReport; size: string | null; name: string }) {
  if (report.basis === 'none' || !report.recommended) return <p>{report.notes[0] ?? 'No size advice for this product.'}</p>;
  const n = wins(report), other = report.runnerUp;
  return <p>{size === report.recommended ? <><b>{size} is your best match</b> for this {name}. </> : <><b>We would pick {report.recommended}</b> for you, not {size}. </>}{n >= 10 ? 'It stays the best match even if your measurements are slightly off.' : <>If your measurements are slightly off, it still wins about {n} times out of 10{other ? <>; otherwise {other}</> : null}.</>}</p>;
}
/** The difference between garment and body in a few words, such as "6 cm of room". */
export function easeText(z: Zone): string {
  const v = Math.round(z.ease); if (LENGTHS.has(z.key)) return v === 0 ? 'spot on' : `${Math.abs(v)} cm ${z.key === 'shoulder' ? (v > 0 ? 'wider' : 'narrower') : v > 0 ? 'longer' : 'shorter'}`;
  return v < 0 ? `${-v} cm too small` : `${v} cm of room`;
}
const AT: Record<string, { at: Callout['at']; side: -1 | 1 }> = { chest: { at: 'bust', side: 1 }, waist: { at: 'waist', side: -1 }, hips: { at: 'hips', side: 1 }, thigh: { at: 'thigh', side: -1 }, shoulder: { at: 'shoulder', side: -1 }, sleeve: { at: 'wrist', side: 1 }, inseam: { at: 'leg', side: 1 } };
export function calloutsFor(report: FitReport | null, size: string | null): Callout[] {
  const s = report?.sizes.find((q) => q.label === size); if (!s) return [];
  return s.zones.flatMap((z) => { const a = AT[z.key]; if (!a) return []; return [{ title: z.label.replace(' length', ''), text: easeText(z), tone: toneOf(z.verdict), ...a }]; });
}
