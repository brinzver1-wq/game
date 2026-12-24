'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, messageOf } from '@/lib/api';
import type { StoreDetail } from '@/server/api/console';
import { Button, CopyButton, Field, Notice, useToast } from '../ui.tsx';

type Store = Omit<StoreDetail['store'], 'readOnly' | 'listed'>;
export function StoreForm({ store }: { store?: Store }) {
  const router = useRouter(), toast = useToast(), [v, set] = useState({ name: store?.name ?? '', tagline: store?.tagline ?? '', website: store?.website ?? '', more: store ? store.origins.filter((o) => o !== new URL(store.website).origin).join('\n') : '', accent: store?.accent ?? '#16181a' }), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [made, setMade] = useState<{ store: Store; secret: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null); const input = { name: v.name, tagline: v.tagline, website: v.website, accent: v.accent, origins: v.more.split(/[\s,]+/).filter(Boolean) };
    try { if (store) { await api('PATCH', `/stores/${store.id}`, input, { base: '/api/console' }); toast('Saved'); router.refresh(); } else { setMade(await api('POST', '/stores', input, { base: '/api/console' })); scrollTo(0, 0); } } catch (x) { setError(messageOf(x).replace(/^website: /, 'Website: ').replace(/^origins\.(\d+): /, (_, n) => `Further address ${Number(n) + 1}: `)); } setBusy(false);
  };
  if (made) return <div className="stack" style={{ '--gap': '24px' }}><h1>{made.store.name} is registered</h1><SecretBox secret={made.secret} /><p>Your shop is not visible in the BODY ID app yet. People who press your button can use it right away.</p><div className="row wrap"><Link className="btn solid" href={`/business/${made.store.id}`}>Continue to your shop</Link></div></div>;
  return <form className="stack" style={{ '--gap': '20px' }} onSubmit={save}>
    {!store && <div className="stack" style={{ '--gap': '8px' }}><h1>Register a shop</h1><p className="muted">Only register shops you run or are allowed to act for.</p></div>}
    <Field label="Shop name" required minLength={2} maxLength={60} value={v.name} onChange={(e) => set((o) => ({ ...o, name: e.target.value }))} />
    <Field label="Website" type="url" required placeholder="https://www.your-shop.com" value={v.website} onChange={(e) => set((o) => ({ ...o, website: e.target.value }))} hint="The button only works on this address. For a test on your own computer use http://localhost with its port." />
    <div className="field"><label htmlFor="more">Further addresses (optional)</label><textarea id="more" className="input" rows={2} placeholder="https://shop.your-shop.de" value={v.more} onChange={(e) => set((o) => ({ ...o, more: e.target.value }))} /><span className="hint">One per line, for example other countries or a test shop</span></div>
    <Field label="One line about the shop (optional)" maxLength={120} value={v.tagline} onChange={(e) => set((o) => ({ ...o, tagline: e.target.value }))} />
    <div className="field"><label htmlFor="accent">Shop colour</label><input id="accent" className="colour" type="color" value={v.accent} onChange={(e) => set((o) => ({ ...o, accent: e.target.value }))} /></div>
    {error && <Notice kind="bad" icon="warn">{error}</Notice>}<div><Button type="submit" busy={busy}>{store ? 'Save' : 'Register shop'}</Button></div></form>;
}
export function SecretBox({ secret }: { secret: string }) {
  return <Notice kind="warn" icon="lock"><b>Copy your secret key now.</b> It is stored only in scrambled form and cannot be shown again.<span className="key-line"><code>{secret}</code><CopyButton text={secret} label="Copy" /></span><span className="small">Use it only on your server, never in a web page or an app.</span></Notice>;
}
