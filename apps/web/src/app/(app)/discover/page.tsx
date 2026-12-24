import type { Metadata } from 'next';
import { Discover } from '@/components/app/discover';
import { productCards } from '@/server/api/app';
import { pageBody } from '@/server/page';
import { stores } from '@/server/services/library';
import { browse } from '@/server/services/products';
import { bodyOf } from '@/server/services/profile';

export const metadata: Metadata = { title: 'Shops' };
export default async function Page({ searchParams }: { searchParams: Promise<{ store?: string; q?: string }> }) {
  const { user } = await pageBody(), q = await searchParams, [all, shops, body] = await Promise.all([browse(user.id, { limit: 400 }), stores(user.id), bodyOf(user.id)]);
  return <Discover items={productCards(all, body)} stores={shops} first={q.store ?? 'all'} />;
}
