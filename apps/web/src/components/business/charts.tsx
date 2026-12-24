'use client';
import { useEffect, useRef, useState } from 'react';
import type { Analytics } from '@/server/services/retailers';

const STAGES = [['button_view', 'Saw the button'], ['button_click', 'Pressed it'], ['tryon_opened', 'BODY ID opened'], ['tryon_completed', 'Try-on shown'], ['returned_to_store', 'Went back to your shop']] as const;
/** One hue from light to dark, because the stages have an order. */
const RAMP = ['#84b9f3', '#5a9deb', '#257de0', '#1b62b5', '#134888'];
export function Funnel({ totals }: { totals: Analytics['totals'] }) {
  const max = Math.max(1, ...STAGES.map(([k]) => totals[k])), pressed = totals.button_click;
  return <table className="funnel"><caption className="sr">From seeing the button to returning to the shop</caption><thead className="sr"><tr><th>Stage</th><th>Bar</th><th>Count</th><th>Share of presses</th></tr></thead>
    <tbody>{STAGES.map(([k, label], i) => <tr key={k}><th scope="row">{label}</th><td aria-hidden="true">{totals[k] > 0 && <i style={{ width: `${(totals[k] / max) * 100}%`, background: RAMP[i] }} />}</td><td className="num"><b>{totals[k]}</b></td><td className="num muted small">{i > 1 && pressed ? `${Math.round((totals[k] / pressed) * 100)}% of presses` : ''}</td></tr>)}</tbody></table>;
}

const SERIES = [{ key: 'clicks', label: 'Button pressed', colour: '#257de0' }, { key: 'completed', label: 'Try-on shown', colour: '#f47230' }, { key: 'returned', label: 'Went back', colour: '#00b894' }] as const;
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const H = 230, PAD = { l: 34, r: 12, t: 12, b: 28 };
export function Daily({ data }: { data: Analytics['daily'] }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(640), [at, setAt] = useState<number | null>(null), [table, setTable] = useState(false);
  useEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => setW(Math.max(260, el.clientWidth))); o.observe(el); return () => o.disconnect(); }, [table]);
  const top = Math.max(4, ...data.flatMap((d) => SERIES.map((s) => d[s.key]))), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2500, 5000, 10000].find((s) => top / s <= 4) ?? Math.ceil(top / 4), max = Math.ceil(top / step) * step, ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const x = (i: number) => PAD.l + (i / Math.max(1, data.length - 1)) * (w - PAD.l - PAD.r), y = (v: number) => H - PAD.b - (v / max) * (H - PAD.t - PAD.b), every = Math.ceil(data.length / Math.max(2, Math.floor((w - PAD.l) / 76)));
  const find = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(data.length - 1, Math.max(0, Math.round(((e.clientX - r.left - PAD.l) / (w - PAD.l - PAD.r)) * (data.length - 1))))); };
  const keys = (e: React.KeyboardEvent) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); setAt((v) => Math.min(data.length - 1, Math.max(0, (v ?? data.length - 1) + d))); } else if (e.key === 'Escape') setAt(null); };
  const now = at === null ? null : data[at];
  return <div className="stack">
    <div className="row between wrap" style={{ '--gap': '6px 18px' }}><ul className="legend-keys">{SERIES.map((s) => <li key={s.key}><i style={{ background: s.colour }} />{s.label}</li>)}</ul><button type="button" className="link small" onClick={() => setTable(!table)}>{table ? 'Show as chart' : 'Show as table'}</button></div>
    {table ? <div className="scroll daily-table"><table><thead><tr><th>Day</th>{SERIES.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead><tbody>{[...data].reverse().map((d) => <tr key={d.day}><td>{short(d.day)}</td>{SERIES.map((s) => <td key={s.key}>{d[s.key]}</td>)}</tr>)}</tbody></table></div>
      : <div className="plot" ref={box}><svg width={w} height={H} role="img" tabIndex={0} aria-label={`Activity per day. ${SERIES.map((s) => `${s.label}: ${data.reduce((n, d) => n + d[s.key], 0)}`).join(', ')}. Use the arrow keys to read single days.`} onPointerMove={find} onPointerDown={find} onPointerLeave={() => setAt(null)} onKeyDown={keys} onBlur={() => setAt(null)}>
        {ticks.map((t) => <g key={t}><line x1={PAD.l} x2={w - PAD.r} y1={y(t)} y2={y(t)} stroke={t ? '#e6e6e1' : '#b9bab4'} /><text x={PAD.l - 8} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        {data.map((d, i) => (data.length - 1 - i) % every === 0 && <text key={d.day} x={x(i)} y={H - 8} textAnchor={i === data.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'}>{short(d.day)}</text>)}
        {at !== null && <line x1={x(at)} x2={x(at)} y1={PAD.t} y2={H - PAD.b} stroke="#55595c" />}
        {SERIES.map((s) => <path key={s.key} d={data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d[s.key]).toFixed(1)}`).join('')} fill="none" stroke={s.colour} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
        {SERIES.map((s) => { const i = at ?? data.length - 1; return <circle key={s.key} cx={x(i)} cy={y(data[i][s.key])} r="4.5" fill={s.colour} stroke="#fff" strokeWidth="2" />; })}
      </svg>
        {now && at !== null && <div className="tip" role="status" style={{ left: Math.min(Math.max(x(at), 84), w - 84) }}><span className="small muted">{short(now.day)}</span>{SERIES.map((s) => <span key={s.key} className="row" style={{ '--gap': '8px' }}><i style={{ background: s.colour }} /><b className="num">{now[s.key]}</b><span className="muted">{s.label}</span></span>)}</div>}</div>}
  </div>;
}
