/** Stands in for signing up and logging in, which make no sense in a page without a server. */
import { useState } from 'react';
import { Waiting } from '@/components/entry/bits';
import { Button, Check } from '@/components/ui';
import { safeNext } from '@/lib/format';
import { currentUser, pendingProduct } from '@/server/page';
import { begin } from './auth.ts';
import { redirect } from './next.tsx';
import { place } from './place.ts';
import { remember } from './server.ts';

function Begin({ next }: { next: string }) {
  const [adult, setAdult] = useState(false), [busy, setBusy] = useState(false);
  return <form className="stack" style={{ '--gap': '18px' }} onSubmit={async (e) => { e.preventDefault(); setBusy(true); await begin(false); await remember(); place.go(next); }}>
    <Check checked={adult} onChange={setAdult} required name="adult">I am 18 or older. BODY ID stores body measurements, so it is for adults only.</Check>
    <Button type="submit" wide busy={busy}>Continue</Button>
  </form>;
}
export default async function NoAccount({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next), u = await currentUser(); if (u && !u.guest) redirect(next);
  return <div className="narrow stack" style={{ '--gap': '24px' }}><Waiting pending={await pendingProduct()} /><div className="stack" style={{ '--gap': '10px' }}><h1>No account needed here</h1><p className="muted">The installed app asks for an email address and a password at this point. This preview runs inside your browser and keeps everything there, so it does not need either.</p></div><Begin next={next} /></div>;
}
