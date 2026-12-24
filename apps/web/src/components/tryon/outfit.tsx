'use client';
import { useState } from 'react';
import { money } from '@/lib/format';
import { colourOf, pictureOf } from '@/lib/render';
import type { ItemView } from '@/server/services/pieces';
import { FitSummary, FitZones, SizeStrip, sizeWord } from '../fit.tsx';
import { Icon } from '../icons.tsx';
import { Button, Swatches, Switch } from '../ui.tsx';

export type Change = Partial<Pick<ItemView, 'colour' | 'size' | 'tucked'>>;
/** Where a piece comes from. People must always be able to tell the product they came for from our suggestions. */
export const SOURCE: Record<ItemView['source'], { label: string; tag: string }> = { selected: { label: 'You picked this', tag: 'on' }, suggested: { label: 'Suggested', tag: 'warn' }, owned: { label: 'From your wardrobe', tag: 'ok' } };
const ORDER = ['outer', 'dress', 'top', 'bottom', 'shoes', 'accessory'] as const;
export type Slot = (typeof ORDER)[number];
const ADD: Record<Slot, string> = { outer: 'Add a jacket or coat', dress: 'Add a dress', top: 'Add a top', bottom: 'Add trousers or a skirt', shoes: 'Add shoes', accessory: 'Add an accessory' };

export function Thumb({ src, hex, alt = '', size = 64 }: { src: string | null; hex: string; alt?: string; size?: number }) {
  const [broken, set] = useState(false);
  // Shop pictures come from the shop's own server; without one we show the colour.
  return <span className="thumb" style={{ width: size, height: size * 1.25, '--c': hex }}>{src && !broken ? <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => set(true)} /> : <i />}</span>;
}

/** Colour and size of one piece, with the fit behind it. */
export function PieceControls({ item, canTuck, onChange, onZone }: { item: ItemView; canTuck: boolean; onChange: (c: Change) => void; onZone?: (open: boolean) => void }) {
  const { product: p, report } = item, c = colourOf(item);
  return <div className="stack" style={{ '--gap': '18px' }}>
    <div><p className="legend">Colour <span className="muted" style={{ fontWeight: 400 }}>{c.name}</span></p><Swatches label={`Colour of ${p.name}`} value={c.name} colours={p.colours} onChange={(colour) => onChange({ colour })} /></div>
    <div className="stack" style={{ '--gap': '10px' }}>
      <p className="legend">Size</p><SizeStrip report={report} sizes={p.sizes} value={item.size} onChange={(size) => onChange({ size })} label={`Size of ${p.name}`} />
      {p.slot === 'shoes' && <p className="small muted">BODY ID does not measure feet. Take the size you usually wear.</p>}
      {report && <div className="fit-advice"><FitSummary report={report} size={item.size} name={p.categoryLabel.toLowerCase()} />{report.notes.map((n) => <p key={n} className="small muted">{n}</p>)}</div>}
      {report?.basis !== 'none' && report && <details className="more" onToggle={(e) => onZone?.(e.currentTarget.open)}><summary>How {item.size} fits you, zone by zone<Icon name="down" size={18} /></summary><FitZones report={report} size={item.size} /><p className="small muted">The grey band shows what this cut is designed for, the mark shows you, and the line how exact your measurements are. An estimate, not a guarantee.</p></details>}
    </div>
    {canTuck && <Switch checked={!!item.tucked} onChange={(tucked) => onChange({ tucked })}>Tucked in</Switch>}
  </div>;
}

export function Outfit({ items, shop, open, setOpen, onChange, onRemove, onPick, disabled }: { items: ItemView[]; /** The shop someone came from. Pieces from elsewhere say so. */ shop?: string; open: string | null; setOpen: (id: string | null) => void; onChange: (id: string, c: Change) => void; onRemove: (id: string) => void; onPick: (slot: Slot) => void; disabled?: boolean }) {
  const hasDress = items.some((i) => i.product.slot === 'dress'), hasBottom = items.some((i) => i.product.slot === 'bottom');
  const missing = ORDER.filter((s) => (s === 'accessory' || !items.some((i) => i.product.slot === s)) && s !== 'dress' && !(hasDress && (s === 'top' || s === 'bottom')));
  return <div className="outfit" aria-busy={disabled || undefined}>
    <ul>{[...items].sort((a, b) => ORDER.indexOf(a.product.slot) - ORDER.indexOf(b.product.slot)).map((i) => {
      const main = i.source === 'selected', on = open === i.productId, w = i.size ? sizeWord(i.report, i.size) : null;
      return <li key={i.productId} className={on ? 'open' : ''}>
        <button type="button" className="piece" aria-expanded={main ? undefined : on} onClick={() => (main ? document.getElementById('main-piece')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) : setOpen(on ? null : i.productId))}>
          <Thumb src={pictureOf(i)} hex={colourOf(i).hex} size={52} /><span className="stack" style={{ '--gap': '3px' }}><b>{i.product.name}</b><span className="small muted">{[i.colour, i.size && `size ${i.size}`, w?.text && !w.best ? w.text.toLowerCase() : null].filter(Boolean).join(', ')}</span><span className="small muted"><span className={`tag ${SOURCE[i.source].tag}`}>{SOURCE[i.source].label}</span>{shop && i.source === 'suggested' && i.product.store && i.product.store.id !== shop && ` from ${i.product.store.name}`}</span></span>{!main && <Icon name="down" size={20} />}
        </button>
        {on && !main && <div className="piece-body"><PieceControls item={i} canTuck={i.product.slot === 'top' && i.product.tuckable && hasBottom} onChange={(c) => onChange(i.productId, c)} />
          <div className="row wrap" style={{ '--gap': '8px' }}><Button kind="line" small icon="swap" onClick={() => onPick(i.product.slot)}>Swap</Button><Button kind="line" small icon="close" onClick={() => onRemove(i.productId)}>Remove</Button>{i.product.url && <a className="btn quiet sm" href={i.product.url} target="_blank" rel="noopener noreferrer"><Icon name="out" size={18} />{i.product.store ? `See at ${i.product.store.name}` : 'Product page'}</a>}{i.product.price && <span className="push strong num">{money(i.product.price)}</span>}</div></div>}
      </li>;
    })}</ul>
    <div className="row wrap" style={{ '--gap': '8px' }}>{missing.map((s) => <Button key={s} kind="line" small icon="plus" onClick={() => onPick(s)}>{ADD[s]}</Button>)}</div>
  </div>;
}
