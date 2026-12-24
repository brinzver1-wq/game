import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Waiting } from '@/components/entry/bits';
import { Confirm } from '@/components/entry/forms';
import { safeNext } from '@/lib/format';
import { currentUser, pendingProduct } from '@/server/page';
import { codeWaiting } from '@/server/services/confirm';

export const metadata: Metadata = { title: 'Confirm your email address' };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next), u = await currentUser(); if (!u) redirect('/login'); if (!u.unconfirmed) redirect(next);
  return <div className="narrow stack" style={{ '--gap': '24px' }}><Waiting pending={await pendingProduct()} /><h1>Confirm your email address</h1><Confirm email={u.email} waiting={await codeWaiting(u.id)} next={next} /></div>;
}
