import { redirect } from 'next/navigation';
import { Waiting } from '@/components/entry/bits';
import { Resume } from '@/components/entry/arrive';
import { pageState, pendingProduct } from '@/server/page';

export default async function Page() {
  const { body } = await pageState(); if (!body) redirect('/body/new'); const p = await pendingProduct(); if (!p) redirect('/home');
  return <div className="narrow stack"><Waiting pending={p} /><Resume /></div>;
}
