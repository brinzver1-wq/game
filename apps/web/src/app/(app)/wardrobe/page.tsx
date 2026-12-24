import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyWardrobe, Wardrobe } from '@/components/app/looks';
import { Icon } from '@/components/icons';
import { pageBody } from '@/server/page';
import { wardrobe } from '@/server/services/library';

export const metadata: Metadata = { title: 'Your wardrobe' };
export default async function Page() {
  const { user } = await pageBody(), items = await wardrobe(user.id);
  return <div className="stack" style={{ '--gap': '26px' }}><div className="row between wrap"><div className="stack" style={{ '--gap': '6px' }}><h1>Your wardrobe</h1><p className="muted">Clothes you own. Outfits prefer them to new ones.</p></div>{items.length > 0 && <Link className="btn line" href="/add?owned=1"><Icon name="plus" size={20} />Add something</Link>}</div>{items.length ? <Wardrobe items={items} /> : <EmptyWardrobe />}</div>;
}
