'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ApiFailure, messageOf } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { Button, Notice } from '../ui.tsx';

/** Uses the one-time link from the shop. Runs in the browser only, so link previews in chat apps cannot use it up. */
export function Redeem({ token }: { token: string }) {
  const [error, set] = useState<string | null>(null), once = useRef(false), router = useRouter();
  useEffect(() => { if (once.current) return; once.current = true; api<{ next: string }>('POST', '/redeem', { token }, { base: '/api' }).then((r) => router.replace(r.next), (e) => set(messageOf(e))); }, [token, router]);
  return error ? <Notice kind="bad" icon="warn">{error}</Notice> : <p className="row muted" role="status"><span className="spin" />Opening it on your body</p>;
}
/** After signing in or saving a body: continue with the product from the shop. */
export function Resume() {
  const [error, set] = useState<string | null>(null), once = useRef(false), router = useRouter();
  useEffect(() => { if (once.current) return; once.current = true; api<{ sessionId: string }>('POST', '/handoff').then((r) => router.replace(`/try/${r.sessionId}`), (e) => (e instanceof ApiFailure && e.status === 410 ? router.replace('/home') : set(messageOf(e)))); }, [router]);
  return error ? <div className="stack"><Notice kind="bad" icon="warn">{error}</Notice><Link className="btn line" href="/home">Go to your overview</Link></div> : <p className="row muted" role="status"><span className="spin" />Getting your product</p>;
}
export function DemoBodies({ bodies, signedIn }: { bodies: { id: string; name: string; text: string }[]; signedIn: boolean }) {
  const [busy, setBusy] = useState<string | null>(null), [error, set] = useState<string | null>(null);
  const pick = async (id: string) => {
    setBusy(id); set(null);
    try { if (!signedIn) { const r = await authClient.signIn.anonymous(); if (r.error) throw new ApiFailure(r.error.status, 'guest', r.error.status === 429 ? 'Too many attempts. Wait a minute and try again.' : 'The demo could not be started. Please try again.'); } await api('POST', '/body/demo', { body: id }); location.assign('/continue'); } catch (e) { set(messageOf(e)); setBusy(null); }
  };
  return <div className="stack">
    {error && <Notice kind="bad" icon="warn">{error}</Notice>}
    <ul className="demo-bodies">{bodies.map((b) => <li key={b.id}><button type="button" onClick={() => pick(b.id)} disabled={!!busy} aria-busy={busy === b.id || undefined}><img src={`/img/body-${b.id}.webp`} alt="" width="360" height="560" /><span><b>{b.name}</b><span className="small muted">{b.text}</span></span>{busy === b.id && <span className="spin" />}</button></li>)}</ul>
  </div>;
}
export function DevMail({ children }: { children: React.ReactNode }) { const router = useRouter(); return <div className="stack">{children}<div><Button kind="line" small onClick={() => router.refresh()}>Check again</Button></div></div>; }
