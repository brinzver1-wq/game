import type { Metadata } from 'next';
import Link from 'next/link';
import { LookGrid } from '@/components/app/looks';
import { pageBody } from '@/server/page';
import { outfits } from '@/server/services/library';

export const metadata: Metadata = { title: 'Your looks' };
export default async function Page() {
  const { user, body } = await pageBody(), items = await outfits(user.id);
  return <div className="stack" style={{ '--gap': '26px' }}><h1>Your looks</h1>{items.length ? <LookGrid items={items} version={body.version} /> : <div className="empty"><p>No saved looks yet. Try something on, style it, and press “Save look”.</p><Link className="btn solid" href="/discover">Find something to try on</Link></div>}</div>;
}
