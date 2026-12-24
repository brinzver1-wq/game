import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Waiting } from '@/components/entry/bits';
import { SignUp } from '@/components/entry/forms';
import { safeNext } from '@/lib/format';
import { currentUser, pageState, pendingProduct } from '@/server/page';

export const metadata: Metadata = { title: 'Create your BODY ID' };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next); if ((await currentUser()) && !(await pageState()).user.guest) redirect(next);
  return <div className="narrow stack" style={{ '--gap': '24px' }}><Waiting pending={await pendingProduct()} /><div className="stack" style={{ '--gap': '10px' }}><h1>Create your BODY ID</h1><p className="muted">First an account, then your body. You do this once and use it in every connected shop.</p></div><SignUp next={next} /></div>;
}
