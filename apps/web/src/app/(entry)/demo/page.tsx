import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Waiting } from '@/components/entry/bits';
import { DemoBodies } from '@/components/entry/arrive';
import { currentUser, pageState, pendingProduct } from '@/server/page';
import { DEMO_BODIES } from '@/server/services/profile';

export const metadata: Metadata = { title: 'Choose a demo body' };
export default async function Page() {
  const user = await currentUser(); if (user) { const { body } = await pageState(); if (body && body.method !== 'demo') redirect('/home'); }
  return <div className="stack" style={{ '--gap': '24px', maxWidth: 900 }}><Waiting pending={await pendingProduct()} /><div className="stack" style={{ '--gap': '10px' }}><h1>Borrow a body</h1><p className="muted prose">These three are invented, not real people. Pick one to look around without an account. For advice on your own size you need your own.</p></div>
    <DemoBodies signedIn={!!user} bodies={Object.entries(DEMO_BODIES).map(([id, b]) => ({ id, name: b.name, text: `${b.input.heightCm} cm, ${b.input.weightKg} kg` }))} /><p><Link className="link" href={user ? '/body/new' : '/signup'}>Create your own instead</Link></p></div>;
}
