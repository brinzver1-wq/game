import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { StoreForm } from '@/components/business/store-form';
import { currentUser } from '@/server/page';

export const metadata: Metadata = { title: 'Register a shop' };
export default async function Page() {
  const user = await currentUser(); if (!user) redirect('/login?next=/business/new'); if (user.guest) redirect('/signup?next=/business/new'); if (user.unconfirmed) redirect('/confirm?next=/business/new');
  return <div style={{ maxWidth: 560 }}><StoreForm /></div>;
}
