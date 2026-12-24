import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Waiting } from '@/components/entry/bits';
import { LogIn } from '@/components/entry/forms';
import { safeNext } from '@/lib/format';
import { currentUser, pageState, pendingProduct } from '@/server/page';

export const metadata: Metadata = { title: 'Log in' };
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next); if ((await currentUser()) && !(await pageState()).user.guest) redirect(next);
  return <div className="narrow stack" style={{ '--gap': '24px' }}><Waiting pending={await pendingProduct()} /><h1>Log in</h1><LogIn next={next} /></div>;
}
