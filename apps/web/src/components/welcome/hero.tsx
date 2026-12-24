'use client';
import { useEffect, useRef, useState } from 'react';

const LOOKS = [
  { id: 'look-1', store: 'Norrvik', text: 'Merino mock neck and wide pleat trouser' }, { id: 'look-2', store: 'Kiosk 66', text: 'Night bus bomber and baggy jean' },
  { id: 'look-3', store: 'Norrvik', text: 'Wool overcoat and column dress' }, { id: 'look-4', store: 'Kiosk 66', text: 'Corner hoodie and loading bay cargo' },
];
/** All pictures share one scale: 194 cm from top to bottom, with the floor 7 cm above the lower edge. */
const TOP = 187, SPAN = 194, HEAD = 169, OVER = 178;

/** The same body, four outfits. A tape line travels up the body and changes the clothes on its way. The clothes come from the
 *  two invented shops, which are only named where they can be visited. */
export function Hero({ named }: { named: boolean }) {
  const [on, setOn] = useState(0), [old, setOld] = useState(0), [auto, setAuto] = useState(true), box = useRef<HTMLDivElement>(null), flag = useRef<HTMLSpanElement>(null), raf = useRef(0);
  const go = (n: number) => { setOld(on); setOn(n); };
  useEffect(() => {
    const el = box.current; if (!el || on === old) return; const still = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now(), ms = 1500;
    const step = (now: number) => { const t = still ? 1 : Math.min(1, (now - t0) / ms), h = OVER * (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2); el.style.setProperty('--y', `${((TOP - h) / SPAN) * 100}%`); if (flag.current) flag.current.textContent = `${Math.min(HEAD, Math.round(h))} cm`; if (t < 1) raf.current = requestAnimationFrame(step); else { el.dataset.moving = 'false'; setOld(on); } };
    el.dataset.moving = 'true'; raf.current = requestAnimationFrame(step); return () => cancelAnimationFrame(raf.current);
  }, [on, old]);
  useEffect(() => { if (!auto || matchMedia('(prefers-reduced-motion: reduce)').matches) return; const t = setTimeout(() => { if (!document.hidden) go((on + 1) % LOOKS.length); }, 4200); return () => clearTimeout(t); }, [on, auto]);
  return <div className="hero-body">
    <div className="hero-stage" ref={box} data-moving="false"><div className="hero-ruler" aria-hidden="true">{[150, 100, 50].map((h) => <span key={h} style={{ top: `${((TOP - h) / SPAN) * 100}%` }}>{h}</span>)}</div>
      {LOOKS.map((l, i) => <img key={l.id} src={`/img/${l.id}.webp`} width="940" height="1240" alt={i === on ? `Avatar wearing ${l.text}${named ? ` from ${l.store}` : ''}` : ''} className={i === on ? 'now' : i === old ? 'was' : ''} fetchPriority={i ? 'low' : 'high'} />)}
      <div className="hero-line" aria-hidden="true"><span ref={flag}>{HEAD} cm</span></div></div>
    <div className="hero-looks" role="group" aria-label="Outfits on the same body">{LOOKS.map((l, i) => <button key={l.id} type="button" aria-pressed={i === on} onClick={() => { setAuto(false); if (i !== on) go(i); }}><b>{named ? l.store : `Example ${i + 1}`}</b><span>{l.text}</span></button>)}</div>
  </div>;
}
const SIZES = [['S', 'Pulls at chest and shoulders'], ['M', 'Close'], ['L', 'As designed'], ['XL', 'Wide']] as const;
export function SizeProof() {
  const [map, setMap] = useState(false);
  return <div className="proof"><ul>{SIZES.map(([s, t]) => <li key={s}><img src={`/img/size-${s.toLowerCase()}${map ? '-fit' : ''}.webp`} width="480" height="640" alt={`The same T-shirt in size ${s}: ${t.toLowerCase()}`} loading="lazy" /><b>{s}</b><span className="small muted">{t}</span></li>)}</ul>
    <button type="button" className="chip" aria-pressed={map} onClick={() => setMap(!map)}>{map ? 'Hide' : 'Show'} where it is tight or loose</button></div>;
}
