'use client';
import Link from 'next/link';
import { type ChangeEvent, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icons.tsx';

type Kind = 'solid' | 'line' | 'quiet' | 'danger' | 'danger-line';
export function Button({ kind = 'solid', busy, icon, small, wide, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; busy?: boolean; icon?: IconName; small?: boolean; wide?: boolean }) {
  // A form sent before the page is ready would only reload it, so the send button waits for that moment.
  const [ready, set] = useState(p.type !== 'submit'); useEffect(() => set(true), []);
  return <button type="button" {...p} className={`btn ${kind} ${small ? 'sm' : ''} ${wide ? 'wide' : ''} ${className}`} aria-busy={busy || undefined} data-early={!ready && !p.disabled ? '' : undefined} disabled={p.disabled || busy || !ready}>{busy ? <span className="spin" /> : icon && <Icon name={icon} size={20} />}{children}</button>;
}
export function IconButton({ name, label, float, className = '', size, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { name: IconName; label: string; float?: boolean; size?: number }) {
  return <button type="button" {...p} className={`btn icon ${float ? 'float' : 'quiet'} ${className}`} aria-label={label} title={label}><Icon name={name} size={size} /></button>;
}
export function Field({ label, hint, error, unit, className = '', ...p }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode; error?: string | null; unit?: string }) {
  const id = useId(), ref = useRef<HTMLInputElement>(null), by = [hint && `${id}h`, error && `${id}e`].filter(Boolean).join(' ') || undefined, box = <input ref={ref} id={id} aria-describedby={by} aria-invalid={!!error || undefined} {...p} className="input" />;
  // Keeps what someone typed, or a password manager filled in, before the page was ready.
  useEffect(() => { const el = ref.current; if (el && typeof p.value === 'string' && el.value !== p.value) p.onChange?.({ target: el, currentTarget: el } as ChangeEvent<HTMLInputElement>); }, []);
  return <div className={`field ${className}`}><label htmlFor={id}>{label}</label>{unit ? <span className="unit">{box}<span>{unit}</span></span> : box}{hint && <span className="hint" id={`${id}h`}>{hint}</span>}{error && <span className="error" id={`${id}e`} role="alert">{error}</span>}</div>;
}
export function Slider({ label, value, min, max, step = 1, onChange, onRest, text, ends }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; onRest?: () => void; text?: string; ends?: [string, string] }) {
  const id = useId();
  return <div><label className="sr" htmlFor={id}>{label}</label><input id={id} type="range" className="slider" min={min} max={max} step={step} value={value} aria-valuetext={text} style={{ '--at': `${((value - min) / (max - min)) * 100}%` }} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={onRest} onKeyUp={onRest} />{ends && <div className="row between small muted" style={{ marginTop: -4 }}><span>{ends[0]}</span><span>{ends[1]}</span></div>}</div>;
}
export function Check({ checked, onChange, children, required, name }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; required?: boolean; name?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current && ref.current.checked !== checked) onChange(ref.current.checked); }, []);
  return <label className="check"><input ref={ref} type="checkbox" name={name} checked={checked} required={required} onChange={(e) => onChange(e.target.checked)} /><span>{children}</span></label>;
}
export function Switch({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return <label className="switch"><span>{children}</span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>;
}
/** A choice between a few options. Arrow keys move, as in a native radio group. */
export function Segmented<T extends string>({ label, value, options, onChange, wide }: { label: string; value: T; options: readonly { value: T; label: ReactNode }[]; onChange: (v: T) => void; wide?: boolean }) {
  return <div className={`seg ${wide ? 'wide' : ''}`} role="radiogroup" aria-label={label} onKeyDown={rove}>{options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
export function rove(e: React.KeyboardEvent<HTMLElement>) {
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLButtonElement); if (i < 0) return;
  e.preventDefault(); const n = all[(i + d + all.length) % all.length]; n.focus(); n.click();
}
export function Swatches({ label, value, colours, onChange }: { label: string; value: string; colours: readonly { name: string; hex: string }[]; onChange: (name: string) => void }) {
  const on = colours.some((c) => c.name === value) ? value : colours[0]?.name;
  return <div className="row wrap" style={{ gap: 4, marginLeft: -5 }} role="radiogroup" aria-label={label} onKeyDown={rove}>{colours.map((c) => <button key={c.name} type="button" className="swatch" role="radio" aria-checked={c.name === value} aria-label={c.name} title={c.name} tabIndex={c.name === on ? 0 : -1} style={{ '--c': c.hex }} onClick={() => onChange(c.name)}><i /></button>)}</div>;
}
export function Notice({ kind = '', icon = 'info', children }: { kind?: '' | 'warn' | 'bad' | 'ok'; icon?: IconName; children: ReactNode }) { return <div className={`notice ${kind}`} role={kind === 'bad' ? 'alert' : undefined}><Icon name={icon} /><div>{children}</div></div>; }

export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  return <dialog ref={ref} aria-labelledby={id} style={wide ? { width: 'min(760px, 100vw)' } : undefined} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>{open && <div className="inner"><div className="dlg-head"><h2 id={id}>{title}</h2><IconButton name="close" label="Close" onClick={onClose} /></div>{children}</div>}</dialog>;
}

interface ToastItem { id: number; text: string; action?: { label: string; href: string } }
const ToastContext = createContext<(text: string, action?: ToastItem['action']) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function Toasts({ children }: { children: ReactNode }) {
  const [list, set] = useState<ToastItem[]>([]), n = useRef(0);
  const add = useCallback((text: string, action?: ToastItem['action']) => { const id = ++n.current; set((l) => [...l.slice(-1), { id, text, action }]); setTimeout(() => set((l) => l.filter((t) => t.id !== id)), action ? 7000 : 4200); }, []);
  return <ToastContext value={useMemo(() => add, [add])}>{children}<div className="toasts" role="status" aria-live="polite">{list.map((t) => <div className="toast" key={t.id}><span>{t.text}</span>{t.action && <Link className="link" href={t.action.href}>{t.action.label}</Link>}</div>)}</div></ToastContext>;
}
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, set] = useState(false);
  return <Button kind="line" small icon={done ? 'check' : 'copy'} onClick={async () => { try { await navigator.clipboard.writeText(text); set(true); setTimeout(() => set(false), 2000); } catch { set(false); } }}>{done ? 'Copied' : label}</Button>;
}
